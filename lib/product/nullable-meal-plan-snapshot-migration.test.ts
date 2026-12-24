import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationName = "20260830155245_nullable_meal_plan_nutrition_snapshots.sql";
const plan4MigrationName = "20260904100000_food_catalog_ingestion_v2_authority.sql";
const plan5MigrationName = "20260906183000_food_catalog_search_projection_v2.sql";
const plan5ServingCorrectionName = "20260907165500_food_catalog_search_serving_semantics_correction.sql";
const plan6MigrationName = "20260908100000_food_catalog_governance_control_plane.sql";
const plan6ExactnessCorrectionName = "20260909083000_food_catalog_governance_gtin_lock_exactness.sql";

function read(relativePath: string) {
  return fs.readFileSync(path.join(process.cwd(), relativePath), "utf8");
}

describe("nullable Meal Plan snapshot migration boundary", () => {
  it("drops NOT NULL only from the four legacy Meal Plan nutrition snapshot columns", () => {
    const source = read(`supabase/migrations/${migrationName}`);

    for (const column of ["calories", "protein_g", "carbs_g", "fat_g"]) {
      expect(source).toMatch(new RegExp(`alter column ${column} drop not null`, "i"));
    }
    expect(source.match(/drop not null/gi)).toHaveLength(4);
    expect(source).not.toMatch(/\b(?:insert\s+into|update|delete\s+from|truncate)\b/i);
    expect(source).not.toMatch(/custom_meal_items|saved_recipe_ingredients/i);
    expect(source).not.toMatch(/alter\s+column\s+(?:quantity|status|completed_at|food_log_id)/i);
  });

  it("preserves authorized Production aliases after Plan 6 exactness reconciliation", () => {
    const ledger = JSON.parse(read("supabase/migration-ledger.json")) as {
      pendingCount: number;
      unresolvedCount: number;
      historyRepair: { state: string; pendingCount: number; unresolvedCount: number };
      entries: Array<Record<string, unknown>>;
    };
    const entries = ledger.entries.filter((entry) => entry.localFile === migrationName);
    const pendingEntries = ledger.entries.filter((entry) => entry.state === "pending");
    const plan6Entry = ledger.entries.find((entry) => entry.localFile === plan6MigrationName);
    const plan6CorrectionEntry = ledger.entries.find((entry) => entry.localFile === plan6ExactnessCorrectionName);

    expect(entries).toEqual([
      expect.objectContaining({
        localFile: migrationName,
        state: "applied_version_alias",
        productionVersion: "20260830170301",
        productionName: "nullable_meal_plan_nutrition_snapshots",
      }),
    ]);
    expect(plan6Entry).toEqual(expect.objectContaining({
      localFile: plan6MigrationName,
      state: "applied_version_alias",
      productionVersion: "20260909081402",
      productionName: "food_catalog_governance_control_plane",
    }));
    expect(plan6CorrectionEntry).toEqual(expect.objectContaining({
      localFile: plan6ExactnessCorrectionName,
      state: "applied_version_alias",
      productionVersion: "20260910071241",
      productionName: "food_catalog_governance_gtin_lock_exactness",
    }));
    expect(pendingEntries).toEqual([]);
    expect(ledger.entries.find((entry) => entry.localFile === "20261008060000_food_catalog_plan7_retirement_prerequisite.sql"))
      .toEqual(expect.objectContaining({
        state: "applied_version_alias",
        productionVersion: "20261008123814",
        productionName: "food_catalog_plan7_retirement_prerequisite",
      }));
    expect(ledger.entries.find((entry) => entry.localFile === "20261008202500_food_catalog_plan7_retirement_contract.sql"))
      .toEqual(expect.objectContaining({
        state: "applied_version_alias",
        productionVersion: "20261008224322",
        productionName: "food_catalog_plan7_retirement_contract",
      }));
    const plan4Entry = ledger.entries.find((entry) => entry.localFile === plan4MigrationName);
    expect(plan4Entry).toEqual(expect.objectContaining({
      localFile: plan4MigrationName,
      state: "applied_version_alias",
      productionVersion: "20260906131808",
      productionName: "food_catalog_ingestion_v2_authority",
    }));
    const plan5Entry = ledger.entries.find((entry) => entry.localFile === plan5MigrationName);
    expect(plan5Entry).toEqual(expect.objectContaining({
      localFile: plan5MigrationName,
      state: "applied_version_alias",
      productionVersion: "20260906200129",
      productionName: "food_catalog_search_projection_v2",
    }));
    const correctionEntry = ledger.entries.find((entry) => entry.localFile === plan5ServingCorrectionName);
    expect(correctionEntry).toEqual(expect.objectContaining({
      state: "applied_version_alias",
      productionVersion: "20260907215257",
      productionName: "food_catalog_search_serving_semantics_correction",
    }));
    expect(ledger.entries.filter(entry => entry.state === "pending").map(entry=>entry.localFile)).toEqual([]);
    expect(ledger.entries.find(entry => entry.localFile === "20261224150700_workout_program_phases.sql")).toEqual(expect.objectContaining({localFile:"20261224150700_workout_program_phases.sql",state:"applied_version_alias",productionVersion:"20261224161200",productionName:"workout_program_phases"}));
    expect(ledger.entries.find(entry => entry.localFile === "20261224174010_mcp_read_rate_limit.sql")).toEqual(expect.objectContaining({localFile:"20261224174010_mcp_read_rate_limit.sql",state:"applied_version_alias",productionVersion:"20261224174635",productionName:"mcp_read_rate_limit"}));
    expect(ledger.entries.find(entry => entry.localFile === "20261224190000_mcp_user_custom_exercise.sql")).toEqual(expect.objectContaining({localFile:"20261224190000_mcp_user_custom_exercise.sql",state:"applied_version_alias",productionVersion:"20261224175846",productionName:"mcp_user_custom_exercise"}));
    expect(ledger.entries.find(entry => entry.localFile === "20261224190100_custom_exercise_workload_model.sql")).toEqual(expect.objectContaining({localFile:"20261224190100_custom_exercise_workload_model.sql",state:"applied_version_alias",productionVersion:"20261224175853",productionName:"custom_exercise_workload_model"}));
    expect(ledger.pendingCount).toBe(0);
    expect(ledger.unresolvedCount).toBe(0);
    expect(ledger.historyRepair.state).toBe("reconciled");
    expect(ledger.historyRepair.pendingCount).toBe(0);
    expect(ledger.historyRepair.unresolvedCount).toBe(0);
  });

  it("keeps direct/manual Meal Plan authoring strict numeric", () => {
    const source = read("services/database/meal-plan.ts");
    const start = source.indexOf("type DirectMealInput");
    const end = source.indexOf("type MealPlanPatch", start);
    const directInput = source.slice(start, end);
    const payloadStart = source.indexOf("function validatedPayload");
    const payloadEnd = source.indexOf("function validatedExistingPayload", payloadStart);
    const payload = source.slice(payloadStart, payloadEnd);

    expect(directInput).toMatch(/calories\?: number;/);
    expect(directInput).toMatch(/protein\?: number;/);
    expect(directInput).toMatch(/carbs\?: number;/);
    expect(directInput).toMatch(/fat\?: number;/);
    expect(directInput).not.toMatch(/number\s*\|\s*null/);
    for (const field of ["calories", "protein", "carbs", "fat"]) {
      expect(payload).toMatch(new RegExp(`finiteNonNegative\\(input\\.${field},`));
    }
  });

  it("does not widen unrelated legacy frozen nutrition tables", () => {
    const legacyCompatibility = read("services/nutrition-v1/compatibility/legacy-nutrition.ts");
    const recipeSpeed = read("services/meals/food-logging-speed.ts");

    expect(legacyCompatibility).toMatch(/custom_meal_items/);
    expect(recipeSpeed).toMatch(/saved_recipe_ingredients/);
    expect(recipeSpeed).toMatch(/calories:\s*number/);
    expect(recipeSpeed).toMatch(/proteinG:\s*number/);
    expect(recipeSpeed).toMatch(/carbsG:\s*number/);
    expect(recipeSpeed).toMatch(/fatG:\s*number/);
  });
});
