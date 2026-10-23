create or replace function public.get_public_plan(p_public_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  select jsonb_build_object('id',p.id,'title',p.title,'description',p.description,'location',p.default_location,'currency',p.currency,'timezone',p.timezone,'closes_at',p.closes_at,'status',p.status,'options',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'sort_order',o.sort_order,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor) order by o.sort_order) from plan_options o where o.plan_id=p.id),'[]'::jsonb)) into result
  from plans p where p.public_token=p_public_token;
  if result is null then raise exception 'invalid_invitation' using errcode='P0002'; end if;
  return result;
end $$;

create or replace function public.submit_guest_response(p_public_token text,p_guest_name text,p_budget_max_minor integer,p_notification_email text,p_availability jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; v_response_id uuid; v_edit_token text := encode(gen_random_bytes(32),'hex'); v_option record; v_available boolean;
begin
  select * into v_plan from plans where public_token=p_public_token for update;
  if not found then raise exception 'invalid_invitation' using errcode='P0002'; end if;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now() then raise exception 'voting_closed' using errcode='P0001'; end if;
  if char_length(trim(p_guest_name)) not between 1 and 120 or p_budget_max_minor < 0 then raise exception 'invalid_response' using errcode='22023'; end if;
  insert into responses(plan_id,guest_name,private_budget_max_minor,notification_email,edit_token_hash) values(v_plan.id,trim(p_guest_name),p_budget_max_minor,nullif(trim(p_notification_email),''),encode(digest(v_edit_token,'sha256'),'hex')) returning id into v_response_id;
  for v_option in select id from plan_options where plan_id=v_plan.id loop
    v_available := coalesce((p_availability->>v_option.id::text)::boolean,false);
    insert into availability(plan_id,response_id,option_id,available) values(v_plan.id,v_response_id,v_option.id,v_available);
  end loop;
  return jsonb_build_object('response_id',v_response_id,'edit_token',v_edit_token);
end $$;

create or replace function public.edit_guest_response(p_public_token text,p_edit_token text,p_guest_name text,p_budget_max_minor integer,p_notification_email text,p_availability jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_response responses%rowtype; v_plan plans%rowtype; v_option record; v_available boolean;
begin
  select r.* into v_response from responses r join plans p on p.id=r.plan_id where p.public_token=p_public_token and r.edit_token_hash=encode(digest(p_edit_token,'sha256'),'hex') for update;
  if not found then raise exception 'invalid_edit_token' using errcode='P0002'; end if;
  select * into v_plan from plans where id=v_response.plan_id;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now() then raise exception 'voting_closed' using errcode='P0001'; end if;
  update responses set guest_name=trim(p_guest_name),private_budget_max_minor=p_budget_max_minor,notification_email=nullif(trim(p_notification_email),''),updated_at=now() where id=v_response.id;
  delete from availability where response_id=v_response.id;
  for v_option in select id from plan_options where plan_id=v_plan.id loop
    v_available := coalesce((p_availability->>v_option.id::text)::boolean,false);
    insert into availability(plan_id,response_id,option_id,available) values(v_plan.id,v_response.id,v_option.id,v_available);
  end loop;
  return jsonb_build_object('response_id',v_response.id,'updated',true);
end $$;

create or replace function public.get_host_plan_summary(p_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; v_result jsonb;
begin
  select * into v_plan from plans where id=p_plan_id and owner_id=auth.uid();
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  select jsonb_build_object('id',v_plan.id,'title',v_plan.title,'status',v_plan.status,'closes_at',v_plan.closes_at,'total_responses',(select count(*) from responses r where r.plan_id=v_plan.id),'respondents',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'guest_name',r.guest_name,'availability',(select coalesce(jsonb_object_agg(a.option_id,a.available),'{}'::jsonb) from availability a where a.response_id=r.id),'created_at',r.created_at) order by r.created_at) from responses r where r.plan_id=v_plan.id),'[]'::jsonb),'options',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor,'availability_count',(select count(*) from availability a where a.option_id=o.id and a.available),'budget_compatible_count',(select count(*) from responses r where r.plan_id=v_plan.id and r.private_budget_max_minor >= o.estimated_cost_minor)) order by o.sort_order) from plan_options o where o.plan_id=v_plan.id),'[]'::jsonb)) into v_result;
  return v_result;
end $$;

revoke all on function public.get_public_plan(text) from public, anon, authenticated;
revoke all on function public.submit_guest_response(text,text,integer,text,jsonb) from public, anon, authenticated;
revoke all on function public.edit_guest_response(text,text,text,integer,text,jsonb) from public, anon, authenticated;
revoke all on function public.get_host_plan_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_public_plan(text) to anon, authenticated;
grant execute on function public.submit_guest_response(text,text,integer,text,jsonb) to anon, authenticated;
grant execute on function public.edit_guest_response(text,text,text,integer,text,jsonb) to anon, authenticated;
grant execute on function public.get_host_plan_summary(uuid) to authenticated;
