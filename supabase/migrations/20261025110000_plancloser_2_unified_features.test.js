import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const sql = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "20261025110000_plancloser_2_unified_features.sql"), "utf8");
const placeFix = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "20261025120000_fix_place_provider_option_insert.sql"), "utf8");
const reopenFix = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "20261025123000_authorized_terminal_reopen.sql"), "utf8");
const reopenGuardFix = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "20261025124000_fix_reopen_trigger_null_guard.sql"), "utf8");
const overrideFix = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "20261025125000_authorized_override_transition.sql"), "utf8");
const historyFix = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "20261025212304_allow_multiple_finalization_runs.sql"), "utf8");

describe("unified PlanCloser 2.0 migration contracts", () => {
  it("adds provider venue fields without modifying existing plan/vote rows", () => {
    expect(sql).toMatch(/add column if not exists place_name text/);
    expect(sql).toMatch(/place_provider_id text/);
    expect(sql).toMatch(/place_latitude double precision/);
    expect(sql).toMatch(/place_longitude double precision/);
    expect(sql).toMatch(/'AED'/);
    expect(sql).toMatch(/'place_name',o\.place_name/);
    expect(sql).toMatch(/'place_provider_id',o\.place_provider_id/);
  });

  it("rate-limits place discovery through the service-only rate limit function", () => {
    expect(sql).toMatch(/p_action not in \('submit','edit','load','place_search'\)/);
    expect(sql).toMatch(/check \(action in \('submit','edit','load','place_search'\)\)/);
    expect(sql).toMatch(/grant execute on function public\.check_guest_rate_limit\([^;]+to service_role/s);
  });

  it("keeps sponsor configuration private and disabled until explicitly activated", () => {
    expect(sql).toMatch(/create table if not exists public\.featured_locations/);
    expect(sql).toMatch(/is_active boolean not null default false/);
    expect(sql).toMatch(/alter table public\.featured_locations enable row level security/);
    expect(sql).toMatch(/revoke all on table public\.featured_locations from public, anon, authenticated/);
    expect(sql).toMatch(/grant select on table public\.featured_locations to service_role/);
  });

  it("records finalizations, reopenings, and overrides without storing private budgets", () => {
    expect(sql).toMatch(/create table if not exists public\.plan_decision_events/);
    expect(sql).toMatch(/action in \('finalize','reopen','override'\)/);
    expect(sql).toMatch(/create or replace function public\.reopen_plan_v2/);
    expect(sql).toMatch(/v_next_deadline := now\(\)\+interval '24 hours'/);
    expect(sql).toMatch(/p_confirmed is not true/);
    expect(sql).toMatch(/create or replace function public\.override_plan_option/);
    expect(sql).toMatch(/id=p_option_id and plan_id=p_plan_id and starts_at>now\(\)/);
    expect(sql).toMatch(/'host-override-v1'/);
    expect(sql).not.toMatch(/plan_decision_events[\s\S]{0,1500}private_budget_max_minor/);
  });

  it("checks organizer ownership and grants only authenticated invocation of host controls", () => {
    for (const name of ["reopen_plan_v2", "override_plan_option"]) {
      const functionSql = sql.match(new RegExp(`create or replace function public\\.${name}[\\s\\S]*?end [$][$];`))?.[0] ?? "";
      expect(functionSql).toMatch(/auth\.uid\(\)<>v_plan\.owner_id/);
      expect(sql).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^;]+to authenticated`));
      expect(sql).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^;]+from public,anon,authenticated`));
    }
  });

  it("selects each option's place provider during persistence instead of reusing the last validated provider", () => {
    const insertLoop = placeFix.match(/for v_item in select value from jsonb_array_elements\(p_options\) loop\s+v_place_provider := nullif\(v_item->>'place_provider',''\);[\s\S]*?insert into public\.plan_options\([\s\S]*?end loop;/)?.[0] ?? "";
    expect(insertLoop).toContain("v_place_provider := nullif(v_item->>'place_provider','');");
    expect(insertLoop).toContain("case when v_place_provider='google' then null");
  });

  it("permits terminal reopen only with the owner-authenticated RPC transition flag", () => {
    expect(reopenFix).toMatch(/current_setting\('plancloser\.allow_terminal_reopen', true\) = 'true'/);
    expect(reopenFix).toMatch(/auth\.uid\(\) = old\.owner_id/);
    expect(reopenFix).toMatch(/old\.status in \('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS'\)/);
    expect(reopenFix).toMatch(/set_config\('plancloser\.allow_terminal_reopen','true',true\)/);
    expect(reopenFix).toMatch(/set_config\('plancloser\.allow_terminal_reopen','false',true\)/);
    expect(reopenGuardFix).toMatch(/coalesce\(current_setting\('plancloser\.allow_terminal_reopen', true\) = 'true', false\)/);
  });

  it("permits host override transitions only from the owner-authenticated override RPC", () => {
    expect(overrideFix).toMatch(/coalesce\(current_setting\('plancloser\.allow_host_override', true\) = 'true', false\)/);
    expect(overrideFix).toMatch(/auth\.uid\(\) = old\.owner_id/);
    expect(overrideFix).toMatch(/set_config\('plancloser\.allow_host_override','true',true\)/);
    expect(overrideFix).toMatch(/set_config\('plancloser\.allow_host_override','false',true\)/);
  });

  it("preserves decision history while allowing a plan to be finalized after reopening", () => {
    expect(historyFix).toMatch(/drop index if exists public\.finalization_runs_one_per_plan_idx/i);
    expect(historyFix).toMatch(/create index if not exists finalization_runs_plan_finalized_idx\s+on public\.finalization_runs\(plan_id, finalized_at desc\)/i);
    expect(historyFix).not.toMatch(/delete from public\.finalization_runs/i);
  });
});
