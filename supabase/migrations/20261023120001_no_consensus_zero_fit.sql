-- Additive zero-fit outcome handling. Kept in a separate migration from the enum addition.
create or replace function public.enforce_plan_lifecycle()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.owner_id is distinct from new.owner_id
    or old.public_token is distinct from new.public_token
    or old.algorithm_version is distinct from new.algorithm_version
  then
    raise exception 'immutable_plan_identity' using errcode = '42501';
  end if;

  if old.status in ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS','CANCELLED')
    and new is distinct from old
  then
    raise exception 'terminal_plan_is_immutable' using errcode = '55000';
  end if;

  if old.status = 'DRAFT' and new.status not in ('DRAFT','OPEN','CANCELLED') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif old.status = 'OPEN' and new.status not in ('OPEN','FINALIZING','CANCELLED') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif old.status = 'FINALIZING' and new.status not in ('FINALIZING','CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  end if;

  if new.status = 'CONFIRMED'
    and (new.winning_option_id is null or new.finalized_at is null)
  then
    raise exception 'confirmed_plan_requires_winner' using errcode = '23514';
  elsif new.status = 'CLOSED_NO_RESPONSES'
    and (new.winning_option_id is not null or new.finalized_at is null)
  then
    raise exception 'invalid_empty_plan_finalization' using errcode = '23514';
  elsif new.status = 'NO_CONSENSUS'
    and (new.winning_option_id is not null or new.finalized_at is null)
  then
    raise exception 'no_consensus_plan_has_winner' using errcode = '23514';
  elsif new.status in ('DRAFT','OPEN','FINALIZING','CANCELLED')
    and (new.winning_option_id is not null or new.finalized_at is not null)
  then
    raise exception 'unfinished_plan_has_final_result' using errcode = '23514';
  end if;

  return new;
end
$$;


create or replace function public.get_host_plan_summary(p_plan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.plans%rowtype;
  v_result jsonb;
  v_total integer;
  v_show_budget_aggregates boolean;
begin
  select * into v_plan
  from public.plans
  where id = p_plan_id and owner_id = auth.uid();
  if not found then
    raise exception 'plan_not_found' using errcode = 'P0002';
  end if;
  select count(*) into v_total from public.responses where plan_id = v_plan.id;
  v_show_budget_aggregates := v_plan.status in ('CONFIRMED','NO_CONSENSUS') and v_total >= 3;

  select jsonb_build_object(
    'id', v_plan.id,
    'public_token', v_plan.public_token,
    'title', v_plan.title,
    'status', v_plan.status,
    'closes_at', v_plan.closes_at,
    'total_responses', v_total,
    'respondents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'guest_name', r.guest_name,
        'availability', (
          select coalesce(jsonb_object_agg(a.option_id, a.available), '{}'::jsonb)
          from public.availability a where a.response_id = r.id
        ),
        'created_at', r.created_at
      ) order by r.created_at)
      from public.responses r where r.plan_id = v_plan.id
    ), '[]'::jsonb),
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'starts_at', o.starts_at,
        'location', o.location,
        'estimated_cost_minor', o.estimated_cost_minor,
        'availability_count', (
          select count(*) from public.availability a
          where a.option_id = o.id and a.available
        ),
        'budget_compatible_count', case when v_show_budget_aggregates then (
          select count(*) from public.responses r
          where r.plan_id = v_plan.id
            and r.private_budget_max_minor >= o.estimated_cost_minor
        ) else null end
      ) order by o.sort_order)
      from public.plan_options o where o.plan_id = v_plan.id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end
$$;

create or replace function public.get_confirmed_plan(p_public_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.plans%rowtype;
  v_winner jsonb;
  v_run jsonb;
begin
  if p_public_token is null or char_length(p_public_token) not between 32 and 256 then
    raise exception 'plan_not_found' using errcode = 'P0002';
  end if;
  select * into v_plan from public.plans where public_token = p_public_token;
  if not found then
    raise exception 'plan_not_found' using errcode = 'P0002';
  end if;
  if v_plan.status not in ('CONFIRMED','NO_CONSENSUS') then
    raise exception 'plan_not_confirmed' using errcode = 'P0001';
  end if;

  select jsonb_build_object(
    'id', o.id,
    'starts_at', o.starts_at,
    'location', o.location,
    'estimated_cost_minor', o.estimated_cost_minor
  ) into v_winner
  from public.plan_options o
  where o.plan_id = v_plan.id and o.id = v_plan.winning_option_id;

  select jsonb_build_object(
    'algorithm_version', f.algorithm_version,
    'input_response_count', f.input_response_count,
    'results', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'option_id', item->'option_id',
        'availability_count', item->'availability_count',
        'total_responses', item->'total_responses'
      )
      || case when f.input_response_count >= 3 then
        jsonb_build_object('budget_compatible_count', item->'budget_compatible_count')
      else '{}'::jsonb end
      ), '[]'::jsonb)
      from jsonb_array_elements(f.results_json) item
    ),
    'finalized_at', f.finalized_at
  ) into v_run
  from public.finalization_runs f
  where f.plan_id = v_plan.id
  order by f.finalized_at desc
  limit 1;

  return jsonb_build_object(
    'id', v_plan.id,
    'title', v_plan.title,
    'description', v_plan.description,
    'default_location', v_plan.default_location,
    'currency', v_plan.currency,
    'timezone', v_plan.timezone,
    'status', v_plan.status,
    'finalized_at', v_plan.finalized_at,
    'winner', v_winner,
    'finalization', v_run
  );
