-- Production hardening. This migration deliberately preserves the v1 decision
-- algorithm while tightening authorization, lifecycle integrity, privacy, and
-- request validation around it.

-- A selected option must belong to the same plan as the record that selects it.
do $$
begin
  if exists (
    select 1
    from public.plans p
    join public.plan_options o on o.id = p.winning_option_id
    where o.plan_id <> p.id
  ) then
    raise exception 'cross_plan_winner_data_requires_manual_review';
  end if;
  if exists (
    select 1
    from public.finalization_runs f
    join public.plan_options o on o.id = f.selected_option_id
    where o.plan_id <> f.plan_id
  ) then
    raise exception 'cross_plan_finalization_data_requires_manual_review';
  end if;
  if exists (
    select 1 from public.plans
    where (status = 'CONFIRMED' and (winning_option_id is null or finalized_at is null))
      or (status = 'CLOSED_NO_RESPONSES' and (winning_option_id is not null or finalized_at is null))
      or (status in ('DRAFT','OPEN','FINALIZING','CANCELLED')
          and (winning_option_id is not null or finalized_at is not null))
  ) then
    raise exception 'plan_lifecycle_data_requires_manual_review';
  end if;
  if exists (
    select plan_id from public.finalization_runs group by plan_id having count(*) > 1
  ) then
    raise exception 'duplicate_finalization_data_requires_manual_review';
  end if;
end
$$;

alter table public.plans drop constraint if exists plans_winner_fk;
alter table public.plans
  add constraint plans_winner_plan_fk
  foreign key (id, winning_option_id)
  references public.plan_options(plan_id, id)
  not valid;
alter table public.plans validate constraint plans_winner_plan_fk;

alter table public.finalization_runs
  drop constraint if exists finalization_runs_selected_option_id_fkey;
alter table public.finalization_runs
  add constraint finalization_runs_selected_option_plan_fk
  foreign key (plan_id, selected_option_id)
  references public.plan_options(plan_id, id)
  not valid;
alter table public.finalization_runs
  validate constraint finalization_runs_selected_option_plan_fk;
create unique index if not exists finalization_runs_one_per_plan_idx
  on public.finalization_runs(plan_id);

-- Browser clients use command/query RPCs. Direct table mutation would bypass
-- the plan state machine even when RLS correctly verifies ownership.
revoke insert, update, delete on table public.profiles from public, anon, authenticated;
revoke insert, update, delete on table public.plans from public, anon, authenticated;
revoke insert, update, delete on table public.plan_options from public, anon, authenticated;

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

  if old.status in ('CONFIRMED','CLOSED_NO_RESPONSES','CANCELLED')
    and new is distinct from old
  then
    raise exception 'terminal_plan_is_immutable' using errcode = '55000';
  end if;

  if old.status = 'DRAFT' and new.status not in ('DRAFT','OPEN','CANCELLED') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif old.status = 'OPEN' and new.status not in ('OPEN','FINALIZING','CANCELLED') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif old.status = 'FINALIZING' and new.status not in ('FINALIZING','CONFIRMED','CLOSED_NO_RESPONSES') then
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
  elsif new.status in ('DRAFT','OPEN','FINALIZING','CANCELLED')
    and (new.winning_option_id is not null or new.finalized_at is not null)
  then
    raise exception 'unfinished_plan_has_final_result' using errcode = '23514';
  end if;

  return new;
end
$$;

drop trigger if exists enforce_plan_lifecycle_trigger on public.plans;
create trigger enforce_plan_lifecycle_trigger
before update on public.plans
for each row execute function public.enforce_plan_lifecycle();

create or replace function public.enforce_option_lifecycle()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_plan_id uuid := case when tg_op = 'INSERT' then new.plan_id else old.plan_id end;
  v_status public.plan_status;
begin
  select status into v_status from public.plans where id = v_plan_id;
  if v_status is null then
    if tg_op = 'DELETE' then return old; end if;
    raise exception 'plan_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'DRAFT' then
    raise exception 'options_are_immutable_after_publish' using errcode = '55000';
  end if;
  if tg_op = 'UPDATE' and old.plan_id is distinct from new.plan_id then
    raise exception 'option_plan_is_immutable' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;

