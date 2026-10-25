# PlanCloser

PlanCloser helps groups turn outing discussions into confirmed plans. Organizers create options, guests submit availability and private budget preferences without accounts, and the application confirms a suitable option when voting closes.

Production: https://plancloser.vercel.app

Contact: plancloserofficial@gmail.com

## Features

- English and Arabic interface with right-to-left layouts.
- Organizer magic-link authentication and owner-scoped plan controls.
- Public guest invitations for availability and budget responses.
- Server-side validation and deterministic plan finalization.
- Calendar export for confirmed plans.

Individual budgets and token hashes stay in protected database logic. The browser receives sanitized DTOs and aggregate budget compatibility only when the cohort privacy threshold is met.

## Technology

- React 19, TypeScript 6, and Vite 8.
- Supabase Auth, Postgres, Row Level Security, RPCs, and Edge Functions.
- Vercel for the static frontend deployment.
- npm with the committed package lockfile.

## Project layout

- `src/main.tsx` — application UI and client flows.
- `src/lib/supabase.ts` — browser Supabase client configuration.
- `src/decision-engine.ts` — deterministic decision logic and unit tests.
- `src/styles.css`, `src/account.css`, `src/design-system.css` — interface styles.
- `public/` — static runtime assets and theme initialization.
- `source-assets/` — original image assets used to prepare the runtime WebP files.
- `supabase/migrations/` — database schema, policies, RPCs, validation, and maintenance migrations.
- `supabase/functions/` — guest response and calendar Edge Functions.
- `scripts/` — local helpers and production audit utilities.

Generated screenshots and reports under `output/` and `design-qa/` are not runtime inputs and are excluded from Git.

## Local development

Use Node.js 24 for parity with the current Vercel project. From the project root:

    npm ci
    Copy-Item .env.example .env.local
    npm run dev

Set the public Supabase project URL and publishable key in `.env.local`. The legacy `VITE_SUPABASE_ANON_KEY` variable is supported as a fallback. Vite-prefixed values are included in browser assets, so only browser-safe configuration belongs in those variables.

See [DEVELOPMENT.md](DEVELOPMENT.md) for setup, commands, and local Supabase guidance.

## Verification

    npm run typecheck
    npm run lint
    npm test
    npm run build
    npm audit --audit-level=moderate

`npm test` runs the local unit, Edge Function handler, decision logic, preview routing, and migration contract tests. SQL integration checks live in `supabase/tests/release_a.sql`; run them only against a disposable local database after `supabase db reset`, for example `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -v ON_ERROR_STOP=1 -f supabase/tests/release_a.sql`. The script wraps its fixtures in a transaction and rolls them back. Production browser and security audit scripts in `scripts/` can use privileged or production configuration; review their targets before running.

## Backend and deployment

The Supabase source is under `supabase/`. It includes the existing migrations, Release A migration `20261025000000_release_a_core.sql`, and additive PlanCloser 2.0 migration `20261025110000_plancloser_2_unified_features.sql`. Edge Functions are `guest-response`, `plan-ics`, and `place-search`. The optional venue provider requires `GOOGLE_PLACES_API_KEY` as a Supabase Function secret; sponsorship stays disabled unless `ENABLE_SPONSORED_PLACES=true` and approved featured-location rows are configured. Google Place IDs are retained; other Google Places content is fetched on demand and not persisted. Production migration history, database backup state, and secret configuration must be checked before any backend release; this work did not change them.

The complete unified rollout and rollback procedure is in [DEPLOYMENT.md](DEPLOYMENT.md). It covers the entire feature scope and must be performed once, after independent verification and explicit owner authorization.

Vercel deployment is currently performed with the Vercel CLI. This repository migration does not connect GitHub to Vercel or enable CI/CD. Read [ARCHITECTURE.md](ARCHITECTURE.md), [DEPLOYMENT.md](DEPLOYMENT.md), and [SECURITY.md](SECURITY.md) before changing backend or production configuration.

## Known limitations

- The automated npm test suite contains unit tests, not a full end-to-end suite.
- The current production build emits dependency module-directive warnings from `@vercel/analytics` and `lucide-react`; it completes successfully.
- Historical audit reports describe the state at their recorded dates; re-check the current production project before relying on them.
