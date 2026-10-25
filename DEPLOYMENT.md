# Deployment guide

## Observed production state (2026-10-23)

- Public production URL: https://plancloser.vercel.app
- Vercel project: `plancloser`, framework `vite`, configured Node runtime `24.x`.
- The local `.vercel` project link resolves to the same Vercel project. `.vercel/` is local configuration and is excluded from Git.
- Vercel reports the latest production deployment as READY and its source as CLI, with no Git source metadata. The migration did not create a deployment or alter Vercel settings.
- A fresh build from this source produced `index-D9TcIHgE.js` and `index-Bd6agl0G.css`, matching the assets referenced by the live production page.

The Vercel API project response did not list `plancloser.vercel.app` among that project's aliases, although the public URL served the matching application bundle. Verify the alias and project mapping in the Vercel dashboard before enabling Git-based or automated deployments.

## Manual release procedure

1. Install dependencies from the lockfile and run typecheck, lint, unit tests, dependency audit, and production build.
2. Review database changes as new forward migrations. Check the remote migration ledger before applying any migration; never rewrite an already-applied migration.
3. Deploy changed Edge Functions only after reviewing their authentication, token checks, and secret usage. The repository config sets `verify_jwt = false` for both public-token flows, so the functions must retain their own validation.
4. Create a Vercel preview from the project root with the Vercel CLI. Do not use the production flag for this step.
5. Smoke-test that exact preview with the relevant public and organizer flows.
6. Promote only the verified preview to production after explicit approval. Check the installed CLI help for current command syntax before running release commands.
7. Verify the production alias, response headers, and application flows after promotion.

This migration does not deploy, promote, change production databases or authentication, or connect Vercel to GitHub. Keep those operations manual until the owner chooses a CI/CD design.

## Unified PlanCloser 2.0 deployment plan (not executed)

This is one coordinated rollout for the complete feature scope. It is a runbook only; no command below was run against production. Deployment requires successful independent verification and explicit owner authorization.

### Staging verification status (2026-10-25)

An isolated free-tier Supabase project `PlanCloser 2.0 Isolated Staging` (`etkbcgbhseyivfzjbdwu`, region `ap-southeast-2`) was created after the provider returned a `$0/month` quote and the owner required free-only resources. The preexisting Supabase project was treated as production and only inspected read-only. The full repository migration chain was applied to staging, with a staging-only bootstrap for its platform-managed `rls_auto_enable()` baseline, followed by `20261025000000_release_a_core.sql`, `20261025110000_plancloser_2_unified_features.sql`, and forward migrations through `20261025125000_authorized_override_transition.sql`. The real PostgreSQL suite `supabase/tests/release_a.sql` passed and rolled back test rows. Details and limitations are in `TEST_REPORT.md`.

The existing Vercel `plancloser` project has production-target deployments and production-only Supabase environment variables. No staging-only preview environment was identified, and no zero-cost preview/deployment quote was available. No preview was created, and no production Vercel setting or deployment was changed. Do not run the Vercel preview checklist until a preview can be proven to use only the isolated staging Supabase URL/key and the owner confirms any nonzero usage cost.

The staging project does not yet have confirmed anonymous-auth/email provider settings, a designated recovery-test mailbox, or `GOOGLE_PLACES_API_KEY`. The Edge Functions `guest-response`, `place-search`, and `plan-ics` were deployed to staging (ACTIVE v1), but could not be HTTP-invoked from this sandbox. The Auth health route was reachable in the browser; no email was sent. The database verification is complete, while browser, Auth/email, Edge HTTP, live Places, Vercel preview, and social-unfurl checks remain outstanding.

### 1. Backup and migration gate

