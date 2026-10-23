create or replace function public.get_public_plan(p_public_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  select jsonb_build_object('id',p.id,'title',p.title,'description',p.description,'location',p.default_location,'currency',p.currency,'timezone',p.timezone,'closes_at',p.closes_at,'status',p.status,'options',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'sort_order',o.sort_order,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor) order by o.sort_order) from plan_options o where o.plan_id=p.id),'[]'::jsonb)) into result
  from plans p where p.public_token=p_public_token;
  return result;
end $$;

create or replace function public.get_confirmed_plan(p_public_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; v_winner jsonb; v_run jsonb;
begin
  select * into v_plan from plans where public_token=p_public_token;
  if not found or v_plan.status <> 'CONFIRMED' then return null; end if;
  select jsonb_build_object('id',o.id,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor) into v_winner from plan_options o where o.id=v_plan.winning_option_id;
  select jsonb_build_object('algorithm_version',f.algorithm_version,'input_response_count',f.input_response_count,'results',f.results_json,'finalized_at',f.finalized_at) into v_run from finalization_runs f where f.plan_id=v_plan.id order by f.finalized_at desc limit 1;
  return jsonb_build_object('id',v_plan.id,'title',v_plan.title,'description',v_plan.description,'default_location',v_plan.default_location,'currency',v_plan.currency,'timezone',v_plan.timezone,'status',v_plan.status,'finalized_at',v_plan.finalized_at,'winner',v_winner,'finalization',v_run);
end $$;
