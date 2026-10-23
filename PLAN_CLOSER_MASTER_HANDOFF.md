# PlanCloser — Master AI Handoff

Use this file as the source of truth when continuing PlanCloser with another AI.

## 1. Product identity

PlanCloser turns group indecision into a confirmed plan.

Core promise: **Stop discussing. Get a confirmed plan.**

An organizer creates a plan with two or three options. Guests open a public link without accounts, select the options that work, and privately provide a maximum comfortable budget. When voting closes, PlanCloser deterministically selects the strongest option and persists the result.

PlanCloser is not a chat app, social network, project manager, payment system, calendar replacement, or AI chatbot. Its job is decision clarity.

Contact: `plancloserofficial@gmail.com`

## 2. Current production

- Public URL: https://plancloser.vercel.app/
- Vercel project: `plancloser`
- Latest production deployment: `dpl_38QutSVnzBLaWh5McysFUgcETyGy`
- Latest preview deployment: `dpl_Cv3mKecrDN1S8LN3UDu4wpy1taW6`
- Supabase project ref: `wfocvdgubvpzqiyjshrq`
- Supabase migrations applied: `001` through `015`
- Edge Functions: `guest-response` v3 ACTIVE; `plan-ics` v3 ACTIVE
- Gmail sender: `PlanCloser <plancloserofficial@gmail.com>`

Never expose SMTP passwords, Supabase service keys, database passwords, cron secrets, or any other secret.

## 3. Repository and stack

Workspace:

`C:\Users\Fahd\Documents\Codex\2026-08-12\build-a-complete-production-quality-web`

Stack:

- Vite
- React
- TypeScript
- Supabase
- Vitest
- npm
- Vercel static hosting with SPA fallback

Important files:

- `src/main.tsx` — client-side router, pages, forms, host and guest flows
- `src/styles.css` — main styling and responsive rules
- `src/design-system.css` — shared design system and late visual overrides
- `src/account.css` — organizer/account styles
- `src/lib/supabase.ts` — Supabase client and auth header behavior
- `src/decision-engine.ts` — deterministic decision algorithm
- `src/decision-engine.test.ts` — decision-engine tests
- `supabase/functions/guest-response/index.ts` — anonymous submit/edit gateway
- `supabase/functions/plan-ics/index.ts` — confirmed-plan ICS export
- `supabase/migrations/001_plancloser.sql` through `015_*.sql` — database history
- `vercel.json` — SPA routing and security headers
- `design-qa.md` — visual QA record
- `SECURITY.md` — security boundaries and audit record
- `TEST_REPORT.md` — verification evidence and limitations
- `DEPLOYMENT.md` — production deployment operations

Preserve the Vite/React/Supabase architecture. Do not migrate to Next.js or replace real persistence with local state unless explicitly requested.

## 4. Product capabilities

### Organizer

- Magic-link login by email
- Session persistence through Supabase Auth
- Create a plan with title, description, location, two or three options, estimated costs, and a deadline
- Set a response limit
- Publish a secure guest invitation link
- View real plans in the dashboard
- View host summaries and respondent status
- Extend deadlines where valid
- Cancel plans where allowed
- Manually finalize plans
- View the confirmed result
- Export the confirmed plan as an ICS calendar file

### Guest

- Open a public invite without an account
- Enter a name
- Select one or more available options
- Enter a private maximum budget
- Submit a response
- Receive a response-saved confirmation
- Return to PlanCloser home from the confirmation screen
- Edit a saved response through a secure edit token
- Use the same invite until the plan closes
- Be blocked from editing after closure

### Decision result

- Automatically finalize overdue plans lazily when read
- Finalize through the scheduled cron sweep
- Support manual finalization
- Persist the winning option and an audit snapshot
- Show a confirmed-plan page publicly
- Keep finalization idempotent and concurrency-safe

### Public content

- Landing page `/`
- How it works `/how-it-works`
- Features `/features`
- Demo `/demo`
- Blog index `/blog`
- Blog posts:
  - `/blog/why-group-plans-fall-apart`
  - `/blog/how-plancloser-chooses`
  - `/blog/private-budget-voting`
- Privacy `/privacy`
- Terms `/terms`
- Organizer login `/login`

## 5. Route map

Public:

- `/`
- `/how-it-works`
- `/features`
- `/demo`
- `/blog`
- `/blog/why-group-plans-fall-apart`
- `/blog/how-plancloser-chooses`
- `/blog/private-budget-voting`
- `/p/:publicToken`
- `/plan/:publicToken/confirmed`
- `/privacy`
- `/terms`
- `/login`

