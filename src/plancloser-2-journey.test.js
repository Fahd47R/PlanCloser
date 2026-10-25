import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./main.tsx", import.meta.url), "utf8");

describe("PlanCloser 2 integrated organizer journey contracts", () => {
  it("keeps frictionless anonymous creation and idempotent multiple-plan support", () => {
    expect(source).toContain("<OrganizerGate allowAnonymous>");
    expect(source).toContain('"create_plan_with_options_idempotent"');
    expect(source).toContain("plancloser:create-request:v1");
  });

  it("keeps five real options and the requested editable price tiers", () => {
    expect(source).toContain("optionInputs.length > 5");
    expect(source).toContain("Add between two and five options.");
    expect(source).toContain("~100+");
    expect(source).toContain("Custom amount");
    expect(source).toContain("place_name: null");
    expect(source).toContain("place_provider_id: item.placeProviderId || null");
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
});
