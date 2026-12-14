import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { MCP_PUBLIC_TOOL_RISK } from "../lib/mcp/public-tool-capabilities.ts";
import { expandMcpScopes, MCP_PUBLIC_OAUTH_SCOPES } from "../lib/mcp/scopes.ts";
import { validateMcpToolOutput } from "../lib/mcp/safety.ts";

const manifest = JSON.parse(readFileSync(new URL("../docs/chatgpt-app/public-tool-catalog.json", import.meta.url), "utf8"));
// Independent acceptance oracle for the reviewed public scope contract.
const sectionGroups = {
  "profile.read": ["get_plaivra_status"],
  "nutrition.read": ["search_foods", "get_food_logs_by_date"],
  "nutrition.write": ["add_food_log", "update_food_log", "delete_food_log", "create_custom_food", "create_custom_meal"],
  "meal_plans.read": ["get_meal_plan_for_date", "get_meal_plan_for_week", "generate_shopping_list"],
  "meal_plans.write": ["create_day_meal_plan", "create_week_meal_plan", "update_meal_plan_item", "delete_meal_plan_item", "mark_meal_plan_item_done"],
  "hydration.read": ["get_water_summary"],
  "hydration.write": ["add_water_log"],
  "workouts.read": ["get_workout_plan_by_id"],
  "workouts.write": ["create_custom_workout_plan", "activate_workout_plan", "delete_workout_plan", "start_workout", "log_exercise_sets", "complete_workout", "skip_workout"],
  "progress.read": ["get_progress_context"],
  "progress.write": ["add_weight_entry", "add_body_measurement"],
  "wellness.write": ["add_sleep_recovery_log"],
};
const rules = new Map(Object.entries(sectionGroups).flatMap(([scope, names]) => names.map((name) => [name, { scopes: [`plaivra.${scope}`], all: true }])));
for (const [name, scopes] of [
  ["get_training_planning_context", ["profile.read", "workouts.read"]],
  ["get_workout_adjustment_context", ["profile.read", "workouts.read"]],
  ["get_nutrition_planning_context", ["profile.read", "nutrition.read"]],
  ["get_daily_execution_context", ["workouts.read", "nutrition.read", "meal_plans.read", "hydration.read", "wellness.read"]],
]) rules.set(name, { scopes: scopes.map((scope) => `plaivra.${scope}`), all: name !== "get_daily_execution_context" });

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const privateKey = /(?:^(?:user_id|owner_id|profile_id|tenant_id|connection_id|notes|created_at)$|token|secret|authorization_code|code_hash|password|service_role)/i;
const safeCodes = new Set(["invalid_token", "insufficient_scope", "invalid_input", "tool_execution_failed", "output_contract_violation", "projection_failed", "not_found"]);
const sameSet = (a, b) => Array.isArray(a) && a.length === b.length && new Set(a).size === a.length && b.every((value) => a.includes(value));

export function expectedToolsForScopes(scopes) {
  if (!Array.isArray(scopes) || scopes.some((scope) => !MCP_PUBLIC_OAUTH_SCOPES.includes(scope))) throw new Error("Invalid expected public OAuth scopes.");
  if (manifest.publicToolCount !== manifest.publicTools.length || !sameSet([...rules.keys()], manifest.publicTools)) throw new Error("Acceptance scope rules do not match the reviewed manifest.");
  const granted = new Set(expandMcpScopes(scopes));
  return manifest.publicTools.flatMap((name) => {
    const rule = rules.get(name);
    const permitted = rule.all ? rule.scopes.every((scope) => granted.has(scope)) : rule.scopes.some((scope) => granted.has(scope));
    return permitted ? [{ name, scopes: rule.scopes }] : [];
  });
}

