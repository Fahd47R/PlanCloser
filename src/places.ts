export const PLACE_CATEGORIES = [
  { id: "coffee", label: "Coffee & Chill", query: "coffee shop cafe" },
  { id: "casual_dining", label: "Casual Dining", query: "casual restaurant" },
  { id: "nice_dinner", label: "Nice Dinner", query: "fine dining restaurant" },
  { id: "activities", label: "Activities", query: "family activities entertainment" },
  { id: "outdoor_free", label: "Outdoor / Free", query: "public park outdoor free" },
] as const;

export type PlaceCategoryId = (typeof PLACE_CATEGORIES)[number]["id"];
export type PlacePriceLevel = "FREE" | "INEXPENSIVE" | "MODERATE" | "EXPENSIVE" | "VERY_EXPENSIVE" | "UNSPECIFIED";

export type PlaceSuggestion = {
  id: string;
  name: string;
  address: string;
  category: string;
  categoryId: PlaceCategoryId;
  latitude: number | null;
  longitude: number | null;
  provider: "google";
  mapsUrl: string;
  priceLevel: PlacePriceLevel;
  isSponsored: boolean;
  sponsorLabel: string | null;
};

const CATEGORY_BY_ID = new Map(PLACE_CATEGORIES.map((category) => [category.id, category]));

export function categoryFor(id: string) {
  return CATEGORY_BY_ID.get(id as PlaceCategoryId);
}

function readPriceLevel(value: unknown): PlacePriceLevel {
  const normalized = String(value).replace(/^PRICE_LEVEL_/, "");
  return ["FREE", "INEXPENSIVE", "MODERATE", "EXPENSIVE", "VERY_EXPENSIVE"].includes(normalized)
    ? normalized as PlacePriceLevel
    : "UNSPECIFIED";
}

export function normalizeGooglePlace(raw: Record<string, unknown>, categoryId: PlaceCategoryId): PlaceSuggestion | null {
  const id = typeof raw.id === "string" ? raw.id : "";
  const displayName = raw.displayName as { text?: unknown } | undefined;
  const name = typeof displayName?.text === "string" ? displayName.text.trim() : "";
  if (!id || !name) return null;
  const location = raw.location as { latitude?: unknown; longitude?: unknown } | undefined;
  const latitude = typeof location?.latitude === "number" && Math.abs(location.latitude) <= 90 ? location.latitude : null;
  const longitude = typeof location?.longitude === "number" && Math.abs(location.longitude) <= 180 ? location.longitude : null;
  return {
    id,
    name: name.slice(0, 200),
    address: typeof raw.formattedAddress === "string" ? raw.formattedAddress.slice(0, 500) : "",
    category: typeof (raw.primaryTypeDisplayName as { text?: unknown } | undefined)?.text === "string"
      ? ((raw.primaryTypeDisplayName as { text: string }).text).slice(0, 100)
      : categoryFor(categoryId)?.label ?? "Place",
    categoryId,
    latitude,
    longitude,
    provider: "google",
    mapsUrl: typeof raw.googleMapsUri === "string" ? raw.googleMapsUri : `https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(id)}`,
    priceLevel: readPriceLevel(raw.priceLevel),
    isSponsored: false,
    sponsorLabel: null,
  };
}

const PRICE_RANK: Record<PlacePriceLevel, number> = {
  FREE: 0, INEXPENSIVE: 1, UNSPECIFIED: 2, MODERATE: 3, EXPENSIVE: 4, VERY_EXPENSIVE: 5,
};

/** Selects real results into a category-diverse set; never invents missing venues. */
export function buildBalancedThreePack(places: PlaceSuggestion[]): PlaceSuggestion[] {
  const unique = [...new Map(places.map((place) => [place.id, place])).values()];
  const budgetFriendly = unique
    .filter((place) => place.priceLevel === "FREE" || place.priceLevel === "INEXPENSIVE")
    .sort((a, b) => PRICE_RANK[a.priceLevel] - PRICE_RANK[b.priceLevel]);
  const activity = unique.filter((place) => place.categoryId === "activities" || place.categoryId === "outdoor_free");
  const midRange = unique
    .filter((place) => place.priceLevel === "MODERATE")
    .sort((a, b) => PRICE_RANK[a.priceLevel] - PRICE_RANK[b.priceLevel]);
  const expensive = unique
    .filter((place) => place.priceLevel === "EXPENSIVE" || place.priceLevel === "VERY_EXPENSIVE")
    .sort((a, b) => PRICE_RANK[b.priceLevel] - PRICE_RANK[a.priceLevel]);
  const picked: PlaceSuggestion[] = [];
  const add = (candidate?: PlaceSuggestion) => {
    if (candidate && !picked.some((place) => place.id === candidate.id) && picked.length < 3) picked.push(candidate);
  };
  add(budgetFriendly[0]);
  add(midRange[0]);
  add(activity[0]);
  if (picked.length < 3) add(budgetFriendly[1]);
  if (picked.length < 3) add(expensive[0]);
  if (picked.length < 3) add(unique.find((place) => place.priceLevel === "UNSPECIFIED" && !picked.some((item) => item.id === place.id)));
  for (const place of unique) add(place);
  return picked;
}

export function formatProviderPriceLevel(level: PlacePriceLevel) {
  return level === "UNSPECIFIED" ? "" : level.toLowerCase().replace(/_/g, " ");
}

export async function hydratePlaceOptions<T extends Record<string, unknown>>(
  options: T[],
  invoke: (name: string, args: { body: Record<string, unknown> }) => Promise<{ data: unknown; error: unknown }>,
): Promise<Array<T & Record<string, unknown>>> {
  const ids = [...new Set(options.flatMap((option) =>
    option.place_provider === "google" && typeof option.place_provider_id === "string"
      ? [option.place_provider_id]
      : [],
  ))].slice(0, 5);
  if (!ids.length) return options as Array<T & Record<string, unknown>>;
  try {
    const { data, error } = await invoke("place-search", { body: { action: "details", placeIds: ids } });
    if (error || !data || typeof data !== "object") return options as Array<T & Record<string, unknown>>;
    const places = (data as { places?: unknown }).places;
    if (!Array.isArray(places)) return options as Array<T & Record<string, unknown>>;
    const byId = new Map(places.flatMap((place) => {
      if (!place || typeof place !== "object") return [];
      const item = place as Record<string, unknown>;
      return typeof item.id === "string" ? [[item.id, item] as const] : [];
    }));
    return options.map((option): T & Record<string, unknown> => {
      if (option.place_provider !== "google" || typeof option.place_provider_id !== "string") return option;
      const details = byId.get(option.place_provider_id);
      if (!details) return option;
      return {
        ...option,
        place_name: typeof details.name === "string" ? details.name : null,
        place_category: typeof details.category === "string" ? details.category : option.place_category,
        location: typeof details.address === "string" ? details.address : null,
        place_latitude: typeof details.latitude === "number" ? details.latitude : null,
        place_longitude: typeof details.longitude === "number" ? details.longitude : null,
        place_price_level: typeof details.priceLevel === "string" ? details.priceLevel : "UNSPECIFIED",
        maps_url: typeof details.mapsUrl === "string" ? details.mapsUrl : null,
      };
    });
  } catch {
    return options as Array<T & Record<string, unknown>>;
  }
}
