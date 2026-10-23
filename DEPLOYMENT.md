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

## Configuration

- Vercel build command: `npm run build`; Vite output: `dist/`.
- Browser-safe Vercel variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The app has a legacy `VITE_SUPABASE_ANON_KEY` fallback. Every `VITE_` value is public in the browser bundle.
- Supabase Edge Function secrets are configured in Supabase, not Vercel's browser build environment. The platform provides `SUPABASE_URL`; `guest-response` uses `SUPABASE_SERVICE_ROLE_KEY` server-side. `plan-ics` uses `SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_ANON_KEY` and optionally `APP_URL`.
- Never place service-role keys, database passwords, Vercel tokens, SMTP credentials, or cron secrets in source, `.env.example`, or any `VITE_` variable.

## Remaining work before automation

- Resolve the Vercel alias metadata discrepancy and confirm the intended project/domain mapping.
- Decide whether Vercel should be connected to this private GitHub repository; this migration intentionally leaves it disconnected.
- Choose branch protections, preview behavior, production promotion policy, and CI checks.
- Decide how production Supabase migration state and Edge Function versions will be verified before releases.
- Store deployment credentials only in the relevant platform secret stores and review who can access them.

## Historical deployment notes

The earlier deployment report recorded preview `dpl_Cv3mKecrDN1S8LN3UDu4wpy1taW6`, production deployment `dpl_38QutSVnzBLaWh5McysFUgcETyGy`, and `guest-response`/`plan-ics` version 3 as active. Those values are a historical audit snapshot, not a claim about current deployment state. The same report recorded migrations through the dated 016 public-grant hardening migration as applied; re-check remote state before future backend releases.