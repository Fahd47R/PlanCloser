# PlanCloser — AI Development Handoff

This document is a continuation brief for any AI agent taking over PlanCloser. Read it before changing code.

## Product

PlanCloser solves group decisions, not calendars.

Core promise: **Stop discussing. Get a confirmed plan.**

A host creates an activity with two or three candidate options. Guests open a public link without accounts, mark which options work, and privately enter their maximum comfortable budget. When voting closes, the server deterministically selects the option that maximizes the number of people who are both available and within budget.

PlanCloser is deliberately not a chat app, social network, project manager, payment system, or AI chatbot.

## Current repository

- Workspace: `C:\Users\Fahd\Documents\Codex\2026-08-12\build-a-complete-production-quality-web`
- Stack: Vite + React + TypeScript + Supabase + Vitest
- Package manager: npm
- Main UI file: `src/main.tsx`
- Main stylesheet: `src/styles.css`
- Supabase client: `src/lib/supabase.ts`
- Decision engine: `src/decision-engine.ts`
- Decision-engine tests: `src/decision-engine.test.ts`
- Static hosting configuration: `vercel.json`

The current implementation is Vite/React, not Next.js. Preserve this architecture unless the user explicitly requests a migration.

## Production status

Current production URL:

https://plancloser.vercel.app/

The stable Vercel alias is already deployed. The trust-focused changes listed below were deployed in the latest production deployment and verified on the live URL.

Latest completed visual work:

- polished navigation links and focus/hover states
- replaced the generic purple landing treatment with dark navy, teal, and amber accents
- created a logo mark that visually represents options converging into a decision
- made feature cards visually distinct from the page background
- replaced the vague “Loved by groups who plan together” presentation with clearer guest/privacy messaging
- turned the four-step explanation into a connected visual decision rail
- added a compact “Why this wins” example with concrete availability, budget-coverage, and fit counts
- added a compact use-case strip for dinners, activities, meetups, and beach days
- improved the authenticated empty dashboard with a clearly labeled example plan preview
- expanded all three first-party blog articles and strengthened the privacy page language
- restored Blog to the primary and mobile navigation
- verified desktop and 390px mobile rendering with no horizontal overflow or browser console errors

The latest visual overrides are at the end of `src/styles.css`, mostly scoped with `body:has(.landing)`. Do not remove them accidentally when editing earlier styles.

## Verified backend state

The linked Supabase project ref is `wfocvdgubvpzqiyjshrq`.

Remote migrations `001` through `014` are applied. The public schema was previously linted successfully.

The implemented backend includes:

- Supabase organizer magic-link authentication
- owner-scoped organizer plan creation
- persistent plans and plan options
- anonymous guest voting through the `guest-response` Edge Function
- secure response editing with hashed edit tokens
- explicit sanitized host/public DTOs
- server-only private budget evaluation
- deterministic winner calculation
- persisted finalization audit snapshots
- idempotent manual and automatic finalization paths
- lazy finalization for overdue plans
- anonymous submit/edit rate limiting
- confirmed-plan public page
- `plan-ics` Edge Function for calendar export
- RLS and ownership isolation
- cross-plan response/option relationship validation

Important privacy rule: raw `responses.private_budget_max_minor` must never reach a host browser, guest browser, public RPC response, HTML, or client bundle. Hosts may see aggregate values such as “6 of 8 fit budget,” but never a person-to-budget mapping.

## Database and Supabase files

Migrations:

- `001_plancloser.sql` — base schema and policies
- `002_plancloser_backend.sql` — backend RPC foundation
- `003_plancloser_commands.sql` — commands and response flow
- `004_fix_pgcrypto_schema.sql` — crypto schema correction
- `005_secure_finalize_and_idempotency.sql` — locked/idempotent finalization
- `006_public_error_shapes.sql` — sanitized public errors
- `007_host_controls.sql` — owner controls
- `008_host_public_token.sql` — public-token host support
- `009_input_validation.sql` — validation
- `010_lazy_finalization.sql` — overdue lazy finalization
- `011_plan_defaults_and_validation.sql` — defaults and validation
- `012_guest_rate_limits.sql` — anonymous rate limits
- `013_scheduled_finalization.sql` — pg_cron finalization sweep
- `014_host_plan_list.sql` — owner dashboard listing

Edge Functions:

- `supabase/functions/guest-response/index.ts`
- `supabase/functions/plan-ics/index.ts`

Migration tooling uses the Supavisor Session Pooler on port 5432 because the direct database endpoint is unreachable from this machine over its IPv6 network path. Do not switch back to the direct endpoint without diagnosing connectivity first.

## Routes

The client-side router is in `src/main.tsx`.

Public routes:

- `/` — landing page
- `/how-it-works` — product explanation
- `/features` — feature overview
- `/blog` — article index
- `/blog/why-group-plans-fall-apart`
- `/blog/how-plancloser-chooses`
- `/blog/private-budget-voting`
- `/demo` — deterministic demonstration data, no account required
- `/p/:publicToken` — anonymous guest voting
- `/plan/:publicToken/confirmed` — confirmed plan
- `/privacy`
- `/terms`
- `/login` — organizer magic-link login

