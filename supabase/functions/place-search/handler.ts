type LimitClient = {
  rpc(name: string, params: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string } | null }>;
};

type PlaceSearchDependencies = {
  getEnv(name: string): string | undefined;
  createAdmin(url: string, serviceRoleKey: string): LimitClient;
  fetchImpl?: typeof fetch;
  findFeaturedPlaces?: (placeIds: string[]) => Promise<Map<string, string>>;
};

type Coordinate = { latitude: number; longitude: number };
type SearchBody = {
  action?: unknown;
  city?: unknown;
  neighborhood?: unknown;
  query?: unknown;
  category?: unknown;
  nearby?: unknown;
  language?: unknown;
  placeIds?: unknown;
};

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MAX_BODY_BYTES = 8 * 1024;
const CATEGORY_SEARCH_TERMS: Record<string, string> = {
  coffee: "coffee shop cafe",
  casual_dining: "casual restaurant",
  nice_dinner: "fine dining restaurant",
  activities: "activities entertainment",
  outdoor_free: "outdoor park",
};
const GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json";
const PLACES_URL = "https://places.googleapis.com/v1/places:searchText";

function json(body: Record<string, unknown>, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });
}

async function keyedHash(value: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function clientIp(request: Request) {
  return request.headers.get("cf-connecting-ip")?.trim()
    || request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean).at(-1)
    || "unknown";
}

async function readBody(request: Request): Promise<SearchBody> {
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) throw new Error("request_too_large");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) throw new Error("request_too_large");
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_request");
  return value as SearchBody;
}