1. Confirm the target Supabase project and current migration ledger (`supabase migration list`). Compare it to every local file and inspect the remote schema before changing anything. In particular, check whether `20261025000000_release_a_core.sql` and `20261025110000_plancloser_2_unified_features.sql` are already recorded or whether any of their schema changes were applied manually. Never edit an applied migration or use `migration repair` just to silence drift.
2. Verify that a recent provider backup exists and is restorable. On a supported paid project, confirm the Dashboard backup/PITR recovery point; also produce an encrypted logical dump (`supabase db dump`) and store it outside this repository. Restore it to a disposable project/branch and validate the schema and representative plan data before the maintenance window. Backups and restore behavior depend on project plan and database size; a restore can cause downtime.
3. Apply the complete existing schema history to an isolated Supabase database, then apply the two new migrations in timestamp order. Run `supabase/tests/release_a.sql` there and inspect RLS, function grants, decision parity, host transitions, and rollback behavior. Do not continue on any migration or integration failure.
4. For production, apply only migrations shown as pending after the ledger review. The Release A file precedes the unified file; if history or live schema shows either has already been applied in another form, stop and prepare a new forward-only reconciliation migration. These changes are additive and should not be manually reversed during an application rollback.

### 2. Provider and Auth configuration

1. Verify Supabase Anonymous Sign-Ins, production callback allowlists, email verification delivery, and Auth abuse controls. Test email recovery on a disposable anonymous organizer; confirm an already-registered email is rejected and no owner ID changes.
2. Put `GOOGLE_PLACES_API_KEY` in Supabase Function secrets only. Restrict the Google Cloud key to Geocoding and Places APIs, establish quotas and billing alerts, and test spend/rate-limit behavior. Places requests return provider content transiently; only Place IDs and organizer-entered data are stored. Publish the Google terms/privacy links and keep `ENABLE_SPONSORED_PLACES` unset or `false`.
3. Do not create sponsor rows or enable sponsored placements until a real partnership, approved label, contract, disclosure review, date window, and operational owner exist.

### 3. Backend rollout

1. Apply the reviewed database migrations first, then verify the schema version, function grants, RLS, `pg_cron` schedule, and migration ledger.
2. Deploy `guest-response` and `place-search` from the same source revision (`supabase functions deploy guest-response`, then `supabase functions deploy place-search`). Keep `verify_jwt = false` only for these token/public-search functions; their own validation and server-side rate limiting are mandatory. `plan-ics` need not be redeployed unless its source changes.
3. Smoke-test both Edge Functions against staging: guest submit/edit/load and repeated calls; malformed tokens; per-address and global provider rate caps; provider key missing/outage; place details requested by ID; Near Me coordinates not written; sponsor feature disabled.

### 4. Vercel preview and production rollout

1. Build the same revision, create a Vercel preview, and verify human `/p/:token` visits receive the static SPA shell while recognized social unfurlers receive a sanitized title, option count, canonical URL, and brand image. Confirm no private budget, guest note, edit token, or provider content is in preview HTML.
2. Vercel Deployment Protection can block external unfurlers before routing. Verify the actual staging protection configuration; if social bots cannot reach the protected preview, record that limitation and use an approved accessible staging setup. Do not treat a `200` from an authenticated browser as a successful social-unfurl test.
3. Run the complete staging journey: anonymous create without email, 2–5 options and currencies, estimate editing, venue discovery/manual fallback/Smart Mix, optional same-identity email verification, WhatsApp invitation/reminder, Yes/Maybe/No guest submissions, recovery after refresh, privacy checks, early and overdue close, reopen, override, and both theme/RTL views.
4. After the owner authorizes this one release, promote the verified Vercel build and monitor the canonical domain, Edge errors, database errors, Google quota/spend, and plan creation/submission rates.

### 5. Smoke tests and rollback

- Smoke test with disposable organizer and guest identities only. Verify A1–A4 behavior plus location search and labeled sponsor-off behavior. Remove or expire all disposable data after checks.
- Roll back the Vercel alias to the last known good build if the SPA journey fails. Redeploy the previous Edge Function source if Edge behavior fails. Leave additive schema objects in place; disable place discovery with its missing-key behavior and keep sponsored placements off while investigating.
- Do not reverse or drop database objects as a routine rollback. Use the verified backup/PITR restore only for a database-level incident, with explicit incident approval and a documented data-loss/downtime assessment. Reconcile migration history only after confirming the actual schema state.

