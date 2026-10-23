# PlanCloser decision engine

For every candidate option and every submitted response:

1. `availabilityCount` counts responses marked available.
2. `budgetCompatibleCount` counts budgets at least as large as the option cost.
3. `fitCount` counts responses satisfying both conditions.

The winner is selected deterministically by:

1. highest `fitCount`;
2. highest `availabilityCount`;
3. highest `budgetCompatibleCount`;
4. lowest integer minor-unit cost;
5. lowest original `sort_order`.

With eight responses, an explanation such as “6 of 8 respondents are both available and within budget” is derived from the stored aggregate result. If responses exist but no one fits, the mathematically strongest option is still selected and the UI does not claim universal compatibility. If there are zero responses, the plan becomes `CLOSED_NO_RESPONSES` with no winner.

The browser `src/decision-engine.ts` mirrors this pure logic for demo/test rendering. The authoritative production decision runs inside the server-only PostgreSQL finalization functions and stores its snapshot in `finalization_runs`.
