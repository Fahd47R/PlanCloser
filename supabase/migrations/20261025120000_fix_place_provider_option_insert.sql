-- Forward-only fix: select the provider from each option during insertion.
-- The unified migration was applied in isolated staging before this issue was
-- found, so replace the function additively instead of rewriting that history.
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
    v_place_provider := nullif(v_item->>'place_provider','');
    insert into public.plan_options(
      plan_id,sort_order,starts_at,location,estimated_cost_minor,place_name,place_category,
      place_provider,place_provider_id,place_latitude,place_longitude,place_price_level
    ) values (
      v_plan_id,v_order,(v_item->>'starts_at')::timestamptz,
      nullif(trim(v_item->>'location'),''),(v_item->>'estimated_cost_minor')::integer,
      nullif(trim(v_item->>'place_name'),''),nullif(trim(v_item->>'place_category'),''),
      v_place_provider,nullif(v_item->>'place_provider_id',''),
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
