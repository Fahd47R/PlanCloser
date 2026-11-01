import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MobileVotingForm, MobileConfirmedPlan, displayPrice } from "./mobile-plan-ui";

const options = Array.from({ length: 5 }, (_, i) => ({ id: "disposable-option-" + i, name: "Disposable option " + i, date: "Example date", time: "6:00 PM", location: "", cost: i * 10 }));
const voting = { ar: false, title: "Disposable test plan", currency: "SAR", options, name: "", onName() {}, selected: {}, onChoice() {}, budget: null, onBudget() {}, budgetChoices: [0, 35, 65, 100], note: "", onNote() {}, savedResponse: false, busy: false, error: "", onSave() {} };
const confirmed = { ar: false, option: { name: "Disposable winner", date: "Example date", time: "6:00 PM", location: "", cost: 65 }, currency: "SAR", total: 8, available: 6, onCalendar() {}, shareUrl: "https://wa.me/?text=example", onCopy() {} };

describe("mobile guest presentation preserves real voting semantics", () => {
  it("offers three deliberate answers for each of five options, with none preselected", () => {
    const markup = renderToStaticMarkup(createElement(MobileVotingForm, voting));
    expect(markup.match(/data-choice=/g)).toHaveLength(15);
    expect(markup.match(/aria-pressed="true"/g)).toBeNull();
    expect(markup).toContain("Free");
    expect(markup).toContain("40 SAR per person");
    expect(markup).not.toContain("$35");
  });
  it("renders a returning guest's answers without inventing a recovered budget", () => {
    const markup = renderToStaticMarkup(createElement(MobileVotingForm, { ...voting, savedResponse: true, selected: { "disposable-option-0": "maybe" as const } }));
    expect(markup).toContain('data-choice="maybe" aria-pressed="true"');
    expect(markup).toContain("Re-enter your private budget");
    expect(markup).toContain("Update my response");
    expect(markup).not.toContain('value="65"');
  });
  it("labels invalid guest names and unanswered options with the live error summary", () => {
    const markup = renderToStaticMarkup(createElement(MobileVotingForm, { ...voting, error: "Answer every option." }));
    expect(markup).toContain('aria-invalid="true"');
    expect(markup).toContain('aria-describedby="guest-error"');
  });
  it("provides Arabic controls and currency without exposing individual budget claims", () => {
    const markup = renderToStaticMarkup(createElement(MobileVotingForm, { ...voting, ar: true }));
    expect(markup).toContain('dir="rtl"');
    expect(markup).toContain("عند الحاجة");
    expect(markup).toContain("لا يظهر مبلغك الفردي");
    expect(markup).not.toContain("100%");
  });
});

describe("confirmed result presentation remains honest", () => {
  it("shows availability rather than budget-derived percentages and handles absent maps", () => {
    const markup = renderToStaticMarkup(createElement(MobileConfirmedPlan, confirmed));
    expect(markup).toContain("6 of 8 respondents can attend.");
    expect(markup).toContain("A recommendation does not mean everyone agreed.");
    expect(markup).toContain("No location set");
    expect(markup).not.toContain("Within budget");
    expect(markup).not.toContain("Match rate");
  });
  it("labels overrides and suppresses the group availability summary", () => {
    const markup = renderToStaticMarkup(createElement(MobileConfirmedPlan, { ...confirmed, organizerOverride: true }));
    expect(markup).toContain("Organizer choice");
    expect(markup).toContain("not group consensus");
    expect(markup).not.toContain("6 of 8 respondents");
    expect(markup).not.toContain("Group recommendation");
  });
  it("does not manufacture availability counts when the public response omits them", () => {
    const markup = renderToStaticMarkup(createElement(MobileConfirmedPlan, { ...confirmed, available: undefined }));
    expect(markup).not.toContain("respondents can attend");
  });
  it("preserves explicit currency and fractional prices", () => {
    expect(displayPrice(35.5, "SAR")).toBe("35.5 SAR");
    expect(displayPrice(0, "USD")).toBe("0 USD");
  });
});
