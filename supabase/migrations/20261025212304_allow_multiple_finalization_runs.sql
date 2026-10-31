-- A plan may be finalized, reopened, and finalized again. Keep every decision
-- run for the audit trail while retaining an efficient per-plan history lookup.
-- This is additive: existing finalization rows are preserved.
drop index if exists public.finalization_runs_one_per_plan_idx;

create index if not exists finalization_runs_plan_finalized_idx
  on public.finalization_runs(plan_id, finalized_at desc);
