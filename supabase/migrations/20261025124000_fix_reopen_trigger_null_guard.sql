-- A missing custom GUC yields NULL in PostgreSQL boolean logic. Require the
-- authorization marker to be explicitly true so terminal updates stay denied.
create or replace function public.enforce_plan_lifecycle()
returns trigger language plpgsql set search_path = public as $$
declare
  v_authorized_reopen boolean :=
    coalesce(current_setting('plancloser.allow_terminal_reopen', true) = 'true', false)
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
  then raise exception 'immutable_plan_identity' using errcode = '42501'; end if;

  if old.status in ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS','CANCELLED')
    and new is distinct from old and not v_authorized_reopen
  then raise exception 'terminal_plan_is_immutable' using errcode = '55000'; end if;

  if old.status = 'DRAFT' and new.status not in ('DRAFT','OPEN','CANCELLED') then
    raise exception 'invalid_plan_transition' using errcode = '55000';
  elsif old.status = 'OPEN' and new.status not in ('OPEN','FINALIZING','CANCELLED') then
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
