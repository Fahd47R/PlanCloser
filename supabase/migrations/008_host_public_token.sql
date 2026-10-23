create or replace function public.get_host_plan_summary(p_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; v_result jsonb;
begin
  select * into v_plan from plans where id=p_plan_id and owner_id=auth.uid();
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  select jsonb_build_object('id',v_plan.id,'public_token',v_plan.public_token,'title',v_plan.title,'status',v_plan.status,'closes_at',v_plan.closes_at,'total_responses',(select count(*) from responses r where r.plan_id=v_plan.id),'respondents',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'guest_name',r.guest_name,'availability',(select coalesce(jsonb_object_agg(a.option_id,a.available),'{}'::jsonb) from availability a where a.response_id=r.id),'created_at',r.created_at) order by r.created_at) from responses r where r.plan_id=v_plan.id),'[]'::jsonb),'options',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor,'availability_count',(select count(*) from availability a where a.option_id=o.id and a.available),'budget_compatible_count',(select count(*) from responses r where r.plan_id=v_plan.id and r.private_budget_max_minor >= o.estimated_cost_minor)) order by o.sort_order) from plan_options o where o.plan_id=v_plan.id),'[]'::jsonb)) into v_result;
  return v_result;
end $$;
