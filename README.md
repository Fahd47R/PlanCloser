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

The npm test script runs the local unit tests. The production browser and security audit scripts in `scripts/` can use privileged or production configuration; review them before running.

## Backend and deployment

The Supabase source is under `supabase/`. It includes migrations 001–015, the dated migration for hardening public grants, and a later cleanup migration for closed plans. The two Edge Functions are `guest-response` and `plan-ics`. Production migration state and secret configuration must be checked before any backend release; this repository preparation did not change them.

Vercel deployment is currently performed with the Vercel CLI. This repository migration does not connect GitHub to Vercel or enable CI/CD. Read [ARCHITECTURE.md](ARCHITECTURE.md), [DEPLOYMENT.md](DEPLOYMENT.md), and [SECURITY.md](SECURITY.md) before changing backend or production configuration.

## Known limitations

- The automated npm test suite contains unit tests, not a full end-to-end suite.
- The production build currently reports a JavaScript chunk above Vite's 500 kB warning threshold.
- Historical audit reports describe the state at their recorded dates; re-check the current production project before relying on them.
