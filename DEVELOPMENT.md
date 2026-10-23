# Development guide

## Prerequisites

- Node.js 24 is recommended to match the Vercel project's configured runtime.
- npm and the committed `package-lock.json`.
- For the local Supabase stack, the Supabase CLI and Docker. The CLI is separate from this application's npm dependencies.

## Set up the frontend

From the repository root:

    npm ci
    Copy-Item .env.example .env.local

Edit `.env.local` and set:

- `VITE_SUPABASE_URL` — the Supabase project URL.
- `VITE_SUPABASE_PUBLISHABLE_KEY` — the browser-safe publishable key.

The app accepts `VITE_SUPABASE_ANON_KEY` as a legacy fallback when no publishable key is set. Never put a service-role key, database password, cron credential, or other privileged value in a `VITE_` variable. Vite compiles `VITE_` values into public JavaScript.

Start the development server with `npm run dev`.

## Project commands

- `npm run dev` starts Vite's local development server.
- `npm run typecheck` runs TypeScript without emitting files.
- `npm run lint` runs ESLint with warnings treated as errors.
- `npm test` runs Vitest once.
- `npm run build` runs typechecking and creates the production bundle in `dist/`.
- `npm audit --audit-level=moderate` checks the npm dependency tree.

The current automated test suite is unit-level. The scripts named `production-*` are separate audit utilities; inspect their targets and required credentials before running because they may contact production services or create test records.

## Local Supabase development

The repository includes the database migrations, function sources, and function configuration. It does not include production credentials or a database seed file.

After installing the Supabase CLI and Docker, start the local stack and apply the local migrations with the CLI. Use `supabase --help` and `supabase db --help` to confirm commands supported by the installed CLI version. Use `supabase migration new <descriptive-name>` for a new migration; do not rewrite migrations already applied elsewhere.

Before any command that targets a linked project, confirm the project reference and inspect migration status. Production database changes require explicit human approval. Local reset commands must target the local stack only.

For local Edge Function work, configure only disposable local credentials. The platform supplies `SUPABASE_URL` and the function API keys; `guest-response` additionally needs the server-side service-role key. `plan-ics` can use the publishable or legacy anon key and falls back to the request origin when `APP_URL` is absent. These values belong in Supabase's function secret store, not in committed files or browser environment variables.

## Coding conventions and product constraints

- Follow the existing React, TypeScript, CSS, and RPC patterns; keep changes focused.
- Preserve English and Arabic content, language selection, and right-to-left layout behavior.
- Keep individual budget values and token hashes inside protected database logic. Do not add them to browser DTOs, logs, analytics, or error messages.
- Use fabricated records only in tests or explicitly disposable local fixtures. Never present invented plans, votes, or budgets as real application data.
- Add or update unit tests for decision logic and serialization changes.
- Review migration policies and function grants alongside schema changes.

See [AGENTS.md](AGENTS.md) for agent-specific constraints and [SECURITY.md](SECURITY.md) for security boundaries.