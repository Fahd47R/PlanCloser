# PlanCloser audit repair — 28 October 2026

## Confirmed cause

Production Supabase project `wfocvdgubvpzqiyjshrq` had guest-response version 4: boolean availability, maximum three options, no load action, and old submit/edit RPC names. The current frontend sends yes/maybe/no strings and supports five options. Its payload therefore failed before the database call with “Invalid response details.”

Read-only inspection confirmed the production ledger includes all seven recorded 2.0 migrations (under remote application timestamps). The v2 submit/edit, recovery, and rate-limit RPCs exist; rate limiting permits load. No production migrations, auth settings, or database records were changed.

## Implementation

- Production and staging guest-response now use the current v2 handler. Availability validates UUID keys, two through five choices, and exact string states. Rate limits, idempotency, protected budgets, sanitized recovery responses, and database authorization remain in place.
- Creation: optional catalog collapsed by default; four initial suggestions; complete option review with dates, times, locations and prices; previous-step navigation and separate exit; draft restores its saved step; sharing panel describes publication accurately.
- Guest: estimated costs and Free shown; no preselected rejection; deliberate answers required; visible and focused validation errors; field error associations; H1/H2 structure; larger targets; styled notes.
- Homepage: readable light-theme demo text; small-screen voting rows wrap and retain 44px targets; skip link.
- Organizer: refreshes every 15 seconds and on return to the tab; starting an override clears the earlier reopen notice.
- Results: copied details avoid repeated titles and empty-location punctuation; real result imagery uses a neutral treatment.
- Public copy: removed several technical scoring descriptions, corrected privacy claims about email, response limits and location discovery, and used the owner's requested “Fahd and co LLC” name.

## Verification

- 118/118 Vitest tests, including request-level v2 submit/edit/load, 2–5 option inputs, malformed choices, rate limits, closed/full/duplicate handling, and recovery privacy.
- TypeScript and ESLint passed. Vite build passed with existing large-chunk and dependency “use client” warnings.
- 29 local Playwright scenarios passed. Home/create tested at 320, 360, 390, 430, 844 landscape and 1440px, both languages and themes, with no horizontal overflow detected. Guest scenarios use intercepted local fixtures and the actual handler. Creation scenario covers validation focus, option boundaries, review, Back and saved-step restoration.
- Screenshot artifacts: `output/audit-regression/`; machine-readable checks: `output/audit-regression/checks.json`.
- `supabase/tests/release_a.sql` passed on isolated staging in a transaction that rolled back. Includes authorization, integer-score tie, overdue finalization, repeated transitions, reopen and override audit checks.
- Four real staging journeys passed using anonymous organizers and actual deployed Edge Functions: 2–5 options, submit/retry/load/edit, organizer visibility, budget privacy, algorithm finalization, closed edit rejection and calendar download.
- Production cron inspection confirmed `plancloser-finalizer` active every minute and its latest three runs succeeded. This is execution evidence; no production test plan was created to test a scheduled winner.
- Staged production frontend smoke: HTTP 200, correct production Supabase project, new UI text, and submit/edit/load with five string choices reached database invitation validation (404 for intentionally nonexistent invitations). No production plans or responses created.

## Release

- Vercel project `prj_XCyA2Dz6fYcSrSwBYSydxLCGojqU`, team `fahd47rs-projects`; verified `plancloser.vercel.app` domain ownership.
- Previous frontend: `dpl_8SgH7udzp4SiaKrBiQY14G8TiFWV`.
- New frontend: `dpl_JC74CeSBq1YqhzxWBsKQrRvyThos`, `https://plancloser-bp802dplm-fahd47rs-projects.vercel.app`.
- Production guest-response updated from version 4 to version 5 after the staging journeys passed. Previous source retained locally in `.tmp/production-guest-response-rollback.json`.
- Promotion completed successfully. Final smoke on `https://plancloser.vercel.app` returned HTTP 200, verified the new frontend and production Supabase binding, and confirmed v2 submit/edit/load database validation without creating production records.
- No paid integrations activated; no database migration/reset performed.

## Remaining limits

- Email delivery, fresh-browser email recovery, expired/reused links and actual screen-reader use remain unverified. No recovery email was sent.
- Phone-sized browser tests are emulation, not physical-device tests; native keyboards and pickers still need device checks. Screenshot inspection covered the 320px light homepage, not a comprehensive visual audit of every state.
- No new genuine group journey was run in production. Production probes deliberately used nonexistent invitations; actual guest persistence was exercised on staging.
- Calendar download was exercised on staging and UTC formatting is unit tested; calendar application import was not tested.
- No completed independent Gemini review; no Instagram analytics or posting work in this repair.
- Supabase cleanup calls returned `Invalid or expired requestState`. Five clearly labeled disposable staging plans and two anonymous staging users may remain. Successful run IDs are recorded in `.tmp/staging-regression.json`; the earlier harness run used owner `f3a5bf19-65e3-4d9b-b63a-a6f51d9bf1de`, plan `1ad6f7f3-64e7-4f7a-8926-3f29c75514df`. Delete only these test records on staging after confirming their labels. No production cleanup was attempted.

## Reproduce

Use the normal package scripts for unit tests, lint, typecheck and build. `scripts/local-audit-regression.mjs` starts its own local Vite server on port 5174 and uses Edge with an intercepted disposable Supabase endpoint. Its local `.env.local` contains only dummy test configuration and is excluded from uploads. `scripts/staging-guest-regression.mjs` is explicitly staging-only and creates disposable records; its public publishable key grants no administrative access. `scripts/release-smoke.mjs <https-url>` inspects frontend assets and performs nonexistent-invitation probes only.