Organizer:

- `/create`
- `/app`
- `/app/plans/:id`

The frontend router is in `src/main.tsx`. Vercel must preserve the SPA fallback in `vercel.json`.

## 6. Design system and approved visual direction

The approved direction is **Social Momentum**:

- warm, light canvas
- deep navy text
- PlanCloser teal accents
- amber secondary accents
- clear decision-story sections
- real activity imagery where available
- human avatars
- concise, confident copy
- focused options-to-confirmation narrative

Typography uses locally bundled Instrument Sans. Keep it professional and human; avoid generic AI-template styling.

Design requirements:

- maintain readable contrast; never dim primary copy
- use consistent spacing and card rhythm
- avoid unnecessary periods in display headlines
- no horizontal overflow at 390px, 768px, or 1440px
- visible focus states for keyboard users
- reduced-motion support
- no hover-only functionality
- every visible interactive control must do something real
- preserve the current logo treatment and footer structure
- do not redesign the approved UI without a specific request

The guest response confirmation must retain:

- response-saved state
- clear privacy reassurance
- **Go to PlanCloser home** action
- Edit response for real guest responses
- confirmed-plan preview action where applicable

## 7. Decision algorithm

The pure implementation is in `src/decision-engine.ts`.

For each option:

```text
availabilityCount = guests who selected the option
budgetCompatibleCount = guests whose private budget covers the option cost
fitCount = guests who are available AND whose private budget covers the option cost
```

Winner priority, in order:

1. Highest `fitCount`
2. Highest `availabilityCount`
3. Highest `budgetCompatibleCount`
4. Lowest estimated cost
5. Lowest original sort order

Rules:

- no randomness
- no AI weighting
- no client-submitted scores
- no client-submitted winners
- zero responses produce `CLOSED_NO_RESPONSES` without a fabricated winner
- if responses exist but nobody fits, select the mathematically strongest option and explain it honestly
- do not change the algorithm unless a confirmed bug is found

## 8. Supabase and security model

### Authentication

- Organizer auth uses Supabase magic links
- Site URL is `https://plancloser.vercel.app`
- Allowed production callback is `https://plancloser.vercel.app/app`
- Guests never need an account

### Authorization

- Organizer RPCs require a valid Supabase Auth user
- Ownership is enforced server-side
- Frontend route guards are convenience UX only
- RLS remains the real authorization boundary
- Do not weaken RLS or bypass ownership checks

### Guest security

- Public invite tokens are cryptographically random
- Edit and submission tokens are cryptographically random and stored as SHA-256 hashes
- Invalid tokens fail closed
- Cross-plan option injection is rejected
- Closed plans reject edits and new responses
- Anonymous requests pass through `guest-response`
- Submit/edit requests are rate-limited

### Private budgets — critical

Raw individual budgets must never reach:

- host UI
- public UI
- confirmed UI
- browser network responses
- page source
- client JavaScript
- serialized state
- console logs
- public or host RPC DTOs
- ICS output

Individual `fit_count` is also omitted from client DTOs because availability plus fit totals can allow differencing. Whole-cohort budget compatibility is only exposed when the privacy threshold is met. Full audit data remains protected in `finalization_runs`.

### Keys and environment variables

Browser-safe variables:

```text
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
VITE_SUPABASE_ANON_KEY=       # legacy fallback only
```

Server-only variables:

```text
SUPABASE_SERVICE_ROLE_KEY=
APP_URL=
FINALIZER_CRON_SECRET=
```

The browser must send the publishable key as `apikey`. Never send a `sb_publishable_*` value as a Bearer JWT. A Bearer header must contain a real Supabase Auth JWT.

## 9. Backend history

- `001_plancloser.sql` — base schema and policies
- `002_plancloser_backend.sql` — backend RPC foundation
- `003_plancloser_commands.sql` — commands and response flow
- `004_fix_pgcrypto_schema.sql` — crypto correction
- `005_secure_finalize_and_idempotency.sql` — locked/idempotent finalization
- `006_public_error_shapes.sql` — sanitized public errors
- `007_host_controls.sql` — owner controls
- `008_host_public_token.sql` — public-token host support
- `009_input_validation.sql` — input validation
- `010_lazy_finalization.sql` — overdue lazy finalization
- `011_plan_defaults_and_validation.sql` — defaults and validation
- `012_guest_rate_limits.sql` — anonymous rate limits
- `013_scheduled_finalization.sql` — pg_cron finalization sweep
- `014_host_plan_list.sql` — owner dashboard listing
- `015_*` — additive production hardening and privacy protections

