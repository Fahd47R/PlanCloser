# PlanCloser — Complete AI Handover

Read this document before changing the project. It describes the current product, architecture, production services, security boundaries, verification evidence, and the safest way to continue.

## 1. Product

PlanCloser solves group decisions, not calendars.

Core promise: **Stop discussing. Get a confirmed plan.**

An organizer creates an activity with two or three candidate options. Guests open a public invitation without accounts, select the options that work, and privately enter their maximum comfortable budget. When voting closes, the server chooses the option with the strongest combined availability and budget fit, persists the result, and exposes one confirmed-plan page.

PlanCloser is not a chat app, social network, project manager, payment system, subscription product, calendar replacement, or AI decision-maker.

## 2. Current production state

- Production URL: https://plancloser.vercel.app/
- Vercel project: `plancloser`
- Supabase project ref: `wfocvdgubvpzqiyjshrq`
- Remote migrations applied: `001` through `015`
- Active Edge Functions: `guest-response`, `plan-ics`
- Latest deployment made during the current handover pass: `dpl_2Qo8njrBg3D33VeDejFUsHXuyTUZ`
- Stable production alias points to the latest deployment.

Never expose or print Supabase passwords, service-role keys, cron secrets, SMTP credentials, or any `.env.local` values.

## 3. Workspace and stack

Workspace:

`C:\Users\Fahd\Documents\Codex\2026-08-12\build-a-complete-production-quality-web`

Stack:

- Vite 8
- React 19
- TypeScript 6 with strict checking
- Supabase JS
- Supabase Postgres/Auth/Edge Functions
- Vitest
- ESLint
- Vercel static hosting with SPA fallback
- npm/package-lock.json

This is intentionally a Vite/React application, not Next.js. Preserve this architecture unless a future request explicitly authorizes migration.

## 4. Important files

- `src/main.tsx` — client-side router, pages, navigation, language system, organizer flow, guest flow, demo data, host UI
- `src/design-system.css` — design tokens, shared components, responsive styles, language-picker styles, late visual overrides
- `src/styles.css` — base/legacy application styles
- `src/account.css` — account and organizer UI styles
- `src/lib/supabase.ts` — Supabase client and auth-header behavior
- `src/decision-engine.ts` — pure deterministic decision engine
- `src/decision-engine.test.ts` — decision-engine tests
- `supabase/functions/guest-response/index.ts` — anonymous submit/edit gateway
- `supabase/functions/plan-ics/index.ts` — confirmed-plan ICS endpoint
- `supabase/migrations/001_plancloser.sql` through `015_*.sql` — applied database history
- `vercel.json` — SPA fallback and security headers
- `design-qa.md` — approved visual QA record
- `SECURITY.md` — security model and audit notes
- `TEST_REPORT.md` — historical verification evidence
- `DEPLOYMENT.md` — deployment operations
- `README.md` — setup overview

The repository currently has no usable `.git` metadata at its root. Preserve files carefully and do not assume git history is available locally.

## 5. Routes

Public routes:

- `/` — landing page
- `/how-it-works` — product explanation
- `/features` — feature overview
- `/blog` — article index
- `/blog/why-group-plans-fall-apart`
- `/blog/how-plancloser-chooses`
- `/blog/private-budget-voting`
- `/demo` — deterministic no-account demo
- `/p/:publicToken` — anonymous guest voting
- `/plan/:publicToken/confirmed` — public confirmed plan
- `/privacy`
- `/terms`
- `/login` — organizer magic-link login

Organizer routes:

- `/create` — plan creation flow
- `/app` — authenticated dashboard
- `/app/plans/:id` — authenticated plan management

The client router is in `src/main.tsx`. Vercel must continue serving the SPA fallback from `vercel.json`.

## 6. Backend and privacy model

Supabase is authoritative. Do not replace persisted state with localStorage or fake frontend state.

Implemented backend behavior:

