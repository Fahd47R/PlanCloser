create or replace function public.create_plan_with_options(p_title text,p_description text,p_location text,p_currency text,p_expected_participants integer,p_timezone text,p_closes_at timestamptz,p_options jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_plan_id uuid := gen_random_uuid();
  v_token text := encode(extensions.gen_random_bytes(24),'hex');
  v_item jsonb;
  v_order integer := 0;
  v_default_cost integer;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode='42501'; end if;
  if char_length(trim(p_title)) not between 1 and 200 or p_closes_at <= now() then raise exception 'invalid_plan' using errcode='22023'; end if;
  if upper(trim(p_currency)) not in ('SAR','USD','EUR','GBP') then raise exception 'invalid_currency' using errcode='22023'; end if;
  if p_expected_participants is not null and p_expected_participants < 1 then raise exception 'invalid_expected_participants' using errcode='22023'; end if;
  if jsonb_array_length(p_options) not between 2 and 3 then raise exception 'two_or_three_options_required' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(p_options) item where coalesce((item->>'estimated_cost_minor')::integer,-1) < 0) then raise exception 'invalid_option_cost' using errcode='22023'; end if;

  v_default_cost := coalesce((p_options->0->>'estimated_cost_minor')::integer,0);
  insert into profiles(id,display_name)
    values(auth.uid(),coalesce(nullif(auth.jwt()->>'email',''),'PlanCloser organizer'))
    on conflict(id) do nothing;
  insert into plans(id,owner_id,public_token,title,description,default_location,currency,default_estimated_cost_minor,expected_participants,timezone,closes_at,status)
    values(v_plan_id,auth.uid(),v_token,trim(p_title),p_description,p_location,upper(trim(p_currency)),v_default_cost,p_expected_participants,coalesce(p_timezone,'UTC'),p_closes_at,'OPEN');
  for v_item in select * from jsonb_array_elements(p_options) loop
    insert into plan_options(plan_id,sort_order,starts_at,location,estimated_cost_minor)
      values(v_plan_id,v_order,(v_item->>'starts_at')::timestamptz,v_item->>'location',(v_item->>'estimated_cost_minor')::integer);
    v_order:=v_order+1;
  end loop;
  return jsonb_build_object('id',v_plan_id,'public_token',v_token);
end $$;
