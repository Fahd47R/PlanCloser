export type Option = { id: string; label: string; date: string; time: string; location: string; cost: number; sortOrder: number };
export type Response = { availability: Record<string, boolean>; budget: number };
export function decide(options: Option[], responses: Response[]) {
  if (!responses.length) return { winner: null, results: [] };
  const results = options.map(option => {
    const available = responses.filter(r => r.availability[option.id]).length;
    const budgetCompatible = responses.filter(r => r.budget >= option.cost).length;
    const fit = responses.filter(r => r.availability[option.id] && r.budget >= option.cost).length;
    return { option, fit, available, budgetCompatible, reason: `${fit} of ${responses.length} respondents are both available and within budget.` };
  }).sort((a,b) => b.fit-a.fit || b.available-a.available || b.budgetCompatible-a.budgetCompatible || a.option.cost-b.option.cost || a.option.sortOrder-b.option.sortOrder);
  return { winner: results[0]?.fit > 0 ? results[0] : null, results };
}
