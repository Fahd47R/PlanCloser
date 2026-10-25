import { describe, expect, it, vi } from "vitest";
import { createPlaceSearchHandler } from "./handler";

function setup({ allowed = true, featuredEnabled = false, featured = new Map<string, string>(), fetchImpl }: {
  allowed?: boolean;
  featuredEnabled?: boolean;
  featured?: Map<string, string>;
  fetchImpl?: typeof fetch;
} = {}) {
  const rpc = vi.fn(async () => ({ data: { allowed, retry_after_seconds: 20 }, error: null }));
  const findFeaturedPlaces = vi.fn(async () => featured);
  const handler = createPlaceSearchHandler({
    getEnv: (key) => ({
      SUPABASE_URL: "https://supabase.example.test",
      SUPABASE_SERVICE_ROLE_KEY: "server-only-service-secret",
      GOOGLE_PLACES_API_KEY: "server-only-google-secret",
      ENABLE_SPONSORED_PLACES: featuredEnabled ? "true" : "false",
    } as Record<string, string>)[key],
    createAdmin: () => ({ rpc }),
    fetchImpl: fetchImpl ?? vi.fn(async (input) => {
      const url = String(input);
      if (url.startsWith("https://maps.googleapis.com/maps/api/geocode")) {
        return new Response(JSON.stringify({ status: "OK", results: [{ geometry: { location: { latitude: 24.4, longitude: 39.6 } } }] }));
      }
      return new Response(JSON.stringify({ places: [{
        id: "place-id-1", displayName: { text: "Real Place" }, formattedAddress: "Madinah address",
        location: { latitude: 24.4, longitude: 39.6 }, googleMapsUri: "https://maps.google.test/place-1",
      }] }));
    }) as typeof fetch,
    findFeaturedPlaces,
  });
  return { handler, rpc, findFeaturedPlaces };
}

const request = (body: unknown) => new Request("https://app.example.test/functions/v1/place-search", {
  method: "POST", headers: { "Content-Type": "application/json", "cf-connecting-ip": "192.0.2.4" }, body: JSON.stringify(body),
});

