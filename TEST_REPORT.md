# PlanCloser test report

## Madinah curated venue catalog update (2026-10-25)

- Integrated the owner-provided 100-entry catalog into `src/curated-madinah-places.json` and the Madinah-only location discovery flow. Counts are 30 Coffee & Chill, 30 Casual Dining, 15 Nice Dinner, 15 Activities, and 10 Outdoor / Free.
- Madinah catalog searches and Smart Mix are local and do not call Supabase or Google. Other cities show a Madinah pilot / more cities coming soon notice and retain manual option entry. Near Me is explicitly marked coming soon because the submitted entries have no coordinates.
- The pasted “Source Link” column supplied publisher/source names but no direct URLs. These source names and checked dates are retained as submitted; venue identity, branch, address, hours, and price notes have not been independently verified. Price examples are only displayed as submitted notes and never become a plan estimate or price tier automatically. Hosts still enter the real per-person estimate themselves.
- Curated venue selection fills the option location/address and carries its name/category into the existing plan creation payload. Curated entries are stored as ordinary option metadata, not mislabeled as Google or OpenStreetMap results. No migration was added.
- The test suite covers all 100 entries, category totals, Madinah aliases, English/Arabic search, deterministic varied Smart Mix, catalog UI copy, and preservation of curated venue metadata. Current local run: `pnpm exec vitest run --pool=threads --maxWorkers=1 --no-isolate --no-file-parallelism` passed 16 files / 103 tests; `pnpm run typecheck`, `pnpm run lint`, and `pnpm run build` passed; `git diff --check` passed. Vite emitted the existing third-party `use client` directive warnings from Vercel Analytics and lucide-react.
- Browser/E2E rendering was not run. The existing Preview is not updated by these local edits, and no deployment was performed.
- This catalog update is local only. No staging or production project was accessed or changed, and no deployment was performed.

## Unified PlanCloser 2.0 verification (2026-10-25)

Checks for the current integrated working tree. Production was not modified, migrated, or deployed. A dedicated free-tier Supabase staging project was provisioned and used for database migrations and SQL integration testing; no Vercel deployment was created.

- `C:\\Users\\fahdr\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\node\\bin\\node.exe .\\node_modules\\typescript\\bin\\tsc --noEmit`: passed. The bundled Node runtime was used because `node`, `npm`, and `pnpm` are not on this shell's PATH.
- The same bundled `node.exe` with `.\\node_modules\\eslint\\bin\\eslint.js . --max-warnings=0`: passed.
- PowerShell set `TEMP`, `TMP`, and `TMPDIR` to the ignored `.tmp` directory, then ran the bundled `node.exe` with `.\\node_modules\\vitest\\vitest.mjs run --pool=threads --maxWorkers=1 --no-isolate --no-file-parallelism`: passed with process exit code 0, 15 files and 91 tests. The two added tests verify preview metadata never falls back to the production origin. The initial parallel/default-pool invocation failed before collecting tests due sandbox EPERM while renaming temporary files outside the workspace.
- The same bundled `node.exe` ran TypeScript `tsc --noEmit` and Vite `vite.js build`: passed. Vite emitted dependency `"use client"` module-directive warnings from `@vercel/analytics` and `lucide-react`.
- Staging `supabase/tests/release_a.sql`: passed against real PostgreSQL on the isolated Supabase staging database after the migration chain; transaction rollback left zero disposable plan rows.
- Staging schema checks: all 11 public application tables checked had RLS enabled; grant checks confirmed anon cannot execute host override or direct guest-response lookup while authenticated can execute the owner-scoped override RPC and service role can execute guest lookup.
- Staging Edge Functions `guest-response`, `place-search`, and `plan-ics` were deployed and reported ACTIVE (v1). Deployed endpoints were not HTTP-invoked from this environment.
- Staging Auth health endpoint returned the expected `No API key found` response when visited without a key, proving endpoint reachability only; anonymous sign-up, email recovery, and guest Edge Function HTTP journeys were not run.
- Production preview routing, social unfurling, and Google Places were not tested. No Vercel preview deployment was created; no Places key or approved provider billing was configured.
- Local browser E2E did not run: the browser rejected `http://127.0.0.1:4173/` with `ERR_CONNECTION_REFUSED` and sandbox socket access restrictions. CSS/component contract tests are not represented as rendered UI verification.
- `git diff --check`, `node --check api/plan-preview.js`, and parsing `vercel.json` with Node: passed after staging work. Git emitted only the existing LF-to-CRLF normalization warning for `supabase/functions/guest-response/index.ts`.