export function assertAcceptanceOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Invalid acceptance origin."); }
  if (!(url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
    || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Acceptance requires a bare HTTPS or local HTTP origin.");
  return new URL("/api/mcp", url);
}

function containsPrivateKey(value) {
  if (Array.isArray(value)) return value.some(containsPrivateKey);
  return isObject(value) && Object.entries(value).some(([key, child]) => privateKey.test(key) || containsPrivateKey(child));
}

function containsPrivateText(text) {
  if (/plaivra_mcp_(?:at_)?[A-Za-z0-9._-]+|Bearer\s+[A-Za-z0-9._~+\/-]+=*/i.test(text)) return true;
  try { return containsPrivateKey(JSON.parse(text)); } catch { return false; }
}

class AcceptanceFailure extends Error {}
function requireCheck(condition, code) { if (!condition) throw new AcceptanceFailure(code); }

export async function runChatgptAcceptance({ base, token, expectedScopes = ["plaivra.full_access"], date = "today", planId, transport = fetch }) {
  const endpoint = assertAcceptanceOrigin(base);
  if (typeof token !== "string" || !token.trim()) throw new Error("PLAIVRA_MCP_ACCESS_TOKEN is required.");
  if (planId && !uuid.test(planId)) throw new Error("The optional fixture plan ID must be a UUID.");
  if (date !== "today" && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) throw new Error("The acceptance date must be YYYY-MM-DD or today.");
  const expected = expectedToolsForScopes(expectedScopes);
  const expectedNames = expected.map(({ name }) => name);
  const readNames = expectedNames.filter((name) => MCP_PUBLIC_TOOL_RISK[name] === "read");
  const report = { catalogVersion: manifest.catalogVersion, coverage: expectedNames.length === manifest.publicToolCount ? "full" : "scoped", publicToolCount: 0, expectedToolCount: expected.length, readsExpected: readNames.length, readsPassed: 0, writeToolsExecuted: 0, checks: [] };
  let nextId = 0;
  const check = async (name, action) => {
    const start = performance.now();
    try {
      const value = await action();
      report.checks.push({ name, outcome: "passed", ms: Math.round(performance.now() - start) });
      return value;
    } catch (error) {
      report.checks.push({ name, outcome: "failed", code: error instanceof AcceptanceFailure ? error.message : "transport_or_response_error", ms: Math.round(performance.now() - start) });
      return undefined;
    }
  };
  const finish = () => ({ ...report, status: report.checks.some((entry) => entry.outcome === "failed") ? "failed" : report.checks.some((entry) => entry.outcome === "skipped") ? "incomplete" : "passed" });
  const rpc = async (method, params, authorized = true) => {
    const id = ++nextId;
    const response = await transport(endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000), headers: { "Content-Type": "application/json", ...(authorized ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) });
    requireCheck(response.ok, `http_${response.status}`);
    const body = await response.json();
    requireCheck(body?.jsonrpc === "2.0" && body.id === id && !body.error && isObject(body.result), "invalid_json_rpc");
    return body.result;
  };
  const readCall = async (name, args, authorized = true) => {
    requireCheck(MCP_PUBLIC_TOOL_RISK[name] === "read", "non_read_tool_blocked");
    const result = await rpc("tools/call", { name, arguments: args }, authorized);
    requireCheck(isObject(result.structuredContent) && Array.isArray(result.content) && result.content.length > 0 && result.content.every((item) => item?.type === "text" && typeof item.text === "string"), "invalid_tool_envelope");
    requireCheck(!containsPrivateKey(result.structuredContent) && !result.content.some((item) => containsPrivateText(item.text)) && !JSON.stringify(result).includes(token), "private_output_detected");
    return result;
  };
  const listed = await check("tools/list", async () => {
    const result = await rpc("tools/list");
    requireCheck(result.catalogVersion === manifest.catalogVersion && Array.isArray(result.tools), "catalog_version_or_shape");
    report.publicToolCount = result.tools.length;
    requireCheck(sameSet(result.tools.map((tool) => tool.name), expectedNames), "catalog_names_mismatch");
    for (const tool of result.tools) {
      const rule = rules.get(tool.name);
      requireCheck(isObject(tool.inputSchema) && isObject(tool.outputSchema) && Array.isArray(tool.securitySchemes) && tool.securitySchemes.length === 1 && tool.securitySchemes[0].type === "oauth2" && sameSet(tool.securitySchemes[0].scopes, rule.scopes), "catalog_contract_mismatch");
      requireCheck(tool.annotations?.readOnlyHint === (MCP_PUBLIC_TOOL_RISK[tool.name] === "read") && tool.annotations?.destructiveHint === (MCP_PUBLIC_TOOL_RISK[tool.name] === "high"), "catalog_annotation_mismatch");
    }
    return new Map(result.tools.map((tool) => [tool.name, tool]));
  });
  if (!listed) return finish();

  const argsByName = { get_daily_execution_context: { date }, get_progress_context: { period_days: 7, end_date: date }, search_foods: { query: "banana", limit: 3 }, get_food_logs_by_date: { date }, get_meal_plan_for_date: { date }, get_meal_plan_for_week: { start_date: date }, generate_shopping_list: { start_date: date, end_date: date }, get_water_summary: { date } };
  let ownedPlanId = planId;
  for (const name of readNames) {
    if (name === "get_workout_plan_by_id" && !ownedPlanId) {
      report.checks.push({ name, outcome: "skipped", code: "no_owned_plan_fixture" });
      continue;
    }
    const data = await check(name, async () => {
      const result = await readCall(name, name === "get_workout_plan_by_id" ? { plan_id: ownedPlanId } : argsByName[name] ?? {});
      requireCheck(validateMcpToolOutput(listed.get(name), result).success, "invalid_output_contract");
      requireCheck(!result.isError && result.structuredContent.ok !== false, safeCodes.has(result.structuredContent.code) ? result.structuredContent.code : "tool_failed");
      const data = result.structuredContent;
      if (name === "get_plaivra_status") requireCheck(data.ok === true && data.connected === true && data.profile?.role === "member" && sameSet(expectedToolsForScopes(data.scopes).map((tool) => tool.name), expectedNames), "connection_scope_or_role_mismatch");
      if (name === "get_workout_plan_by_id") requireCheck(data.plan?.id === ownedPlanId, "plan_identity_mismatch");
      return data;
    });
    if (!data) continue;
    report.readsPassed++;
    const candidate = name === "get_training_planning_context" ? data.sections?.existing_plans?.find((item) => uuid.test(item?.id))?.id : name === "get_workout_adjustment_context" ? data.sections?.active_plan?.id : undefined;
    if (!ownedPlanId && typeof candidate === "string" && uuid.test(candidate)) ownedPlanId = candidate;
  }
  const denied = async (name, args, code, authorized) => {
    const result = await readCall(name, args, authorized);
    requireCheck(result.isError === true && result.structuredContent.ok === false && result.structuredContent.code === code && validateMcpToolOutput(listed.get(name) ?? {}, result).success, "expected_denial_missing");
    return true;
  };
  await check("unauthenticated_read_denied", () => denied("get_plaivra_status", {}, "invalid_token", false));
  const allowedRead = readNames[0];
  if (allowedRead) await check("caller_identity_override_denied", () => denied(allowedRead, { user_id: "00000000-0000-4000-8000-000000000001" }, "invalid_input", true));
  const excludedRead = manifest.publicTools.find((name) => MCP_PUBLIC_TOOL_RISK[name] === "read" && !expectedNames.includes(name));
  if (excludedRead) await check("out_of_scope_read_denied", () => denied(excludedRead, {}, "insufficient_scope", true));
  return finish();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = await runChatgptAcceptance({ base: process.env.PLAIVRA_DEPLOYMENT_URL, token: process.env.PLAIVRA_MCP_ACCESS_TOKEN, expectedScopes: process.env.PLAIVRA_MCP_EXPECTED_SCOPES?.split(/\s+/).filter(Boolean), date: process.env.PLAIVRA_MCP_ACCEPTANCE_DATE, planId: process.env.PLAIVRA_MCP_FIXTURE_PLAN_ID });
    console.log(JSON.stringify(report, null, 2));
    if (report.status !== "passed") process.exitCode = 1;
  } catch {
    console.error("Acceptance configuration invalid. Provide PLAIVRA_DEPLOYMENT_URL and PLAIVRA_MCP_ACCESS_TOKEN; optional expected public scopes, date and owned fixture plan ID.");
    process.exitCode = 1;
  }
}
