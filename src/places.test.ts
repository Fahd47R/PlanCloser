import { describe, expect, it, vi } from "vitest";
import { buildBalancedThreePack, buildCuratedMadinahThreePack, CURATED_MADINAH_PLACES, findCuratedMadinahPlaces, hydratePlaceOptions, isMadinahCity, normalizeGooglePlace, type PlaceSuggestion } from "./places";

const place = (id: string, categoryId: PlaceSuggestion["categoryId"], priceLevel: PlaceSuggestion["priceLevel"]): PlaceSuggestion => ({
  id, categoryId, priceLevel, name: id, address: "address", category: categoryId,
  latitude: null, longitude: null, provider: "google", mapsUrl: "https://maps.google.com/",
  isSponsored: false, sponsorLabel: null,
});

describe("place provider mapping and Smart Mix", () => {
  it("loads the submitted Madinah catalog with the five expected category counts", () => {
    expect(CURATED_MADINAH_PLACES).toHaveLength(100);
    expect(Object.fromEntries([...new Set(CURATED_MADINAH_PLACES.map((item) => item.categoryId))]
      .map((category) => [category, CURATED_MADINAH_PLACES.filter((item) => item.categoryId === category).length])))
      .toEqual({ coffee: 30, casual_dining: 30, nice_dinner: 15, activities: 15, outdoor_free: 10 });
    expect(CURATED_MADINAH_PLACES.every((item) => item.provider === "curated" && item.mapsUrl.includes("google.com/maps/search"))).toBe(true);
  });

  it("recognizes Madinah aliases and filters the local catalog by category, neighborhood, English, and Arabic name", () => {
    expect(isMadinahCity("Medina, Saudi Arabia")).toBe(true);
    expect(isMadinahCity("المدينة المنورة")).toBe(true);
    expect(isMadinahCity("Riyadh")).toBe(false);
    expect(findCuratedMadinahPlaces({ categoryId: "coffee", neighborhood: "Quba", query: "إيلا" }).map((item) => item.id)).toContain("madinah-003");
    expect(findCuratedMadinahPlaces({ query: "Ella Café" }).map((item) => item.id)).toContain("madinah-003");
    expect(findCuratedMadinahPlaces({ categoryId: "activities" })).toHaveLength(15);
  });

  it("returns local results for each requested Madinah neighborhood without a network request", () => {
    for (const neighborhood of ["Sultana", "Quba Boulevard", "2nd Ring Rd", "Al-Hijrah", "Khalidiyah", "Uhud"]) {
      expect(findCuratedMadinahPlaces({ neighborhood }).length, neighborhood).toBeGreaterThan(0);
    }
  });

  it("keeps submitted menu examples out of the real plan price tier and makes a deterministic varied catalog mix", () => {
    const first = buildCuratedMadinahThreePack(CURATED_MADINAH_PLACES);
    expect(first).toHaveLength(3);
    expect(first.map((item) => item.id)).toEqual(["madinah-091", "madinah-001", "madinah-076"]);
    expect(first.map((item) => item.categoryId)).toEqual(["outdoor_free", "coffee", "activities"]);
    expect(CURATED_MADINAH_PLACES.filter((item) => item.reportedPriceNote).every((item) => item.priceLevel === "UNSPECIFIED")).toBe(true);
    expect(CURATED_MADINAH_PLACES.find((item) => item.id === "madinah-077")).toMatchObject({
      reportedPriceNote: null,
      catalogNote: "60/90/120 min court bookings; free basic rackets",
    });
  });

  it("normalizes real provider fields and leaves unknown cost as unavailable", () => {
    const result = normalizeGooglePlace({
      id: "place-1", displayName: { text: "Cafe" }, formattedAddress: "Madinah",
      location: { latitude: 24.4, longitude: 39.6 },
    }, "coffee");
    expect(result?.name).toBe("Cafe");
    expect(result?.latitude).toBe(24.4);
    expect(result?.priceLevel).toBe("UNSPECIFIED");
    expect(result?.isSponsored).toBe(false);
    expect(normalizeGooglePlace({ id: "place-2", displayName: { text: "Dinner" }, priceLevel: "PRICE_LEVEL_MODERATE" }, "nice_dinner")?.priceLevel).toBe("MODERATE");
  });

  it("builds a varied three-pack from actual unique results and never fabricates missing items", () => {
    const results = [
      place("cheap", "coffee", "INEXPENSIVE"),
      place("mid", "casual_dining", "MODERATE"),
      place("outdoor", "outdoor_free", "UNSPECIFIED"),
      place("duplicate", "outdoor_free", "UNSPECIFIED"),
    ];
    const mix = buildBalancedThreePack(results);
    expect(mix).toHaveLength(3);
    expect(mix.map((item) => item.id)).toEqual(["cheap", "mid", "outdoor"]);
    expect(buildBalancedThreePack(results.slice(0, 2))).toHaveLength(2);
    expect(buildBalancedThreePack(results.slice(0, 2))).toEqual(results.slice(0, 2));
  });

  it("hydrates stored Google place IDs on demand without persisting provider content", async () => {
    const stored = [{ id: "option-1", place_provider: "google", place_provider_id: "ChI123", place_name: null }];
    const invoke = vi.fn(async () => ({
      data: { places: [{ id: "ChI123", name: "Live venue", address: "Current address", latitude: 24.4 }] },
      error: null,
    }));
    const hydrated = await hydratePlaceOptions(stored, invoke);
    expect(hydrated[0]).toMatchObject({ place_name: "Live venue", location: "Current address" });
    expect(stored[0].place_name).toBeNull();
    expect(invoke).toHaveBeenCalledWith("place-search", { body: { action: "details", placeIds: ["ChI123"] } });
  });
});
