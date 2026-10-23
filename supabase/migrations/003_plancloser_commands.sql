create or replace function public.create_plan_with_options(p_title text,p_description text,p_location text,p_currency text,p_expected_participants integer,p_timezone text,p_closes_at timestamptz,p_options jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan_id uuid := gen_random_uuid(); v_token text := encode(gen_random_bytes(24),'hex'); v_item jsonb; v_order integer := 0;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode='42501'; end if;
  if jsonb_array_length(p_options) not between 2 and 3 then raise exception 'two_or_three_options_required' using errcode='22023'; end if;
  insert into profiles(id,display_name) values(auth.uid(),coalesce(nullif(auth.jwt()->>'email',''),'PlanCloser organizer')) on conflict(id) do nothing;
  insert into plans(id,owner_id,public_token,title,description,default_location,currency,default_estimated_cost_minor,expected_participants,timezone,closes_at,status) values(v_plan_id,auth.uid(),v_token,trim(p_title),p_description,p_location,upper(p_currency),0,p_expected_participants,coalesce(p_timezone,'UTC'),p_closes_at,'OPEN');
  for v_item in select * from jsonb_array_elements(p_options) loop
    insert into plan_options(plan_id,sort_order,starts_at,location,estimated_cost_minor) values(v_plan_id,v_order,(v_item->>'starts_at')::timestamptz,v_item->>'location',(v_item->>'estimated_cost_minor')::integer); v_order:=v_order+1;
  end loop;
  return jsonb_build_object('id',v_plan_id,'public_token',v_token);
end $$;

create or replace function public.finalize_plan(p_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; v_option record; v_fit integer; v_available integer; v_budget integer; v_total integer; v_best_id uuid; v_best_fit integer := -1; v_best_available integer := -1; v_best_budget integer := -1; v_best_cost integer := 2147483647; v_result jsonb := '[]'::jsonb;
begin
  select * into v_plan from plans where id=p_plan_id for update;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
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

revoke all on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) from public, anon, authenticated;
revoke all on function public.finalize_plan(uuid) from public, anon, authenticated;
grant execute on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) to authenticated;
grant execute on function public.finalize_plan(uuid) to authenticated;
