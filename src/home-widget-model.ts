import { decide, type AvailabilityChoice, type Option, type Response } from "./decision-engine";

export const HOME_WIDGET_OPTIONS: Option[] = [
  { id: "park-walk", label: "Park walk", date: "Example", time: "7:00 PM", location: "", cost: 0, sortOrder: 0 },
  { id: "mini-golf", label: "Mini golf", date: "Example", time: "6:00 PM", location: "", cost: 65, sortOrder: 1 },
  { id: "dinner", label: "Dinner", date: "Example", time: "8:00 PM", location: "", cost: 100, sortOrder: 2 },
];

export type HomeWidgetVotes = Record<string, AvailabilityChoice>;
export const HOME_WIDGET_INITIAL_VOTES: HomeWidgetVotes = {
  "park-walk": "yes",
  "mini-golf": "maybe",
  dinner: "no",
};

export const HOME_WIDGET_INITIAL_BUDGET = 75;
export type HomeWidgetState = { votes: HomeWidgetVotes; budget: number };
export type HomeWidgetAction =
  | { type: "vote"; optionId: string; choice: AvailabilityChoice }
  | { type: "budget"; value: number }
  | { type: "reset" };

export const HOME_WIDGET_INITIAL_STATE: HomeWidgetState = {
  votes: HOME_WIDGET_INITIAL_VOTES,
  budget: HOME_WIDGET_INITIAL_BUDGET,
};

/** Pure demo-only transitions; no live plan or vote data is involved. */
export function homeWidgetReducer(state: HomeWidgetState, action: HomeWidgetAction): HomeWidgetState {
  if (action.type === "reset") {
    return { votes: { ...HOME_WIDGET_INITIAL_VOTES }, budget: HOME_WIDGET_INITIAL_BUDGET };
  }
  if (action.type === "budget") return { ...state, budget: action.value };
  return { ...state, votes: { ...state.votes, [action.optionId]: action.choice } };
}

// Clearly labelled fictional demonstration only, held in memory and never submitted.
const SAMPLE_FRIENDS: Response[] = [
  { availability: { "park-walk": "yes", "mini-golf": "maybe", dinner: "no" }, budget: 100 },
  { availability: { "park-walk": "yes", "mini-golf": "yes", dinner: "maybe" }, budget: 80 },
  { availability: { "park-walk": "yes", "mini-golf": "maybe", dinner: "no" }, budget: 70 },
];

export function getHomeWidgetRecommendation(votes: HomeWidgetVotes, budget: number) {
  const visitor: Response = { availability: votes, budget };
  const budgetExcludedOption = HOME_WIDGET_OPTIONS.find((option) => option.cost > budget && votes[option.id] !== "no");
  // This is a visitor-centric demonstration: explicitly unavailable or
  // over-budget options are removed before ranking the remaining choices.
  const candidates = HOME_WIDGET_OPTIONS.filter((option) => option.cost <= budget && votes[option.id] !== "no");
  const ranked = decide(candidates, [...SAMPLE_FRIENDS, visitor]);
  const noAffordableOption = !HOME_WIDGET_OPTIONS.some((option) => option.cost <= budget);
  if (!ranked.winner) return { winner: null, results: ranked.results, overBudget: noAffordableOption, allUnavailable: !noAffordableOption, budgetExcludedOption };

  // The visitor's sample vote and budget enter the same exact engine used for
  // plans. The sample friends' private budgets are never shown or persisted.
  return {
    winner: ranked.winner,
    results: ranked.results,
    overBudget: !ranked.winner && noAffordableOption,
    allUnavailable: false,
    budgetExcludedOption,
  };
}
