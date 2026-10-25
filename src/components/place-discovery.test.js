import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlaceDiscovery } from "./place-discovery";

describe("place discovery interface contract", () => {
  it("offers manual locations, five categories, Near Me, live search, and Smart Mix", () => {
    const markup = renderToStaticMarkup(createElement(PlaceDiscovery, {
      language: "en", city: "Madinah", onCityChange: () => {}, availableSlots: 5, onAddPlace: () => {},
    }));
    for (const text of ["City or area", "Neighborhood, optional", "Near Me", "Coffee &amp; Chill", "Casual Dining", "Nice Dinner", "Activities", "Outdoor / Free", "Search places", "Suggest a balanced 3-pack"]) {
      expect(markup).toContain(text);
    }
    expect(markup).not.toContain("Restaurant Plaza");
  });

  it("supports RTL and disables adds when the actual plan has five options", () => {
    const markup = renderToStaticMarkup(createElement(PlaceDiscovery, {
      language: "ar", city: "المدينة المنورة", onCityChange: () => {}, availableSlots: 0, onAddPlace: () => {},
    }));
    expect(markup).toContain('dir="rtl"');
    expect(markup).toContain("وصلت إلى الحد الأقصى");
    expect(markup).toContain('disabled=""');
  });
});
