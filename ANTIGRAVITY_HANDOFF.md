# Antigravity handoff — unified PlanCloser 2.0

Please independently verify this repository's complete integrated PlanCloser 2.0 implementation. Inspect the actual source, database migrations, configuration, tests, and rendered UI; do not rely on this summary. Do not deploy or apply production migrations.

## Scope to verify

1. Frictionless anonymous plan creation, owner-scoped/idempotent publication, same-identity verified email recovery, registered-email collision behavior, and the documented browser-storage loss limitation.
2. Existing homepage headline and Start a plan CTA preserved, with the compact interactive widget replacing the old static graphic directly below the CTA; verify both the `Reset demo` and `Start a real plan` actions. Check 320/390px and desktop layouts, English/Arabic RTL, reduced motion, keyboard use, single slider, one selected vote style per row, and no writes to live voting APIs.
3. Real creation of two through five options; Free/~35/~65/~100+/custom prices, blank-price validation, supported currency behavior, and old-plan compatibility.
4. Organizer controls: early/overdue close, confirmed-plan reopen for 24 hours with preserved/editable votes, future valid-option override, server authorization, audit events, and accurate public decision-source labeling.
5. TypeScript/PostgreSQL integer decision parity (Yes 5, Maybe 3, No 0), hard No behavior, eligibility, deterministic tie ordering, and exact 18 Yes versus 12 Yes + 10 Maybe regression.
6. Budget privacy across RLS, guest/public/host/finalization RPC responses, logs, metadata, small groups, and repeated queries.
7. Guest duplicate protection, edit-token restoration, submit/edit/load rate limits, closed-plan behavior, note validation/visibility, and CORS preflight.
8. WhatsApp invite/reminder text uses the real plan URL and actual response/expected-participant fields; bot-only preview metadata and human SPA route; no self-fetch; no private data.
9. Light/dark visual consistency and Arabic RTL across homepage, creation, guest, host, results, and discovery.
10. Real optional Google Geocoding/Places discovery, Near Me permission, category search, manual fallback, actual provider results, Smart Mix diversity, price-not-available handling, place-ID retention only, content re-fetch, attribution, billing/rate protection, and outage behavior.
11. Sponsored placements are off by default, separately labeled, private-configured, absent from Smart Mix ranking, and isolated from decision logic; verify there are no active fake sponsors or billing flows.
12. Unified deployment runbook, environment requirements, backup/migration ordering, rollback, and no production changes made.

## Important files

- UI/application: `src/main.tsx`, `src/components/home-decision-widget.tsx`, `src/home-widget-model.ts`, `src/components/place-discovery.tsx`, `src/places.ts`, `src/design-system.css`
- Decision/auth/sharing: `src/decision-engine.ts`, `src/organizer-auth.ts`, `src/sharing.ts`
- Database: `supabase/migrations/20261025000000_release_a_core.sql`, `supabase/migrations/20261025110000_plancloser_2_unified_features.sql`, `supabase/tests/release_a.sql`
- Edge functions: `supabase/functions/guest-response/`, `supabase/functions/place-search/`, `supabase/functions/plan-ics/`
- Metadata/routing: `api/plan-preview.js`, `vercel.json`, `index.html`
- Security/operations: `SECURITY.md`, `ARCHITECTURE.md`, `DEPLOYMENT.md`, `TEST_REPORT.md`

## Evidence and known limits

Local verification now reports TypeScript and ESLint passing, Vitest passing 15 files / 91 tests with exit code 0, and a Vite production build passing. Two new tests cover Preview metadata selecting the Vercel deployment origin and failing closed when it is absent. The successful Vitest invocation uses `.tmp`, one worker thread, `--no-isolate`, and `--no-file-parallelism` as documented in `TEST_REPORT.md`; the initial parallel/default-pool invocation failed before test collection due sandbox temp-file rename EPERM. `supabase/tests/release_a.sql` passed against real PostgreSQL in isolated Supabase staging after forward fixes. The SQL suite rolled back and a follow-up count found zero fixture plans. All 11 exposed public application tables had RLS enabled in the read-only post-check, and the checked function grants matched the expected anon/authenticated/service-role boundaries.

