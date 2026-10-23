alter table public.responses add column if not exists submission_key_hash text;
create unique index if not exists responses_submission_key_idx on public.responses(plan_id, submission_key_hash) where submission_key_hash is not null;

drop function if exists public.submit_guest_response(text,text,integer,text,jsonb);
create or replace function public.submit_guest_response(p_public_token text,p_submission_key text,p_edit_token text,p_guest_name text,p_budget_max_minor integer,p_notification_email text,p_availability jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; v_response_id uuid; v_edit_token_hash text; v_submission_hash text; v_option record; v_available boolean;
begin
  select * into v_plan from plans where public_token=p_public_token for update;
  if not found then raise exception 'invalid_invitation' using errcode='P0002'; end if;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now() then raise exception 'voting_closed' using errcode='P0001'; end if;
  if char_length(trim(p_guest_name)) not between 1 and 120 or p_budget_max_minor < 0 or char_length(p_submission_key) < 32 or char_length(p_edit_token) < 32 then raise exception 'invalid_response' using errcode='22023'; end if;
  v_submission_hash := encode(extensions.digest(p_submission_key,'sha256'),'hex');
  v_edit_token_hash := encode(extensions.digest(p_edit_token,'sha256'),'hex');
  select id into v_response_id from responses where plan_id=v_plan.id and submission_key_hash=v_submission_hash;
  if v_response_id is not null then
    if not exists(select 1 from responses where id=v_response_id and edit_token_hash=v_edit_token_hash) then raise exception 'duplicate_submission_key' using errcode='23505'; end if;
    return jsonb_build_object('response_id',v_response_id,'edit_token',p_edit_token,'duplicate',true);
  end if;
  insert into responses(plan_id,guest_name,private_budget_max_minor,notification_email,edit_token_hash,submission_key_hash) values(v_plan.id,trim(p_guest_name),p_budget_max_minor,nullif(trim(p_notification_email),''),v_edit_token_hash,v_submission_hash) returning id into v_response_id;
  for v_option in select id from plan_options where plan_id=v_plan.id loop
    v_available := coalesce((p_availability->>v_option.id::text)::boolean,false);
    insert into availability(plan_id,response_id,option_id,available) values(v_plan.id,v_response_id,v_option.id,v_available);
  end loop;
  return jsonb_build_object('response_id',v_response_id,'edit_token',p_edit_token,'duplicate',false);
end $$;

create or replace function public.finalize_plan(p_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; v_option record; v_fit integer; v_available integer; v_budget integer; v_total integer; v_best_id uuid; v_best_fit integer := -1; v_best_available integer := -1; v_best_budget integer := -1; v_best_cost integer := 2147483647; v_result jsonb := '[]'::jsonb;
begin
  select * into v_plan from plans where id=p_plan_id for update;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  if auth.role() <> 'service_role' and (auth.uid() is null or v_plan.owner_id <> auth.uid()) then raise exception 'not_authorized' using errcode='42501'; end if;
  if v_plan.status='CONFIRMED' or v_plan.status='CLOSED_NO_RESPONSES' then return jsonb_build_object('status',v_plan.status,'winning_option_id',v_plan.winning_option_id); end if;
  if v_plan.status='CANCELLED' then raise exception 'plan_cancelled' using errcode='P0001'; end if;
  update plans set status='FINALIZING',updated_at=now() where id=p_plan_id;
  select count(*) into v_total from responses where plan_id=p_plan_id;
  for v_option in select * from plan_options where plan_id=p_plan_id order by sort_order loop
    select count(*) filter(where a.available and r.private_budget_max_minor >= v_option.estimated_cost_minor),count(*) filter(where a.available),count(*) filter(where r.private_budget_max_minor >= v_option.estimated_cost_minor) into v_fit,v_available,v_budget from responses r left join availability a on a.response_id=r.id and a.option_id=v_option.id where r.plan_id=p_plan_id;
    v_result:=v_result||jsonb_build_array(jsonb_build_object('option_id',v_option.id,'fit_count',coalesce(v_fit,0),'availability_count',coalesce(v_available,0),'budget_compatible_count',coalesce(v_budget,0),'total_responses',v_total));
    if coalesce(v_fit,0)>v_best_fit or (v_fit=v_best_fit and v_available>v_best_available) or (v_fit=v_best_fit and v_available=v_best_available and v_budget>v_best_budget) or (v_fit=v_best_fit and v_available=v_best_available and v_budget=v_best_budget and v_option.estimated_cost_minor<v_best_cost) then v_best_id:=v_option.id;v_best_fit:=coalesce(v_fit,0);v_best_available:=coalesce(v_available,0);v_best_budget:=coalesce(v_budget,0);v_best_cost:=v_option.estimated_cost_minor; end if;
  end loop;
  if v_total=0 then update plans set status='CLOSED_NO_RESPONSES',finalized_at=now(),updated_at=now() where id=p_plan_id; else insert into finalization_runs(plan_id,algorithm_version,selected_option_id,input_response_count,results_json) values(p_plan_id,v_plan.algorithm_version,v_best_id,v_total,v_result); update plans set status='CONFIRMED',winning_option_id=v_best_id,finalized_at=now(),updated_at=now() where id=p_plan_id; end if;
  return jsonb_build_object('status',case when v_total=0 then 'CLOSED_NO_RESPONSES' else 'CONFIRMED' end,'winning_option_id',v_best_id,'total_responses',v_total,'results',v_result);
end $$;

create or replace function public.get_confirmed_plan(p_public_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; v_winner jsonb; v_run jsonb;
begin
  select * into v_plan from plans where public_token=p_public_token;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  if v_plan.status <> 'CONFIRMED' then raise exception 'plan_not_confirmed' using errcode='P0001'; end if;
  select jsonb_build_object('id',o.id,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor) into v_winner from plan_options o where o.id=v_plan.winning_option_id;
  select jsonb_build_object('algorithm_version',f.algorithm_version,'input_response_count',f.input_response_count,'results',f.results_json,'finalized_at',f.finalized_at) into v_run from finalization_runs f where f.plan_id=v_plan.id order by f.finalized_at desc limit 1;
  return jsonb_build_object('id',v_plan.id,'title',v_plan.title,'description',v_plan.description,'default_location',v_plan.default_location,'currency',v_plan.currency,'timezone',v_plan.timezone,'status',v_plan.status,'finalized_at',v_plan.finalized_at,'winner',v_winner,'finalization',v_run);
end $$;

revoke all on function public.submit_guest_response(text,text,text,text,integer,text,jsonb) from public, anon, authenticated;
revoke all on function public.finalize_plan(uuid) from public, anon, authenticated;
revoke all on function public.get_confirmed_plan(text) from public, anon, authenticated;
grant execute on function public.submit_guest_response(text,text,text,text,integer,text,jsonb) to anon, authenticated;
grant execute on function public.finalize_plan(uuid) to authenticated;
grant execute on function public.get_confirmed_plan(text) to anon, authenticated;