### Staging setup and real PostgreSQL verification (2026-10-25)

- Supabase free-tier staging project: `PlanCloser 2.0 Isolated Staging`, ref `etkbcgbhseyivfzjbdwu`, region `ap-southeast-2`, ACTIVE_HEALTHY, quoted `$0/month`. Existing project identified during inventory was treated as production and left unchanged.
- Applied migrations in order: 001–015; an isolated staging-only prerequisite reproducing the preexisting platform-managed `public.rls_auto_enable()` function/event trigger; 016 and dated migrations through 20261023113156; `20261025000000_release_a_core.sql`; `20261025110000_plancloser_2_unified_features.sql`; and forward fixes through `20261025125000_authorized_override_transition.sql`.
- The prerequisite in `supabase/tests/staging_prerequisites.sql` is a test bootstrap, not a deployable migration. It was needed because the existing database baseline contained a platform-managed RLS trigger absent from repository migration history. No production SQL was executed.
- SQL integration exposed and forward-fixed four backend defects: per-option Google/manual provider assignment in plan creation; authorized reopen of terminal plans through the lifecycle trigger; NULL-safe rejection of unauthorized direct terminal transitions; and authorized host override state transitions. SQL test fixtures were also corrected to respect existing plan-option lifecycle constraints.
- The SQL suite covered guest rate limit/load/edit paths, exact integer ties, overdue finalization, reopen and vote preservation, override authorization/audit, and unauthorized direct status mutations. It completed successfully and rolled back fixture rows.

### Not run / external verification pending

- Anonymous sign-up, email recovery/registered-email collision, and guest-response Edge HTTP flows were not exercised. The browser could reach the Supabase Auth health endpoint, but its evaluation sandbox does not expose `fetch`; the local shell could not resolve the Supabase host. No mailbox was designated for recovery tests.
- Google Geocoding/Places: no `GOOGLE_PLACES_API_KEY` and no approved billing configuration. Live venue results, quota behavior, provider content policy, and staging search are unverified.
- Vercel preview, dynamic preview route, and social unfurling: no preview configured; the connected Vercel project exposes production-target deployments and production-only Supabase environment variables. No deployment was created and no Vercel costs were incurred.
- The local browser could not access the local Vite server due sandbox socket restrictions; visual/mobile/RTL browser E2E remains unverified.
- The final lint/type/build/unit results above are local. Do not infer staging front-end journey, provider integration, email delivery, or production readiness from those results.

### Final live staging attempt (2026-10-25)

- Vercel account inspection reported `hobby`; official Vercel plan documentation describes Hobby as free with included usage limits and pausing after limit exhaustion. No billing was enabled. Existing `plancloser` Production variables were left unchanged. Two variables were added with target `preview` only: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, scoped to isolated staging. No service-role or other server credential was added.
- The Vercel Git deployment context returned no linked Git projects. A staging branch was pushed to the private GitHub repository at commit `1b55d04` (`codex/plancloser-final-staging-verification`); repository `main` was not changed. Vercel did not create an automatic deployment.
- Manual Preview deployment from that Git ref failed with Vercel API `400 incorrect_git_source_info`; creating an isolated `plancloser-staging` Git project failed with `400 repo_not_found`. This indicates the Vercel account's Git provider connection cannot resolve/access the private repository. No deployment or new Vercel project was created.
- A Browser Use request to navigate to the staging Supabase origin was declined by the user. Per the browser security response, no further browser, alternate-browser, raw network, shell, or indirect requests to that origin were attempted. No anonymous signup, email, guest Edge Function, Places request, or browser journey was executed in this final attempt.
- There is no staging URL, and no Vercel Preview target or social unfurl response was tested. The earlier staging SQL suite remains the only live application-backend integration evidence.
- Continuing live verification requires user-approved browser access to the origin and a Vercel-to-GitHub connection for the private repository (or another approved preview deployment path). Email recovery additionally requires a designated staging test mailbox and staging Auth email configuration. Live Google Places additionally requires a server-side key, provider restrictions/quotas, and explicit billing approval if charges apply.

### Local Vercel CLI Preview path (2026-10-25)

