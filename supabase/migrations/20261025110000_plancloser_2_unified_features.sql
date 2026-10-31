-- Unified PlanCloser 2.0 support. Additive after the Release A migration.
-- Existing plan and vote records are preserved; this migration does not run in production here.

alter table public.plan_options
  add column if not exists place_name text,
  add column if not exists place_category text,
  add column if not exists place_provider text,
  add column if not exists place_provider_id text,
  add column if not exists place_latitude double precision,
  add column if not exists place_longitude double precision,
  add column if not exists place_price_level text;

alter table public.plan_options drop constraint if exists plan_options_place_metadata_check;
alter table public.plan_options add constraint plan_options_place_metadata_check check (
  (place_name is null or char_length(place_name) between 1 and 200)
  and (place_category is null or char_length(place_category) <= 100)
  and (place_provider is null or place_provider in ('google','openstreetmap'))
  and (place_provider_id is null or char_length(place_provider_id) between 1 and 256)
  and (place_latitude is null or place_latitude between -90 and 90)
  and (place_longitude is null or place_longitude between -180 and 180)
  and (place_price_level is null or place_price_level in ('FREE','INEXPENSIVE','MODERATE','EXPENSIVE','VERY_EXPENSIVE','UNSPECIFIED'))
  and (place_provider is distinct from 'google' or
    (place_name is null and place_latitude is null and place_longitude is null and place_price_level is null))
);

