-- Remove completed plan data 30 days after the plan is finalized or cancelled.
-- Deleting a plan cascades to its options, responses, availability, and
-- finalization records.

create index if not exists plans_finalized_retention_idx
  on public.plans (finalized_at)
  where status in ('CONFIRMED', 'CLOSED_NO_RESPONSES');

create index if not exists plans_cancelled_retention_idx
  on public.plans (updated_at)
  where status = 'CANCELLED';

create or replace function public.purge_expired_closed_plans()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_deleted integer;
begin
  with expired_plans as (
    select p.id
    from public.plans p
    where (
      p.status in ('CONFIRMED', 'CLOSED_NO_RESPONSES')
      and p.finalized_at < now() - interval '30 days'
    ) or (
      p.status = 'CANCELLED'
      and p.updated_at < now() - interval '30 days'
    )
    order by coalesce(p.finalized_at, p.updated_at), p.id
    limit 500
    for update skip locked
  )
  delete from public.plans p
  using expired_plans e
  where p.id = e.id;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end
$$;

revoke all on function public.purge_expired_closed_plans()
  from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id
  from cron.job
  where jobname = 'plancloser-expired-plan-purge';

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'plancloser-expired-plan-purge',
    '0 * * * *',
    'select public.purge_expired_closed_plans();'
  );
end
$$;