- The repository is on `codex/plancloser-final-staging-verification` at `cd7fd9a`; no `.vercel/project.json` or CLI auth file exists, and no `VERCEL_*` shell environment variables are set. `vercel` is not globally installed. `pnpm dlx vercel@65.2.0 --version` successfully ran Vercel CLI 65.2.0 from the bundled runtime package cache.
- `pnpm dlx vercel@65.2.0 whoami --format json` returned `loggedIn: false`, `linkedProject: null`. The connected Vercel account inspection independently identifies user `fahd47r`, team `team_Fzhfxp7LsLCYfDRGgl0PzsRz` (Hobby), and project `plancloser`, id `prj_XCyA2Dz6fYcSrSwBYSydxLCGojqU`.
- The requested no-Git command `pnpm dlx vercel@65.2.0 deploy --target=preview --non-interactive` exited 1 before upload/build with `No existing credentials found`. CLI also warned `--target` is deprecated; version 65.2.0 uses `--environment preview`. No `--prod` flag was used, no project was linked, and no Vercel deployment was created.
- `vercel link` was not run because the CLI is unauthenticated; linking without a verified CLI account would not be safe. The exact non-interactive link form after the owner authenticates is `pnpm dlx vercel@65.2.0 link --yes --team team_Fzhfxp7LsLCYfDRGgl0PzsRz --project prj_XCyA2Dz6fYcSrSwBYSydxLCGojqU`, followed by `pnpm dlx vercel@65.2.0 project inspect --non-interactive` to verify the binding. After rechecking Preview variables, deploy with `pnpm dlx vercel@65.2.0 deploy --environment preview --non-interactive`.
- Vercel's read-only environment inventory showed the two Preview variables (`VITE_SUPABASE_URL` and sensitive `VITE_SUPABASE_PUBLISHABLE_KEY`) scoped only to Preview; the URL is the staging project. The existing production variables remain Production-only. The inventory contained no service-role/database-password/SMTP variable. `src/lib/supabase.ts` has no hardcoded production Supabase URL and returns `null` when the URL/key are absent. No local `.env.local` file is present. An actual deployed bundle was not available for inspection.
- Corrected `api/plan-preview.js`: Preview canonical metadata now uses only `VERCEL_URL`; if absent it returns 503 before querying Supabase, even if `APP_URL` points at production. Production/development canonical behavior remains unchanged. Local regression tests cover both preview URL selection and the missing-preview-origin fail-closed path. No Supabase origin was contacted by these tests.
- The user-declined Supabase browser-origin permission remains in force. Do not invoke browser/Auth/Edge HTTP tests until the user grants renewed authorization. No email was sent and Google billing was not activated.

### Final Vercel CLI retry and connected-account recheck (2026-10-25)

- Rechecked the local CLI path without changing Vercel configuration. This shell could not resolve `registry.npmjs.org` (`ENOTFOUND`) while invoking the bundled `pnpm dlx`; no new CLI package was downloaded and no deployment command reached Vercel. The prior CLI run remains the actual deployment attempt and failed before upload/build with `No existing credentials found`.
- Read-only Vercel connector inspection again confirmed project `plancloser` (`prj_XCyA2Dz6fYcSrSwBYSydxLCGojqU`) in team `team_Fzhfxp7LsLCYfDRGgl0PzsRz`. Project framework is Vite; latest deployment is still Production. No Preview deployment URL exists in the project's deployment listing.
- The Preview environment inventory contains `VITE_SUPABASE_URL=https://etkbcgbhseyivfzjbdwu.supabase.co` and a Preview-scoped sensitive `VITE_SUPABASE_PUBLISHABLE_KEY`. The connector was queried without decryption, so the key's value/project association cannot be independently verified from this inventory. The two pre-existing Production-scoped variables remain separate. No service-role or database-password variable was listed. No environment variables were changed.
- `vercel link` remains blocked until the owner authenticates the CLI; `.vercel/project.json` remains absent. Do not use an API/source-upload deployment as a substitute here: the requested standard CLI route is blocked on CLI credentials, and an unverified Preview key should not be deployed. After authentication, bind only the verified project/team IDs, inspect the link, verify the Preview key against staging without printing it, then deploy with `--environment=preview` (never `--prod`).
- Production remained unchanged. The prior denial of browser access to the Supabase staging origin remains in force; no origin request, Auth operation, email, Edge Function HTTP test, or browser journey was attempted. No Google Places billing was activated.

### Owner-directed local connectivity check (2026-10-25)