drop trigger if exists enforce_option_lifecycle_trigger on public.plan_options;
create trigger enforce_option_lifecycle_trigger
before insert or update or delete on public.plan_options
for each row execute function public.enforce_option_lifecycle();

create or replace function public.create_plan_with_options(
  p_title text,
  p_description text,
  p_location text,
  p_currency text,
  p_expected_participants integer,
  p_timezone text,
  p_closes_at timestamptz,
  p_options jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan_id uuid := gen_random_uuid();
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_item jsonb;
  v_order integer := 0;
  v_default_cost integer;
  v_starts_at timestamptz;
  v_cost integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_title is null or char_length(trim(p_title)) not between 1 and 200
    or char_length(coalesce(p_description, '')) > 2000
    or char_length(coalesce(p_location, '')) > 240
    or p_closes_at is null or p_closes_at <= now()
  then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if upper(trim(coalesce(p_currency, ''))) not in ('SAR','USD','EUR','GBP') then
    raise exception 'invalid_currency' using errcode = '22023';
  end if;
  if p_expected_participants is null or p_expected_participants not between 2 and 500 then
    raise exception 'invalid_expected_participants' using errcode = '22023';
  end if;
  if p_timezone is null or char_length(p_timezone) not between 1 and 100
    or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone)
  then
    raise exception 'invalid_timezone' using errcode = '22023';
  end if;
  if p_options is null or jsonb_typeof(p_options) <> 'array' then
    raise exception 'two_or_three_options_required' using errcode = '22023';
  end if;
  if jsonb_array_length(p_options) not between 2 and 3 then
    raise exception 'two_or_three_options_required' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_options) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'invalid_option' using errcode = '22023';
    end if;
    begin
      v_starts_at := (v_item->>'starts_at')::timestamptz;
      v_cost := (v_item->>'estimated_cost_minor')::integer;
    exception when others then
      raise exception 'invalid_option' using errcode = '22023';
    end;
    if v_starts_at is null or v_cost is null
      or v_starts_at <= now() or p_closes_at >= v_starts_at
      or v_cost not between 0 and 100000000
      or char_length(coalesce(v_item->>'location', '')) > 240
    then
      raise exception 'invalid_option' using errcode = '22023';
    end if;
  end loop;

  v_default_cost := (p_options->0->>'estimated_cost_minor')::integer;
  insert into public.profiles(id, display_name)
    values(
      auth.uid(),
      left(coalesce(nullif(auth.jwt()->>'email', ''), 'PlanCloser organizer'), 120)
    )
    on conflict(id) do nothing;

  insert into public.plans(
    id, owner_id, public_token, title, description, default_location, currency,
    default_estimated_cost_minor, expected_participants, timezone, closes_at, status
  ) values (
    v_plan_id, auth.uid(), v_token, trim(p_title), nullif(trim(p_description), ''),
    nullif(trim(p_location), ''), upper(trim(p_currency)), v_default_cost,
    p_expected_participants, p_timezone, p_closes_at, 'DRAFT'
  );

  for v_item in select value from jsonb_array_elements(p_options) loop
    insert into public.plan_options(
      plan_id, sort_order, starts_at, location, estimated_cost_minor
    ) values (
      v_plan_id, v_order, (v_item->>'starts_at')::timestamptz,
      nullif(trim(v_item->>'location'), ''),
      (v_item->>'estimated_cost_minor')::integer
    );
    v_order := v_order + 1;
  end loop;

  update public.plans set status = 'OPEN', updated_at = now() where id = v_plan_id;
  return jsonb_build_object('id', v_plan_id, 'public_token', v_token);
end
$$;

revoke all on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb)
  from public, anon, authenticated;
grant execute on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb)
  to authenticated;

