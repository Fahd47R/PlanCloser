import { describe, expect, it } from "vitest";
import {
  compareAggregates,
  DEMO_AGGREGATES,
  DEMO_RESPONSES,
  HOME_EXAMPLE_RESPONSES,
  HOME_EXAMPLE_ROWS,
  isAggregateConsistent,
} from "./decision-fixtures";

describe("public decision examples", () => {
  it("keeps every displayed aggregate within the possible overlap bounds", () => {
    expect(
      HOME_EXAMPLE_ROWS.every((row) =>
        isAggregateConsistent(HOME_EXAMPLE_RESPONSES, row),
      ),
    ).toBe(true);
    expect(
      DEMO_AGGREGATES.every((row) =>
        isAggregateConsistent(DEMO_RESPONSES, row),
      ),
    ).toBe(true);
  });

  it("rejects the formerly impossible 4 available, 3 affordable, 2 overlap example", () => {
    expect(
      isAggregateConsistent(HOME_EXAMPLE_RESPONSES, {
        available: 4,
        budgetCompatible: 3,
        fit: 2,
      }),
    ).toBe(false);
  });

  it("selects the demo winner using the displayed ranking and tie-break order", () => {
    const ranked = [...DEMO_AGGREGATES].sort(compareAggregates);
    expect(ranked[0].sortOrder).toBe(2);
    expect(ranked[0].fit).toBe(7);
  });

  it("provides Arabic labels for every homepage example time option", () => {
    expect(HOME_EXAMPLE_ROWS.every((row) => row.optionAr.trim().length > 0)).toBe(true);
    expect(HOME_EXAMPLE_ROWS.map((row) => row.optionAr)).toEqual([
      "الجمعة · ٦:٣٠ مساءً",
      "السبت · ٧:٣٠ مساءً",
      "الأحد · ١:٠٠ ظهراً",
    ]);
  });
});
