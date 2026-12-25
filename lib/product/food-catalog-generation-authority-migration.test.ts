import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MIGRATION = "supabase/migrations/20260902150000_food_catalog_generation_authority.sql";
const SUFFIX = "_food_catalog_generation_authority.sql";
const PLAN4_MIGRATION = "20260904100000_food_catalog_ingestion_v2_authority.sql";
const PLAN5_MIGRATION = "20260906183000_food_catalog_search_projection_v2.sql";
const PLAN5_SERVING_CORRECTION = "20260907165500_food_catalog_search_serving_semantics_correction.sql";
const PLAN6_MIGRATION = "20260908100000_food_catalog_governance_control_plane.sql";
const PLAN6_EXACTNESS_CORRECTION = "20260909083000_food_catalog_governance_gtin_lock_exactness.sql";
const migrationFiles = readdirSync("supabase/migrations").filter((name) => name.endsWith(SUFFIX));
const sql = readFileSync(MIGRATION, "utf8").toLowerCase();
const applyOnlySql = sql.split("create or replace function public.food_catalog_create_activation_set_v1")[0];
const ledger = JSON.parse(readFileSync("supabase/migration-ledger.json", "utf8")) as {
  productionMigrationCount: number;
  productionRecordCount: number;
  pendingCount: number;
  unresolvedCount: number;
  historyRepair: { state: string; pendingCount: number; unresolvedCount: number };
  entries: Array<{
    localFile: string;
    state: string;
    note?: string;
    productionVersion?: string;
    productionName?: string;
  }>;
};

const tables = [
  "food_catalog_control_operations",
  "food_catalog_activation_sets",
  "food_catalog_activation_set_members",
  "food_catalog_activation_events",
  "food_catalog_generations",
  "food_catalog_generation_foods",
  "food_catalog_generation_servings",
  "food_catalog_generation_names",
  "food_catalog_generation_taxonomy",
  "food_catalog_generation_markets",
  "food_catalog_generation_verification",
  "food_catalog_generation_redirects",
  "food_catalog_generation_validation_reports",
  "food_catalog_generation_validation_findings",
  "food_catalog_generation_events",
  "food_catalog_current_generation",
] as const;

const immutableTables = tables.filter((table) => table !== "food_catalog_current_generation");
const rpcs = [
  "food_catalog_create_activation_set_v1",
  "food_catalog_grant_activation_set_v1",
  "food_catalog_invalidate_activation_grant_v1",
  "food_catalog_create_generation_v1",
  "food_catalog_record_generation_validation_v1",
  "food_catalog_promote_generation_v1",
  "food_catalog_rollback_generation_v1",
  "food_catalog_revoke_generation_v1",
] as const;

