-- Isolated database integration checks for Release A. Run after `supabase db reset`.
-- All records use disposable fixed identifiers and this transaction always rolls back.
begin;

do $$
declare
  v_action text;
  v_result jsonb;
  v_hash text;
begin
  foreach v_action in array array['submit','edit','load','place_search'] loop
    v_hash := repeat(case v_action when 'submit' then '1' when 'edit' then '2' else '3' end, 64);
    v_result := public.check_guest_rate_limit(v_hash, v_action, 1, 60);
    if (v_result->>'allowed')::boolean is not true then
      raise exception 'first % request should be allowed', v_action;
    end if;
    v_result := public.check_guest_rate_limit(v_hash, v_action, 1, 60);
    if (v_result->>'allowed')::boolean is not false then
      raise exception 'second % request should be rate limited', v_action;
    end if;
  end loop;

  begin
    perform public.check_guest_rate_limit(repeat('4',64), 'unknown', 1, 60);
    raise exception 'invalid rate-limit action was accepted';
  exception when sqlstate '22023' then
    null;
  end;
end $$;

do $$
declare
  v_owner uuid := '00000000-0000-4000-8000-000000000001';
  v_other uuid := '00000000-0000-4000-8000-000000000002';
  v_plan uuid := '00000000-0000-4000-8000-000000000010';
  v_empty_plan uuid := '00000000-0000-4000-8000-000000000020';
  v_option_yes uuid := '00000000-0000-4000-8000-000000000011';
  v_option_mixed uuid := '00000000-0000-4000-8000-000000000012';
  v_empty_option_one uuid := '00000000-0000-4000-8000-000000000021';
  v_empty_option_two uuid := '00000000-0000-4000-8000-000000000022';
  v_created_plan_id uuid;
  v_create_result jsonb;
  v_request_key text := repeat('f',48);
  v_response_id uuid;
  v_edit_token text := repeat('c',48);
  v_submission_key text := repeat('b',48);
  v_i integer;
  v_result jsonb;
