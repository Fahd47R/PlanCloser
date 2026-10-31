# Audit closure evidence — 28 October 2026

This pass follows the original audit rather than treating deployment as complete verification. It is not a claim that every audit check has passed.

## Newly verified

- Created a real staging preview, inspected its compiled Supabase reference and confirmed it points only to etkbcgbhseyivfzjbdwu. Published a five-option disposable plan through its actual UI. The catalog is collapsed and the keyboard path from activity title to response limit took five Tab presses. Review showed all dates, times, locations and free/tier/custom costs.
- Used the actual guest UI and deployed Edge Function with Yes/If needed/No, private budget and note. Keyboard submission succeeded. Blank-name validation focused the associated error. Reload restored answers/name/note and required re-entering the budget. Editing succeeded. Organizer polling showed the saved response. Account Escape dismissal succeeded.
- Added two actual guest responses through Edge requests; idempotent retries preserved response IDs. Four unauthorized organizer RPCs were rejected. Owner-context SQL exercised the real finalizer, a weighted tie resolved by budget coverage, reopen preserving all three responses, and an audited override. Closed guest editing returned 409. The browser close confirmation blocked the computer-use bridge; owner transitions were therefore checked through SQL, not claimed as a fresh UI pass.
- Created empty and three-guest scheduler fixtures with deadlines at 05:59:04/05:59:05 UTC. No public-plan read or finalization RPC was issued after their deadlines. Direct SQL observed both finalized at 06:00:00.024588 UTC: CLOSED_NO_RESPONSES and CONFIRMED with the expected winner. This establishes scheduled execution independently of lazy page reads.
- User confirmed receipt of recovery email. Supabase confirmed the same organizer ID became verified and non-anonymous. Fresh private-window management remains awaiting the user's result. No ownership transfer was performed.
- Independently parsed actual calendar exports using icalendar 7.3.0. Verified Unicode title, winner time, UTC/Riyadh conversion, 90-minute duration and corrected frontend link. Production used only the audit's existing synthetic confirmed plan; no new production records created.

## Additional defects fixed

- Full English road spelling, hyphen-free Al Hijrah and Arabic neighborhood aliases returned no results. Eight new regressions failed before the normalization fix and passed afterward. All 100 entries are reachable by their English and Arabic names, have unique IDs and correct generated map queries. This verifies catalog behavior, not independent factual verification of every venue or price.
- Review details were faint and small in dark mode: increased size and theme-aware contrast. Corrected creation/organizer/guest-state heading hierarchy and Arabic saved-state labels. Returning guests now get instructions appropriate to restored answers.
- Calendar links used the reverse-proxied Supabase API host, sometimes HTTP. Calendar exports now resolve a trusted frontend origin, with a canonical production fallback and restricted staging-preview origins. Misconfigured unknown environments fail explicitly instead of generating a broken link.

## Verification and release

144/144 tests passed; typecheck, lint and build passed. Existing build warnings remain. Calendar Edge Function version 5 deployed to production after staging export checks. Frontend candidate: dpl_EE8hN5aaiF61idM8JvgXYBH4znsU, https://plancloser-lascb29bi-fahd47rs-projects.vercel.app . No production schema/auth changes or paid integrations.

The five earlier disposable staging plans and their two users were deleted. The two scheduler fixtures and their anonymous organizer were also deleted. One verified-email recovery fixture remains intentionally available for the user's private-window check: plan 32eaf877-debb-4748-bb7b-b354ed81a954, staging owner d0b7da6e-ff50-4a9e-b6e6-aa1ba57bad75. Do not delete it until that check finishes.

## Still unverified

- Fresh-session recovery completion, expired/reused links and delivery failure scenarios.
- Actual physical phone keyboards/pickers and actual screen-reader operation.
- Importing ICS into a real calendar app; independent parsing is complete.
- Complete final browser matrix after the latest small corrections; browser confirmation handling blocked the bridge. Prior responsive checks and current unit/type/build checks must not be misrepresented as that matrix.
- Independent Gemini review. No such review was run or fabricated.

## Calendar configuration

APP_URL is an optional server-only Supabase function setting, expected to be an HTTPS application origin without credentials/query/fragment. Production defaults to https://plancloser.vercel.app for the known production project. The known staging project accepts only the owned PlanCloser preview Origin when APP_URL is absent. API-only staging tests supply that Origin; unknown deployments should configure APP_URL explicitly. Never derive public confirmation links from the API request host.
