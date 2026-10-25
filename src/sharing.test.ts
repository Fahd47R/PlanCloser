import { describe, expect, it } from "vitest";
import { buildPlanInviteMessage, buildPlanReminderMessage, whatsappShareUrl } from "./sharing";

describe("organizer sharing messages", () => {
  it("includes the public invite and budget privacy copy", () => {
    const text = buildPlanInviteMessage("https://plans.test/p/abc");
    expect(text).toContain("https://plans.test/p/abc");
    expect(text).toContain("No account needed");
    expect(text).toContain("your budget stays private");
  });

  it("uses real response counts and the configured expected count", () => {
    expect(buildPlanReminderMessage("Friday Dinner", "https://plans.test/p/x", 4, 6))
      .toContain("4 of 6 people have voted on Friday Dinner. We are waiting for 2 more responses.");
  });

  it("does not invent an expected count when none is available", () => {
    const text = buildPlanReminderMessage("Friday Dinner", "https://plans.test/p/x", 4, null);
    expect(text).toBe("4 people have voted on Friday Dinner. Vote here: https://plans.test/p/x");
    expect(text).not.toContain("of 6");
  });

  it("URL-encodes the full message for the WhatsApp web share endpoint", () => {
    const message = "Vote here: https://plans.test/p/a?b=1\nTakes 10 seconds";
    const url = new URL(whatsappShareUrl(message));
    expect(url.origin + url.pathname).toBe("https://wa.me/");
    expect(url.searchParams.get("text")).toBe(message);
  });
});