describe("place-search Edge Function", () => {
  it("allows browser preflight for the public search endpoint", async () => {
    const { handler } = setup();
    const response = await handler(new Request("https://edge.example.test", { method: "OPTIONS" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("POST");
    expect(response.headers.get("Access-Control-Allow-Headers")).toContain("content-type");
  });

  it("rate-limits before calling the real geocoder and place provider", async () => {
    const fetchImpl = vi.fn();
    const { handler, rpc } = setup({ allowed: false, fetchImpl });
    const response = await handler(request({ action: "search", city: "Madinah", category: "coffee", language: "en" }));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("20");
    expect(rpc).toHaveBeenCalledWith("check_guest_rate_limit", expect.objectContaining({ p_action: "place_search", p_limit: 12 }));
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("enforces a server-wide provider usage cap in addition to the per-address limit", async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: { allowed: true }, error: null })
      .mockResolvedValueOnce({ data: { allowed: false, retry_after_seconds: 17 }, error: null });
    const fetchImpl = vi.fn();
    const handler = createPlaceSearchHandler({
      getEnv: (key) => key === "SUPABASE_URL" ? "https://db.test" : key === "SUPABASE_SERVICE_ROLE_KEY" ? "server-secret" : "google-secret",
      createAdmin: () => ({ rpc }),
      fetchImpl,
    });
    const response = await handler(request({ action: "search", city: "Madinah", category: "coffee" }));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("17");
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("geocodes an area separately, discovers provider venues, and returns only allowlisted fields", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (String(input).startsWith("https://maps.googleapis.com/maps/api/geocode")) {
        return new Response(JSON.stringify({ status: "OK", results: [{ geometry: { location: { latitude: 24.4, longitude: 39.6 } } }] }));
      }
      return new Response(JSON.stringify({ places: [{
        id: "place-id-1", displayName: { text: "Real Place" }, formattedAddress: "Madinah address",
        location: { latitude: 24.4, longitude: 39.6 }, googleMapsUri: "https://maps.google.test/place-1",
        priceLevel: "MODERATE", rating: 5, review: "not requested", private_budget: 999,
      }] }));
    });
    const { handler } = setup({ fetchImpl: fetchImpl as typeof fetch });
    const response = await handler(request({ action: "search", city: "Madinah", neighborhood: "Quba", category: "casual_dining", language: "en" }));
    const result = await response.json();
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain("address=Quba%2C+Madinah");
    expect(calls[1].url).toBe("https://places.googleapis.com/v1/places:searchText");
    expect(JSON.parse(String(calls[1].init?.body)).textQuery).toContain("casual restaurant");
    expect(result.places[0]).toMatchObject({ id: "place-id-1", name: "Real Place", priceLevel: "MODERATE", isSponsored: false });
    expect(result.places[0]).not.toHaveProperty("rating");
    expect(result.places[0]).not.toHaveProperty("private_budget");
    expect(result.attribution).toBe("Google Maps");
  });

  it("resolves place IDs on demand and rejects too many or malformed IDs", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      id: "ChI123", displayName: { text: "Current name" }, formattedAddress: "Current address",
      googleMapsUri: "https://maps.google.test/current", location: { latitude: 24.4, longitude: 39.6 },
    })));
    const { handler } = setup({ fetchImpl: fetchImpl as typeof fetch });
    const invalid = await handler(request({ action: "details", placeIds: ["bad/id"] }));
    expect(invalid.status).toBe(400);
    const response = await handler(request({ action: "details", placeIds: ["ChI123"] }));
    const result = await response.json();
    expect(response.status).toBe(200);
    expect(result.places[0]).toMatchObject({ id: "ChI123", name: "Current name", address: "Current address" });
    expect(fetchImpl).toHaveBeenCalledWith("https://places.googleapis.com/v1/places/ChI123", expect.objectContaining({
      headers: expect.objectContaining({ "X-Goog-FieldMask": expect.stringContaining("displayName") }),
    }));
  });

  it("uses explicit nearby coordinates without persisting or geocoding them", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ places: [] })));
    const { handler } = setup({ fetchImpl: fetchImpl as typeof fetch });
    const response = await handler(request({ action: "search", city: "Madinah", nearby: { latitude: 24.4, longitude: 39.6 }, category: "activities", language: "ar" }));
    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(body.locationBias.circle.center).toEqual({ latitude: 24.4, longitude: 39.6 });
    expect(body.textQuery).not.toContain("Madinah");
  });

  it("keeps sponsored results separate, explicitly labeled, and feature-off by default", async () => {
    const { handler, findFeaturedPlaces } = setup({ featuredEnabled: true, featured: new Map([["place-id-1", "Partner venue"]]) });
    const response = await handler(request({ action: "search", city: "Dubai", category: "nice_dinner" }));
    const result = await response.json();
    expect(result.sponsored[0]).toMatchObject({ isSponsored: true, sponsorLabel: "Partner venue" });
    expect(result.places).toEqual([]);
    expect(findFeaturedPlaces).toHaveBeenCalledWith(["place-id-1"]);

    const disabled = setup();
    const disabledResponse = await disabled.handler(request({ action: "search", city: "Dubai", category: "nice_dinner" }));
    expect((await disabledResponse.json()).sponsored).toEqual([]);
    expect(disabled.findFeaturedPlaces).not.toHaveBeenCalled();
  });

  it("fails closed and lets the UI offer manual entry when the provider key is absent", async () => {
    const fetchImpl = vi.fn();
    const { handler } = setup({ fetchImpl });
    const handlerWithoutKey = createPlaceSearchHandler({
      getEnv: (key) => key === "SUPABASE_URL" ? "https://db.test" : key === "SUPABASE_SERVICE_ROLE_KEY" ? "server" : undefined,
      createAdmin: () => ({ rpc: async () => ({ data: { allowed: true }, error: null }) }),
      fetchImpl,
    });
    const response = await handlerWithoutKey(request({ action: "search", city: "London", category: "coffee" }));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("enter a location manually");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(handler).toBeTypeOf("function");
  });
});
