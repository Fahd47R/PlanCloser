-- Release A: five options, anonymous organizers, recoverable guest responses,
-- three-state availability, and budget-safe decision summaries.

alter table public.plan_options drop constraint if exists plan_options_sort_order_check;
alter table public.plan_options add constraint plan_options_sort_order_check
  check (sort_order between 0 and 4);

alter table public.availability add column if not exists choice text;
update public.availability set choice = case when available then 'yes' else 'no' end
  where choice is null;
alter table public.availability alter column choice set default 'no';
alter table public.availability alter column choice set not null;
alter table public.availability drop constraint if exists availability_choice_check;
alter table public.availability add constraint availability_choice_check
  check (choice in ('yes', 'maybe', 'no'));
alter table public.responses add column if not exists guest_note text;
alter table public.responses drop constraint if exists responses_guest_note_length_check;
alter table public.responses add constraint responses_guest_note_length_check
  check (guest_note is null or char_length(guest_note) <= 500);
alter table public.guest_rate_limit_buckets drop constraint if exists guest_rate_limit_buckets_action_check;
alter table public.guest_rate_limit_buckets add constraint guest_rate_limit_buckets_action_check
  check (action in ('submit','edit','load'));

create or replace function public.check_guest_rate_limit(
  p_key_hash text,
  p_action text,
  p_limit integer default 10,
  p_window_seconds integer default 60
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_bucket public.guest_rate_limit_buckets%rowtype;
  v_now timestamptz := now();
  v_reset timestamptz;
  v_allowed boolean;
begin
  if p_key_hash is null or char_length(p_key_hash) <> 64
    or p_action is null or p_action not in ('submit','edit','load')
    or p_limit is null or p_limit < 1
    or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'invalid_rate_limit_request' using errcode='22023';
  end if;

  insert into public.guest_rate_limit_buckets(key_hash,action,window_started_at,request_count,updated_at)
    values(p_key_hash,p_action,v_now,1,v_now)
  on conflict (key_hash,action) do update set
    request_count = case
      when public.guest_rate_limit_buckets.window_started_at + make_interval(secs => p_window_seconds) <= v_now then 1
      else public.guest_rate_limit_buckets.request_count + 1
    end,
    window_started_at = case
      when public.guest_rate_limit_buckets.window_started_at + make_interval(secs => p_window_seconds) <= v_now then v_now
      else public.guest_rate_limit_buckets.window_started_at
    end,
    updated_at = v_now
  returning * into v_bucket;

  v_reset := v_bucket.window_started_at + make_interval(secs => p_window_seconds);
  v_allowed := v_bucket.request_count <= p_limit;
  return jsonb_build_object(
    'allowed', v_allowed,
    'request_count', v_bucket.request_count,
    'limit', p_limit,
    'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_reset - v_now)))::integer)
  );
end $$;
revoke all on function public.check_guest_rate_limit(text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.check_guest_rate_limit(text,text,integer,integer) to service_role;

create table if not exists public.plan_creation_requests (
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_key text not null check (char_length(request_key) between 32 and 256),
  plan_id uuid not null unique references public.plans(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(owner_id, request_key)
);
alter table public.plan_creation_requests enable row level security;
revoke all on public.plan_creation_requests from public, anon, authenticated;

create or replace function public.create_plan_with_options(
  p_title text, p_description text, p_location text, p_currency text,
  p_expected_participants integer, p_timezone text, p_closes_at timestamptz,
  p_options jsonb
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_plan_id uuid := gen_random_uuid();
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_item jsonb;
  v_order integer := 0;
  v_starts_at timestamptz;
  v_cost integer;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode='42501'; end if;
  if p_title is null or char_length(trim(p_title)) not between 1 and 200
    or char_length(coalesce(p_description,'')) > 2000
    or char_length(coalesce(p_location,'')) > 240
    or p_closes_at is null or p_closes_at <= now()
  then raise exception 'invalid_plan' using errcode='22023'; end if;
  if upper(trim(coalesce(p_currency,''))) not in ('SAR','USD','EUR','GBP') then
    raise exception 'invalid_currency' using errcode='22023'; end if;
  if p_expected_participants is null or p_expected_participants not between 2 and 500 then
    raise exception 'invalid_expected_participants' using errcode='22023'; end if;
  if p_timezone is null or char_length(p_timezone) not between 1 and 100
    or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone)
  then raise exception 'invalid_timezone' using errcode='22023'; end if;
  if p_options is null or jsonb_typeof(p_options) <> 'array'
    or jsonb_array_length(p_options) not between 2 and 5
  then raise exception 'two_to_five_options_required' using errcode='22023'; end if;

  for v_item in select value from jsonb_array_elements(p_options) loop
    if jsonb_typeof(v_item) <> 'object' then raise exception 'invalid_option' using errcode='22023'; end if;
    begin
      v_starts_at := (v_item->>'starts_at')::timestamptz;
      v_cost := (v_item->>'estimated_cost_minor')::integer;
    exception when others then raise exception 'invalid_option' using errcode='22023'; end;
    if v_starts_at is null or v_cost is null or v_starts_at <= now()
      or p_closes_at >= v_starts_at or v_cost not between 0 and 100000000
      or char_length(coalesce(v_item->>'location','')) > 240
    then raise exception 'invalid_option' using errcode='22023'; end if;
  end loop;

  insert into public.profiles(id, display_name)
  values(auth.uid(), left(coalesce(nullif(auth.jwt()->>'email',''),'PlanCloser organizer'),120))
  on conflict(id) do nothing;
  insert into public.plans(
    id,owner_id,public_token,title,description,default_location,currency,
    default_estimated_cost_minor,expected_participants,timezone,closes_at,status
  ) values (
    v_plan_id,auth.uid(),v_token,trim(p_title),nullif(trim(p_description),''),
    nullif(trim(p_location),''),upper(trim(p_currency)),
    (p_options->0->>'estimated_cost_minor')::integer,p_expected_participants,
    p_timezone,p_closes_at,'DRAFT'
  );
  for v_item in select value from jsonb_array_elements(p_options) loop
    insert into public.plan_options(plan_id,sort_order,starts_at,location,estimated_cost_minor)
    values(v_plan_id,v_order,(v_item->>'starts_at')::timestamptz,
      nullif(trim(v_item->>'location'),''),(v_item->>'estimated_cost_minor')::integer);
    v_order := v_order + 1;
  end loop;
  update public.plans set status='OPEN',updated_at=now() where id=v_plan_id;
  return jsonb_build_object('id',v_plan_id,'public_token',v_token);
end $$;
revoke all on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) to authenticated;

create or replace function public.create_plan_with_options_idempotent(
  p_request_key text, p_title text, p_description text, p_location text,
  p_currency text, p_expected_participants integer, p_timezone text,
  p_closes_at timestamptz, p_options jsonb
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan_id uuid; v_result jsonb;
begin
  if auth.uid() is null or p_request_key is null or char_length(p_request_key) not between 32 and 256 then
    raise exception 'invalid_request_key' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':' || p_request_key, 0));
  select r.plan_id into v_plan_id from public.plan_creation_requests r
  where r.owner_id=auth.uid() and r.request_key=p_request_key;
  if v_plan_id is not null then
    select jsonb_build_object('id',p.id,'public_token',p.public_token) into v_result
    from public.plans p where p.id=v_plan_id;
    return v_result;
  end if;
  v_result := public.create_plan_with_options(p_title,p_description,p_location,p_currency,
    p_expected_participants,p_timezone,p_closes_at,p_options);
  insert into public.plan_creation_requests(owner_id,request_key,plan_id)
  values(auth.uid(),p_request_key,(v_result->>'id')::uuid);
  return v_result;
end $$;
revoke all on function public.create_plan_with_options_idempotent(text,text,text,text,text,integer,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.create_plan_with_options_idempotent(text,text,text,text,text,integer,text,timestamptz,jsonb) to authenticated;

create or replace function public.submit_guest_response_v2(
  p_public_token text, p_submission_key text, p_edit_token text,
  p_guest_name text, p_budget_max_minor integer, p_notification_email text,
  p_availability jsonb, p_guest_note text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_plan public.plans%rowtype; v_response_id uuid; v_edit_hash text;
  v_submission_hash text; v_option record; v_choice text; v_count integer;
  v_name text;
begin
  v_name := regexp_replace(trim(p_guest_name), '\s+', ' ', 'g');
  if p_public_token is null or char_length(p_public_token) not between 32 and 256
    or p_submission_key is null or char_length(p_submission_key) not between 32 and 256
    or p_edit_token is null or char_length(p_edit_token) not between 32 and 256
    or v_name is null or char_length(v_name) not between 1 and 120
    or p_budget_max_minor is null or p_budget_max_minor not between 0 and 100000000
    or char_length(coalesce(p_notification_email,'')) > 320
    or char_length(coalesce(p_guest_note,'')) > 500
    or p_availability is null or jsonb_typeof(p_availability) <> 'object'
    or (select count(*) from jsonb_each(p_availability)) > 5
  then raise exception 'invalid_response' using errcode='22023'; end if;
  select * into v_plan from public.plans where public_token=p_public_token for update;
  if not found then raise exception 'invalid_invitation' using errcode='P0002'; end if;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now() then raise exception 'voting_closed' using errcode='P0001'; end if;
  if exists(select 1 from jsonb_each(p_availability) e
    where jsonb_typeof(e.value) <> 'string' or e.value#>>'{}' not in ('yes','maybe','no')
      or not exists(select 1 from public.plan_options o where o.plan_id=v_plan.id and o.id::text=e.key))
  then raise exception 'invalid_availability' using errcode='22023'; end if;
  v_submission_hash := encode(extensions.digest(p_submission_key,'sha256'),'hex');
  v_edit_hash := encode(extensions.digest(p_edit_token,'sha256'),'hex');
  select id into v_response_id from public.responses where plan_id=v_plan.id and submission_key_hash=v_submission_hash;
  if v_response_id is not null then
    if not exists(select 1 from public.responses where id=v_response_id and edit_token_hash=v_edit_hash) then
      raise exception 'duplicate_submission_key' using errcode='23505'; end if;
    return jsonb_build_object('response_id',v_response_id,'duplicate',true);
  end if;
  select count(*) into v_count from public.responses where plan_id=v_plan.id;
  if v_count >= v_plan.expected_participants then raise exception 'response_capacity_reached' using errcode='P0003'; end if;
  insert into public.responses(plan_id,guest_name,private_budget_max_minor,notification_email,
    edit_token_hash,submission_key_hash,guest_note)
  values(v_plan.id,v_name,p_budget_max_minor,nullif(trim(p_notification_email),''),v_edit_hash,v_submission_hash,nullif(trim(p_guest_note),''))
  returning id into v_response_id;
  for v_option in select id from public.plan_options where plan_id=v_plan.id loop
    v_choice := coalesce(p_availability->>v_option.id::text,'no');
    insert into public.availability(plan_id,response_id,option_id,available,choice)
    values(v_plan.id,v_response_id,v_option.id,v_choice='yes',v_choice);
  end loop;
  return jsonb_build_object('response_id',v_response_id,'duplicate',false);
end $$;

create or replace function public.edit_guest_response_v2(
  p_public_token text,p_edit_token text,p_guest_name text,p_budget_max_minor integer,
  p_notification_email text,p_availability jsonb,p_guest_note text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_plan public.plans%rowtype; v_response public.responses%rowtype;
  v_option record; v_choice text; v_name text;
begin
  v_name := regexp_replace(trim(p_guest_name), '\s+', ' ', 'g');
  if p_public_token is null or char_length(p_public_token) not between 32 and 256
    or p_edit_token is null or char_length(p_edit_token) not between 32 and 256
    or v_name is null or char_length(v_name) not between 1 and 120
    or p_budget_max_minor is null or p_budget_max_minor not between 0 and 100000000
    or char_length(coalesce(p_notification_email,'')) > 320
    or char_length(coalesce(p_guest_note,'')) > 500
    or p_availability is null or jsonb_typeof(p_availability) <> 'object'
    or (select count(*) from jsonb_each(p_availability)) > 5
  then raise exception 'invalid_response' using errcode='22023'; end if;
  select r.* into v_response from public.responses r join public.plans p on p.id=r.plan_id
  where p.public_token=p_public_token and r.edit_token_hash=encode(extensions.digest(p_edit_token,'sha256'),'hex')
  for update of r;
  if not found then raise exception 'invalid_edit_token' using errcode='P0002'; end if;
  select * into v_plan from public.plans where id=v_response.plan_id for share;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now() then raise exception 'voting_closed' using errcode='P0001'; end if;
  if exists(select 1 from jsonb_each(p_availability) e
    where jsonb_typeof(e.value) <> 'string' or e.value#>>'{}' not in ('yes','maybe','no')
      or not exists(select 1 from public.plan_options o where o.plan_id=v_plan.id and o.id::text=e.key))
  then raise exception 'invalid_availability' using errcode='22023'; end if;
  update public.responses set guest_name=v_name,private_budget_max_minor=p_budget_max_minor,
    notification_email=nullif(trim(p_notification_email),''),guest_note=nullif(trim(p_guest_note),''),updated_at=now()
  where id=v_response.id;
  delete from public.availability where response_id=v_response.id;
  for v_option in select id from public.plan_options where plan_id=v_plan.id loop
    v_choice := coalesce(p_availability->>v_option.id::text,'no');
    insert into public.availability(plan_id,response_id,option_id,available,choice)
    values(v_plan.id,v_response.id,v_option.id,v_choice='yes',v_choice);
  end loop;
  return jsonb_build_object('response_id',v_response.id,'updated',true);
end $$;

create or replace function public.get_guest_response(p_public_token text,p_edit_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_response public.responses%rowtype; v_plan_id uuid;
begin
  if p_public_token is null or char_length(p_public_token) not between 32 and 256
    or p_edit_token is null or char_length(p_edit_token) not between 32 and 256 then
    raise exception 'invalid_response' using errcode='22023'; end if;
  select r.* into v_response from public.responses r join public.plans p on p.id=r.plan_id
  where p.public_token=p_public_token and r.edit_token_hash=encode(extensions.digest(p_edit_token,'sha256'),'hex');
  if not found then raise exception 'invalid_edit_token' using errcode='P0002'; end if;
  v_plan_id := v_response.plan_id;
  return jsonb_build_object('response',jsonb_build_object(
    'guest_name',v_response.guest_name,'note',v_response.guest_note,
    'availability',(select coalesce(jsonb_object_agg(a.option_id,a.choice),'{}'::jsonb)
      from public.availability a where a.response_id=v_response.id and a.plan_id=v_plan_id)));
end $$;

revoke all on function public.submit_guest_response_v2(text,text,text,text,integer,text,jsonb,text) from public,anon,authenticated;
revoke all on function public.edit_guest_response_v2(text,text,text,integer,text,jsonb,text) from public,anon,authenticated;
revoke all on function public.get_guest_response(text,text) from public,anon,authenticated;
grant execute on function public.submit_guest_response_v2(text,text,text,text,integer,text,jsonb,text) to service_role;
grant execute on function public.edit_guest_response_v2(text,text,text,integer,text,jsonb,text) to service_role;
grant execute on function public.get_guest_response(text,text) to service_role;

-- Weighted choice rule: Yes=5, Maybe=3, No=0 integer units. One unit scale
-- represents 0.2 points, preserving Yes=1.0 and Maybe=0.6 without float drift.
create or replace function public.finalize_plan_release_a(p_plan_id uuid,p_due_only boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_plan public.plans%rowtype; v_option record; v_total integer; v_yes integer;
  v_maybe integer; v_eligible_yes integer;
  v_budget integer; v_score_units integer; v_best_score_units integer := -1;
  v_best_yes integer := -1; v_best_budget integer := -1;
  v_best_cost integer := 2147483647; v_best_order integer := 32767; v_best_id uuid;
  v_results jsonb := '[]'::jsonb;
begin
  select * into v_plan from public.plans where id=p_plan_id for update;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  if p_due_only and (v_plan.status <> 'OPEN' or v_plan.closes_at > now()) then
    return jsonb_build_object('status',v_plan.status); end if;
  if not p_due_only and (auth.uid() is null or v_plan.owner_id <> auth.uid()) then
    raise exception 'not_authorized' using errcode='42501'; end if;
  if v_plan.status in ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS') then
    return jsonb_build_object('status',v_plan.status,'winning_option_id',v_plan.winning_option_id); end if;
  if v_plan.status='CANCELLED' then
    if p_due_only then return jsonb_build_object('status','CANCELLED'); end if;
    raise exception 'plan_cancelled' using errcode='P0001'; end if;
  if not p_due_only and v_plan.status <> 'OPEN' then
    raise exception 'plan_not_open' using errcode='P0001'; end if;
  update public.plans set status='FINALIZING',updated_at=now() where id=p_plan_id;
  select count(*) into v_total from public.responses where plan_id=p_plan_id;
  for v_option in select * from public.plan_options where plan_id=p_plan_id order by sort_order loop
    select count(*) filter(where a.choice='yes'),
      count(*) filter(where a.choice='maybe'),
      count(*) filter(where a.choice='yes' and r.private_budget_max_minor >= v_option.estimated_cost_minor),
      count(*) filter(where r.private_budget_max_minor >= v_option.estimated_cost_minor),
      coalesce(sum(case when a.choice='yes' and r.private_budget_max_minor >= v_option.estimated_cost_minor then 5
        when a.choice='maybe' and r.private_budget_max_minor >= v_option.estimated_cost_minor then 3 else 0 end),0)
    into v_yes,v_maybe,v_eligible_yes,v_budget,v_score_units
    from public.responses r left join public.availability a
      on a.response_id=r.id and a.option_id=v_option.id where r.plan_id=p_plan_id;
    v_yes := coalesce(v_yes,0); v_maybe := coalesce(v_maybe,0);
    v_eligible_yes := coalesce(v_eligible_yes,0);
    v_budget := coalesce(v_budget,0); v_score_units := coalesce(v_score_units,0);
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'option_id',v_option.id,'fit_score',v_score_units::numeric / 5,'fit_score_units',v_score_units,'yes_count',v_yes,'maybe_count',v_maybe,
      'availability_count',v_yes,'budget_compatible_count',v_budget,'total_responses',v_total));
    if v_score_units > v_best_score_units or (v_score_units=v_best_score_units and v_eligible_yes>v_best_yes)
      or (v_score_units=v_best_score_units and v_eligible_yes=v_best_yes and v_budget>v_best_budget)
      or (v_score_units=v_best_score_units and v_eligible_yes=v_best_yes and v_budget=v_best_budget
        and v_option.estimated_cost_minor<v_best_cost)
      or (v_score_units=v_best_score_units and v_eligible_yes=v_best_yes and v_budget=v_best_budget
        and v_option.estimated_cost_minor=v_best_cost and v_option.sort_order<v_best_order)
    then
      v_best_id:=v_option.id; v_best_score_units:=v_score_units; v_best_yes:=v_eligible_yes;
      v_best_budget:=v_budget; v_best_cost:=v_option.estimated_cost_minor; v_best_order:=v_option.sort_order;
    end if;
  end loop;
  if v_total=0 then
    update public.plans set status='CLOSED_NO_RESPONSES',finalized_at=now(),updated_at=now() where id=p_plan_id;
  else
    insert into public.finalization_runs(plan_id,algorithm_version,selected_option_id,input_response_count,results_json)
    values(p_plan_id,'release-a-v3',case when v_best_score_units>0 then v_best_id else null end,v_total,v_results);
    update public.plans set status=case when v_best_score_units>0 then 'CONFIRMED'::public.plan_status else 'NO_CONSENSUS'::public.plan_status end,
      winning_option_id=case when v_best_score_units>0 then v_best_id else null end,finalized_at=now(),updated_at=now()
    where id=p_plan_id;
  end if;
  return jsonb_build_object('status',case when v_total=0 then 'CLOSED_NO_RESPONSES' when v_best_score_units>0 then 'CONFIRMED' else 'NO_CONSENSUS' end,
    'winning_option_id',case when v_best_score_units>0 then v_best_id else null end,'total_responses',v_total);
end $$;
revoke all on function public.finalize_plan_release_a(uuid,boolean) from public,anon,authenticated;

create or replace function public.finalize_plan(p_plan_id uuid)
returns jsonb language sql security definer set search_path = public as $$
  select public.finalize_plan_release_a(p_plan_id,false)
$$;
create or replace function public.finalize_due_plan(p_plan_id uuid)
returns jsonb language sql security definer set search_path = public as $$
  select public.finalize_plan_release_a(p_plan_id,true)
$$;
revoke all on function public.finalize_plan(uuid) from public,anon,authenticated;
revoke all on function public.finalize_due_plan(uuid) from public,anon,authenticated;
grant execute on function public.finalize_plan(uuid) to authenticated;

create or replace function public.get_host_plan_summary(p_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan public.plans%rowtype; v_result jsonb; v_total integer;
begin
  select * into v_plan from public.plans where id=p_plan_id and owner_id=auth.uid();
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  select count(*) into v_total from public.responses where plan_id=v_plan.id;
  select jsonb_build_object(
    'id',v_plan.id,'public_token',v_plan.public_token,'title',v_plan.title,'status',v_plan.status,
    'closes_at',v_plan.closes_at,'expected_participants',v_plan.expected_participants,'total_responses',v_total,
    'respondents',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'guest_name',r.guest_name,
      'note',r.guest_note,'availability',(select coalesce(jsonb_object_agg(a.option_id,a.choice),'{}'::jsonb)
        from public.availability a where a.response_id=r.id),'created_at',r.created_at) order by r.created_at)
      from public.responses r where r.plan_id=v_plan.id),'[]'::jsonb),
    'options',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'starts_at',o.starts_at,'location',o.location,
      'estimated_cost_minor',o.estimated_cost_minor,
      'availability_count',(select count(*) from public.availability a where a.option_id=o.id and a.choice='yes'),
      'maybe_count',(select count(*) from public.availability a where a.option_id=o.id and a.choice='maybe')) order by o.sort_order)
      from public.plan_options o where o.plan_id=v_plan.id),'[]'::jsonb)) into v_result;
  return v_result;
