import { describe, expect, it } from "vitest";
import { defaultCurrencyForLanguage, isSupportedCurrency } from "./locale-currency";

describe("locale-currency defaults", () => {
  it("defaults strictly to USD for English and SAR for Arabic without timezone sniffing", () => {
    expect(defaultCurrencyForLanguage("en")).toBe("USD");
    expect(defaultCurrencyForLanguage("ar")).toBe("SAR");
  });

  it("validates supported currency codes", () => {
    expect(isSupportedCurrency("USD")).toBe(true);
    expect(isSupportedCurrency("SAR")).toBe(true);
    expect(isSupportedCurrency("AED")).toBe(true);
    expect(isSupportedCurrency("EUR")).toBe(true);
    expect(isSupportedCurrency("GBP")).toBe(true);
    expect(isSupportedCurrency("XYZ")).toBe(false);
  });
});
