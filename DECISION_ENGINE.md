# PlanCloser decision engine

For every candidate option and every submitted response:

1. Yes contributes five integer score units and Maybe contributes three, only if the guest's private budget covers the option. Dividing by five preserves the displayed 1.0 and 0.6 proportions.
2. No contributes zero, even if the guest can afford the option.
3. The weighted eligible score is the sum of those contributions. A score of zero means there is no suitable option.

The winner is selected deterministically by integer weighted score, eligible Yes count, budget coverage, lower integer minor-unit cost, then original `sort_order`. Eligible Maybe count is not a separate tie-breaker: an equal integer score and equal eligible Yes count imply equal eligible Maybe counts. TypeScript sorts by integer score units, and PostgreSQL uses the same 5/3 integer units; the SQL snapshot also stores `fit_score_units` and a numeric display score. Budget-derived values stay inside database finalization and are omitted from organizer and public DTOs to prevent differencing.

If responses exist but every option scores zero, the plan becomes `NO_CONSENSUS` with no winner. If there are zero responses, the plan becomes `CLOSED_NO_RESPONSES` with no winner.

The browser `src/decision-engine.ts` mirrors this pure logic for demo/test rendering. The authoritative production decision runs inside the server-only PostgreSQL finalization functions and stores its snapshot in `finalization_runs`.
