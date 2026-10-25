import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const migration = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "20261025000000_release_a_core.sql"), "utf8");

describe("Release A migration contract", () => {
  it("supports rate-limited load, submit, and edit actions and rejects null actions", () => {
    expect(migration).toMatch(/p_action is null or p_action not in \('submit','edit','load'\)/);
    expect(migration).toMatch(/check \(action in \('submit','edit','load'\)\)/);
    expect(migration).toMatch(/grant execute on function public\.check_guest_rate_limit\([^;]+to service_role/s);
  });

  it("replaces the changed constraints safely when the migration is re-run", () => {
    for (const name of ["availability_choice_check", "responses_guest_note_length_check"]) {
      const dropIndex = migration.indexOf(`drop constraint if exists ${name}`);
      const addIndex = migration.indexOf(`add constraint ${name}`);
      expect(dropIndex).toBeGreaterThanOrEqual(0);
      expect(addIndex).toBeGreaterThan(dropIndex);
    }
  });

  it("uses integer score units and omits the mathematically redundant Maybe tie-break", () => {
    expect(migration).toMatch(/v_score_units integer/);
    expect(migration).toMatch(/then 5[\s\S]*when a\.choice='maybe'[\s\S]*then 3/);
    expect(migration).toMatch(/v_score_units=v_best_score_units and v_eligible_yes=v_best_yes and v_budget>v_best_budget/);
    expect(migration).not.toMatch(/v_eligible_maybe/);
  });

  it("allows only the owner to manually finalize any still-open plan, including overdue ones", () => {
    const finalizer = migration.match(/create or replace function public\.finalize_plan_release_a[\s\S]*?end \$\$;/)?.[0] ?? "";
    expect(finalizer).toMatch(/auth\.uid\(\) is null or v_plan\.owner_id <> auth\.uid\(\)/);
    expect(finalizer).toMatch(/if not p_due_only and v_plan\.status <> 'OPEN'/);
    expect(finalizer).toMatch(/if p_due_only and \(v_plan\.status <> 'OPEN' or v_plan\.closes_at > now\(\)\)/);
    expect(finalizer).not.toMatch(/not p_due_only[^;]*closes_at/);
    expect(finalizer).toMatch(/v_plan\.status in \('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS'\)/);
  });

  it("keeps the guest recovery DTO free of budgets and token hashes", () => {
    const loader = migration.match(/create or replace function public\.get_guest_response[\s\S]*?end \$\$;/)?.[0] ?? "";
    expect(loader).toContain("guest_name");
    expect(loader).toContain("availability");
    const responseDto = loader.split("return jsonb_build_object")[1] ?? "";
    expect(responseDto).not.toMatch(/private_budget_max_minor|edit_token_hash|submission_key_hash/);
  });
});