- organizer magic-link authentication
- owner-scoped plan creation and management
- persisted plans and options
- anonymous guest voting
- secure guest edit tokens stored hashed
- cross-plan option/response relationship validation
- sanitized host/public DTOs
- server-only private budget evaluation
- deterministic finalization and audit snapshots
- idempotent manual, lazy, and scheduled finalization paths
- anonymous submit and edit rate limiting
- confirmed-plan data access
- ICS calendar export
- RLS and organizer ownership isolation

Critical invariant: raw `responses.private_budget_max_minor` and edit-token hashes must never reach host browsers, guest browsers, public RPC responses, HTML, or client bundles. A host may see aggregate compatibility, never a person-to-budget mapping.

The publishable Supabase key is browser-safe and must be sent as an `apikey` value. A `sb_publishable_...` key must not be sent as `Authorization: Bearer ...`; Bearer is reserved for a real authenticated user JWT.

## 7. Database migrations

- `001_plancloser.sql` — base schema, tables, foreign keys, indexes, and RLS foundation
- `002_plancloser_backend.sql` — backend RPC foundation
- `003_plancloser_commands.sql` — plan/response command flow
- `004_fix_pgcrypto_schema.sql` — crypto/schema correction
- `005_secure_finalize_and_idempotency.sql` — safe finalization
- `006_public_error_shapes.sql` — sanitized public errors
- `007_host_controls.sql` — owner controls
- `008_host_public_token.sql` — host public-token support
- `009_input_validation.sql` — validation and constraints
- `010_lazy_finalization.sql` — overdue-plan fallback
- `011_plan_defaults_and_validation.sql` — defaults and validation
- `012_guest_rate_limits.sql` — anonymous rate limiting
- `013_scheduled_finalization.sql` — pg_cron sweep
- `014_host_plan_list.sql` — dashboard listing
- `015_*` — additive production hardening/current schema additions

Do not edit an already-applied migration. Create a reviewed forward migration if a schema change is needed. Audit locally before applying remotely.

Database CLI connectivity from this machine uses Supabase Supavisor Session Pooler on port 5432 because the direct database endpoint had an unreachable IPv6 network path. Do not switch back to the direct endpoint casually.

## 8. Decision algorithm

For each option:

```text
availabilityCount = guests who marked the option available
budgetCompatibleCount = guests whose private budget covers the option cost
fitCount = guests who are both available and within budget
```

Winner priority:

1. highest `fitCount`
2. highest `availabilityCount`
3. highest `budgetCompatibleCount`
4. lowest estimated cost
5. lowest original sort order

No AI, randomness, opaque weighting, or client-submitted winner is allowed.

Zero responses produce `CLOSED_NO_RESPONSES` without a fabricated winner. If responses exist but nobody fits, select the mathematically strongest option and explain honestly that not everyone fits.

## 9. Environment and secrets

Local environment file:

`C:\Users\Fahd\Documents\Codex\2026-08-12\build-a-complete-production-quality-web\.env.local`

Variable names only:

```text
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
VITE_SUPABASE_ANON_KEY=       # compatibility fallback only
SUPABASE_SERVICE_ROLE_KEY=    # server/Edge Function only
APP_URL=
FINALIZER_CRON_SECRET=        # privileged scheduled work only
```

Only safe public browser values may use the `VITE_` prefix. Never put service-role keys, database passwords, SMTP passwords, or cron secrets in a `VITE_*` variable.

`.env.local`, `.supabase-db-password`, generated Vercel environment files, and secret files must remain ignored. Never put their values in this handover or in source code.

## 10. Language system

The site supports English and Arabic through the language picker in the nav and mobile menu.

- English: `lang="en"`, `dir="ltr"`
- Arabic: `lang="ar"`, `dir="rtl"`
- preference persists under `localStorage` key `plancloser-language`
- the picker itself is locked to `direction: ltr` so its `EN → AR` visual order does not reverse inside an RTL page
- the active thumb moves between the two segments
- the mobile picker expands to a larger touch-friendly control
- route changes preserve the selected language