end
$$;

create or replace function public.finalize_plan(p_plan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.plans%rowtype;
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
  v_safe_result jsonb;
begin
  select * into v_plan from public.plans where id = p_plan_id for update;
  if not found then raise exception 'plan_not_found' using errcode = 'P0002'; end if;
  if auth.role() <> 'service_role'
    and (auth.uid() is null or v_plan.owner_id <> auth.uid())
  then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if v_plan.status in ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS') then
    return jsonb_build_object('status', v_plan.status, 'winning_option_id', v_plan.winning_option_id);
  end if;
  if v_plan.status = 'CANCELLED' then
    raise exception 'plan_cancelled' using errcode = 'P0001';
  end if;

  update public.plans set status = 'FINALIZING', updated_at = now() where id = p_plan_id;
  select count(*) into v_total from public.responses where plan_id = p_plan_id;
  for v_option in
    select * from public.plan_options where plan_id = p_plan_id order by sort_order
  loop
    select
      count(*) filter(where a.available and r.private_budget_max_minor >= v_option.estimated_cost_minor),
      count(*) filter(where a.available),
      count(*) filter(where r.private_budget_max_minor >= v_option.estimated_cost_minor)
    into v_fit, v_available, v_budget
    from public.responses r
    left join public.availability a
      on a.response_id = r.id and a.option_id = v_option.id
    where r.plan_id = p_plan_id;

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'option_id', v_option.id,
      'fit_count', coalesce(v_fit, 0),
      'availability_count', coalesce(v_available, 0),
      'budget_compatible_count', coalesce(v_budget, 0),
      'total_responses', v_total
    ));
    if coalesce(v_fit, 0) > v_best_fit
      or (v_fit = v_best_fit and v_available > v_best_available)
      or (v_fit = v_best_fit and v_available = v_best_available and v_budget > v_best_budget)
      or (v_fit = v_best_fit and v_available = v_best_available
          and v_budget = v_best_budget and v_option.estimated_cost_minor < v_best_cost)
    then
      v_best_id := v_option.id;
      v_best_fit := coalesce(v_fit, 0);
      v_best_available := coalesce(v_available, 0);
      v_best_budget := coalesce(v_budget, 0);
      v_best_cost := v_option.estimated_cost_minor;
    end if;
  end loop;

  if v_total = 0 then
    update public.plans set status = 'CLOSED_NO_RESPONSES', finalized_at = now(), updated_at = now() where id = p_plan_id;
  else
    insert into public.finalization_runs(
      plan_id, algorithm_version, selected_option_id, input_response_count, results_json
    ) values (p_plan_id, v_plan.algorithm_version, v_best_id, v_total, v_result);
    update public.plans
    set status = case when v_best_fit > 0 then 'CONFIRMED'::public.plan_status else 'NO_CONSENSUS'::public.plan_status end,
        winning_option_id = case when v_best_fit > 0 then v_best_id else null end,
        finalized_at = now(), updated_at = now()
    where id = p_plan_id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'option_id', item->'option_id',
      'availability_count', item->'availability_count',
      'total_responses', item->'total_responses'
    )
    || case when v_total >= 3 then
      jsonb_build_object('budget_compatible_count', item->'budget_compatible_count')
    else '{}'::jsonb end
    ), '[]'::jsonb)
  into v_safe_result
  from jsonb_array_elements(v_result) item;
  return jsonb_build_object(
    'status', case when v_total = 0 then 'CLOSED_NO_RESPONSES' when v_best_fit > 0 then 'CONFIRMED' else 'NO_CONSENSUS' end,
    'winning_option_id', case when v_best_fit > 0 then v_best_id else null end,
    'total_responses', v_total,
    'results', v_safe_result
  );
end
$$;

revoke all on function public.finalize_plan(uuid) from public, anon, authenticated;
grant execute on function public.finalize_plan(uuid) to authenticated;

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
  if v_plan.status='CONFIRMED' or v_plan.status in ('CLOSED_NO_RESPONSES','NO_CONSENSUS') then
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
  elsif v_best_fit > 0 then
    insert into finalization_runs(plan_id,algorithm_version,selected_option_id,input_response_count,results_json)
      values(p_plan_id,v_plan.algorithm_version,v_best_id,v_total,v_result);
    update plans set status='CONFIRMED',winning_option_id=v_best_id,finalized_at=now(),updated_at=now() where id=p_plan_id;
  else
    insert into finalization_runs(plan_id,algorithm_version,selected_option_id,input_response_count,results_json) values(p_plan_id,v_plan.algorithm_version,null,v_total,v_result);
    update plans set status='NO_CONSENSUS',winning_option_id=null,finalized_at=now(),updated_at=now() where id=p_plan_id;
  end if;
  return jsonb_build_object('status',case when v_total=0 then 'CLOSED_NO_RESPONSES' when v_best_fit>0 then 'CONFIRMED' else 'NO_CONSENSUS' end,'winning_option_id',case when v_best_fit>0 then v_best_id else null end,'total_responses',v_total,'results',v_result);
end $$;

revoke all on function public.finalize_due_plan(uuid) from public, anon, authenticated;