end $$;
revoke all on function public.get_host_plan_summary(uuid) from public,anon,authenticated;
grant execute on function public.get_host_plan_summary(uuid) to authenticated;

create or replace function public.get_confirmed_plan(p_public_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan public.plans%rowtype; v_winner jsonb; v_run jsonb;
begin
  if p_public_token is null or char_length(p_public_token) not between 32 and 256 then raise exception 'plan_not_found' using errcode='P0002'; end if;
  select * into v_plan from public.plans where public_token=p_public_token;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  if v_plan.status not in ('CONFIRMED','NO_CONSENSUS') then raise exception 'plan_not_confirmed' using errcode='P0001'; end if;
  select jsonb_build_object('id',o.id,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor)
  into v_winner from public.plan_options o where o.plan_id=v_plan.id and o.id=v_plan.winning_option_id;
  select jsonb_build_object('algorithm_version',f.algorithm_version,'input_response_count',f.input_response_count,
    'results',(select coalesce(jsonb_agg(jsonb_build_object('option_id',item->'option_id',
      'availability_count',item->'availability_count','yes_count',item->'yes_count','maybe_count',item->'maybe_count',
      'total_responses',item->'total_responses')),'[]'::jsonb) from jsonb_array_elements(f.results_json) item),
    'finalized_at',f.finalized_at) into v_run
  from public.finalization_runs f where f.plan_id=v_plan.id order by f.finalized_at desc limit 1;
  return jsonb_build_object('id',v_plan.id,'title',v_plan.title,'description',v_plan.description,
    'default_location',v_plan.default_location,'currency',v_plan.currency,'timezone',v_plan.timezone,
    'status',v_plan.status,'finalized_at',v_plan.finalized_at,'winner',v_winner,'finalization',v_run);
end $$;
revoke all on function public.get_confirmed_plan(text) from public,anon,authenticated;
grant execute on function public.get_confirmed_plan(text) to anon,authenticated,service_role;