- Ran `nslookup registry.npmjs.org` from the PlanCloser checkout. It timed out four times; the configured resolver was `127.0.0.1` and reported `Default servers are not available`. This environment therefore cannot currently resolve the npm registry.
- `Get-Command vercel` returned no installed CLI; `pnpm` is available through the bundled Codex runtime. `.vercel/project.json` is absent. No `vercel login`, link, install, or deployment was attempted because DNS must be restored before package retrieval or authentication can proceed.
- A read-only attempt to inspect Windows DNS adapters and the DNS Client service via `Get-DnsClientServerAddress`, `Get-NetAdapter`, and `Get-Service Dnscache` was blocked by the execution environment (`Access to a CIM resource was not available to the client`). The configured resolver cannot be diagnosed or changed from this environment.
- Manual next step: repair or reconnect the PC's DNS/network, rerun `nslookup registry.npmjs.org`, then perform the owner-controlled Vercel login and project selection from this checkout. Do not expose login credentials or tokens. Link only the existing `plancloser` project and deploy a Preview after validating the staging key.

### Owner-provided authenticated CLI output (2026-10-25)

- Owner authenticated Vercel CLI 65.2.0 as `fahd47r` on the Hobby team, then linked this checkout to the existing `plancloser` project. The local binding matched the expected project ID and team ID; `vercel project inspect` confirmed Vite and the correct project. No replacement project was created.
- `vercel env ls preview` listed exactly the two intended project variables, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, both Preview-only. The URL was truncated in the listing but a subsequent local regex check against the pulled file matched `https://etkbcgbhseyivfzjbdwu.supabase.co`.
- `vercel env pull .vercel\.env.preview.local --environment=preview` replaced the sensitive publishable-key value with `[SENSITIVE]`; its association with staging therefore remains unverified. The user's unexpected-variable guard threw, but PowerShell continued and later printed a generic success message. That message is not accepted as a pass. The follow-up names-only output showed the additional entries are Vercel/Turborepo build-system variables (`VERCEL*`, `NX_*`, `TURBO_*`), not extra project Supabase settings. The project-variable listing still showed only the two intended Preview Supabase entries.
- `vercel link` downloaded a fresh `VERCEL_OIDC_TOKEN` and created `.env.local`, adding it to `.gitignore`. Never print, paste, or commit that file/token.
- No `vercel deploy` command was run and there is still no Preview URL. Do not deploy until the variable-name discrepancy is understood and the configured publishable key is confirmed as the staging key. Production remained untouched; no Supabase-origin requests, emails, or Google billing occurred.

### Preview usability feedback and local correction (2026-10-25)

- The user supplied screenshots from `plancloser-2fanzmet5-fahd47rs-projects.vercel.app`. A read-only Vercel lookup found CLI deployment `dpl_FwecU6MDH1cLTSrAtUeMxAGsjFBE` in READY state; API `target` was null. The local corrections below have not been deployed to that URL.
- Source inspection confirmed `/create` was wrapped in `OrganizerGate`, so a Supabase auth/config error prevented the creation form from opening and was collapsed into “We couldn’t verify your session” with a misleading login CTA. `/create` now opens immediately without an account gate. `publish()` creates/reuses and verifies the organizer session before the idempotent owner-authorized RPC. Failure leaves the form/draft intact and reports that anonymous sign-ins must be enabled; there is no unauthenticated or client-supplied-owner fallback.
- Organizer gates for dashboard routes now share `ensureVerifiedOrganizerSession`; removed duplicate `getUser()` validation. Added tests for verified anonymous identity, unverified-session rejection, and the create-route contract.
- Homepage widget surface/border now use the requested petrol palette `#132a2e` / slate-teal border, including dark mode. Existing home headline, CTA, and overall brand remain by design; the 2.0 scope changes workflows and controls, not a wholesale site redesign.
- Local verification after changes: `pnpm exec vitest run --pool=threads --maxWorkers=1 --no-isolate --no-file-parallelism` passed 15 files / 93 tests; `pnpm run typecheck` passed; `pnpm run lint` passed with zero warnings; `pnpm run build` passed (Vite emitted existing third-party `use client` directive warnings). `git diff --check` passed. No browser E2E or staging Supabase Auth request was performed.
- `supabase/config.toml` sets `enable_anonymous_sign_ins = true`, but the hosted staging Auth provider setting is not verified. Supabase documents `anonymous_provider_disabled` when that setting is off. If that is the staged error, the provider must be enabled in the staging project's Auth settings; no production setting may be changed. See [Supabase anonymous sign-ins](https://supabase.com/docs/guides/auth/auth-anonymous) and [Auth error codes](https://supabase.com/docs/guides/auth/debugging/error-codes).
- The existing user-provided Preview key remains redacted by `vercel env pull`; its project association was not independently checked. User must deploy updated checkout with `vercel deploy --yes` only after confirming the stored publishable key is the staging project's key. Never run `--prod`; keep `.env.local` and OIDC token private.

