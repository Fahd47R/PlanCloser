import { describe, expect, it } from "vitest";
import { getHomeWidgetRecommendation, homeWidgetReducer, HOME_WIDGET_INITIAL_BUDGET, HOME_WIDGET_INITIAL_STATE, HOME_WIDGET_INITIAL_VOTES } from "./home-widget-model";

describe("compact homepage decision demonstration", () => {
  it("resets all temporary votes and budget changes and restores the initial recommendation", () => {
    const changedVote = homeWidgetReducer(HOME_WIDGET_INITIAL_STATE, { type: "vote", optionId: "mini-golf", choice: "no" });
    const changedBudget = homeWidgetReducer(changedVote, { type: "budget", value: 15 });
    const reset = homeWidgetReducer(changedBudget, { type: "reset" });
    expect(reset).toEqual({ votes: HOME_WIDGET_INITIAL_VOTES, budget: HOME_WIDGET_INITIAL_BUDGET });
    expect(getHomeWidgetRecommendation(reset.votes, reset.budget).winner?.option.id).toBe("mini-golf");
  });

  it("recommends Mini Golf at 75 SAR from the integer-scored sample votes", () => {
    expect(getHomeWidgetRecommendation(HOME_WIDGET_INITIAL_VOTES, 75).winner?.option.id).toBe("mini-golf");
  });

  it("recommends Italian Bistro at 45 SAR when Mini Golf is over budget", () => {
    const result = getHomeWidgetRecommendation(HOME_WIDGET_INITIAL_VOTES, 45);
    expect(result.winner?.option.id).toBe("italian-bistro");
    expect(result.overBudget).toBe(false);
    expect(result.budgetExcludedOption?.id).toBe("mini-golf");
  });

  it("shows no consensus when every sample option exceeds 15 SAR", () => {
    const result = getHomeWidgetRecommendation(HOME_WIDGET_INITIAL_VOTES, 15);
    expect(result.winner).toBeNull();
    expect(result.overBudget).toBe(true);
  });

  it("does not recommend an option when the visitor marks every option No", () => {
    const allNo = Object.fromEntries(Object.keys(HOME_WIDGET_INITIAL_VOTES).map((id) => [id, "no" as const]));
    expect(getHomeWidgetRecommendation(allNo, 75).winner).toBeNull();
  });

  it("recalculates when a visitor changes a vote", () => {
    const votes = { ...HOME_WIDGET_INITIAL_VOTES, "mini-golf": "no" as const };
    expect(getHomeWidgetRecommendation(votes, 75).winner?.option.id).toBe("italian-bistro");
  });

  it("lets a changed Yes, Maybe, or No answer update eligibility and outcome", () => {
    const allYes = Object.fromEntries(Object.keys(HOME_WIDGET_INITIAL_VOTES).map((id) => [id, "yes" as const]));
    const maybeVote = { ...HOME_WIDGET_INITIAL_VOTES, "mini-golf": "maybe" as const };
    const noVote = { ...HOME_WIDGET_INITIAL_VOTES, "italian-bistro": "no" as const };
    expect(getHomeWidgetRecommendation(allYes, 75).winner?.option.id).toBe("mini-golf");
    expect(getHomeWidgetRecommendation(maybeVote, 75).winner?.fit).toBe(3.2);
    const changedMaybeToYes = { ...HOME_WIDGET_INITIAL_VOTES, "italian-bistro": "yes" as const };
    const changed = getHomeWidgetRecommendation(changedMaybeToYes, 75);
    expect(changed.results.find((item) => item.option.id === "italian-bistro")?.fit).toBe(3.2);
    expect(getHomeWidgetRecommendation(noVote, 45).winner).toBeNull();
  });

  it("is deterministic", () => {
    expect(getHomeWidgetRecommendation(HOME_WIDGET_INITIAL_VOTES, 75))
      .toEqual(getHomeWidgetRecommendation(HOME_WIDGET_INITIAL_VOTES, 75));
  });
});