create or replace function public.submit_guest_response(
  p_public_token text,
  p_submission_key text,
  p_edit_token text,
  p_guest_name text,
  p_budget_max_minor integer,
  p_notification_email text,
  p_availability jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.plans%rowtype;
  v_response_id uuid;
  v_edit_token_hash text;
  v_submission_hash text;
  v_option record;
  v_available boolean;
  v_response_count integer;
begin
  if p_public_token is null or char_length(p_public_token) not between 32 and 256
    or p_submission_key is null or char_length(p_submission_key) not between 32 and 256
    or p_edit_token is null or char_length(p_edit_token) not between 32 and 256
    or p_guest_name is null or char_length(trim(p_guest_name)) not between 1 and 120
    or p_budget_max_minor is null or p_budget_max_minor not between 0 and 100000000
    or char_length(coalesce(p_notification_email, '')) > 320
    or p_availability is null or jsonb_typeof(p_availability) <> 'object'
  then
    raise exception 'invalid_response' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_each(p_availability)) > 3 then
    raise exception 'invalid_response' using errcode = '22023';
  end if;

  select * into v_plan
  from public.plans
  where public_token = p_public_token
  for update;
  if not found then
    raise exception 'invalid_invitation' using errcode = 'P0002';
  end if;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now() then
    raise exception 'voting_closed' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from jsonb_each(p_availability) entry
    where jsonb_typeof(entry.value) <> 'boolean'
      or not exists (
        select 1 from public.plan_options o
        where o.plan_id = v_plan.id and o.id::text = entry.key
      )
  ) then
    raise exception 'invalid_availability' using errcode = '22023';
  end if;

  v_submission_hash := encode(extensions.digest(p_submission_key, 'sha256'), 'hex');
  v_edit_token_hash := encode(extensions.digest(p_edit_token, 'sha256'), 'hex');
  select id into v_response_id
  from public.responses
  where plan_id = v_plan.id and submission_key_hash = v_submission_hash;
  if v_response_id is not null then
    if not exists (
      select 1 from public.responses
      where id = v_response_id and edit_token_hash = v_edit_token_hash
    ) then
      raise exception 'duplicate_submission_key' using errcode = '23505';
    end if;
    return jsonb_build_object(
      'response_id', v_response_id,
      'edit_token', p_edit_token,
      'duplicate', true
    );
  end if;

  select count(*) into v_response_count
  from public.responses
  where plan_id = v_plan.id;
  if v_response_count >= (case
    when v_plan.expected_participants between 2 and 500
      then v_plan.expected_participants
    else 100
  end) then
    raise exception 'response_capacity_reached' using errcode = 'P0003';
  end if;

  insert into public.responses(
    plan_id, guest_name, private_budget_max_minor, notification_email,
    edit_token_hash, submission_key_hash
  ) values (
    v_plan.id, trim(p_guest_name), p_budget_max_minor,
    nullif(trim(p_notification_email), ''), v_edit_token_hash, v_submission_hash
  ) returning id into v_response_id;

  for v_option in select id from public.plan_options where plan_id = v_plan.id loop
    v_available := coalesce((p_availability->>v_option.id::text)::boolean, false);
    insert into public.availability(plan_id, response_id, option_id, available)
      values(v_plan.id, v_response_id, v_option.id, v_available);
  end loop;

  return jsonb_build_object(
    'response_id', v_response_id,
    'edit_token', p_edit_token,
    'duplicate', false
  );
end
$$;

create or replace function public.edit_guest_response(
  p_public_token text,
  p_edit_token text,
  p_guest_name text,
  p_budget_max_minor integer,
  p_notification_email text,
  p_availability jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_response public.responses%rowtype;
  v_plan public.plans%rowtype;
  v_option record;
  v_available boolean;
begin
  if p_public_token is null or char_length(p_public_token) not between 32 and 256
    or p_edit_token is null or char_length(p_edit_token) not between 32 and 256
    or p_guest_name is null or char_length(trim(p_guest_name)) not between 1 and 120
    or p_budget_max_minor is null or p_budget_max_minor not between 0 and 100000000
    or char_length(coalesce(p_notification_email, '')) > 320
    or p_availability is null or jsonb_typeof(p_availability) <> 'object'
  then
    raise exception 'invalid_response' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_each(p_availability)) > 3 then
    raise exception 'invalid_response' using errcode = '22023';
  end if;

  select r.* into v_response
  from public.responses r
  join public.plans p on p.id = r.plan_id
  where p.public_token = p_public_token
    and r.edit_token_hash = encode(extensions.digest(p_edit_token, 'sha256'), 'hex')
  for update of r;
  if not found then
    raise exception 'invalid_edit_token' using errcode = 'P0002';
  end if;

  select * into v_plan from public.plans where id = v_response.plan_id for share;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now() then
    raise exception 'voting_closed' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from jsonb_each(p_availability) entry
    where jsonb_typeof(entry.value) <> 'boolean'
      or not exists (
        select 1 from public.plan_options o
        where o.plan_id = v_plan.id and o.id::text = entry.key
      )
  ) then
    raise exception 'invalid_availability' using errcode = '22023';
  end if;

  update public.responses
  set guest_name = trim(p_guest_name),
      private_budget_max_minor = p_budget_max_minor,
      notification_email = nullif(trim(p_notification_email), ''),
      updated_at = now()
  where id = v_response.id;

  delete from public.availability where response_id = v_response.id;
  for v_option in select id from public.plan_options where plan_id = v_plan.id loop
    v_available := coalesce((p_availability->>v_option.id::text)::boolean, false);
    insert into public.availability(plan_id, response_id, option_id, available)
      values(v_plan.id, v_response.id, v_option.id, v_available);
  end loop;
  return jsonb_build_object('response_id', v_response.id, 'updated', true);
