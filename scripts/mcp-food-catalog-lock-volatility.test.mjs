import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migrationFile = "20261214130000_mcp_food_catalog_lock_volatility.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const expected = [
  "private.food_catalog_owner_for_mcp_connection_v1(uuid)",
  "private.food_catalog_get_current_personal_override_for_owner_v1(uuid, uuid)",
  "public.food_catalog_get_current_personal_override_v1(uuid)",
  "public.food_catalog_get_current_personal_override_for_mcp_v1(uuid, uuid)",
  "public.search_food_catalog_v2_for_mcp_v1(uuid, text, text, text, text, text, integer, text, text, text, jsonb)"
];

test("lock-acquiring call chain has a forward-only volatility correction", () => {
  const sql = readFileSync(new URL(migrationFile, migrations), "utf8");
  const statements = sql.split("\n").filter(line => /^alter function /i.test(line));
  assert.deepEqual(statements, expected.map(signature => `alter function ${signature} volatile;`));
  assert.doesNotMatch(sql, /\b(?:grant|revoke|drop|insert|delete|update)\b/i);
  const prior = readFileSync(new URL("20260924051500_food_catalog_plan7_owner_reconciliation_expand.sql", migrations), "utf8");
  assert.match(prior, /for share of access_state/i);
});