describe("Food Catalog Plan 3 generation-authority migration", () => {
  it("keeps exactly one forward Plan 3 generation-authority migration", () => {
    expect(migrationFiles).toEqual(["20260902150000_food_catalog_generation_authority.sql"]);
    expect(sql.trimStart().startsWith("begin;")).toBe(true);
    expect(sql.trimEnd().endsWith("commit;")).toBe(true);
  });

  it("creates every normalized Plan 3 authority relation with RLS and member-denied CRUD", () => {
    for (const table of tables) {
      expect(sql).toMatch(new RegExp(`create\\s+table\\s+public\\.${table}\\b`, "i"));
      expect(sql).toMatch(new RegExp(`alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security`, "i"));
      expect(sql).toMatch(new RegExp(`revoke\\s+all\\s+on\\s+public\\.${table}\\s+from\\s+anon\\s*,\\s*authenticated`, "i"));
      expect(sql).not.toMatch(new RegExp(`grant\\s+(insert|update|delete|all)[^;]*public\\.${table}[^;]*authenticated`, "i"));
    }
  });

  it("keeps all authority rows immutable except the singleton current pointer", () => {
    for (const table of immutableTables) {
      expect(sql).toMatch(new RegExp(`create\\s+trigger\\s+${table}_immutable[\\s\\S]*?on\\s+public\\.${table}`, "i"));
    }
    expect(sql).not.toMatch(/create\s+trigger\s+food_catalog_current_generation_immutable/i);
  });

  it("normalizes same-Food selections and strengthens verification history", () => {
    expect(sql).toMatch(/unique\s*\(\s*supersedes_assertion_id\s*\)/i);
    expect(sql).toContain("current_validation_report_id");
    expect(sql).toContain("food_catalog_generation_servings_same_food_fkey");
    expect(sql).toContain("food_catalog_generation_names_same_food_fkey");
    expect(sql).toContain("food_catalog_generation_taxonomy_same_food_fkey");
    expect(sql).toContain("food_catalog_generation_markets_same_food_fkey");
    expect(sql).toContain("food_catalog_generation_verification_same_food_fkey");
    expect(sql).toContain("food_catalog_generation_redirects_set_integrity");
  });

  it("defines exactly the eight narrow service-role RPC authorities", () => {
    for (const rpc of rpcs) {
      expect(sql).toMatch(new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${rpc}\\s*\\(\\s*(?:p_command\\s+)?jsonb\\s*\\)`, "i"));
      expect(sql).toMatch(new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.${rpc}\\s*\\(\\s*jsonb\\s*\\)\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated`, "i"));
      expect(sql).toMatch(new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${rpc}\\s*\\(\\s*jsonb\\s*\\)\\s+to\\s+service_role`, "i"));
    }
    expect(sql.match(/security\s+definer/g)?.length).toBeGreaterThanOrEqual(rpcs.length);
    expect(sql.match(/set\s+search_path\s*=\s*pg_catalog\s*,\s*public\s*,\s*private\s*,\s*extensions/g)?.length)
      .toBeGreaterThanOrEqual(rpcs.length);
    expect(sql).toMatch(/pg_advisory_xact_lock\s*\(\s*hashtextextended\s*\(\s*p_operation_id::text\s*,\s*0\s*\)\s*\)/i);
    expect(sql).toMatch(/for\s+update/i);
    expect(sql).toContain("current_validation_report_id");
  });

  it("seeds only the nullable singleton pointer and no Food or generation facts", () => {
    expect(applyOnlySql).not.toMatch(/insert\s+into\s+public\.food_items/i);
    expect(applyOnlySql).not.toMatch(/update\s+public\.release_schema_compatibility/i);
    expect(applyOnlySql).not.toMatch(/insert\s+into\s+public\.food_catalog_generations/i);
    expect(applyOnlySql).toMatch(/insert\s+into\s+public\.food_catalog_current_generation/i);
  });

  it("preserves verified Plan 3/4/5 aliases after Plan 9 schema-only reconciliation", () => {
    expect(ledger.productionMigrationCount).toBe(63);
    expect(ledger.productionRecordCount).toBe(141);
    expect(ledger.entries.filter((entry: {state:string}) => entry.state === "pending").map((entry: {localFile:string})=>entry.localFile)).toEqual([]);
    expect(ledger.entries.find(entry => entry.localFile === "20261224150700_workout_program_phases.sql")).toEqual(expect.objectContaining({localFile:"20261224150700_workout_program_phases.sql",state:"applied_version_alias",productionVersion:"20261224161200",productionName:"workout_program_phases"}));
    expect(ledger.entries.find((entry: {localFile:string}) => entry.localFile === "20261224174010_mcp_read_rate_limit.sql")).toEqual(expect.objectContaining({localFile:"20261224174010_mcp_read_rate_limit.sql",state:"applied_version_alias",productionVersion:"20261224174635",productionName:"mcp_read_rate_limit"}));
    expect(ledger.entries.find((entry: {localFile:string}) => entry.localFile === "20261224190000_mcp_user_custom_exercise.sql")).toEqual(expect.objectContaining({localFile:"20261224190000_mcp_user_custom_exercise.sql",state:"applied_version_alias",productionVersion:"20261224175846",productionName:"mcp_user_custom_exercise"}));
    expect(ledger.entries.find((entry: {localFile:string}) => entry.localFile === "20261224190100_custom_exercise_workload_model.sql")).toEqual(expect.objectContaining({localFile:"20261224190100_custom_exercise_workload_model.sql",state:"applied_version_alias",productionVersion:"20261224175853",productionName:"custom_exercise_workload_model"}));
    expect(ledger.pendingCount).toBe(0);
    expect(ledger.unresolvedCount).toBe(0);
    expect(ledger.historyRepair.state).toBe("reconciled");
    expect(ledger.historyRepair.pendingCount).toBe(0);
    expect(ledger.historyRepair.unresolvedCount).toBe(0);

    const entry = ledger.entries.find((item) => item.localFile === "20260902150000_food_catalog_generation_authority.sql");
    expect(entry).toEqual({
      localFile: "20260902150000_food_catalog_generation_authority.sql",
      state: "applied_version_alias",
      note: "differs; repository migration applied exactly once to Plaivra Production on 2026-09-03 as generated identity 20260903210503_food_catalog_generation_authority from frozen Git blob 65cd33d5a6e8bc7af08ba8079fff8e9da6a68122 after exact target/history/schema-drift preflight. Read-back proved Plan 3 table, RLS, privilege, RPC, verification-root, activation-eligibility, trusted-checksum, and promotion/invalidation locking authority while Food and Plan 3 operational data remained unpopulated. No activation, generation promotion, runtime cutover, deployment, or Activity Catalog mutation occurred. Do not replay.",
      productionVersion: "20260903210503",
      productionName: "food_catalog_generation_authority",
    });

    const plan6 = ledger.entries.find((item) => item.localFile === PLAN6_MIGRATION);
    expect(plan6).toEqual(expect.objectContaining({
      state: "applied_version_alias",
      productionVersion: "20260909081402",
      productionName: "food_catalog_governance_control_plane",
    }));
    const pendingEntries = ledger.entries.filter((item) => item.state === "pending");
    expect(pendingEntries).toEqual([]);
    expect(ledger.entries.find((item) => item.localFile === "20261008202500_food_catalog_plan7_retirement_contract.sql"))
      .toEqual(expect.objectContaining({
        state: "applied_version_alias",
        productionVersion: "20261008224322",
        productionName: "food_catalog_plan7_retirement_contract",
      }));
    expect(ledger.entries.find((item) => item.localFile === "20261008060000_food_catalog_plan7_retirement_prerequisite.sql"))
      .toEqual(expect.objectContaining({
        state: "applied_version_alias",
        productionVersion: "20261008123814",
        productionName: "food_catalog_plan7_retirement_prerequisite",
      }));
    const plan6Correction = ledger.entries.find((item) => item.localFile === PLAN6_EXACTNESS_CORRECTION);
    expect(plan6Correction).toEqual(expect.objectContaining({
      state: "applied_version_alias",
      productionVersion: "20260910071241",
      productionName: "food_catalog_governance_gtin_lock_exactness",
    }));
    const correction = ledger.entries.find((item) => item.localFile === PLAN5_SERVING_CORRECTION);
    expect(correction).toEqual(expect.objectContaining({
      state: "applied_version_alias",
      productionVersion: "20260907215257",
      productionName: "food_catalog_search_serving_semantics_correction",
    }));
    const plan4 = ledger.entries.find((item) => item.localFile === PLAN4_MIGRATION);
    expect(plan4).toEqual(expect.objectContaining({
      localFile: PLAN4_MIGRATION,
      state: "applied_version_alias",
      productionVersion: "20260906131808",
      productionName: "food_catalog_ingestion_v2_authority",
    }));
    const plan5 = ledger.entries.find((item) => item.localFile === PLAN5_MIGRATION);
    expect(plan5).toEqual(expect.objectContaining({
      localFile: PLAN5_MIGRATION,
      state: "applied_version_alias",
      productionVersion: "20260906200129",
      productionName: "food_catalog_search_projection_v2",
    }));
  });
});
