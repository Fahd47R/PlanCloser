# UI, privacy, terms and trust release — 28 October 2026

## Changes

Preserved the existing brand and planning flow. Added a homepage trust panel and /trust center. Replaced long policy pages with shared English/Arabic templates: summary cards, privacy visibility guide, review date, section links and support actions. Added contextual notices to creation review and guest voting. Corrected the guest saved-response message so it distinguishes organizer-visible answers/notes from hidden budgets. Improved Arabic typography and fixed stale accessible attributes when changing language.

The privacy notice explains required/optional data, browser credentials and drafts, link visibility, providers and potential processing outside Saudi Arabia, public analytics, actual plan-retention rules, identity checks for data requests and contact routes. Terms now accurately describes the curated Madinah pilot, manual decisions, no bookings/payments, estimates, sponsorship boundaries, reasonable-use expectations and mandatory-rights preservation. Operator remains the user-specified Fahd and co LLC.

Vercel analytics now allowlists public routes, drops private/unknown routes and custom events, and strips all query parameters/fragments from pageview URLs. This does not change provider security/hosting logs. Regression tests cover these boundaries.

## Verification

128/128 unit/contract tests passed. Typecheck, lint and production build passed. Build retains existing large-chunk and dependency use-client warnings.

Current-run in-app-browser checks covered /trust, /privacy and /terms at 320, 390, 768 and 1440px in English/Arabic and light/dark mode: 48 combinations, one H1 and no horizontal overflow detected. Screenshots inspected desktop and mobile layouts, Arabic typography, both themes and homepage trust-panel spacing. Homepage fit also checked at all four widths. Language-switch accessible labels were verified after the fix.

No backend, auth setting or migration changes. No production test plans, messages or payments are needed for verification. No paid service activated.

## Sources and limits

Official SDAIA PDPL, implementing regulations and privacy-policy guidance were consulted: https://dgp.sdaia.gov.sa/wps/portal/pdp . Analytics behavior follows https://vercel.com/docs/analytics/redacting-sensitive-data and https://vercel.com/docs/analytics/package . Copy is grounded in current application behavior and does not claim certification or complete legal compliance. Operator fulfillment of requests, provider contracts, international-transfer arrangements and legal review remain operational responsibilities.

Phone checks are emulation rather than physical-device or actual screen-reader tests. Email recovery was not retested during this UI-only release.

## Production outcome

Promoted dpl_4hD56zbcLF7M3yggjGY35pQHU3cn (https://plancloser-7tji9f1zu-fahd47rs-projects.vercel.app) to the live PlanCloser project. In-app-browser verification on https://plancloser.vercel.app confirmed /trust, /privacy and /terms render the new content with correct titles, six/eight/eight sections and no horizontal overflow at the current desktop viewport. Staged-production smoke confirmed HTTP 200, the intended production Supabase project and working v2 submit/edit/load invitation validation; no production records created.
