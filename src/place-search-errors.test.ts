import { describe, expect, it } from "vitest";
import { placeSearchFailureMessage } from "./place-search-errors";

describe("place search error guidance", () => {
  it("explains that missing provider configuration still allows manual entry", async () => {
    const response = new Response(JSON.stringify({ error: "Live place search is not configured. You can still enter a location manually." }), { status: 503 });
    await expect(placeSearchFailureMessage({ context: response }, "en")).resolves.toContain("not configured yet");
    await expect(placeSearchFailureMessage({ context: response }, "ar")).resolves.toContain("غير مُعدّ بعد");
  });

  it("gives rate-limited searches a retry instruction", async () => {
    const response = new Response(JSON.stringify({ error: "Too many searches. Please wait before trying again." }), { status: 429 });
    await expect(placeSearchFailureMessage({ context: response }, "en")).resolves.toContain("wait a moment");
  });

  it("does not expose arbitrary response details or hide the manual-entry fallback", async () => {
    const response = new Response(JSON.stringify({ error: "private provider diagnostic" }), { status: 503 });
    const message = await placeSearchFailureMessage({ context: response }, "en");
    expect(message).toContain("enter a location manually");
    expect(message).not.toContain("private provider diagnostic");
    await expect(placeSearchFailureMessage({ context: new Error("network") }, "ar")).resolves.toContain("إدخال الموقع يدوياً");
  });
});
