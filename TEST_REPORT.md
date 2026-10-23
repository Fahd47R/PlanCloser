# Production test report

Executed 2026-08-13 against the current workspace and the production URL.

## Local verification

- Clean dependency install from lockfile: passed after stopping the Windows process that held the Vite native binding.
- `npm run typecheck`: passed.
- `npm run lint`: passed with real ESLint and zero warnings.
- `npm test`: 2 files, **16/16 tests passed** (13 decision-engine tests and 3 ICS tests).
- `npm run build`: passed with Vite 8.2.1. Output: JS 486.13 KiB / 136.33 KiB gzip; CSS 50.21 KiB / 11.28 KiB gzip; two local Instrument Sans font files.
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- `npm audit --omit=dev --audit-level=moderate`: 0 vulnerabilities.

## Production API and security suite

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

## Production browser journey

`scripts/production-browser-audit.mjs` passed **7/7 checkpoints** on the live domain:

- Authenticated empty dashboard
- Create and publish a three-option SAR plan
- Unauthenticated mobile guest response
- Response edit after refresh without storing a raw budget
- Dashboard count, host summary, deadline extension, and session refresh
- Manual finalization, confirmed page, ICS download, and copy feedback
- Sensitive-network-field scan and browser console check

## Responsive and route matrix

`scripts/production-responsive-audit.mjs` passed **42/42 route/viewport checks**: 14 routes at 390x844, 768x1024, and 1440x1000. It covered landing, how it works, features, demo, blog index, all three posts, login, protected create/app redirects, privacy, terms, and 404. Results: no horizontal overflow, mobile menu keyboard/Escape behavior passed, **0 application console errors and 0 warnings**.

Production landing performance sample: 944 ms DOMContentLoaded/load, 10 resources, 378 KiB transferred (136 KiB JS, 12 KiB CSS, 200 KiB images), and 0 recorded layout shifts. This is a point-in-time headless sample, not a field-performance percentile.

Latest trust-focused landing pass verified live: the “Why this wins” example, use-case strip, Blog navigation, expanded article, and explicit privacy copy were present; 390px production rendering had no horizontal overflow (`scrollWidth=375`) and no console errors.

## Supabase and deployment

- Migration `015` was applied additively. The final Supavisor session-pooler check shows remote/local `001`-`015` aligned.
- Final remote public-schema lint: `No schema errors found`. Direct endpoint attempts timed out first; the supported session-pooler helper completed both checks successfully.
- `guest-response` and `plan-ics` are ACTIVE at version 3.
- Final Vercel production deployment: `dpl_H1Md1UYaao17t9AymNxyMfXjUzjm`, aliased to `plancloser.vercel.app`.

## Production email verification

- Gmail custom SMTP was configured with sender `PlanCloser <plancloserofficial@gmail.com>`.
- The production `/auth/v1/otp` request was accepted and the message was delivered to the real mailbox.
- The live magic link was redeemed successfully; Supabase recorded an email-confirmed user and a real email-provider sign-in.
- Site URL is the production Vercel origin and the sole allowed redirect is the production `/app` callback.

## Genuinely unverified

- Git commit-level comparison with the previous deployment: this workspace contains no `.git` metadata, so the comparison used source/config inspection and deployed asset fingerprints.
