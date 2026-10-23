-- Supabase installs pgcrypto helpers in the extensions schema. Keep the
-- security-definer search path narrow and qualify crypto functions explicitly.
create or replace function public.submit_guest_response(p_public_token text,p_guest_name text,p_budget_max_minor integer,p_notification_email text,p_availability jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; v_response_id uuid; v_edit_token text := encode(extensions.gen_random_bytes(32),'hex'); v_option record; v_available boolean;
begin
  select * into v_plan from plans where public_token=p_public_token for update;
  if not found then raise exception 'invalid_invitation' using errcode='P0002'; end if;
  if v_plan.status <> 'OPEN' or v_plan.closes_at <= now() then raise exception 'voting_closed' using errcode='P0001'; end if;
  if char_length(trim(p_guest_name)) not between 1 and 120 or p_budget_max_minor < 0 then raise exception 'invalid_response' using errcode='22023'; end if;
  insert into responses(plan_id,guest_name,private_budget_max_minor,notification_email,edit_token_hash) values(v_plan.id,trim(p_guest_name),p_budget_max_minor,nullif(trim(p_notification_email),''),encode(extensions.digest(v_edit_token,'sha256'),'hex')) returning id into v_response_id;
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
  select r.* into v_response from responses r join plans p on p.id=r.plan_id where p.public_token=p_public_token and r.edit_token_hash=encode(extensions.digest(p_edit_token,'sha256'),'hex') for update;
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

create or replace function public.create_plan_with_options(p_title text,p_description text,p_location text,p_currency text,p_expected_participants integer,p_timezone text,p_closes_at timestamptz,p_options jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan_id uuid := gen_random_uuid(); v_token text := encode(extensions.gen_random_bytes(24),'hex'); v_item jsonb; v_order integer := 0;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode='42501'; end if;
  if jsonb_array_length(p_options) not between 2 and 3 then raise exception 'two_or_three_options_required' using errcode='22023'; end if;
  insert into profiles(id,display_name) values(auth.uid(),coalesce(nullif(auth.jwt()->>'email',''),'PlanCloser organizer')) on conflict(id) do nothing;
  insert into plans(id,owner_id,public_token,title,description,default_location,currency,default_estimated_cost_minor,expected_participants,timezone,closes_at,status) values(v_plan_id,auth.uid(),v_token,trim(p_title),p_description,p_location,upper(p_currency),0,p_expected_participants,coalesce(p_timezone,'UTC'),p_closes_at,'OPEN');
  for v_item in select * from jsonb_array_elements(p_options) loop
    insert into plan_options(plan_id,sort_order,starts_at,location,estimated_cost_minor) values(v_plan_id,v_order,(v_item->>'starts_at')::timestamptz,v_item->>'location',(v_item->>'estimated_cost_minor')::integer); v_order:=v_order+1;
  end loop;
  return jsonb_build_object('id',v_plan_id,'public_token',v_token);
end $$;

revoke all on function public.submit_guest_response(text,text,integer,text,jsonb) from public, anon, authenticated;
revoke all on function public.edit_guest_response(text,text,text,integer,text,jsonb) from public, anon, authenticated;
revoke all on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.submit_guest_response(text,text,integer,text,jsonb) to anon, authenticated;
grant execute on function public.edit_guest_response(text,text,text,integer,text,jsonb) to anon, authenticated;
grant execute on function public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) to authenticated;
