import { describe, expect, it } from "vitest";
import { CURATED_MADINAH_PLACES, findCuratedMadinahPlaces } from "./places";
describe("Madinah catalog audit closure", () => {
  it("keeps every one of the 100 entries reachable by its English and Arabic name", () => {
    expect(CURATED_MADINAH_PLACES).toHaveLength(100);
    expect(new Set(CURATED_MADINAH_PLACES.map(place => place.id)).size).toBe(100);
    for (const place of CURATED_MADINAH_PLACES) {
      for (const name of [place.name, place.nameAr]) {
        expect(name).toBeTruthy();
        expect(findCuratedMadinahPlaces({ query: name }).map(item => item.id), name).toContain(place.id);
      }
      expect(place.address.trim()).not.toBe("");
      const maps = new URL(place.mapsUrl);
      expect(maps.searchParams.get("query")).toBe(`${place.name} ${place.address}`);
    }
    expect(findCuratedMadinahPlaces({ query: "Madinah" })).toHaveLength(100);
  });
  it.each([
    ["2nd Ring Road", "2nd Ring Rd"],
    ["Al Hijrah", "Al-Hijrah"],
    ["سلطانة", "Sultana"],
    ["بوليفارد قباء", "Quba Boulevard"],
    ["الخالدية", "Khalidiyah"],
    ["أحد", "Uhud"],
    ["الهجرة", "Al-Hijrah"],
    ["الدائري الثاني", "2nd Ring Rd"],
  ])("supports the neighborhood alias %s", (query, canonical) => {
    const expected=findCuratedMadinahPlaces({neighborhood:canonical}).map(place=>place.id);
    expect(expected.length).toBeGreaterThan(0);
    expect(findCuratedMadinahPlaces({neighborhood:query}).map(place=>place.id)).toEqual(expected);
  });
});