Never rewrite already-applied migrations. Add a reviewed forward migration only when a schema change is genuinely required.

Migration tooling uses the Supavisor Session Pooler on port 5432 because the direct database endpoint is unavailable from this machine over its IPv6 path.

## 10. Edge Functions

### `guest-response`

- anonymous submit and edit gateway
- validates request shape and size
- validates token and option relationships
- enforces rate limits before protected RPC execution
- returns sanitized errors
- must not expose private budgets or token hashes

### `plan-ics`

- GET-only confirmed-plan export
- uses public confirmed-plan data only
- validates token length
- escapes control characters
- folds UTF-8 lines to 75 bytes
- sends `no-store` and `nosniff`
- uses `APP_URL` for production links where required

## 11. Local workflow

From the workspace root:

```powershell
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm audit --audit-level=moderate
```

After any source change, at minimum run:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

For UI changes, browser-check affected routes at 390px and desktop, and inspect console errors.

## 12. Deployment workflow

Use the existing Vercel project. Do not create a second project.

Recommended release path:

```powershell
npx vercel deploy --yes
npx vercel promote <preview-url> --yes
npx vercel alias set <production-artifact-url> plancloser.vercel.app
```

Then verify:

- `https://plancloser.vercel.app` returns HTTP 200
- canonical and Open Graph URLs use the production origin
- sitemap uses the production origin
- `/create` and `/app` redirect unauthenticated visitors to `/login`
- guest submit/edit works
- confirmation page works
- ICS works
- no raw budgets appear in browser responses
- responsive layouts have no horizontal overflow
- console has zero unexplained errors/warnings

Deploy Edge Functions only after local validation:

```powershell
npx supabase functions deploy guest-response --no-verify-jwt
npx supabase functions deploy plan-ics --no-verify-jwt
```

## 13. Verification history

Current verified results:

- TypeScript typecheck: passed
- ESLint: passed with zero warnings
- Vitest: 16 tests passed across 2 files
- Production build: passed
- Production public smoke test: HTTP 200
- Production mobile/tablet/desktop smoke test: passed
- Browser console: no application errors or warnings in tested routes
- Responsive overflow: none at 390px, 768px, and 1440px
- Guest response confirmation: verified locally, preview, and production
- Home button after response: verified navigates to `/`
- Magic-link login and email-sent UX: verified
- Owner isolation: verified
- Invalid guest/edit tokens: rejected
- Raw budget privacy: verified
- Finalization persistence and confirmed page: verified
- ICS endpoint: verified
- Rate limiting: verified

Known boundary:

- A timed live observation of the scheduled `pg_cron` execution was not directly available from the local machine. The migration is applied and lazy finalization remains the fallback.

## 14. Non-negotiable rules for future AI work

1. Preserve working Supabase persistence.
2. Preserve RLS and owner checks.
3. Never expose raw budgets, token hashes, service keys, or SMTP credentials.
4. Do not change the deterministic decision algorithm without a confirmed bug.
5. Do not rewrite applied migrations.
6. Do not replace guest voting with account creation.
7. Do not add billing, payments, chat, social feeds, or unrelated AI features.
8. Make the smallest scoped change that solves the request.
9. Use `apply_patch` for source edits.
10. Run typecheck, lint, tests, and build after changes.
11. Browser-test affected flows at mobile and desktop sizes.
12. Deploy through the existing Vercel project only when explicitly requested.
13. Report evidence, not vague claims.

## 15. Suggested continuation prompt

```text
You are continuing development on PlanCloser. Read PLAN_CLOSER_MASTER_HANDOFF.md first, then inspect the existing repository. Preserve the Vite + React + TypeScript + Supabase architecture, real persistence, RLS, private-budget security, guest account-free flow, and deterministic finalization algorithm. Reproduce the requested issue locally, make the smallest safe change, run typecheck, lint, tests, and build, browser-test affected routes at mobile and desktop sizes, and report exactly what changed and what remains unverified. Never expose secrets or rewrite applied migrations.
```

## 16. Existing reference documents

- `AI_HANDOFF.md`
- `README.md`
- `ARCHITECTURE.md`
- `DECISION_ENGINE.md`
- `PRIVACY.md`
- `SECURITY.md`
- `TEST_REPORT.md`
- `PRODUCTION_AUDIT.md`
- `DEPLOYMENT.md`
- `design-qa.md`
- `implementation_plan.md`
