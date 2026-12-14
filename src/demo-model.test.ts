import { describe, expect, it } from "vitest";
import {
  buildConfirmedPlanIcs,
  createInteractiveDemoOptions,
  DEMO_INITIAL_BUDGET,
  DEMO_INITIAL_VOTES,
  evaluateDemoPlan,
  getRunnerUpOptions,
  type InteractiveDemoOption,
} from "./demo-model";
import type { Response } from "./decision-engine";

describe("interactive /demo live scoring, tie-breaker & zero-budget fallback", () => {
  const fixedNow = new Date("2026-12-13T12:00:00Z");
  const demoOptions = createInteractiveDemoOptions(fixedNow);

  it("recalculates winner and KPIs live when visitor votes or budget change", () => {
    const initial = evaluateDemoPlan(demoOptions, DEMO_INITIAL_VOTES, DEMO_INITIAL_BUDGET);
    expect(initial.status).toBe("CONFIRMED");
    expect(initial.totalResponses).toBe(8);
    expect(initial.winner?.option.id).toBe("glow-putt");
    expect(initial.bestMatchPercent).toBeGreaterThan(70);
    expect(initial.inBudgetPercent).toBe(100);

    // Visitor votes No on Glow Putt and Yes on Italian Dinner with budget 50
    const switched = evaluateDemoPlan(
      demoOptions,
      { "glow-putt": "no", "italian-dinner": "yes", "rooftop-tapas": "no" },
      50,
    );
    expect(switched.status).toBe("CONFIRMED");
    expect(switched.winner?.option.id).toBe("italian-dinner");
    expect(switched.runnerUps.some((r) => r.option.id === "italian-dinner")).toBe(false);
  });

  it("resolves ties deterministically by highest eligible Yes count, then lowest price", () => {
    const tiedOptions: InteractiveDemoOption[] = [
      { ...demoOptions[0], id: "expensive", cost: 60, sortOrder: 0 },
      { ...demoOptions[1], id: "cheaper", cost: 30, sortOrder: 1 },
    ];
    // Equal fitUnits (15 each: 3 Yes = 15 vs 3 Yes = 15), equal eligibleYes (3 each) -> lowest price wins
    const priceTieFriends: Response[] = [
      { availability: { expensive: "yes", cheaper: "yes" }, budget: 100 },
      { availability: { expensive: "yes", cheaper: "yes" }, budget: 100 },
    ];
    const priceTie = evaluateDemoPlan(
      tiedOptions,
      { expensive: "yes", cheaper: "yes" },
      100,
      priceTieFriends,
    );
    expect(priceTie.winner?.option.id).toBe("cheaper");

    // Equal fitUnits (15 each: 3 Yes = 15 vs 5 Maybe = 15) -> highest eligibleYes wins even if pricier
    const yesTieFriends: Response[] = [
      { availability: { expensive: "yes", cheaper: "maybe" }, budget: 100 },
      { availability: { expensive: "yes", cheaper: "maybe" }, budget: 100 },
      { availability: { expensive: "no", cheaper: "maybe" }, budget: 100 },
      { availability: { expensive: "no", cheaper: "maybe" }, budget: 100 },
    ];
    const yesTie = evaluateDemoPlan(
      tiedOptions,
      { expensive: "yes", cheaper: "maybe" },
      100,
      yesTieFriends,
    );
    expect(yesTie.winner?.option.id).toBe("expensive");
  });

  it("returns explicit NO_BUDGET_MATCH when slider is below all paid options", () => {
    const zeroBudget = evaluateDemoPlan(demoOptions, DEMO_INITIAL_VOTES, 0);
    expect(zeroBudget.status).toBe("NO_BUDGET_MATCH");
    expect(zeroBudget.winner).toBeNull();
    expect(zeroBudget.bestMatchPercent).toBe(0);
    expect(zeroBudget.inBudgetPercent).toBe(0);

    const lowBudget = evaluateDemoPlan(demoOptions, DEMO_INITIAL_VOTES, 20);
    expect(lowBudget.status).toBe("NO_BUDGET_MATCH");
    expect(lowBudget.winner).toBeNull();
  });

  it("strictly excludes the winning option from runner-ups", () => {
    const evaluated = evaluateDemoPlan(demoOptions, DEMO_INITIAL_VOTES, DEMO_INITIAL_BUDGET);
    expect(evaluated.winner).not.toBeNull();
    const runnerUps = getRunnerUpOptions(evaluated.results, evaluated.winner?.option.id);
    expect(runnerUps).toHaveLength(demoOptions.length - 1);
    expect(runnerUps.map((r) => r.option.id)).not.toContain(evaluated.winner?.option.id);
  });
});

describe("self-contained client-side UTC .ics generator", () => {
  it("emits valid RFC 5545 CRLF lines with UTC DTSTART, DTEND, and escaped fields", () => {
    const ics = buildConfirmedPlanIcs({
      id: "demo-123",
      title: "Italian Dinner, Special; Night",
      location: "The Garden Room, Riyadh",
      description: "Line 1\n~45 SAR",
      startsAt: "2026-12-18T19:00:00.000Z",
      endsAt: "2026-12-18T20:30:00.000Z",
      confirmationUrl: "https://plancloser.vercel.app/demo",
      generatedAt: "2026-12-13T12:00:00.000Z",
    });

    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics).not.toMatch(/(?<!\r)\n/);
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("DTSTAMP:20261213T120000Z\r\n");
    expect(ics).toContain("DTSTART:20261218T190000Z\r\n");
    expect(ics).toContain("DTEND:20261218T203000Z\r\n");
    expect(ics).toContain("SUMMARY:Italian Dinner\\, Special\\; Night\r\n");
    expect(ics).toContain("LOCATION:The Garden Room\\, Riyadh\r\n");
    expect(ics).toContain("STATUS:CONFIRMED\r\n");
    expect(ics).toContain("END:VCALENDAR\r\n");
  });
});
