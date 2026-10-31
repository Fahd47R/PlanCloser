import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./main.tsx", import.meta.url), "utf8");

describe("PlanCloser 2 integrated organizer journey contracts", () => {
  it("opens creation immediately and verifies anonymous ownership before publishing", () => {
    const createRoute = source.split('if (normalizedPath === "/create")')[1]?.split('if (normalizedPath === "/app")')[0] ?? "";
    expect(createRoute).toContain("<RealCreate");
    expect(createRoute).not.toContain("OrganizerGate");
    expect(source).toContain("ensureVerifiedOrganizerSession(client.auth, true)");
    expect(source).toContain('"create_plan_with_options_idempotent"');
    expect(source).toContain("plancloser:create-request:v1");
    expect(source).toContain("No account is needed and no plan was published.");
  });

  it("keeps five real options and the requested editable price tiers", () => {
    expect(source).toContain("optionInputs.length > 5");
    expect(source).toContain("Add between two and five options.");
    expect(source).toContain("~100+");
    expect(source).toContain("Custom amount");
    expect(source).toContain("place_name: googlePlace ? null : item.placeName?.trim() || null");
    expect(source).toContain("place_provider: storedProvider");
    expect(source).toContain("place_provider_id: storedProvider ? item.placeProviderId || null : null");
  });

  it("uses server-authorized close, reopen, and manual override actions", () => {
    expect(source).toContain('client.rpc("finalize_plan"');
    expect(source).toContain('rpc("reopen_plan_v2"');
    expect(source).toContain('rpc("override_plan_option"');
    expect(source).toContain("not a group-consensus result");
    expect(source).toContain("decision_source === \"organizer_override\"");
  });

  it("uses actual response counts in WhatsApp reminders and does not manufacture a participant total", () => {
    expect(source).toContain("buildPlanReminderMessage(");
    expect(source).toContain("Number.isInteger(summary.expected_participants) ? summary.expected_participants : null");
  });

  it("renders Arabic information-page copy directly and keeps the mobile language control in the header", () => {
    expect(source).toContain('const copy = ar');
    expect(source).toContain('"أضف حتى ٥ خيارات"');
    expect(source).toContain('"استكشف كل خطوة، واعرف ما يحدث وما يبقى خاصاً."');
    expect(source).toContain("function HowItWorksExplorer");
    expect(source).toContain("function FeatureExplorer");
    expect(source).toContain("function BlogIndex");
    expect(source).toContain("function Article");
    expect(source).toContain('"انسخ الرسالة"');
    expect(source).toContain('"أضف حتى ٥ خيارات"');
    expect(source).toContain('<span className="brand-version">2.0</span>');
    expect(source).toContain('<div className="mobile-language-picker"><LanguageToggle /></div>');
    expect(source).toContain('optionAr');
  });

  it("provides keyboard-operable page filters, step selection, and expandable decision rules", () => {
    expect(source).toContain('aria-pressed={active === index}');
    expect(source).toContain('aria-pressed={groupIndex === index}');
    expect(source).toContain('aria-pressed={filter === key}');
    expect(source).toContain('<details className="decision-rules">');
    expect(source).toContain('aria-live="polite"');
  });

  it("uses an explicit downward mobile connector in both English and RTL layouts", () => {
    const css = readFileSync(new URL("./design-system.css", import.meta.url), "utf8");
    expect(css).toContain("border-top: 7px solid #75e5d4");
    expect(css).toContain(".decision-flow:dir(rtl) .flow-line::after");
    expect(css).toContain("transform: none");
  });
});
