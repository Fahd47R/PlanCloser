import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HomeDecisionWidget } from "./home-decision-widget";

describe("approved homepage example", () => {
  it("shows a coherent, clearly illustrative recommendation with one slider and nine accessible answers", () => {
    const markup = renderToStaticMarkup(createElement(HomeDecisionWidget, { language: "en", onCreate() {} }));
    expect(markup.match(/type="range"/g)).toHaveLength(1);
    expect(markup.match(/aria-pressed="(?:true|false)"/g)).toHaveLength(9);
    expect(markup).toContain("Park walk");
    expect(markup).toContain("Example recommendation");
    expect(markup).toContain("Nothing is saved.");
    expect(markup).toContain("If needed");
    expect(markup).not.toContain("100% Agreement");
  });
  it("provides Arabic labels and the same illustration in RTL", () => {
    const markup = renderToStaticMarkup(createElement(HomeDecisionWidget, { language: "ar", onCreate() {} }));
    expect(markup).toContain('dir="rtl"');
    expect(markup).toContain("نزهة في الحديقة");
    expect(markup).toContain("لا يُحفظ شيء");
    expect(markup).not.toContain("Park walk");
  });
});
