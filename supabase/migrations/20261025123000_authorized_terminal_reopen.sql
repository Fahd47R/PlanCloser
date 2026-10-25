-- Forward-only correction: the existing lifecycle trigger prohibited every
-- terminal-row update, including the owner-authorized reopen RPC.
create or replace function public.enforce_plan_lifecycle()
returns trigger language plpgsql set search_path = public as $$
declare
  v_authorized_reopen boolean :=
    current_setting('plancloser.allow_terminal_reopen', true) = 'true'
    and auth.uid() is not null
    and auth.uid() = old.owner_id
    and old.status in ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS')
    and new.status = 'OPEN'
    and new.closes_at > now()
    and new.winning_option_id is null
    and new.finalized_at is null;
begin
  if old.owner_id is distinct from new.owner_id
    or old.public_token is distinct from new.public_token
    or old.algorithm_version is distinct from new.algorithm_version
  then
    raise exception 'immutable_plan_identity' using errcode = '42501';
  end if;

  if old.status in ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS','CANCELLED')
    and new is distinct from old and not v_authorized_reopen
  then
    raise exception 'terminal_plan_is_immutable' using errcode = '55000';
  end if;

  if old.status = 'DRAFT' and new.status not in ('DRAFT','OPEN','CANCELLED') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif old.status = 'OPEN' and new.status not in ('OPEN','FINALIZING','CANCELLED') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif old.status = 'FINALIZING' and new.status not in ('FINALIZING','CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif v_authorized_reopen and new.status <> 'OPEN' then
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
end $$;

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
  perform set_config('plancloser.allow_terminal_reopen','true',true);
  update public.plans set status='OPEN',closes_at=v_next_deadline,winning_option_id=null,finalized_at=null,updated_at=now()
    where id=p_plan_id;
  perform set_config('plancloser.allow_terminal_reopen','false',true);
  insert into public.plan_decision_events(plan_id,actor_id,action,from_status,to_status,details)
    values(p_plan_id,auth.uid(),'reopen',v_plan.status::text,'OPEN',jsonb_build_object('new_closes_at',v_next_deadline));
  return jsonb_build_object('id',p_plan_id,'status','OPEN','closes_at',v_next_deadline);
end $$;
revoke all on function public.reopen_plan_v2(uuid,boolean) from public,anon,authenticated;
grant execute on function public.reopen_plan_v2(uuid,boolean) to authenticated;
