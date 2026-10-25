-- Allow the owner-authorized override RPC to transition OPEN/NO_CONSENSUS to
-- CONFIRMED while continuing to reject direct table-state changes.
create or replace function public.enforce_plan_lifecycle()
returns trigger language plpgsql set search_path = public as $$
declare
  v_authorized_reopen boolean :=
    coalesce(current_setting('plancloser.allow_terminal_reopen', true) = 'true', false)
    and auth.uid() is not null and auth.uid() = old.owner_id
    and old.status in ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS')
    and new.status = 'OPEN' and new.closes_at > now()
    and new.winning_option_id is null and new.finalized_at is null;
  v_authorized_override boolean :=
    coalesce(current_setting('plancloser.allow_host_override', true) = 'true', false)
    and auth.uid() is not null and auth.uid() = old.owner_id
    and old.status in ('OPEN','NO_CONSENSUS')
    and new.status = 'CONFIRMED'
    and new.winning_option_id is not null and new.finalized_at is not null;
begin
  if old.owner_id is distinct from new.owner_id
    or old.public_token is distinct from new.public_token
    or old.algorithm_version is distinct from new.algorithm_version
  then raise exception 'immutable_plan_identity' using errcode = '42501'; end if;

  if old.status in ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS','CANCELLED')
    and new is distinct from old and not (v_authorized_reopen or v_authorized_override)
  then raise exception 'terminal_plan_is_immutable' using errcode = '55000'; end if;

  if old.status = 'DRAFT' and new.status not in ('DRAFT','OPEN','CANCELLED') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif old.status = 'OPEN' and new.status not in ('OPEN','FINALIZING','CANCELLED') and not v_authorized_override then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif old.status = 'FINALIZING' and new.status not in ('FINALIZING','CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  end if;

  if new.status = 'CONFIRMED'
    and (new.winning_option_id is null or new.finalized_at is null)
  then raise exception 'confirmed_plan_requires_winner' using errcode = '23514';
  elsif new.status = 'CLOSED_NO_RESPONSES'
    and (new.winning_option_id is not null or new.finalized_at is null)
  then raise exception 'invalid_empty_plan_finalization' using errcode = '23514';
  elsif new.status = 'NO_CONSENSUS'
    and (new.winning_option_id is not null or new.finalized_at is null)
  then raise exception 'no_consensus_plan_has_winner' using errcode = '23514';
  elsif new.status in ('DRAFT','OPEN','FINALIZING','CANCELLED')
    and (new.winning_option_id is not null or new.finalized_at is not null)
  then raise exception 'unfinished_plan_has_final_result' using errcode = '23514';
  end if;
  return new;
end $$;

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
  perform set_config('plancloser.allow_host_override','true',true);
  update public.plans set status='CONFIRMED',winning_option_id=p_option_id,finalized_at=now(),updated_at=now()
    where id=p_plan_id;
  perform set_config('plancloser.allow_host_override','false',true);
  return jsonb_build_object('id',p_plan_id,'status','CONFIRMED','winning_option_id',p_option_id,
    'decision_source','organizer_override','input_response_count',v_total);
end $$;
revoke all on function public.override_plan_option(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.override_plan_option(uuid,uuid,boolean) to authenticated;