A free-tier Supabase project `PlanCloser 2.0 Isolated Staging` (`etkbcgbhseyivfzjbdwu`, `ap-southeast-2`) was provisioned at a `$0/month` quote. Applied migration history: repository migrations 001–016 and dated migrations through 20261023113156, both PlanCloser 2.0 migrations, and forward fixes through `20261025125000_authorized_override_transition`. `supabase/tests/staging_prerequisites.sql` recreates a preexisting platform-managed RLS function/event trigger only for staging test setup; it is not a migration. Real integration testing found and fixed plan-option provider assignment and authorized reopen/override trigger handling, including a NULL-safe authorization guard. Production was only inspected read-only and was not modified, migrated, or deployed.

Staging Edge Functions `guest-response`, `place-search`, and `plan-ics` are ACTIVE v1, but no HTTP function invocation was completed. The Auth health URL was reachable in a prior turn without an API key; the latest Browser Use request for the staging Supabase origin was declined by the user, and no alternate route was used afterward. Anonymous signup, email recovery, guest response load/edit/submit, and live social previews therefore remain unverified. No test mailbox was designated. Google Places remains unverified because there is no API key or approved billing configuration.

Vercel account inspection reported the free Hobby plan; its official plan documentation says included limits are enforced by pausing usage rather than usage-overage billing. Preview-only staging Supabase URL and publishable-key variables were added to the existing `plancloser` project; Production variables remain unchanged. A staging branch was pushed at commit `cd7fd9a`, but Vercel reports no linked Git projects. The local CLI 65.2.0 was obtained via bundled `pnpm dlx`; `whoami` reported `loggedIn: false` and `linkedProject: null`. A standard local-source Preview deploy failed before upload/build with `No existing credentials found`. No project was linked and no deployment or separate Vercel project was created; there is no staging URL. Manual Git-source deployment remains unavailable (`incorrect_git_source_info` / `repo_not_found`). The local browser could not reach Vite (`ERR_CONNECTION_REFUSED` / sandbox socket restriction); the widget is verified by component/model tests and source inspection, not rendered browser E2E.

The app has no production Supabase URL fallback in its browser client; the client is uninitialized when URL/key are missing. Vercel's environment inventory shows only staging URL/key on Preview and the existing variables on Production, with no service-role key. `api/plan-preview.js` was hardened so Preview canonical links use only `VERCEL_URL` and fail closed if missing; tests confirm it ignores a production `APP_URL`. Vercel CLI cannot link/deploy until the owner completes `vercel login`; once authenticated, use the exact project/team IDs and Preview deploy commands in `TEST_REPORT.md`. Do not use `--temporary` because it would not inherit the project's staging-only environment variables.

The current Supabase SPA persists anonymous authentication in browser storage, not an HttpOnly cookie. Clearing browser storage before email verification can orphan anonymous-owner access. Existing-email recovery is rejected rather than transferring ownership. Google content is not persisted beyond Place IDs; production enablement requires a restricted Google API key, quota/billing controls, and provider-policy review. Protected Vercel previews can block link unfurlers before app routing. Staging DB integration is verified, but complete application staging verification remains conditional on an authorized Vercel-to-GitHub connection, a staging Preview deployment, user-approved browser access to the staging origin, Auth email test mailbox/provider configuration, Edge Function HTTP tests, live provider setup, and browser E2E access.

## Requested verification report

For each of the 12 areas above, mark COMPLETE / PARTIAL / BLOCKED with direct code/test/deployment evidence. Reproduce any defect found. Verify migrations on an isolated database restored from the current schema and inspect migration history before suggesting any changes. Report test commands/results honestly, identify external checks still outstanding, and explicitly confirm that no production deployment or migration was performed.