function textField(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function readCoordinate(value: unknown): Coordinate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const coordinate = value as Record<string, unknown>;
  const latitude = coordinate.latitude;
  const longitude = coordinate.longitude;
  if (typeof latitude !== "number" || typeof longitude !== "number"
    || !Number.isFinite(latitude) || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

async function geocode(fetchImpl: typeof fetch, query: string, apiKey: string, language: string): Promise<Coordinate | null> {
  const url = new URL(GEOCODE_URL);
  url.searchParams.set("address", query);
  url.searchParams.set("key", apiKey);
  url.searchParams.set("language", language);
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("provider_unavailable");
  const data = await response.json() as {
    status?: string;
    results?: Array<{ geometry?: { location?: Coordinate } }>;
  };
  if (data.status === "ZERO_RESULTS") return null;
  if (data.status !== "OK") throw new Error("provider_unavailable");
  return readCoordinate(data.results?.[0]?.geometry?.location);
}

function validRequest(body: SearchBody) {
  const action = body.action;
  if (action === "geocode") return Boolean(textField(body.query, 180));
  if (action === "details") return Array.isArray(body.placeIds) && body.placeIds.length >= 1 && body.placeIds.length <= 5
    && body.placeIds.every((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(id));
  if (action !== "search" || typeof body.category !== "string" || !CATEGORY_SEARCH_TERMS[body.category]) return false;
  const nearby = readCoordinate(body.nearby);
  const city = textField(body.city, 120);
  const neighborhood = textField(body.neighborhood, 120);
  const query = textField(body.query, 120);
  return Boolean(nearby || city) && (!body.nearby || nearby !== null) && Boolean(city || nearby) && neighborhood.length <= 120 && query.length <= 120;
}

export function createPlaceSearchHandler(dependencies: PlaceSearchDependencies) {
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  return async function placeSearch(request: Request): Promise<Response> {
    if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    let body: SearchBody;
    try { body = await readBody(request); }
    catch (error) {
      return json({ error: error instanceof Error && error.message === "request_too_large" ? "Request is too large." : "Invalid request." }, 400);
    }
    if (!validRequest(body)) return json({ error: "Choose a valid search area and category." }, 400);

    const url = dependencies.getEnv("SUPABASE_URL");
    const serviceKey = dependencies.getEnv("SUPABASE_SERVICE_ROLE_KEY");
    const apiKey = dependencies.getEnv("GOOGLE_PLACES_API_KEY");
    if (!url || !serviceKey || !apiKey) return json({ error: "Live place search is not configured. You can still enter a location manually." }, 503);

    try {
      const admin = dependencies.createAdmin(url, serviceKey);
      const keyHash = await keyedHash(`place_search:${clientIp(request)}`, serviceKey);
      const { data, error } = await admin.rpc("check_guest_rate_limit", {
        p_key_hash: keyHash,
        p_action: "place_search",
        p_limit: 12,
        p_window_seconds: 60,
      });
      const limit = data as { allowed?: boolean; retry_after_seconds?: number } | null;
      if (error || !limit) return json({ error: "Place search is temporarily unavailable." }, 503);
      if (!limit.allowed) return json({ error: "Too many searches. Please wait before trying again." }, 429, { "Retry-After": String(limit.retry_after_seconds ?? 60) });
      const globalHash = await keyedHash("place_search:global", serviceKey);
      const globalLimit = await admin.rpc("check_guest_rate_limit", {
        p_key_hash: globalHash,
        p_action: "place_search",
        p_limit: 240,
        p_window_seconds: 60,
      });
      const globalBucket = globalLimit.data as { allowed?: boolean; retry_after_seconds?: number } | null;
      if (globalLimit.error || !globalBucket) return json({ error: "Place search is temporarily unavailable." }, 503);
      if (!globalBucket.allowed) return json({ error: "Place search is busy. Please try again shortly." }, 429, { "Retry-After": String(globalBucket.retry_after_seconds ?? 60) });

      const language = body.language === "ar" ? "ar" : "en";
      if (body.action === "geocode") {
        const coordinate = await geocode(fetchImpl, textField(body.query, 180), apiKey, language);
        return coordinate ? json({ coordinate }) : json({ error: "No matching location was found." }, 404);
      }

      if (body.action === "details") {
        const ids = body.placeIds as string[];
        const places = await Promise.all(ids.map(async (id) => {
          const response = await fetchImpl(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`, {
            headers: {
              "X-Goog-Api-Key": apiKey,
              "X-Goog-FieldMask": "id,displayName,formattedAddress,location,primaryTypeDisplayName,googleMapsUri,priceLevel",
            },
            signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) return null;
          const place = await response.json() as Record<string, unknown>;
          return mapProviderPlace(place, "selected venue");
        }));
        return json({ places: places.filter(Boolean), attribution: "Google Maps" });
      }

      const category = body.category as string;
      const nearby = readCoordinate(body.nearby);
      const city = textField(body.city, 120);
      const neighborhood = textField(body.neighborhood, 120);
      let center = nearby;
      if (!center) center = await geocode(fetchImpl, [neighborhood, city].filter(Boolean).join(", "), apiKey, language);
      const query = [
        textField(body.query, 120),
        CATEGORY_SEARCH_TERMS[category],
        ...(nearby ? [] : [city, neighborhood]),
      ].filter(Boolean).join(" ");
      const placesResponse = await fetchImpl(PLACES_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location,places.primaryTypeDisplayName,places.googleMapsUri,places.priceLevel",
        },
        body: JSON.stringify({
          textQuery: query,
          maxResultCount: 8,
          languageCode: language,
          ...(center ? { locationBias: { circle: { center, radius: 8000 } } } : {}),
        }),
        signal: AbortSignal.timeout(6500),
      });
      if (!placesResponse.ok) throw new Error("provider_unavailable");
      const result = await placesResponse.json() as { places?: Array<Record<string, unknown>> };
      const places = (Array.isArray(result.places) ? result.places : []).flatMap((place) => {
        const normalized = mapProviderPlace(place, category);
        return normalized ? [normalized] : [];
      });

      const featuredEnabled = dependencies.getEnv("ENABLE_SPONSORED_PLACES") === "true";
      if (featuredEnabled && places.length && dependencies.findFeaturedPlaces) {
        try {
          const sponsoredLabels = await dependencies.findFeaturedPlaces(places.map((place) => place.id));
          for (const place of places) {
            const sponsorLabel = sponsoredLabels.get(place.id);
            if (sponsorLabel) {
              place.isSponsored = true;
              place.sponsorLabel = sponsorLabel.slice(0, 100);
            }
          }
        } catch {
          // Search remains available if the optional featured-placement table is unavailable.
        }
      }
      return json({
        sponsored: places.filter((place) => place.isSponsored),
        places: places.filter((place) => !place.isSponsored),
        attribution: "Google Maps",
      });
    } catch {
      return json({ error: "Place search is temporarily unavailable. Enter a location manually or try again later." }, 503);
    }
  };
}

function mapProviderPlace(place: Record<string, unknown>, categoryId: string) {
  const id = typeof place.id === "string" ? place.id : "";
  const displayName = place.displayName as { text?: unknown } | undefined;
  const name = typeof displayName?.text === "string" ? displayName.text.trim().slice(0, 200) : "";
  if (!id || !name) return null;
  const location = readCoordinate(place.location);
  const typeName = place.primaryTypeDisplayName as { text?: unknown } | undefined;
  const rawPriceLevel = typeof place.priceLevel === "string" ? place.priceLevel.replace(/^PRICE_LEVEL_/, "") : "UNSPECIFIED";
  return {
    id,
    name,
    address: typeof place.formattedAddress === "string" ? place.formattedAddress.slice(0, 500) : "",
    category: typeof typeName?.text === "string" ? typeName.text.slice(0, 100) : categoryId,
    categoryId,
    latitude: location?.latitude ?? null,
    longitude: location?.longitude ?? null,
    provider: "google",
    mapsUrl: typeof place.googleMapsUri === "string" ? place.googleMapsUri : `https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(id)}`,
    priceLevel: ["FREE", "INEXPENSIVE", "MODERATE", "EXPENSIVE", "VERY_EXPENSIVE"].includes(rawPriceLevel) ? rawPriceLevel : "UNSPECIFIED",
    isSponsored: false,
    sponsorLabel: null,
  };
}
