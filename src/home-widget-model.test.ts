import { describe, expect, it } from "vitest";
import { getHomeWidgetRecommendation, homeWidgetReducer, HOME_WIDGET_INITIAL_STATE, HOME_WIDGET_INITIAL_VOTES } from "./home-widget-model";

describe("illustrative homepage decision demonstration", () => {
  it("starts with the approved park / conditional golf / unavailable dinner example", () => {
    expect(getHomeWidgetRecommendation(HOME_WIDGET_INITIAL_VOTES, 75).winner?.option.id).toBe("park-walk");
  });
  it("keeps a free eligible choice available at a zero budget", () => {
    expect(getHomeWidgetRecommendation(HOME_WIDGET_INITIAL_VOTES, 0).winner?.option.cost).toBe(0);
  });
  it("recalculates when the visitor rejects the initial recommendation", () => {
    const votes = { ...HOME_WIDGET_INITIAL_VOTES, "park-walk": "no" as const };
    expect(getHomeWidgetRecommendation(votes, 75).winner?.option.id).toBe("mini-golf");
    expect(getHomeWidgetRecommendation(votes, 60).winner).toBeNull();
  });
  it("never recommends a No option even at a high budget", () => {
    const votes = Object.fromEntries(Object.keys(HOME_WIDGET_INITIAL_VOTES).map(id => [id, "no" as const]));
    expect(getHomeWidgetRecommendation(votes, 200).winner).toBeNull();
  });
  it("uses the exact decision engine for changed Yes and conditional answers", () => {
    const onlyGolf = { "park-walk": "no" as const, "mini-golf": "yes" as const, dinner: "no" as const };
    const yes = getHomeWidgetRecommendation(onlyGolf, 75);
    const maybe = getHomeWidgetRecommendation({ ...onlyGolf, "mini-golf": "maybe" }, 75);
    expect(yes.winner?.fit).toBeGreaterThan(maybe.winner?.fit ?? 0);
    expect(yes.winner?.option.id).toBe("mini-golf");
  });
  it("resets temporary changes without persistence", () => {
    const state = homeWidgetReducer(homeWidgetReducer(HOME_WIDGET_INITIAL_STATE, { type: "vote", optionId: "park-walk", choice: "no" }), { type: "budget", value: 0 });
    expect(homeWidgetReducer(state, { type: "reset" })).toEqual(HOME_WIDGET_INITIAL_STATE);
  });
  it("is deterministic", () => {
    expect(getHomeWidgetRecommendation(HOME_WIDGET_INITIAL_VOTES, 75)).toEqual(getHomeWidgetRecommendation(HOME_WIDGET_INITIAL_VOTES, 75));
  });
});
