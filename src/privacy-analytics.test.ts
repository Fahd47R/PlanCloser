import { describe, expect, it } from "vitest";
import { filterAnalyticsEvent } from "./privacy-analytics";
describe("analytics privacy boundary", () => {
  it.each(["/p/secret", "/plan/secret/confirmed", "/app", "/app/plans/private-id", "/create", "/login", "/auth/callback", "/unknown"]) ("drops private and unknown route %s", path => {
    expect(filterAnalyticsEvent({ type: "pageview", url: `https://example.test${path}?email=private#access_token=secret` })).toBeNull();
  });
  it("removes every query and fragment from public page URLs", () => {
    expect(filterAnalyticsEvent({ type: "pageview", url: "https://example.test/privacy?email=private&token=secret#access_token=secret" })).toEqual({ type: "pageview", url: "https://example.test/privacy" });
  });
  it("rejects custom events and invalid URLs", () => {
    expect(filterAnalyticsEvent({ type: "event", url: "https://example.test/" })).toBeNull();
    expect(filterAnalyticsEvent({ type: "pageview", url: "invalid" })).toBeNull();
  });
});
