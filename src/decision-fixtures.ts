export type DecisionAggregate = {
  available: number;
  budgetCompatible: number;
  fit: number;
  cost: number;
  sortOrder: number;
};

export const HOME_EXAMPLE_RESPONSES = 4;
export const HOME_EXAMPLE_ROWS = [
  { option: "Friday · 6:30 PM", optionAr: "الجمعة · ٦:٣٠ مساءً", available: 3, budgetCompatible: 3, fit: 2, cost: 30, sortOrder: 0 },
  { option: "Saturday · 7:30 PM", optionAr: "السبت · ٧:٣٠ مساءً", available: 3, budgetCompatible: 4, fit: 3, cost: 50, sortOrder: 1 },
  { option: "Sunday · 1:00 PM", optionAr: "الأحد · ١:٠٠ ظهراً", available: 2, budgetCompatible: 4, fit: 2, cost: 25, sortOrder: 2 },
] satisfies Array<DecisionAggregate & { option: string; optionAr: string }>;

export const DEMO_RESPONSES = 8;
export const DEMO_AGGREGATES: DecisionAggregate[] = [
  { available: 5, budgetCompatible: 4, fit: 2, cost: 40, sortOrder: 0 },
  { available: 5, budgetCompatible: 6, fit: 3, cost: 0, sortOrder: 1 },
  { available: 7, budgetCompatible: 8, fit: 7, cost: 25, sortOrder: 2 },
];

export function isAggregateConsistent(
  totalResponses: number,
  aggregate: Pick<DecisionAggregate, "available" | "budgetCompatible" | "fit">,
) {
  const { available, budgetCompatible, fit } = aggregate;
  return (
    Number.isInteger(totalResponses) &&
    totalResponses >= 0 &&
    Number.isInteger(available) &&
    Number.isInteger(budgetCompatible) &&
    Number.isInteger(fit) &&
    available >= 0 &&
    budgetCompatible >= 0 &&
    fit >= 0 &&
    available <= totalResponses &&
    budgetCompatible <= totalResponses &&
    Math.max(0, available + budgetCompatible - totalResponses) <= fit &&
    fit <= Math.min(available, budgetCompatible)
  );
}

export function compareAggregates(a: DecisionAggregate, b: DecisionAggregate) {
  return (
    b.fit - a.fit ||
    b.available - a.available ||
    b.budgetCompatible - a.budgetCompatible ||
    a.cost - b.cost ||
    a.sortOrder - b.sortOrder
  );
}
