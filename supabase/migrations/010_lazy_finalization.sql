create or replace function public.finalize_due_plan(p_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_plan plans%rowtype;
  v_option record;
  v_fit integer;
  v_available integer;
  v_budget integer;
  v_total integer;
  v_best_id uuid;
  v_best_fit integer := -1;
  v_best_available integer := -1;
  v_best_budget integer := -1;
  v_best_cost integer := 2147483647;
  v_result jsonb := '[]'::jsonb;
begin
  select * into v_plan from plans where id=p_plan_id for update;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  if v_plan.status='CONFIRMED' or v_plan.status='CLOSED_NO_RESPONSES' then
    return jsonb_build_object('status',v_plan.status,'winning_option_id',v_plan.winning_option_id);
  end if;
  if v_plan.status='CANCELLED' then
    return jsonb_build_object('status','CANCELLED');
  end if;
  if v_plan.status <> 'OPEN' or v_plan.closes_at > now() then
    return jsonb_build_object('status',v_plan.status);
  end if;

  update plans set status='FINALIZING',updated_at=now() where id=p_plan_id;
  select count(*) into v_total from responses where plan_id=p_plan_id;
  for v_option in select * from plan_options where plan_id=p_plan_id order by sort_order loop
    select
      count(*) filter(where a.available and r.private_budget_max_minor >= v_option.estimated_cost_minor),
      count(*) filter(where a.available),
      count(*) filter(where r.private_budget_max_minor >= v_option.estimated_cost_minor)
    into v_fit,v_available,v_budget
    from responses r
    left join availability a on a.response_id=r.id and a.option_id=v_option.id
    where r.plan_id=p_plan_id;

    v_result:=v_result||jsonb_build_array(jsonb_build_object(
      'option_id',v_option.id,
      'fit_count',coalesce(v_fit,0),
      'availability_count',coalesce(v_available,0),
      'budget_compatible_count',coalesce(v_budget,0),
      'total_responses',v_total
    ));

    if coalesce(v_fit,0)>v_best_fit
      or (v_fit=v_best_fit and v_available>v_best_available)
      or (v_fit=v_best_fit and v_available=v_best_available and v_budget>v_best_budget)
      or (v_fit=v_best_fit and v_available=v_best_available and v_budget=v_best_budget and v_option.estimated_cost_minor<v_best_cost)
    then
      v_best_id:=v_option.id;
      v_best_fit:=coalesce(v_fit,0);
      v_best_available:=coalesce(v_available,0);
      v_best_budget:=coalesce(v_budget,0);
      v_best_cost:=v_option.estimated_cost_minor;
    end if;
  end loop;

  if v_total=0 then
    update plans set status='CLOSED_NO_RESPONSES',finalized_at=now(),updated_at=now() where id=p_plan_id;
  else
    insert into finalization_runs(plan_id,algorithm_version,selected_option_id,input_response_count,results_json)
      values(p_plan_id,v_plan.algorithm_version,v_best_id,v_total,v_result);
    update plans set status='CONFIRMED',winning_option_id=v_best_id,finalized_at=now(),updated_at=now() where id=p_plan_id;
  end if;
  return jsonb_build_object('status',case when v_total=0 then 'CLOSED_NO_RESPONSES' else 'CONFIRMED' end,'winning_option_id',v_best_id,'total_responses',v_total,'results',v_result);
end $$;

revoke all on function public.finalize_due_plan(uuid) from public, anon, authenticated;

create or replace function public.get_public_plan(p_public_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  result jsonb;
  v_plan_id uuid;
  v_status public.plan_status;
  v_closes_at timestamptz;
begin
  select id,status,closes_at into v_plan_id,v_status,v_closes_at from plans where public_token=p_public_token;
  if v_plan_id is not null and v_status='OPEN' and v_closes_at <= now() then
    perform public.finalize_due_plan(v_plan_id);
  end if;
  select jsonb_build_object(
    'id',p.id,
    'title',p.title,
    'description',p.description,
    'location',p.default_location,
    'currency',p.currency,
    'timezone',p.timezone,
    'closes_at',p.closes_at,
    'status',p.status,
    'options',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'sort_order',o.sort_order,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor) order by o.sort_order) from plan_options o where o.plan_id=p.id),'[]'::jsonb)
  ) into result from plans p where p.public_token=p_public_token;
  return result;
end $$;