create table if not exists public.plan_decision_events (
  id bigint generated always as identity primary key,
  plan_id uuid not null references public.plans(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('finalize','reopen','override')),
  from_status text,
  to_status text,
  selected_option_id uuid references public.plan_options(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists plan_decision_events_plan_created_idx
  on public.plan_decision_events(plan_id, created_at desc);
alter table public.plan_decision_events enable row level security;
revoke all on table public.plan_decision_events from public, anon, authenticated;

create table if not exists public.featured_locations (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('google','openstreetmap')),
  provider_place_id text not null check (char_length(provider_place_id) between 1 and 256),
  sponsor_label text not null check (char_length(trim(sponsor_label)) between 1 and 100),
  is_active boolean not null default false,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint featured_locations_window_check check (ends_at > starts_at),
  unique(provider, provider_place_id, starts_at)
);
create index if not exists featured_locations_active_window_idx
  on public.featured_locations(provider, is_active, starts_at, ends_at);
alter table public.featured_locations enable row level security;
revoke all on table public.featured_locations from public, anon, authenticated;
grant select on table public.featured_locations to service_role;

-- The previous rate-limit check allowed submit/edit/load. Add a supported
-- action for place discovery without editing any migration already applied.
alter table public.guest_rate_limit_buckets drop constraint if exists guest_rate_limit_buckets_action_check;
alter table public.guest_rate_limit_buckets add constraint guest_rate_limit_buckets_action_check
  check (action in ('submit','edit','load','place_search'));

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
    or p_action is null or p_action not in ('submit','edit','load','place_search')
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
  return jsonb_build_object('allowed',v_allowed,'request_count',v_bucket.request_count,'limit',p_limit,
    'retry_after_seconds',greatest(1,ceil(extract(epoch from (v_reset-v_now)))::integer));
end $$;
revoke all on function public.check_guest_rate_limit(text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.check_guest_rate_limit(text,text,integer,integer) to service_role;

-- Preserve the current create RPC signature so existing callers and request-key
-- idempotency continue to use the same server-owned organizer identity.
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
  v_place_provider text;
  v_place_id text;
  v_latitude double precision;
  v_longitude double precision;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode='42501'; end if;
  if p_title is null or char_length(trim(p_title)) not between 1 and 200
    or char_length(coalesce(p_description,'')) > 2000
    or char_length(coalesce(p_location,'')) > 240
    or p_closes_at is null or p_closes_at <= now()
  then raise exception 'invalid_plan' using errcode='22023'; end if;
  if upper(trim(coalesce(p_currency,''))) not in ('SAR','AED','USD','EUR','GBP') then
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
      v_latitude := nullif(v_item->>'place_latitude','')::double precision;
      v_longitude := nullif(v_item->>'place_longitude','')::double precision;
    exception when others then raise exception 'invalid_option' using errcode='22023'; end;
    v_place_provider := nullif(v_item->>'place_provider','');
    v_place_id := nullif(v_item->>'place_provider_id','');
    if v_starts_at is null or v_cost is null or v_starts_at <= now()
      or p_closes_at >= v_starts_at or v_cost not between 0 and 100000000
      or char_length(coalesce(v_item->>'location','')) > 240
      or char_length(coalesce(v_item->>'place_name','')) > 200
      or char_length(coalesce(v_item->>'place_category','')) > 100
      or (v_place_provider is not null and v_place_provider not in ('google','openstreetmap'))
      or (v_place_provider='google' and (nullif(v_item->>'place_name','') is not null
        or nullif(v_item->>'place_latitude','') is not null or nullif(v_item->>'place_longitude','') is not null
        or nullif(v_item->>'place_price_level','') is not null))
      or (v_place_id is not null and (char_length(v_place_id) < 1 or char_length(v_place_id) > 256))
      or (v_latitude is not null and v_latitude not between -90 and 90)
      or (v_longitude is not null and v_longitude not between -180 and 180)
      or coalesce(v_item->>'place_price_level','UNSPECIFIED') not in ('FREE','INEXPENSIVE','MODERATE','EXPENSIVE','VERY_EXPENSIVE','UNSPECIFIED')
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
    insert into public.plan_options(
      plan_id,sort_order,starts_at,location,estimated_cost_minor,place_name,place_category,
      place_provider,place_provider_id,place_latitude,place_longitude,place_price_level
    ) values (
      v_plan_id,v_order,(v_item->>'starts_at')::timestamptz,
      nullif(trim(v_item->>'location'),''),(v_item->>'estimated_cost_minor')::integer,
      nullif(trim(v_item->>'place_name'),''),nullif(trim(v_item->>'place_category'),''),
      nullif(v_item->>'place_provider',''),nullif(v_item->>'place_provider_id',''),
      nullif(v_item->>'place_latitude','')::double precision,
      nullif(v_item->>'place_longitude','')::double precision,
      case when v_place_provider='google' then null else coalesce(nullif(v_item->>'place_price_level',''),'UNSPECIFIED') end
    );
    v_order := v_order + 1;
  end loop;
  update public.plans set status='OPEN',updated_at=now() where id=v_plan_id;
  return jsonb_build_object('id',v_plan_id,'public_token',v_token);
end $$;
revoke all on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) to authenticated;

create or replace function public.get_public_plan(p_public_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_result jsonb; v_plan_id uuid; v_status public.plan_status; v_closes_at timestamptz;
begin
  if p_public_token is null or char_length(p_public_token) not between 32 and 256 then return null; end if;
  select id,status,closes_at into v_plan_id,v_status,v_closes_at from public.plans where public_token=p_public_token;
  if v_plan_id is not null and v_status='OPEN' and v_closes_at <= now() then perform public.finalize_due_plan(v_plan_id); end if;
  select jsonb_build_object(
    'id',p.id,'title',p.title,'description',p.description,'location',p.default_location,'currency',p.currency,
    'timezone',p.timezone,'closes_at',p.closes_at,'status',p.status,
    'options',coalesce((select jsonb_agg(jsonb_build_object(
      'id',o.id,'sort_order',o.sort_order,'starts_at',o.starts_at,'location',o.location,
      'estimated_cost_minor',o.estimated_cost_minor,'place_name',o.place_name,'place_category',o.place_category,
      'place_provider',o.place_provider,'place_provider_id',o.place_provider_id,
      'place_latitude',o.place_latitude,'place_longitude',o.place_longitude,'place_price_level',o.place_price_level
    ) order by o.sort_order) from public.plan_options o where o.plan_id=p.id),'[]'::jsonb)
  ) into v_result from public.plans p where p.public_token=p_public_token;
  return v_result;
end $$;
revoke all on function public.get_public_plan(text) from public,anon,authenticated;
grant execute on function public.get_public_plan(text) to anon,authenticated;

create or replace function public.get_host_plan_summary(p_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan public.plans%rowtype; v_result jsonb; v_total integer; v_algorithm text;
begin
  select * into v_plan from public.plans where id=p_plan_id and owner_id=auth.uid();
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  select count(*) into v_total from public.responses where plan_id=v_plan.id;
  select algorithm_version into v_algorithm from public.finalization_runs where plan_id=v_plan.id order by finalized_at desc limit 1;
  select jsonb_build_object(
    'id',v_plan.id,'public_token',v_plan.public_token,'title',v_plan.title,'status',v_plan.status,
    'closes_at',v_plan.closes_at,'expected_participants',v_plan.expected_participants,'total_responses',v_total,
    'winning_option_id',v_plan.winning_option_id,
    'decision_source',case when v_algorithm='host-override-v1' then 'organizer_override' when v_algorithm is not null then 'algorithm' else null end,
    'respondents',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'guest_name',r.guest_name,
      'note',r.guest_note,'availability',(select coalesce(jsonb_object_agg(a.option_id,a.choice),'{}'::jsonb)
        from public.availability a where a.response_id=r.id),'created_at',r.created_at) order by r.created_at)
      from public.responses r where r.plan_id=v_plan.id),'[]'::jsonb),
    'options',coalesce((select jsonb_agg(jsonb_build_object(
      'id',o.id,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor,
      'place_name',o.place_name,'place_category',o.place_category,'place_provider',o.place_provider,
      'place_provider_id',o.place_provider_id,'place_latitude',o.place_latitude,'place_longitude',o.place_longitude,
      'place_price_level',o.place_price_level,
      'availability_count',(select count(*) from public.availability a where a.option_id=o.id and a.choice='yes'),
      'maybe_count',(select count(*) from public.availability a where a.option_id=o.id and a.choice='maybe')) order by o.sort_order)
      from public.plan_options o where o.plan_id=v_plan.id),'[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;
revoke all on function public.get_host_plan_summary(uuid) from public,anon,authenticated;
grant execute on function public.get_host_plan_summary(uuid) to authenticated;

create or replace function public.get_confirmed_plan(p_public_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan public.plans%rowtype; v_winner jsonb; v_run jsonb; v_version text;
begin
  if p_public_token is null or char_length(p_public_token) not between 32 and 256 then raise exception 'plan_not_found' using errcode='P0002'; end if;
  select * into v_plan from public.plans where public_token=p_public_token;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  if v_plan.status not in ('CONFIRMED','NO_CONSENSUS') then raise exception 'plan_not_confirmed' using errcode='P0001'; end if;
  select jsonb_build_object('id',o.id,'starts_at',o.starts_at,'location',o.location,
    'estimated_cost_minor',o.estimated_cost_minor,'place_name',o.place_name,'place_category',o.place_category,
    'place_provider',o.place_provider,'place_provider_id',o.place_provider_id,
    'place_latitude',o.place_latitude,'place_longitude',o.place_longitude,'place_price_level',o.place_price_level)
  into v_winner from public.plan_options o where o.plan_id=v_plan.id and o.id=v_plan.winning_option_id;
  select algorithm_version into v_version from public.finalization_runs where plan_id=v_plan.id order by finalized_at desc limit 1;
  if v_version='host-override-v1' then
    select jsonb_build_object('algorithm_version',f.algorithm_version,'decision_source','organizer_override',
      'selected_option_id',f.selected_option_id,'input_response_count',f.input_response_count,
      'results',f.results_json,'finalized_at',f.finalized_at)
    into v_run from public.finalization_runs f where f.plan_id=v_plan.id order by f.finalized_at desc limit 1;
  else
    select jsonb_build_object('algorithm_version',f.algorithm_version,'decision_source','algorithm',
      'input_response_count',f.input_response_count,
      'results',(select coalesce(jsonb_agg(jsonb_build_object('option_id',item->'option_id',
        'availability_count',item->'availability_count','yes_count',item->'yes_count','maybe_count',item->'maybe_count',
        'total_responses',item->'total_responses')),'[]'::jsonb) from jsonb_array_elements(f.results_json) item),
      'finalized_at',f.finalized_at)
    into v_run from public.finalization_runs f where f.plan_id=v_plan.id order by f.finalized_at desc limit 1;
  end if;
  return jsonb_build_object('id',v_plan.id,'title',v_plan.title,'description',v_plan.description,
    'default_location',v_plan.default_location,'currency',v_plan.currency,'timezone',v_plan.timezone,
    'status',v_plan.status,'finalized_at',v_plan.finalized_at,'winner',v_winner,
    'decision_source',case when v_version='host-override-v1' then 'organizer_override' else 'algorithm' end,'finalization',v_run);
end $$;
revoke all on function public.get_confirmed_plan(text) from public,anon,authenticated;
grant execute on function public.get_confirmed_plan(text) to anon,authenticated,service_role;

create or replace function public.record_plan_finalization_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_from_status text;
begin
  if new.algorithm_version='host-override-v1' then
    select status::text into v_from_status from public.plans where id=new.plan_id;
  else
    v_from_status := 'OPEN';
  end if;
  insert into public.plan_decision_events(plan_id,actor_id,action,from_status,to_status,selected_option_id,details)
  values(new.plan_id,auth.uid(),case when new.algorithm_version='host-override-v1' then 'override' else 'finalize' end,
    v_from_status,case when new.selected_option_id is null then 'NO_CONSENSUS' else 'CONFIRMED' end,
    new.selected_option_id,jsonb_build_object('algorithm_version',new.algorithm_version));
  return new;
end $$;
drop trigger if exists plan_decision_finalization_event on public.finalization_runs;
create trigger plan_decision_finalization_event after insert on public.finalization_runs
for each row execute function public.record_plan_finalization_event();
revoke all on function public.record_plan_finalization_event() from public,anon,authenticated;

create or replace function public.record_empty_finalization_event()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status='FINALIZING' and new.status='CLOSED_NO_RESPONSES'
    and not exists(select 1 from public.plan_decision_events e
      where e.plan_id=new.id and e.action='finalize' and e.created_at=transaction_timestamp()) then
    insert into public.plan_decision_events(plan_id,actor_id,action,from_status,to_status,details)
      values(new.id,auth.uid(),'finalize','OPEN','CLOSED_NO_RESPONSES',jsonb_build_object('algorithm_version',new.algorithm_version));
  end if;
  return new;
end $$;
drop trigger if exists plan_decision_empty_finalization_event on public.plans;
create trigger plan_decision_empty_finalization_event after update of status on public.plans
for each row execute function public.record_empty_finalization_event();
revoke all on function public.record_empty_finalization_event() from public,anon,authenticated;

create or replace function public.reopen_plan_v2(p_plan_id uuid,p_confirmed boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan public.plans%rowtype; v_next_deadline timestamptz; v_first_option timestamptz;
begin
  select * into v_plan from public.plans where id=p_plan_id for update;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  if auth.uid() is null or auth.uid()<>v_plan.owner_id then raise exception 'not_authorized' using errcode='42501'; end if;
  if v_plan.status not in ('CONFIRMED','NO_CONSENSUS','CLOSED_NO_RESPONSES') then raise exception 'plan_not_reopenable' using errcode='P0001'; end if;
  if v_plan.status='CONFIRMED' and p_confirmed is not true then raise exception 'confirmation_required' using errcode='22023'; end if;
  v_next_deadline := now()+interval '24 hours';
  select min(starts_at) into v_first_option from public.plan_options where plan_id=p_plan_id;
  if v_first_option is null or v_first_option <= v_next_deadline then raise exception 'options_too_soon_to_reopen' using errcode='22023'; end if;
  update public.plans set status='OPEN',closes_at=v_next_deadline,winning_option_id=null,finalized_at=null,updated_at=now()
    where id=p_plan_id;
  insert into public.plan_decision_events(plan_id,actor_id,action,from_status,to_status,details)
    values(p_plan_id,auth.uid(),'reopen',v_plan.status::text,'OPEN',jsonb_build_object('new_closes_at',v_next_deadline));
  return jsonb_build_object('id',p_plan_id,'status','OPEN','closes_at',v_next_deadline);
end $$;
revoke all on function public.reopen_plan_v2(uuid,boolean) from public,anon,authenticated;
grant execute on function public.reopen_plan_v2(uuid,boolean) to authenticated;

create or replace function public.override_plan_option(p_plan_id uuid,p_option_id uuid,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan public.plans%rowtype; v_total integer; v_results jsonb;
begin
  if p_confirmed is not true then raise exception 'confirmation_required' using errcode='22023'; end if;
  select * into v_plan from public.plans where id=p_plan_id for update;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  if auth.uid() is null or auth.uid()<>v_plan.owner_id then raise exception 'not_authorized' using errcode='42501'; end if;
  if v_plan.status not in ('OPEN','NO_CONSENSUS') then raise exception 'plan_not_overridable' using errcode='P0001'; end if;
  if not exists(select 1 from public.plan_options where id=p_option_id and plan_id=p_plan_id and starts_at>now()) then
    raise exception 'invalid_override_option' using errcode='22023'; end if;
  select count(*) into v_total from public.responses where plan_id=p_plan_id;
  select coalesce(jsonb_agg(jsonb_build_object('option_id',o.id,'place_name',o.place_name,
    'selected_by_organizer',o.id=p_option_id) order by o.sort_order),'[]'::jsonb)
    into v_results from public.plan_options o where o.plan_id=p_plan_id;
  insert into public.finalization_runs(plan_id,algorithm_version,selected_option_id,input_response_count,results_json)
    values(p_plan_id,'host-override-v1',p_option_id,v_total,v_results);
  update public.plans set status='CONFIRMED',winning_option_id=p_option_id,finalized_at=now(),updated_at=now()
    where id=p_plan_id;
  return jsonb_build_object('id',p_plan_id,'status','CONFIRMED','winning_option_id',p_option_id,
    'decision_source','organizer_override','input_response_count',v_total);
end $$;
revoke all on function public.override_plan_option(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.override_plan_option(uuid,uuid,boolean) to authenticated;