## Historical production audit snapshot (2026-08-13)

The following original audit notes describe the earlier release state only. They do not verify Release A or the current production state.

### Historical local verification

- Clean dependency install from lockfile: passed after stopping the Windows process that held the Vite native binding.
- `npm run typecheck`: passed.
- `npm run lint`: passed with real ESLint and zero warnings.
- `npm test`: 2 files, **16/16 tests passed** (13 decision-engine tests and 3 ICS tests).
- `npm run build`: passed with Vite 8.2.1. Output: JS 486.13 KiB / 136.33 KiB gzip; CSS 50.21 KiB / 11.28 KiB gzip; two local Instrument Sans font files.
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- `npm audit --omit=dev --audit-level=moderate`: 0 vulnerabilities.

### Historical production API and security suite

`scripts/production-audit.mjs` passed **16/16 groups** using disposable production users and data:

1. Authentication and session verification
2. Plan creation and persistence
3. Ownership, authorization, and ID enumeration
4. Direct-table boundary and RLS
5. Input validation and edge cases
6. Guest submit, duplicate handling, and submit rate limit
7. Secure edit flow and edit rate limit
8. Open-plan budget privacy
9. Deterministic finalization, persisted winner/snapshot, and idempotency
10. Terminal-state immutability
11. Valid ICS export and line folding
12. Response capacity, small-cohort redaction, and closed-edit rejection
13. Cancelled-plan behavior
14. Lazy finalization
15. Genuine scheduled-cron finalization and idempotency
16. Token entropy, validation, and protected storage

Cleanup verification: **0 disposable audit users remained**.

### Historical production browser journey

`scripts/production-browser-audit.mjs` passed **7/7 checkpoints** on the live domain:

- Authenticated empty dashboard
- Create and publish a three-option SAR plan
- Unauthenticated mobile guest response
- Response edit after refresh without storing a raw budget
- Dashboard count, host summary, deadline extension, and session refresh
- Manual finalization, confirmed page, ICS download, and copy feedback
- Sensitive-network-field scan and browser console check

### Historical responsive and route matrix

`scripts/production-responsive-audit.mjs` passed **42/42 route/viewport checks**: 14 routes at 390x844, 768x1024, and 1440x1000. It covered landing, how it works, features, demo, blog index, all three posts, login, protected create/app redirects, privacy, terms, and 404. Results: no horizontal overflow, mobile menu keyboard/Escape behavior passed, **0 application console errors and 0 warnings**.

Production landing performance sample: 944 ms DOMContentLoaded/load, 10 resources, 378 KiB transferred (136 KiB JS, 12 KiB CSS, 200 KiB images), and 0 recorded layout shifts. This is a point-in-time headless sample, not a field-performance percentile.

Latest trust-focused landing pass verified live: the “Why this wins” example, use-case strip, Blog navigation, expanded article, and explicit privacy copy were present; 390px production rendering had no horizontal overflow (`scrollWidth=375`) and no console errors.

### Historical Supabase and deployment

- Migration `015` was applied additively. The final Supavisor session-pooler check shows remote/local `001`-`015` aligned.
- Final remote public-schema lint: `No schema errors found`. Direct endpoint attempts timed out first; the supported session-pooler helper completed both checks successfully.
- `guest-response` and `plan-ics` are ACTIVE at version 3.
- Final Vercel production deployment: `dpl_H1Md1UYaao17t9AymNxyMfXjUzjm`, aliased to `plancloser.vercel.app`.

### Historical production email verification

- Gmail custom SMTP was configured with sender `PlanCloser <plancloserofficial@gmail.com>`.
- The production `/auth/v1/otp` request was accepted and the message was delivered to the real mailbox.
- The live magic link was redeemed successfully; Supabase recorded an email-confirmed user and a real email-provider sign-in.
- Site URL is the production Vercel origin and the sole allowed redirect is the production `/app` callback.

### Historical unverified item

- Git commit-level comparison with the previous deployment: this workspace contains no `.git` metadata, so the comparison used source/config inspection and deployed asset fingerprints.

### Homepage and Arabic mobile feedback pass — 2026-10-25

