import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlaceDiscovery } from "./place-discovery";

describe("place discovery interface contract", () => {
  it("shows the full Madinah catalog immediately, offers live filters and sorting, and keeps Smart Mix", () => {
    const markup = renderToStaticMarkup(createElement(PlaceDiscovery, {
      language: "en", city: "Madinah", onCityChange: () => {}, availableSlots: 5, onAddPlace: () => {},
    }));
    for (const text of ["City or area", "Neighborhood, optional", "Near Me", "All places", "Coffee &amp; Chill", "Casual Dining", "Nice Dinner", "Activities", "Outdoor / Free", "Sort by", "Name A–Z", "Suggest a balanced 3-pack", "Show 20 more places"]) {
      expect(markup).toContain(text);
    }
    expect(markup).toContain("100 places");
    expect(markup).toContain("Madinah pilot catalog");
    expect(markup).toContain("more cities coming soon");
    expect(markup).toContain("Near Me · coming soon");
    expect(markup).not.toContain("Venue name or activity");
    expect(markup).not.toContain("Search for a place");
    expect(markup).not.toContain("Restaurant Plaza");
  });

  it("offers the requested Madinah neighborhoods as live-search suggestions", () => {
    const markup = renderToStaticMarkup(createElement(PlaceDiscovery, {
      language: "en", city: "Madinah", onCityChange: () => {}, availableSlots: 5, onAddPlace: () => {},
    }));
    for (const area of ["Sultana", "Quba Boulevard", "2nd Ring Road", "Al-Hijrah", "Khalidiyah", "Uhud"]) {
      expect(markup).toContain(`value="${area}"`);
    }
  });

  it("supports RTL and disables adds when the actual plan has five options", () => {
    const markup = renderToStaticMarkup(createElement(PlaceDiscovery, {
      language: "ar", city: "المدينة المنورة", onCityChange: () => {}, availableSlots: 0, onAddPlace: () => {},
    }));
    expect(markup).toContain('dir="rtl"');
    expect(markup).toContain("وصلت إلى الحد الأقصى");
    expect(markup).toContain('disabled=""');
  });

  it("keeps Arabic coverage and source disclosure visible", () => {
    const markup = renderToStaticMarkup(createElement(PlaceDiscovery, {
      language: "ar", city: "المدينة المنورة", onCityChange: () => {}, availableSlots: 3, onAddPlace: () => {},
    }));
    expect(markup).toContain("قائمة المدينة المنورة");
    expect(markup).toContain("بالقرب مني · قريباً");
    expect(markup).toContain('dir="rtl"');
  });
});
