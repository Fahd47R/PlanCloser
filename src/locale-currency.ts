export const SUPPORTED_CURRENCIES = ["USD", "SAR", "AED", "EUR", "GBP"] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export function isSupportedCurrency(value: string): value is SupportedCurrency {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
}

export function getClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function defaultCurrencyForLanguage(language: "en" | "ar"): SupportedCurrency {
  return language === "ar" ? "SAR" : "USD";
}
