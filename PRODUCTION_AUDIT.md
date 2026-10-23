# PlanCloser production audit

Audit date: 2026-08-13  
Production: https://plancloser.vercel.app

## Outcome

The current redesign was preserved, hardened, deployed through preview promotion, adversarially tested, and retested on the production alias. No known P0, P1, or P2 issue remains. The final evidence is 16/16 API/security groups, 7/7 full browser checkpoints, 42/42 route/viewport checks, 16/16 unit tests, and zero application console errors or warnings.

## Material findings and fixes

| Severity | Finding | Fix and evidence |
| --- | --- | --- |
| P1 | Authenticated owners could attempt direct table DML outside the intended lifecycle RPCs. | Migration `015` revokes table DML and enforces lifecycle/terminal-state triggers. Direct-table and cross-owner tests fail closed. |
| P1 | Named availability plus option-level fit totals allowed budget differencing. | Client RPCs never expose `fit_count`; raw budgets remain protected, and whole-cohort budget totals require the privacy threshold. Browser network scan passed. |
| P1 | Anonymous response stuffing and cross-plan option injection were insufficiently bounded. | Expected participants is now a hard validated capacity, option relationships are checked, payloads are capped, and layered rate limits run before protected mutations. |
| P1 | Winner/finalization relationships were not all plan-scoped. | Composite foreign keys, preflight anomaly checks, and immutable terminal snapshots were added without changing ranking logic. |
| P1 | Currency was rendered as dollars in parts of the real product. | All real flows use the plan currency and minor-unit formatting. A SAR production journey passed. |
| P1 | Response editing could imply a stored/recoverable raw budget. | Editing requires budget re-entry; raw values are not serialized to browser storage. Refresh/edit production test passed. |
| P1 | A generated Vercel preview env file contained quoted `Encrypted` placeholders, producing an invalid Supabase URL in a promoted build. | The bad artifact was detected in production smoke testing, removed, rebuilt from valid protected values, and superseded. Final console is clean. |
| P2 | Unauthenticated protected routes showed a session-verification error instead of a clean login redirect. | Organizer gate checks session first and routes cleanly to login. All three viewports passed. |
| P2 | ICS input escaping, UTF-8 folding, method handling, and caching needed hardening. | Shared tested generator, 75-byte folding, control escaping, GET-only route, token bounds, `no-store`, and `nosniff`. Live ICS passed. |
| P2 | Deadline extension/cancellation races could reopen or mutate expired plans. | Server-side deadline/first-option/state checks and row locking reject invalid transitions. |
| P2 | Create defaults, fixed option count, hard-coded limits, and unclear participant semantics hurt UX. | Blank resumable create flow, 2-3 options, validated dates/costs/lengths, currency, and an explicit guest-response limit. |
| P2 | Typography, contrast, spacing, footer content, mobile overflow/navigation, and repeated copy were inconsistent. | Local Instrument Sans, consistent tokens, corrected contrast/spacing/copy, responsive decision flow, richer footer/contact, accessible menu/dialog, and route-wide QA. |
| P2 | Large PNGs, external font loading, avoidable host N+1 requests, and layout shifts affected performance. | Sized/lazy WebP assets, local fonts, response counts in the list RPC, stable dimensions, and loading states. Final sample: 378 KiB transfer and zero layout shifts. |
| P3 | An unreachable legacy login component still contained a placeholder alert. | Removed from source; the production bundle hash was unchanged because it had already been tree-shaken. |

## Security results

- Ownership bypass, plan-ID enumeration, anonymous owner RPCs, stale/invalid edit tokens, cross-plan options, client state manipulation, edits after closure, and terminal mutation attempts were rejected.
- Public/host/confirmed DTOs and live browser responses contained no raw budgets, notification email, edit-token hash, or submission-key hash.
- Invitation and edit tokens met the expected random length/shape; oversized/invalid public tokens were rejected.
- Submit and edit limits were verified independently. Malformed requests also pass through the global/IP limiter; no destructive denial-of-service test was run.
- Scheduled and lazy finalization both persisted one stable result. Protected audit snapshots remained intact.
- The client bundle uses only the publishable key; no service/secret key marker is present.

## Deployment and performance

The final source snapshot was deployed as preview `dpl_Cv3mKecrDN1S8LN3UDu4wpy1taW6` and as production `dpl_38QutSVnzBLaWh5McysFUgcETyGy`. Production serves the expected hashed assets and security headers.

The production landing sample recorded 944 ms DOMContentLoaded/load, 10 resources, 378 KiB transferred, and zero layout-shift entries. JS is 136.33 KiB gzip. No microscopic dependency rewrite was attempted; `npm audit` reports zero vulnerabilities.

## Remaining limitations

- Production Gmail SMTP, real mailbox delivery, magic-link redemption, and the restricted production `/app` redirect were subsequently verified on 2026-08-13.
- Informational: the workspace has no Git metadata, so the prior-production comparison is based on source/config review and deployed asset fingerprints rather than commit history.
- Informational: the performance figure is a headless point-in-time sample, not real-user field telemetry.
