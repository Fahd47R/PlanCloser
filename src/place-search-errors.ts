type PlaceSearchFunctionError = { context?: unknown };

/** Converts safe Edge Function responses into useful, localized recovery guidance. */
export async function placeSearchFailureMessage(error: PlaceSearchFunctionError, language: "en" | "ar"): Promise<string> {
  const fallback = language === "ar"
    ? "تعذر البحث عن الأماكن حالياً. يمكنك إدخال الموقع يدوياً أو المحاولة لاحقاً."
    : "Place search is unavailable right now. You can enter a location manually or try again later.";
  const context = error.context;
  if (!(context instanceof Response)) return fallback;

  try {
    const payload: unknown = await context.clone().json();
    const serverMessage = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
      ? payload.error.toLowerCase()
      : "";

    if (serverMessage.includes("not configured")) {
      return language === "ar"
        ? "البحث المباشر عن الأماكن غير مُعدّ بعد. يمكنك إدخال الموقع يدوياً."
        : "Live place search is not configured yet. You can still enter a location manually.";
    }
    if (context.status === 429 || serverMessage.includes("too many searches")) {
      return language === "ar"
        ? "أجريت عمليات بحث كثيرة. انتظر قليلاً ثم حاول مرة أخرى."
        : "Too many searches. Please wait a moment and try again.";
    }
  } catch {
    // Network and non-JSON failures use the generic, safe recovery message.
  }
  return fallback;
}