Organizer routes:

- `/create` — three-step plan creation flow
- `/app` — authenticated dashboard
- `/app/plans/:id` — authenticated plan management

Vercel serves the SPA fallback through `vercel.json`; preserve that behavior.

## Decision algorithm

The pure engine is in `src/decision-engine.ts`.

For every option:

```text
availabilityCount = guests who marked the option available
budgetCompatibleCount = guests whose private budget covers the option cost
fitCount = guests who are available AND whose private budget covers the cost
```

Winner priority:

1. highest `fitCount`
2. highest `availabilityCount`
3. highest `budgetCompatibleCount`
4. lowest estimated cost
5. lowest original sort order

No randomness, AI, opaque weighting, or client-submitted scores are allowed.

Zero responses produce `CLOSED_NO_RESPONSES` without a fabricated winner. If responses exist but nobody fits, the mathematically strongest option is still selected with an honest explanation.

## Authentication and environment

Environment variable names only — never put real values in this document:

```text
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
VITE_SUPABASE_ANON_KEY=       # legacy fallback name only
SUPABASE_SERVICE_ROLE_KEY=    # server/Edge Function only; never VITE_*
APP_URL=
FINALIZER_CRON_SECRET=        # privileged scheduled work only
```

Local file location:

`C:\Users\Fahd\Documents\Codex\2026-08-12\build-a-complete-production-quality-web\.env.local`

`.env.local`, database-password files, service-role keys, cron secrets, and other local secrets must remain ignored by Git. Never print their values.

The browser uses the publishable key in the `apikey` header. Do not send a `sb_publishable_...` value as `Authorization: Bearer ...`; only a real Supabase Auth JWT may use the Bearer header.

## Local commands

From the workspace root:

```powershell
npm install
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
```

The dev server normally opens at the Vite URL shown in the terminal, usually `http://localhost:5173/`.

Supabase helper examples:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\supabase-session-pooler.ps1 -Action migration-list
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\supabase-session-pooler.ps1 -Action lint
```

Do not push migrations automatically. Audit any new migration locally first, then ask for confirmation before changing the remote database unless the user has explicitly authorized the push.

## Test evidence

Previously recorded automated results:

- TypeScript: passed
- lint script: passed
- Vitest: 2 test files, 16 tests passed
- production build: passed
- remote migration state: `001`–`014` matched
- Supabase schema lint: passed
- Edge Functions: active and invalid-token errors sanitized
- guest rate limiting: verified with repeated invalid submissions
- real organizer/guest flow: persisted plan, three guests, secure edit, sanitized host summary, manual finalization, confirmed page, and ICS export verified
- ownership isolation and raw-budget privacy checks: passed
- 390px guest rendering: no horizontal overflow

Known verification boundary from `TEST_REPORT.md`: a timed runtime execution of the scheduled `pg_cron` job was not directly observed from this machine because direct `cron.job` SQL inspection was unavailable. The scheduled migration is applied and lazy finalization remains the fallback.

After any code change, rerun at minimum:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

For UI changes, also inspect desktop and 390px mobile in a browser and check console errors.

## Non-negotiable engineering rules

- Preserve the approved product direction unless the user explicitly requests a redesign.
- Do not replace real Supabase persistence with localStorage or fake demo state.
- Do not expose individual budgets to unauthorized clients.
- Do not trust client-submitted winners, scores, costs, ownership, or option relationships.
- Do not weaken RLS or bypass owner checks.
- Do not modify an already-applied migration; add a new migration when a schema change is genuinely required.
- Keep finalization server-side, deterministic, idempotent, and concurrency-safe.
- Keep guest voting account-free.
- Do not add pricing, billing, Stripe, chat, payments, social feeds, or AI decision-making.
- Use `apply_patch` for source edits.
- Never print or commit credentials.

## Recommended continuation sequence

1. Read this file plus `README.md`, `ARCHITECTURE.md`, `PRIVACY.md`, `SECURITY.md`, `DECISION_ENGINE.md`, `TEST_REPORT.md`, and `design-qa.md`.
2. Inspect the current workspace and preserve unrelated user changes.
3. Reproduce the issue or requested change locally before editing.
4. Make the smallest scoped change that satisfies the request.
5. Run typecheck, lint, tests, and production build.
6. Browser-check affected routes at desktop and 390px mobile sizes.
7. If deployment is requested, deploy through the existing Vercel project and verify the stable production URL.
8. Report exactly what was changed, what was executed, and what remains unverified.

## Useful documentation

- `README.md` — setup, architecture, Supabase, deployment
- `ARCHITECTURE.md` — frontend/backend/data boundaries
- `DECISION_ENGINE.md` — winner algorithm
- `PRIVACY.md` — budget privacy model
- `SECURITY.md` — RLS, token, rate-limit, and finalization protections
- `TEST_REPORT.md` — executed verification and limitations
- `design-qa.md` — visual QA status
- `implementation_plan.md` — original implementation plan
