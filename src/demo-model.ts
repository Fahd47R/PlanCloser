import type { AvailabilityChoice, Response } from "./decision-engine";

export type InteractiveDemoOption = {
  id: string;
  labelEn: string;
  labelAr: string;
  locationEn: string;
  locationAr: string;
  cost: number;
  sortOrder: number;
  startsAt: Date;
  photoClass: string;
};

export type DemoVotes = Record<string, AvailabilityChoice>;

export type DemoOptionScore = {
  option: InteractiveDemoOption;
  fitUnits: number;
  fitCount: number;
  fitPercent: number;
  eligibleYes: number;
  yesCount: number;
  maybeCount: number;
  budgetCompatible: number;
  budgetPercent: number;
  withinVisitorBudget: boolean;
  visitorChoice: AvailabilityChoice;
};

export type DemoEvaluation = {
  status: "CONFIRMED" | "NO_BUDGET_MATCH" | "NO_CONSENSUS";
  totalResponses: number;
  winner: DemoOptionScore | null;
  results: DemoOptionScore[];
  runnerUps: DemoOptionScore[];
  bestMatchPercent: number;
  inBudgetPercent: number;
};

export const DEMO_INITIAL_VOTES: DemoVotes = {
  "glow-putt": "yes",
  "italian-dinner": "maybe",
  "rooftop-tapas": "no",
};

export const DEMO_INITIAL_BUDGET = 50;

export const DEMO_SAMPLE_FRIENDS: Response[] = [
  { availability: { "glow-putt": "yes", "italian-dinner": "yes", "rooftop-tapas": "maybe" }, budget: 80 },
  { availability: { "glow-putt": "yes", "italian-dinner": "yes", "rooftop-tapas": "no" }, budget: 55 },
  { availability: { "glow-putt": "yes", "italian-dinner": "maybe", "rooftop-tapas": "yes" }, budget: 75 },
  { availability: { "glow-putt": "yes", "italian-dinner": "yes", "rooftop-tapas": "no" }, budget: 50 },
  { availability: { "glow-putt": "maybe", "italian-dinner": "yes", "rooftop-tapas": "no" }, budget: 45 },
  { availability: { "glow-putt": "yes", "italian-dinner": "no", "rooftop-tapas": "no" }, budget: 35 },
  { availability: { "glow-putt": "yes", "italian-dinner": "maybe", "rooftop-tapas": "no" }, budget: 40 },
];

function nextWeekdayFrom(now: Date, weekday: number): Date {
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysAhead = (weekday - base.getDay() + 7) % 7 || 7;
  base.setDate(base.getDate() + daysAhead);
  return base;
}

function atTime(date: Date, hours: number, minutes: number): Date {
  const d = new Date(date);
  d.setHours(hours, minutes, 0, 0);
  return d;
}

export function createInteractiveDemoOptions(now = new Date()): InteractiveDemoOption[] {
  const friday = nextWeekdayFrom(now, 5);
  const saturday = nextWeekdayFrom(now, 6);
  return [
    {
      id: "glow-putt",
      labelEn: "Glow Putt Mini Golf",
      labelAr: "ميني غولف مضيء",
      locationEn: "The Arcade Terrace",
      locationAr: "تراس الأركيد",
      cost: 25,
      sortOrder: 0,
      startsAt: atTime(saturday, 19, 30),
      photoClass: "photo golf",
    },
    {
      id: "italian-dinner",
      labelEn: "Italian Dinner",
      labelAr: "عشاء إيطالي",
      locationEn: "The Garden Room",
      locationAr: "غرفة الحديقة",
      cost: 45,
      sortOrder: 1,
      startsAt: atTime(friday, 19, 0),
      photoClass: "photo food",
    },
    {
      id: "rooftop-tapas",
      labelEn: "Rooftop Tapas & Mocktails",
      labelAr: "مقبلات ومشروبات على السطح",
      locationEn: "Skyline Courtyard",
      locationAr: "ساحة سكاي لاين",
      cost: 70,
      sortOrder: 2,
      startsAt: atTime(saturday, 21, 0),
      photoClass: "photo rooftop",
    },
  ];
}

function normalizeChoice(raw: AvailabilityChoice | boolean | undefined): AvailabilityChoice {
  if (raw === true || raw === "yes") return "yes";
  if (raw === "maybe") return "maybe";
  return "no";
}

export function compareDemoScores(a: DemoOptionScore, b: DemoOptionScore): number {
  return (
    b.fitUnits - a.fitUnits ||
    b.eligibleYes - a.eligibleYes ||
    a.option.cost - b.option.cost ||
    a.option.sortOrder - b.option.sortOrder
  );
}

export function getRunnerUpOptions<T extends { option: { id: string } }>(
  results: T[],
  winnerId: string | null | undefined,
): T[] {
  if (!winnerId) return [...results];
  return results.filter((row) => row.option.id !== winnerId);
}

