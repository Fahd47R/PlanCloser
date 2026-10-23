# PlanCloser architecture

## Runtime boundaries

The Vite/React client owns presentation and user interaction. Supabase Auth owns organizer sessions. Supabase Postgres owns authoritative plans, options, responses, availability, and finalization records. Vercel serves the compiled static client.

The browser uses a Supabase publishable key, with a legacy anon-key fallback. Client reads and writes go through the supported Supabase client and RPC contracts; the browser must not receive raw individual budgets, token hashes, or privileged database credentials.

## Application structure

- `src/main.tsx` contains the app shell, routes, organizer and guest flows, and bilingual UI.
- `src/lib/supabase.ts` creates the browser client from Vite environment variables.
- `src/decision-engine.ts` contains deterministic decision logic; related unit tests are in `src/decision-engine.test.ts`.
- `src/ics.test.ts` tests calendar formatting helpers shared with the Edge Function.
- `public/` contains runtime assets, metadata, and theme initialization.
- `source-assets/` keeps editable source images; optimized WebP runtime copies are under `public/assets/`.
- `supabase/migrations/` contains the schema and database security boundaries.
- `supabase/functions/guest-response/` handles anonymous guest submit/edit requests.
- `supabase/functions/plan-ics/` exports confirmed public plan data as an ICS file.

## Main flows

### Organizer

An organizer authenticates with a magic link, creates a plan through owner-scoped RPCs, shares a public invitation, views a sanitized host summary, and can close, extend, or cancel the plan through validated RPCs.

### Guest

A guest opens a public invitation token and loads a sanitized plan DTO. Submission and edits go through the `guest-response` Edge Function. The edit token is stored as a hash in the database and scoped to the plan and response; edits stop when the plan closes.

### Finalization

Manual close and scheduled close share the same deterministic finalizer. `finalize_plan` locks the plan row, validates authorization, evaluates fit, availability, budget coverage, lower cost, and original option order, then stores an immutable result snapshot. `get_public_plan` provides lazy finalization for overdue plans. `run_plancloser_finalizer` is scheduled through `pg_cron` by migration 013; row locks and terminal-state checks make repeated runs idempotent.

The public confirmed-plan response exposes no raw budgets. Whole-cohort budget compatibility is returned only when the privacy threshold is met; per-option fit counts are omitted to prevent differencing.

### Calendar

`plan-ics` validates the public token through the confirmed-plan RPC and returns a UTC ICS event. The function bounds token length, escapes control characters, folds UTF-8 lines, and sets no-store and nosniff headers.

## Database and isolation

RLS protects owner-managed tables. Anonymous guest operations use narrowly scoped RPCs with token and relationship validation. Where a `SECURITY DEFINER` function is required, its checks and execute grants are part of the security boundary and must be reviewed together with the caller.

The `availability` table uses composite plan/response/option relationships to prevent cross-plan option injection. Raw `responses.private_budget_max_minor`, edit-token hashes, and submission-key hashes stay in protected tables. Public and host DTOs do not expose individual budgets or token hashes.

## Supabase source and state

The repository contains migrations 001 through 015, `20260927080745_016_harden_public_grants.sql`, and `20260927150655_purge_closed_plans_after_30_days.sql`. It also contains the `guest-response` and `plan-ics` Edge Functions and `supabase/config.toml`.

The existing deployment notes report that migrations through 016 were applied and both Edge Functions were active at the time of the earlier production audit. This migration did not query the current remote migration ledger or function versions. The later closed-plan cleanup migration is present locally; its production application state has not been confirmed. Check remote state before planning backend changes.