begin
  if not has_function_privilege('authenticated', 'public.finalize_plan(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.finalize_plan(uuid)', 'EXECUTE') then
    raise exception 'finalize_plan execute grants are incorrect';
  end if;
  if not has_function_privilege('authenticated', 'public.reopen_plan_v2(uuid,boolean)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.override_plan_option(uuid,uuid,boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'public.override_plan_option(uuid,uuid,boolean)', 'EXECUTE') then
    raise exception 'organizer action execute grants are incorrect';
  end if;

  insert into auth.users(id, aud, role, email, raw_app_meta_data, raw_user_meta_data, is_anonymous, created_at, updated_at)
  values(v_owner, 'authenticated', 'authenticated', 'release-a-test-owner@example.invalid', '{}'::jsonb, '{}'::jsonb, true, now(), now());
  insert into public.profiles(id, display_name) values(v_owner, 'Disposable release test');

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_create_result := public.create_plan_with_options_idempotent(
    v_request_key,'Disposable venue plan',null,'Madinah','AED',10,'UTC',now()+interval '2 days',
    jsonb_build_array(
      jsonb_build_object('starts_at',(now()+interval '3 days')::text,'estimated_cost_minor',3500,'location','Madinah',
        'place_category','casual_dining','place_provider','google','place_provider_id','ChIPlaceId001'),
      jsonb_build_object('starts_at',(now()+interval '4 days')::text,'estimated_cost_minor',6500,'location','Madinah address'),
      jsonb_build_object('starts_at',(now()+interval '5 days')::text,'estimated_cost_minor',10000,'location','Madinah address')
    )
  );
  v_created_plan_id := (v_create_result->>'id')::uuid;
  if v_created_plan_id is null then raise exception 'idempotent plan creation returned no plan'; end if;
  if (select currency from public.plans where id=v_created_plan_id) <> 'AED'
    or (select place_provider_id from public.plan_options where plan_id=v_created_plan_id and sort_order=0) <> 'ChIPlaceId001'
    or (select place_name from public.plan_options where plan_id=v_created_plan_id and sort_order=0) is not null
    or (select place_latitude from public.plan_options where plan_id=v_created_plan_id and sort_order=0) is not null then
    raise exception 'plan pricing currency or venue metadata was not persisted';
  end if;
  v_create_result := public.create_plan_with_options_idempotent(
    v_request_key,'Changed retry title',null,'Madinah','AED',10,'UTC',now()+interval '2 days',
    jsonb_build_array(
      jsonb_build_object('starts_at',(now()+interval '3 days')::text,'estimated_cost_minor',3500,'location','Madinah address'),
      jsonb_build_object('starts_at',(now()+interval '4 days')::text,'estimated_cost_minor',6500,'location','Madinah address')
    )
  );
  if (v_create_result->>'id')::uuid <> v_created_plan_id then
    raise exception 'repeated plan publication created a duplicate plan';
  end if;
  v_result := public.get_public_plan(v_create_result->>'public_token');
  if v_result#>>'{options,0,place_name}' is not null
    or v_result#>>'{options,0,place_provider_id}' <> 'ChIPlaceId001'
    or v_result::text like '%private_budget_max_minor%' then
    raise exception 'public plan venue metadata was not safe or complete';
  end if;

  insert into public.plans(
    id, owner_id, public_token, title, currency, default_estimated_cost_minor,
    expected_participants, timezone, closes_at, status
  ) values (
    v_plan, v_owner, repeat('a',48), 'Disposable release test', 'SAR', 10,
    50, 'UTC', now() + interval '1 minute', 'DRAFT'
  );
  insert into public.plan_options(id, plan_id, sort_order, starts_at, estimated_cost_minor)
  values
    (v_option_yes, v_plan, 0, now() + interval '3 days', 10),
    (v_option_mixed, v_plan, 1, now() + interval '4 days', 10);
  update public.plans set status='OPEN' where id=v_plan;

  for v_i in 1..40 loop
    insert into public.responses(
      plan_id, guest_name, private_budget_max_minor, edit_token_hash, submission_key_hash
    ) values (
      v_plan, 'Disposable guest ' || v_i, 100, 'edit-' || v_i, 'submission-' || v_i
    ) returning id into v_response_id;
    insert into public.availability(plan_id,response_id,option_id,available,choice)
    values
      (v_plan,v_response_id,v_option_yes,v_i <= 18,case when v_i <= 18 then 'yes' else 'no' end),
      (v_plan,v_response_id,v_option_mixed,v_i <= 12,case when v_i <= 12 then 'yes' when v_i <= 22 then 'maybe' else 'no' end);
  end loop;

  insert into public.plans(
    id, owner_id, public_token, title, currency, default_estimated_cost_minor,
    expected_participants, timezone, closes_at, status
  ) values (
    v_empty_plan, v_owner, repeat('e',48), 'Disposable empty plan', 'SAR', 10,
    2, 'UTC', now() - interval '1 minute', 'DRAFT'
  );
  insert into public.plan_options(id, plan_id, sort_order, starts_at, estimated_cost_minor)
  values
    (v_empty_option_one, v_empty_plan, 0, now() + interval '3 days', 10),
    (v_empty_option_two, v_empty_plan, 1, now() + interval '4 days', 10);
  update public.plans set status='OPEN' where id=v_empty_plan;

  v_result := public.submit_guest_response_v2(
    repeat('a',48), v_submission_key, v_edit_token, 'Disposable recovery guest', 100,
    null, jsonb_build_object(v_option_yes::text,'no',v_option_mixed::text,'no'), 'Original note'
  );
  if (v_result->>'duplicate')::boolean is not false then
    raise exception 'first idempotent guest submission was not created';
  end if;
  v_result := public.submit_guest_response_v2(
    repeat('a',48), v_submission_key, v_edit_token, 'Disposable recovery guest', 100,
    null, jsonb_build_object(v_option_yes::text,'no',v_option_mixed::text,'no'), 'Original note'
  );
  if (v_result->>'duplicate')::boolean is not true then
    raise exception 'repeated guest submission was not idempotent';
  end if;

  perform public.edit_guest_response_v2(
    repeat('a',48), v_edit_token, 'Updated recovery guest', 100, null,
    jsonb_build_object(v_option_yes::text,'no',v_option_mixed::text,'no'), 'Updated note'
  );
  v_result := public.get_guest_response(repeat('a',48), v_edit_token);
  if v_result#>>'{response,guest_name}' <> 'Updated recovery guest'
    or v_result#>>'{response,note}' <> 'Updated note'
    or v_result#>>array['response','availability',v_option_yes::text] <> 'no'
    or v_result::text like '%private_budget_max_minor%'
    or v_result::text like '%edit_token_hash%' then
    raise exception 'guest response recovery did not return the updated safe fields: %', v_result;
  end if;

  update public.plans set closes_at=now() - interval '1 minute' where id=v_plan;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_result := public.finalize_plan(v_plan);
  if v_result->>'status' <> 'CONFIRMED' or v_result->>'winning_option_id' <> v_option_yes::text then
    raise exception 'overdue owner finalization selected an unexpected result: %', v_result;
  end if;
  if (select count(*) from public.finalization_runs where plan_id=v_plan) <> 1 then
    raise exception 'first finalization did not create exactly one run';
  end if;
  if (select (results_json->0->>'fit_score_units')::integer from public.finalization_runs where plan_id=v_plan) <> 90
    or (select (results_json->1->>'fit_score_units')::integer from public.finalization_runs where plan_id=v_plan) <> 90 then
    raise exception 'database did not calculate the 18 Yes and 12 Yes plus 10 Maybe tie as equal integer units';
  end if;

  v_result := public.finalize_plan(v_plan);
  if v_result->>'status' <> 'CONFIRMED'
    or (select count(*) from public.finalization_runs where plan_id=v_plan) <> 1 then
    raise exception 'repeated terminal finalization changed state or added a run';
  end if;
  begin
    update public.plans set status='OPEN',closes_at=now()+interval '24 hours',
      winning_option_id=null,finalized_at=null where id=v_plan;
    raise exception 'direct terminal-plan reopen bypassed the owner RPC';
  exception when sqlstate '55000' then null;
  end;
  if (select status from public.plans where id=v_plan) <> 'CONFIRMED' then
    raise exception 'direct terminal-plan update changed state';
  end if;
  v_result := public.reopen_plan_v2(v_plan,true);
  if v_result->>'status' <> 'OPEN' or (select count(*) from public.responses where plan_id=v_plan) <> 41 then
    raise exception 'reopening a confirmed plan did not preserve its guest responses';
  end if;
  perform public.edit_guest_response_v2(
    repeat('a',48),v_edit_token,'Reopened plan guest',100,null,
    jsonb_build_object(v_option_yes::text,'maybe',v_option_mixed::text,'no'),'Can still edit'
  );
  if (select guest_name from public.responses where plan_id=v_plan and edit_token_hash=encode(extensions.digest(v_edit_token,'sha256'),'hex')) <> 'Reopened plan guest'
    or (select count(*) from public.responses where plan_id=v_plan) <> 41 then
    raise exception 'a returning guest could not edit their preserved response after reopening';
  end if;

  v_result := public.finalize_plan(v_plan);
  if v_result->>'status' <> 'CONFIRMED'
    or (select count(*) from public.finalization_runs where plan_id=v_plan) <> 2 then
    raise exception 'a reopened plan could not append its second algorithm decision run';
  end if;
  v_result := public.finalize_plan(v_plan);
  if (select count(*) from public.finalization_runs where plan_id=v_plan) <> 2 then
    raise exception 'repeated finalization of a terminal plan added a duplicate decision run';
  end if;

  v_result := public.reopen_plan_v2(v_plan,true);
  if v_result->>'status' <> 'OPEN' then
    raise exception 'owner could not reopen a plan after its second decision run';
  end if;
  v_result := public.override_plan_option(v_plan,v_option_mixed,true);
  if v_result->>'decision_source' <> 'organizer_override'
    or v_result->>'winning_option_id' <> v_option_mixed::text
    or (select count(*) from public.finalization_runs where plan_id=v_plan) <> 3
    or not exists(select 1 from public.plan_decision_events where plan_id=v_plan and action='override') then
    raise exception 'a reopened plan could not append and audit an organizer override';
  end if;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.finalize_plan(v_empty_plan);
    raise exception 'non-owner finalized another organizer plan';
  exception when insufficient_privilege then
    null;
  end;
  if (select status from public.plans where id=v_empty_plan) <> 'OPEN' then
    raise exception 'unauthorized finalization changed the plan state';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_result := public.finalize_plan(v_empty_plan);
  if v_result->>'status' <> 'CLOSED_NO_RESPONSES' then
    raise exception 'owner could not finalize an empty overdue plan';
  end if;
  v_result := public.finalize_plan(v_empty_plan);
  if v_result->>'status' <> 'CLOSED_NO_RESPONSES' then
    raise exception 'repeated empty-plan finalization changed terminal state';
  end if;

  v_result := public.reopen_plan_v2(v_empty_plan,false);
  if v_result->>'status' <> 'OPEN' or (select status from public.plans where id=v_empty_plan) <> 'OPEN'
    or abs(extract(epoch from ((select closes_at from public.plans where id=v_empty_plan) - now())) - 86400) > 10 then
    raise exception 'owner could not reopen an eligible plan for a new 24-hour voting window';
  end if;
  begin
    update public.plans set status='CONFIRMED',winning_option_id=v_empty_option_one,finalized_at=now()
    where id=v_empty_plan;
    raise exception 'direct plan override bypassed the owner RPC';
  exception when sqlstate '55000' then null;
  end;
  if (select status from public.plans where id=v_empty_plan) <> 'OPEN' then
    raise exception 'direct plan override changed the open plan';
  end if;
  perform set_config('request.jwt.claim.sub',v_other::text,true);
  begin
    perform public.override_plan_option(v_empty_plan,v_empty_option_one,true);
    raise exception 'non-owner applied an organizer override';
  exception when insufficient_privilege then null;
  end;
  if (select status from public.plans where id=v_empty_plan) <> 'OPEN' then
    raise exception 'unauthorized override changed the plan state';
  end if;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  v_result := public.override_plan_option(v_empty_plan,v_empty_option_one,true);
  if v_result->>'decision_source' <> 'organizer_override'
    or v_result->>'winning_option_id' <> v_empty_option_one::text
    or (select algorithm_version from public.finalization_runs where plan_id=v_empty_plan order by finalized_at desc limit 1) <> 'host-override-v1'
    or not exists(select 1 from public.plan_decision_events where plan_id=v_empty_plan and action='override') then
    raise exception 'organizer override was not marked or audited';
  end if;
  begin
    perform public.reopen_plan_v2(v_empty_plan,false);
    raise exception 'confirmed plan reopened without explicit confirmation';
  exception when sqlstate '22023' then null;
  end;
  v_result := public.reopen_plan_v2(v_empty_plan,true);
  if v_result->>'status' <> 'OPEN' then
    raise exception 'confirmed plan did not reopen after explicit confirmation';
  end if;
end $$;

rollback;