export function evaluateDemoPlan(
  options: InteractiveDemoOption[],
  visitorVotes: DemoVotes,
  visitorBudget: number,
  sampleFriends: Response[] = DEMO_SAMPLE_FRIENDS,
): DemoEvaluation {
  const visitor: Response = { availability: visitorVotes, budget: visitorBudget };
  const allResponses: Response[] = [...sampleFriends, visitor];
  const totalResponses = allResponses.length;

  const scored: DemoOptionScore[] = options.map((option) => {
    let fitUnits = 0;
    let fitCount = 0;
    let eligibleYes = 0;
    let yesCount = 0;
    let maybeCount = 0;
    let budgetCompatible = 0;

    for (const response of allResponses) {
      const choice = normalizeChoice(response.availability[option.id]);
      const coversCost = response.budget >= option.cost;
      if (coversCost) budgetCompatible += 1;
      if (choice === "yes") yesCount += 1;
      if (choice === "maybe") maybeCount += 1;
      if (coversCost && choice !== "no") {
        fitCount += 1;
        fitUnits += choice === "yes" ? 5 : 3;
        if (choice === "yes") eligibleYes += 1;
      }
    }

    const visitorChoice = normalizeChoice(visitorVotes[option.id]);
    return {
      option,
      fitUnits,
      fitCount,
      fitPercent: totalResponses ? Math.round((fitCount / totalResponses) * 100) : 0,
      eligibleYes,
      yesCount,
      maybeCount,
      budgetCompatible,
      budgetPercent: totalResponses ? Math.round((budgetCompatible / totalResponses) * 100) : 0,
      withinVisitorBudget: visitorBudget >= option.cost,
      visitorChoice,
    };
  });

  const rankedAll = [...scored].sort(compareDemoScores);
  const affordable = rankedAll.filter((row) => row.withinVisitorBudget);

  if (affordable.length === 0) {
    return {
      status: "NO_BUDGET_MATCH",
      totalResponses,
      winner: null,
      results: rankedAll,
      runnerUps: rankedAll,
      bestMatchPercent: 0,
      inBudgetPercent: 0,
    };
  }

  const eligible = affordable.filter((row) => row.visitorChoice !== "no" && row.fitUnits > 0);
  if (eligible.length === 0) {
    return {
      status: "NO_CONSENSUS",
      totalResponses,
      winner: null,
      results: rankedAll,
      runnerUps: rankedAll,
      bestMatchPercent: 0,
      inBudgetPercent: Math.max(...affordable.map((row) => row.budgetPercent)),
    };
  }

  const winner = eligible[0];
  return {
    status: "CONFIRMED",
    totalResponses,
    winner,
    results: rankedAll,
    runnerUps: getRunnerUpOptions(rankedAll, winner.option.id),
    bestMatchPercent: winner.fitPercent,
    inBudgetPercent: winner.budgetPercent,
  };
}

/* ==========================================================================
   Self-Contained Client-Side RFC 5545 .ics Builder (Zero External Packages)
   ========================================================================== */

export type ClientCalendarEvent = {
  id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  startsAt: string | Date;
  endsAt: string | Date;
  confirmationUrl: string;
  generatedAt?: string | Date;
};

function escapeIcsText(value: string): string {
  const cleaned = Array.from(value.replace(/\r\n?/g, "\n"))
    .filter((ch) => {
      const cp = ch.codePointAt(0) ?? 0;
      return cp === 10 || (cp >= 32 && cp !== 127);
    })
    .join("");
  return cleaned
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

export function formatIcsUtc(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function foldIcsOctets(line: string): string {
  const encoder = new TextEncoder();
  const segments: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const chBytes = encoder.encode(ch).byteLength;
    if (bytes + chBytes > 75) {
      segments.push(current);
      current = ` ${ch}`;
      bytes = 1 + chBytes;
    } else {
      current += ch;
      bytes += chBytes;
    }
  }
  segments.push(current);
  return segments.join("\r\n");
}

export function buildConfirmedPlanIcs(event: ClientCalendarEvent): string {
  const desc = [
    event.description?.trim() || "",
    `Confirmed with PlanCloser: ${event.confirmationUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PlanCloser//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:plancloser-${escapeIcsText(event.id)}@plancloser`,
    `DTSTAMP:${formatIcsUtc(event.generatedAt ?? new Date())}`,
    `DTSTART:${formatIcsUtc(event.startsAt)}`,
    `DTEND:${formatIcsUtc(event.endsAt)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `LOCATION:${escapeIcsText(event.location ?? "")}`,
    `DESCRIPTION:${escapeIcsText(desc)}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return `${lines.map(foldIcsOctets).join("\r\n")}\r\n`;
}