end
$$;

revoke all on function public.submit_guest_response(text,text,text,text,integer,text,jsonb)
  from public, anon, authenticated;
revoke all on function public.edit_guest_response(text,text,text,integer,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.submit_guest_response(text,text,text,text,integer,text,jsonb)
  to service_role;
grant execute on function public.edit_guest_response(text,text,text,integer,text,jsonb)
  to service_role;

create or replace function public.get_public_plan(p_public_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
  v_plan_id uuid;
  v_status public.plan_status;
  v_closes_at timestamptz;
begin
  if p_public_token is null or char_length(p_public_token) not between 32 and 256 then
    return null;
  end if;
  select id, status, closes_at into v_plan_id, v_status, v_closes_at
  from public.plans where public_token = p_public_token;
  if v_plan_id is not null and v_status = 'OPEN' and v_closes_at <= now() then
    perform public.finalize_due_plan(v_plan_id);
  end if;
  select jsonb_build_object(
    'id', p.id,
    'title', p.title,
    'description', p.description,
    'location', p.default_location,
    'currency', p.currency,
    'timezone', p.timezone,
    'closes_at', p.closes_at,
    'status', p.status,
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'sort_order', o.sort_order,
        'starts_at', o.starts_at,
        'location', o.location,
        'estimated_cost_minor', o.estimated_cost_minor
      ) order by o.sort_order)
      from public.plan_options o where o.plan_id = p.id
    ), '[]'::jsonb)
  ) into v_result
  from public.plans p where p.public_token = p_public_token;
  return v_result;
end
$$;

revoke all on function public.get_public_plan(text) from public, anon, authenticated;
grant execute on function public.get_public_plan(text) to anon, authenticated;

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
  v_show_budget_aggregates := v_plan.status = 'CONFIRMED' and v_total >= 3;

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

revoke all on function public.get_host_plan_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_host_plan_summary(uuid) to authenticated;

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
  if v_plan.status <> 'CONFIRMED' then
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

revoke all on function public.get_confirmed_plan(text) from public, anon, authenticated;
grant execute on function public.get_confirmed_plan(text) to anon, authenticated;
grant execute on function public.get_confirmed_plan(text) to service_role;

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
  if v_plan.status in ('CONFIRMED','CLOSED_NO_RESPONSES') then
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
    update public.plans
    set status = 'CLOSED_NO_RESPONSES', finalized_at = now(), updated_at = now()
    where id = p_plan_id;
  else
    insert into public.finalization_runs(
      plan_id, algorithm_version, selected_option_id, input_response_count, results_json
    ) values (p_plan_id, v_plan.algorithm_version, v_best_id, v_total, v_result);
    update public.plans
    set status = 'CONFIRMED', winning_option_id = v_best_id,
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
    'status', case when v_total = 0 then 'CLOSED_NO_RESPONSES' else 'CONFIRMED' end,
    'winning_option_id', v_best_id,
    'total_responses', v_total,
    'results', v_safe_result
  );
end
$$;

revoke all on function public.finalize_plan(uuid) from public, anon, authenticated;
grant execute on function public.finalize_plan(uuid) to authenticated;

