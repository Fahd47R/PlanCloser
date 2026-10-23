-- Include no-consensus plans in the same 30-day retention window as other finalized plans.
create index if not exists plans_no_consensus_retention_idx
  on public.plans (finalized_at)
  where status = 'NO_CONSENSUS';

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
      p.status in ('CONFIRMED', 'CLOSED_NO_RESPONSES', 'NO_CONSENSUS')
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