Updated the information pages to render their How It Works, Features, and Blog card copy from explicit English/Arabic content, avoiding reliance on DOM text replacement for those arrays. Localized the homepage's use-case strip, feature showcase, example decision table, option times, table labels, and accessibility label. Added a visible compact EN/AR control to the mobile header, added a small 2.0 mark beside PlanCloser, and tightened the mobile decision story and results table. The homepage demo now inherits the site font, uses the same page background through transparency, displays clearer sample-only instructions, and isolates SAR prices for correct mixed-direction rendering.

Local verification after this pass:

- `pnpm run typecheck`: passed.
- `pnpm run lint`: passed with zero warnings.
- `pnpm exec vitest run --pool=threads --maxWorkers=1 --no-isolate --no-file-parallelism`: **95/95 tests passed** across 15 files.
- `pnpm run build`: passed. Rolldown emitted only third-party module-level `use client` directive warnings for Vercel Analytics and lucide-react.
- `git diff --check`: passed.

No deployment or live browser session was performed for this UI pass. The user shared a Preview screenshot from `plancloser-5bjvyr54s-fahd47rs-projects.vercel.app`; its build revision is unknown and it may predate these local changes. Mobile visual review should be repeated after the updated checkout is deployed, at narrow iPhone widths and in Arabic RTL.

### Homepage widget color correction — 2026-10-25

Follow-up to the Preview annotations: replaced the widget's separate forest green winner banner and emerald action/Yes accents with the same theme `--teal` used by the site primary buttons. The widget background remains transparent so the hero surface shows through. Added a CSS contract assertion that the Yes state, recommendation banner, and create button all use `var(--teal)`.

Verification after the correction: `pnpm run typecheck`, `pnpm run lint`, `pnpm exec vitest run --pool=threads --maxWorkers=1 --no-isolate --no-file-parallelism` (**95/95 passed**), and `pnpm run build` all passed. Build still emits third-party module-level `use client` directive warnings. No deploy or browser E2E was performed; the Preview screenshot still reflects whatever build was already deployed.

### Decision-story mobile arrow correction — 2026-10-25

Replaced the mobile connector chevron rotation with an explicit downward triangle, and overrode the desktop RTL arrow flipping on mobile. This keeps the vertical step order top-to-bottom in both English and Arabic. Added a CSS contract test for the RTL downward arrowhead.

Verification: typecheck, lint, build, and `pnpm exec vitest run --pool=threads --maxWorkers=1 --no-isolate --no-file-parallelism` (**96/96 passed**). Production build retains the same third-party directive warnings. Not deployed or browser-verified.

### Public guides redesign — 2026-10-25

Replaced the static Features and How It Works card walls with an interactive, keyboard-operable feature explorer and seven-step process explorer. Added category filters and practical takeaways to the Blog index, expanded all three guides with actionable sections and copyable group prompts, and provided Arabic copy for the new content. Added responsive and reduced-motion styling using the existing PlanCloser palette.

Latest local verification: typecheck, lint, and git diff --check passed; Vitest passed 106/106 tests across 16 files. pnpm run build passed with the existing third-party “use client” directive warnings. No deployment or rendered-browser review was performed because this sandbox’s browser could not connect to localhost; verify desktop, mobile, dark mode, and Arabic RTL in the next Preview.

### Reopened-plan finalization correction — 2026-10-25

Organizer actions failed after a plan had already been finalized and then reopened. The cause was the old unique index `finalization_runs_one_per_plan_idx`, which contradicted the 2.0 lifecycle that preserves each decision run while permitting a later close or host override. Added the forward-only migration `supabase/migrations/20261025212304_allow_multiple_finalization_runs.sql`: it removes that uniqueness restriction and adds a non-unique `(plan_id, finalized_at DESC)` history index. Existing audit rows are preserved. The migration was applied only to isolated staging project `etkbcgbhseyivfzjbdwu`; a read-only catalog query confirms the old index is absent and the replacement index exists.

Expanded `supabase/tests/release_a.sql` to verify finalize → reopen → finalize, terminal repeat idempotency, reopen → organizer override, decision history counts, and the override audit event. The complete script passed against staging PostgreSQL after applying the migration. Local verification: `node_modules/.bin/vitest.cmd run --no-file-parallelism --maxWorkers=1` passed **107 tests across 16 files**; TypeScript, ESLint, and Vite production build also passed in this workspace (the build retains existing third-party `use client` directive warnings). The browser automation connection did not complete a reliable post-fix click-through, so live UI confirmation remains outstanding. No Vercel deployment or production change was made.