Supabase recommends reviewing backup availability and restore consequences before changes; migration history is tracked independently from local files; Function secrets belong in the Supabase secret store. See [Supabase database backups](https://supabase.com/docs/guides/platform/backups), [database migrations](https://supabase.com/docs/guides/deployment/database-migrations), [Function secrets](https://supabase.com/docs/guides/functions/secrets), and [Function deployment](https://supabase.com/docs/guides/functions/deploy).

## Configuration

- Vercel build command: `npm run build`; Vite output: `dist/`.
- Browser-safe Vercel variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The app has a legacy `VITE_SUPABASE_ANON_KEY` fallback. Every `VITE_` value is public in the browser bundle.
- Supabase Edge Function secrets are configured in Supabase, not Vercel's browser build environment. The platform provides `SUPABASE_URL`; `guest-response` uses `SUPABASE_SERVICE_ROLE_KEY` server-side. `plan-ics` uses `SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_ANON_KEY` and optionally `APP_URL`.
- Optional `place-search` requires `GOOGLE_PLACES_API_KEY` in Supabase Function secrets only. Restrict the Google Cloud key to Geocoding and Places APIs, set provider quotas and billing alerts, and publish the Google Terms/Privacy disclosures before enabling. Google Place IDs are stored; other Places content is resolved on demand. Keep `ENABLE_SPONSORED_PLACES` unset or `false` until real sponsorships receive contract, labeling, and operational approval.
- Release A also requires Supabase Auth anonymous sign-ins enabled in the production project's Auth settings. Set the production Site URL to `https://plancloser.vercel.app` and allow both `https://plancloser.vercel.app/app` (magic-link login) and `https://plancloser.vercel.app/app/plans/**` (email recovery confirmation). Add preview callback patterns only if email links are intentionally tested from preview deployments. The project-local `supabase/config.toml` enables anonymous sign-ins and allows localhost callbacks on Vite's default port. Configure Auth rate limits and invisible CAPTCHA/Turnstile for anonymous sign-ins before broad production traffic. Recovery email collisions are rejected; they do not merge accounts or transfer plans.
- The Vercel `api/plan-preview.js` function needs the existing public Supabase URL/key as server environment variables (`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are accepted) and `APP_URL` set to the canonical public origin when `VERCEL_URL` is not the desired canonical host. Vercel includes the built `dist/index.html` in the function bundle; the handler reads that local shell and calls only the sanitized public-plan RPC. Link unfurling user agents receive dynamic OpenGraph/Twitter metadata; other guests get the SPA shell from the static route. Vercel Deployment Protection runs before application routing, so third-party unfurlers cannot reach protected previews unless that deployment is explicitly accessible to them.
- Never place service-role keys, database passwords, Vercel tokens, SMTP credentials, or cron secrets in source, `.env.example`, or any `VITE_` variable.

## Remaining work before automation

- Resolve the Vercel alias metadata discrepancy and confirm the intended project/domain mapping.
- Decide whether Vercel should be connected to this private GitHub repository; this migration intentionally leaves it disconnected.
- Choose branch protections, preview behavior, production promotion policy, and CI checks.
- Decide how production Supabase migration state and Edge Function versions will be verified before releases.
- Store deployment credentials only in the relevant platform secret stores and review who can access them.

## Historical deployment notes

The earlier deployment report recorded preview `dpl_Cv3mKecrDN1S8LN3UDu4wpy1taW6`, production deployment `dpl_38QutSVnzBLaWh5McysFUgcETyGy`, and `guest-response`/`plan-ics` version 3 as active. Those values are a historical audit snapshot, not a claim about current deployment state. The same report recorded migrations through the dated 016 public-grant hardening migration as applied; re-check remote state before future backend releases.
