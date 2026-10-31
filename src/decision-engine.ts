export type Option = { id: string; label: string; date: string; time: string; location: string; cost: number; sortOrder: number };
export type AvailabilityChoice = "yes" | "maybe" | "no";
export type Response = { availability: Record<string, AvailabilityChoice | boolean>; budget: number };

/**
 * Yes contributes five integer units and Maybe contributes three, only when the
 * guest's private budget covers the option. No contributes zero and is never
 * treated as eligible. Ties break by eligible Yes count, private budget
 * coverage, lower cost, then original sort order. Budget-derived values are
 * internal decision inputs only.
 */
export function decide(options: Option[], responses: Response[]) {
  if (!responses.length) return { winner: null, results: [] };
  const results = options.map((option) => {
    const choice = (response: Response): AvailabilityChoice => {
      const raw = response.availability[option.id];
      if (raw === true) return "yes";
      if (raw === false || raw == null) return "no";
      return raw;
    };
    const yes = responses.filter((response) => choice(response) === "yes").length;
    const maybe = responses.filter((response) => choice(response) === "maybe").length;
    const eligibleYes = responses.filter((response) => choice(response) === "yes" && response.budget >= option.cost).length;
    const budgetCompatible = responses.filter((response) => response.budget >= option.cost).length;
    const fitUnits = responses.reduce((score, response) => {
      const answer = choice(response);
      if (response.budget < option.cost || answer === "no") return score;
      return score + (answer === "yes" ? 5 : 3);
    }, 0);
    return { option, fit: fitUnits / 5, fitUnits, yes, maybe, eligibleYes, available: yes, budgetCompatible, reason: "Ranked by weighted eligible responses; individual budgets are private." };
  }).sort((a, b) => b.fitUnits - a.fitUnits || b.eligibleYes - a.eligibleYes || b.budgetCompatible - a.budgetCompatible || a.option.cost - b.option.cost || a.option.sortOrder - b.option.sortOrder);
  const publicResults = results.map(({ fitUnits: _fitUnits, ...result }) => result);
  const winner = results[0]?.fitUnits > 0 ? publicResults[0] : null;
  return { winner, results: publicResults };
}
