# PlanCloser security

Last adversarial production verification: 2026-08-13.

## Security boundaries

- Organizer RPCs require a valid Supabase Auth user and enforce plan ownership server-side. Frontend route guards are convenience UX, not the authorization boundary.
- RLS is enabled on application data. Migration `015` revokes direct table DML from `PUBLIC`, `anon`, and `authenticated`; migration `20260927080745_016_harden_public_grants.sql` records the production revocation of all direct table privileges from `PUBLIC`, `anon`, `authenticated`, and `service_role`. State changes use validated RPCs.
- Public invitation, edit, and submission tokens are cryptographically random. Edit and submission tokens are stored only as SHA-256 hashes.
- Composite foreign keys and RPC validation reject cross-plan winners, response options, and finalization selections.
- Terminal plan states and persisted finalization snapshots are immutable. Manual, lazy, and scheduled finalization are row-locked and idempotent.
- Anonymous submit/edit traffic passes through `guest-response`, with a 16 KiB body ceiling, strict request-shape validation, global/IP and plan/IP rate limits, and sanitized errors.
- The ICS endpoint is GET-only, bounds token length, escapes control characters, folds UTF-8 lines to 75 bytes, and sends `no-store` plus `nosniff`.
- Vercel serves CSP, HSTS, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, a restrictive permissions policy, and `Referrer-Policy: no-referrer`.

## Private budgets

Raw individual budgets must not leave protected database logic. They are absent from public/host/confirmed DTOs, browser network bodies, rendered state, console output, and ICS data. Per-option `fit_count` is also omitted from client DTOs because named availability plus option-level fit totals can permit differencing. Whole-cohort budget compatibility appears only for cohorts of at least three; protected `finalization_runs` retains the full audit snapshot.

Production tests directly attempted anonymous table access, cross-owner reads/mutations, owner-only RPC calls, cross-plan option injection, invalid edit tokens, post-close edits, client state manipulation, and token enumeration. All failed closed. Network-response scanning during a real browser flow found no sensitive budget or token fields.

## Secrets

The browser receives only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. No service-role/secret key is present in the browser bundle or a `VITE_*` variable. Audit scripts obtain privileged credentials only in process memory and remove disposable users afterward; the final cleanup check found zero audit users.

## Remaining operational boundary

The application and authenticated sessions were verified with disposable production users. Production magic-link email is sent as `PlanCloser <plancloserofficial@gmail.com>` through Gmail custom SMTP. A live message was delivered and redeemed successfully on 2026-08-13. Supabase Auth uses the production origin and restricts the redirect allowlist to the production `/app` callback.
## Repository handling (2026-10-23)

- The local project has `.env.local` and `.supabase-db-password` files. They are local-only sensitive files and must not be tracked or copied into an example file.
- `.env.example` contains placeholders for the public browser variables and comments describing server-side secrets. It contains no real credentials.
- The production bundle was checked against the local secret-bearing environment file without printing any values: privileged Supabase, Vercel, and server-side values were absent from the built JavaScript. The browser bundle contains only the configured public Supabase URL and legacy anon key.
- A source scan found no credential-like values in application code or documentation. The source folder has no pre-existing Git history, so there is no local commit history to inspect.
- The adversarial production verification dated 2026-08-13 is historical. This source-control migration did not query or change the current production database, auth settings, SMTP settings, or Edge Function secrets. Re-verify remote state before any production change.