Translation implementation is in `src/main.tsx` (`ARABIC_TRANSLATIONS`, `translateDocument`, `useLanguage`, `LanguageToggle`) with explicit Arabic/English conditionals in important UI components. If adding a new visible string, add both language versions explicitly or add a safe translation entry. After language changes, test both directions; stale text-node translations are a known class of regression.

## 11. Latest verification evidence

The latest live QA pass checked the production domain using desktop and mobile browser viewports.

Desktop:

- 1440px viewport
- English and Arabic modes
- `/`, `/how-it-works`, `/features`, `/blog`, all three articles, `/demo`, `/privacy`, `/terms`
- correct `lang` and `dir`
- no horizontal overflow
- no English leakage in Arabic mode
- no Arabic leakage in English mode

Mobile:

- 390px viewport
- same route matrix
- mobile navigation opened and tested
- mobile language picker inspected
- English and Arabic switching tested from inside the mobile menu
- no horizontal overflow
- no language leakage

Browser console:

- 0 errors
- 0 warnings during the QA pass

Local checks after the latest language-picker fixes:

- `npm run typecheck` — passed
- `npm run lint` — passed
- `npm run build` — passed

Historical backend evidence is in `TEST_REPORT.md`. It records real authentication, persistence, guest response/editing, privacy, authorization, finalization, ICS, rate limiting, migration, schema lint, and responsive audit results. The report also records the historical limitation that direct cron SQL inspection was unavailable from the machine; the scheduled migration is applied and lazy finalization remains the fallback.

## 12. Local commands

From the workspace root:

```powershell
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
```

For a production-style local preview:

```powershell
npm run build
npx vite preview
```

Supabase helper examples:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\supabase-session-pooler.ps1 -Action migration-list
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\supabase-session-pooler.ps1 -Action lint
```

Do not push migrations automatically. Require explicit authorization before changing the remote database unless the user has already clearly authorized that exact operation.

## 13. Deployment procedure

Use the existing linked Vercel project. Do not create a second project.

```powershell
npx vercel deploy --yes
npx vercel promote <preview-url> --yes
```

For a direct production deployment when explicitly requested:

```powershell
npx vercel --prod --yes --scope fahd47rs-projects
npx vercel alias set <deployment-url> plancloser.vercel.app --scope fahd47rs-projects
```

After deployment:

1. Confirm the stable URL returns HTTPS 200.
2. Test English and Arabic at 390px, 768px, and 1440px.
3. Check the browser console.
4. Verify auth redirects remain correct.
5. Verify no secrets entered the client bundle.
6. Run the relevant backend/API audit if backend code changed.

For rollback, reassign the production alias to the last known-good Vercel deployment. Never rewrite or delete applied Supabase migrations to roll back an application change.

## 14. Safe continuation checklist

Before editing:

1. Read this file, `README.md`, `ARCHITECTURE.md`, `PRIVACY.md`, `SECURITY.md`, `DECISION_ENGINE.md`, `TEST_REPORT.md`, `DEPLOYMENT.md`, and `design-qa.md`.
2. Inspect the current source and environment variable names without printing secret values.
3. Reproduce the issue in the browser before changing code.
4. Preserve the approved visual language and real Supabase behavior.

After editing:

1. Run typecheck, lint, tests, and build.
2. Test the affected route in English and Arabic.
3. Test desktop and 390px mobile, especially the mobile menu and language picker.
4. Check for horizontal overflow and console errors.
5. Deploy only when requested and verify the production alias.
6. Report exactly what was tested and what remains unverified.

## 15. Non-negotiable rules

- Never expose raw individual budgets.
- Never weaken RLS or ownership checks.
- Never trust client-submitted winner, score, price, option ownership, or deadline state.
- Keep finalization server-side, deterministic, idempotent, and concurrency-safe.
- Keep guests account-free.
- Do not add pricing, billing, Stripe, chat, payments, social feeds, or AI decision-making.
- Do not replace Supabase persistence with localStorage.
- Do not modify applied migrations; add a forward migration when necessary.
- Use `apply_patch` for source edits.
- Never print or commit credentials.
