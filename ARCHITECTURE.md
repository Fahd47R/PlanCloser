# PlanCloser architecture

## Runtime boundaries

The Vite/React client owns presentation and user interaction. Supabase Auth owns organizer sessions. Supabase Postgres owns authoritative plans, options, responses, availability, and finalization records. Vercel serves the compiled static client.

The browser uses a Supabase publishable key, with a legacy anon-key fallback. Client reads and writes go through the supported Supabase client and RPC contracts; the browser must not receive raw individual budgets, token hashes, or privileged database credentials.

## Application structure

- `src/main.tsx` contains the app shell, routes, organizer and guest flows, and bilingual UI.
- `src/lib/supabase.ts` creates the browser client from Vite environment variables.
- `src/decision-engine.ts` contains deterministic decision logic; related unit tests are in `src/decision-engine.test.ts`.
- `src/components/home-decision-widget.tsx` embeds a fictional, no-write demonstration beneath the existing homepage hero CTA. `src/home-widget-model.ts` feeds it through the integer decision engine with a visitor-specific availability and budget filter.
- `src/components/place-discovery.tsx` supplies optional venue search, manual fallback, near-me permission, and category-diverse Smart Mix. `supabase/functions/place-search/` separates geocoding, venue search, and on-demand place details.
- `src/ics.test.ts` tests calendar formatting helpers shared with the Edge Function.
- `public/` contains runtime assets, metadata, and theme initialization.
- `source-assets/` keeps editable source images; optimized WebP runtime copies are under `public/assets/`.
- `supabase/migrations/` contains the schema and database security boundaries.
- `supabase/functions/guest-response/` handles anonymous guest submit/edit requests.
- `supabase/functions/plan-ics/` exports confirmed public plan data as an ICS file.

## Main flows

### Organizer

Starting a plan creates a Supabase anonymous Auth user and immediately enters the owner-scoped creation flow. The database uses the authenticated user ID for ownership, so anonymous organizers use the same server-side checks as email-authenticated organizers. Publishing is idempotent per organizer and request key. Email recovery links an email identity to the same anonymous user after verification; the owner ID and plans remain unchanged. Supabase anonymous sign-ins must be enabled, and production Auth must allow the app callback URL. The current browser SDK persists Auth sessions in browser storage rather than an HttpOnly cookie; do not treat a shared or untrusted device as a private session.

### Guest

A guest opens a public invitation token and loads a sanitized plan DTO. Submission, edits, and secure response recovery go through the `guest-response` Edge Function. A cryptographically random edit token is retained in browser local storage for returning on the same device and stored only as a hash in the database. Guests can update Yes / Maybe / No choices and a short organizer-visible note while voting remains open; names are not used as identity.

### Finalization

Manual close and scheduled close share the same deterministic finalizer. `finalize_plan` locks the plan row, validates authorization, scores budget-compatible Yes as five integer units and Maybe as three, treats No as zero, and breaks ties by eligible Yes count, budget coverage, lower cost, then original option order. An authorized organizer can manually close an open plan after its deadline; closed or cancelled plans cannot transition again. The result snapshot is immutable. `get_public_plan` provides lazy finalization for overdue plans. `run_plancloser_finalizer` is scheduled through `pg_cron` by migration 013; row locks and terminal-state checks make repeated runs idempotent.

The public confirmed-plan response exposes no raw budgets or budget-derived group aggregates. The organizer DTO also omits those aggregates, preventing repeated option comparisons from revealing budget thresholds. No aggregate budget statistic is returned, including after closure.

Organizers can reopen eligible closed plans for a fresh 24-hour window, preserving guest responses and recording an audit event. Reopening a confirmed plan requires explicit confirmation and clears the active winner while retaining finalization history. A host override writes a separate `host-override-v1` result and audit event; public confirmation identifies it as an organizer override rather than group consensus.

### Location discovery

Google Places Text Search provides real venue discovery through a replaceable Edge Function boundary. Geocoding and venue search are separate requests. A Near Me coordinate is sent only for the current search after browser permission; it is not written to a plan or logged by application code. Plans retain the Google Place ID and the user-entered price only. Names, addresses, coordinates, price levels, and map URIs are fetched on demand because Google's Places policy restricts retaining its content. Smart Mix ranks only actual, unique provider results and keeps featured placements out of its ranking. No provider price level is converted into a cost estimate.

`featured_locations` stores operator-approved placements with explicit active windows. The table has no client grants, the feature flag defaults off, and no active sponsor is configured by this implementation. Sponsored placement affects only a separately labeled discovery result; it is never passed into voting or finalization.

### Calendar

`plan-ics` validates the public token through the confirmed-plan RPC and returns a UTC ICS event. The function bounds token length, escapes control characters, folds UTF-8 lines, and sets no-store and nosniff headers.

## Database and isolation

RLS protects owner-managed tables. Anonymous guest operations use narrowly scoped RPCs with token and relationship validation. Where a `SECURITY DEFINER` function is required, its checks and execute grants are part of the security boundary and must be reviewed together with the caller.

The `availability` table uses composite plan/response/option relationships to prevent cross-plan option injection, and stores historical Yes/No values as Yes/No plus current Maybe values. Raw `responses.private_budget_max_minor`, edit-token hashes, and submission-key hashes stay in protected tables. Public and host DTOs do not expose individual budgets or token hashes. Organizer email recovery uses Supabase Auth identity linking; it must never move plan ownership based on an unverified email.

## Supabase source and state

The repository also contains Release A migration `20261025000000_release_a_core.sql`, additive unified migration `20261025110000_plancloser_2_unified_features.sql`, and the `guest-response`, `plan-ics`, and `place-search` Edge Functions. The exact remote migration state must be rechecked before either new migration is applied.

The existing deployment notes report that migrations through 016 were applied and both Edge Functions were active at the time of the earlier production audit. This migration did not query the current remote migration ledger or function versions. The later closed-plan cleanup migration is present locally; its production application state has not been confirmed. Check remote state before planning backend changes.
