import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HomeDecisionWidget } from "./home-decision-widget";

describe("compact homepage widget markup", () => {
  it("renders three compact rows, one budget slider, and live recommendation copy", () => {
    const markup = renderToStaticMarkup(createElement(HomeDecisionWidget, { language: "en", onCreate: () => {} }));
    expect(markup.match(/class="home-widget-row"/g)).toHaveLength(3);
    expect(markup.match(/type="range"/g)).toHaveLength(1);
    expect(markup).toContain("Current recommendation");
    expect(markup).toContain("Sample votes · 3 of 4");
    expect(markup).toContain("Nothing is saved.");
    expect(markup).not.toContain("Auto-Locked");
    expect(markup).not.toContain("Price tier");
    expect(markup.match(/aria-pressed="(?:true|false)"/g)).toHaveLength(9);
    expect(markup.match(/home-vote-button is-(?:yes|maybe|no)/g)).toHaveLength(3);
    const widgetSource = readFileSync(new URL("./home-decision-widget.tsx", import.meta.url), "utf8");
    expect(widgetSource).not.toMatch(/functions\.invoke|\.rpc\(|fetch\(/);
  });

  it("supports Arabic direction and translated controls", () => {
    const markup = renderToStaticMarkup(createElement(HomeDecisionWidget, { language: "ar", onCreate: () => {} }));
    expect(markup).toContain('dir="rtl"');
    expect(markup).toContain("ميزانيتك الخاصة");
    expect(markup).toContain("نعم");
    expect(markup).toContain("إعادة التجربة");
    expect(markup).toContain("ابدأ خطة حقيقية");
    expect(markup).toContain("لن يُحفظ شيء");
    expect(markup).not.toContain("Sample votes");
    expect(markup).not.toContain("Italian Bistro");
  });

  it("exposes deterministic demo reset and direct plan-creation actions", () => {
    const markup = renderToStaticMarkup(createElement(HomeDecisionWidget, { language: "en", onCreate: () => {} }));
    expect(markup).toContain("Reset demo");
    expect(markup).toContain("Start a real plan");
    const widgetSource = readFileSync(new URL("./home-decision-widget.tsx", import.meta.url), "utf8");
    expect(widgetSource).toMatch(/function resetDemo\(\)[\s\S]*?dispatch\(\{ type: "reset" \}\)/);
    expect(widgetSource).toMatch(/className="home-widget-reset" onClick=\{resetDemo\}/);
    expect(widgetSource).toMatch(/className="home-widget-create" onClick=\{onCreate\}/);
    expect(widgetSource).not.toMatch(/functions\.invoke|\.rpc\(|fetch\(/);
  });

  it("retains the original homepage hero headline and CTA around the widget", () => {
    const source = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");
    expect(source).toContain('"Stop discussing"');
    expect(source).toContain('"Get a confirmed plan"');
    expect(source).toContain('"Start a plan"');
    expect(source).toContain("<HomeDecisionWidget");
    expect(source).not.toContain("<DecisionDemo");
    expect(source.indexOf('"Stop discussing"')).toBeLessThan(source.indexOf("<HomeDecisionWidget"));
    expect(source.indexOf('"Start a plan"')).toBeLessThan(source.indexOf("<HomeDecisionWidget"));
  });

  it("sets mobile-first layout, RTL handling, reduced motion, and usable keyboard focus", () => {
    const css = readFileSync(new URL("../design-system.css", import.meta.url), "utf8");
    expect(css).toContain("@media (max-width: 600px)");
    expect(css).toContain(".home-decision-widget[dir=\"rtl\"] .home-widget-row");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain(".home-vote-button:focus-visible");
    expect(css).toContain(".home-widget-actions");
    expect(css).toContain(".home-widget-actions button:focus-visible");
    expect(css).toContain("min-height: 34px");
    expect(css).toContain("grid-template-columns: repeat(3, 38px)");
    expect(css).toContain("background: transparent");
    expect(css).toContain("font-family: inherit");
    expect(css.match(/\.home-vote-button\.is-yes \{([^}]*)\}/)?.[1]).toContain("background: var(--teal)");
    expect(css.match(/\.home-widget-result \{([^}]*)\}/)?.[1]).toContain("background: var(--teal)");
    expect(css.match(/\.home-widget-create \{([^}]*)\}/)?.[1]).toContain("background: var(--teal)");
  });
});