create or replace function public.list_host_plans()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'title', p.title,
    'status', p.status,
    'closes_at', p.closes_at,
    'public_token', p.public_token,
    'created_at', p.created_at,
    'total_responses', (select count(*) from public.responses r where r.plan_id = p.id)
  ) order by p.created_at desc), '[]'::jsonb)
  from public.plans p
  where p.owner_id = auth.uid();
$$;

revoke all on function public.list_host_plans() from public, anon, authenticated;
grant execute on function public.list_host_plans() to authenticated;

create or replace function public.extend_plan_deadline(p_plan_id uuid, p_closes_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.plans%rowtype;
  v_first_option timestamptz;
begin
  select * into v_plan
  from public.plans
  where id = p_plan_id and owner_id = auth.uid()
  for update;
  if not found then raise exception 'plan_not_found' using errcode = 'P0002'; end if;
  select min(starts_at) into v_first_option
  from public.plan_options where plan_id = p_plan_id;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now()
    or v_first_option is null
    or p_closes_at is null or p_closes_at <= v_plan.closes_at
    or p_closes_at >= v_first_option
  then
    raise exception 'invalid_deadline' using errcode = '22023';
  end if;
  update public.plans set closes_at = p_closes_at, updated_at = now() where id = p_plan_id;
  return jsonb_build_object('id', p_plan_id, 'closes_at', p_closes_at);
end
$$;

create or replace function public.cancel_plan(p_plan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.plans%rowtype;
begin
  select * into v_plan
  from public.plans
  where id = p_plan_id and owner_id = auth.uid()
  for update;
  if not found then raise exception 'plan_not_found' using errcode = 'P0002'; end if;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now() then
    raise exception 'plan_not_open' using errcode = 'P0001';
  end if;
  update public.plans set status = 'CANCELLED', updated_at = now() where id = p_plan_id;
  return jsonb_build_object('id', p_plan_id, 'status', 'CANCELLED');
end
$$;

revoke all on function public.extend_plan_deadline(uuid,timestamptz) from public, anon, authenticated;
revoke all on function public.cancel_plan(uuid) from public, anon, authenticated;
grant execute on function public.extend_plan_deadline(uuid,timestamptz) to authenticated;
grant execute on function public.cancel_plan(uuid) to authenticated;

-- Keep operational tables bounded and retain non-sensitive finalizer failures for
-- diagnosis. Neither table has a client-facing policy or grant.
create table if not exists public.finalizer_failures (
  id bigint generated always as identity primary key,
  plan_id uuid references public.plans(id) on delete cascade,
  sqlstate text not null,
  error_message text not null,
  failed_at timestamptz not null default now()
);
create index if not exists finalizer_failures_failed_at_idx
  on public.finalizer_failures(failed_at);
create index if not exists guest_rate_limit_buckets_updated_at_idx
  on public.guest_rate_limit_buckets(updated_at);
alter table public.finalizer_failures enable row level security;
revoke all on table public.finalizer_failures from public, anon, authenticated;

create or replace function public.run_plancloser_finalizer()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan record;
  v_finalized integer := 0;
  v_failed integer := 0;
begin
  for v_plan in
    select id from public.plans
    where status = 'OPEN' and closes_at <= now()
    order by closes_at
    for update skip locked
  loop
    begin
      perform public.finalize_due_plan(v_plan.id);
      v_finalized := v_finalized + 1;
    exception when others then
      v_failed := v_failed + 1;
      insert into public.finalizer_failures(plan_id, sqlstate, error_message)
        values(v_plan.id, sqlstate, left(sqlerrm, 500));
    end;
  end loop;
  return jsonb_build_object('finalized', v_finalized, 'failed', v_failed, 'ran_at', now());
end
$$;

revoke all on function public.run_plancloser_finalizer() from public, anon, authenticated;

create or replace function public.cleanup_plancloser_operational_data()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.guest_rate_limit_buckets
  where updated_at < now() - interval '2 days';
  delete from public.finalizer_failures
  where failed_at < now() - interval '30 days';
$$;

revoke all on function public.cleanup_plancloser_operational_data()
  from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname = 'plancloser-operational-cleanup';
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
  perform cron.schedule(
    'plancloser-operational-cleanup',
    '17 * * * *',
    'select public.cleanup_plancloser_operational_data();'
  );
end
$$;
