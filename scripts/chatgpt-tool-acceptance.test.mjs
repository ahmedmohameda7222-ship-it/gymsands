import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MCP_PUBLIC_TOOL_RISK } from "../lib/mcp/public-tool-capabilities.ts";
import { runChatgptAcceptance, expectedToolsForScopes, assertAcceptanceOrigin } from "./chatgpt-tool-acceptance.mjs";

const manifest = JSON.parse(readFileSync(new URL("../docs/chatgpt-app/public-tool-catalog.json", import.meta.url), "utf8"));
const plan = "00000000-0000-4000-8000-000000000001";
const token = "fixture-secret-token";
const config = { base: "https://plaivra.example", token };
const context = { schema_version: "2026-07-1", task: "training_planning", sections: { existing_plans: [{ id: plan }] } };
const readResult = (name) => name === "get_plaivra_status"
  ? { ok: true, connected: true, scopes: ["plaivra.full_access"], profile: { id: plan, role: "member", email: "private@example.com" } }
  : name === "get_training_planning_context" ? context
  : name === "get_workout_adjustment_context" ? { ...context, task: "workout_adjustment", sections: { active_plan: { id: plan } } }
  : name === "get_workout_plan_by_id" ? { ok: true, plan: { id: plan } }
  : name === "search_foods" ? { ok: true, foods: [] }
  : { ok: true };
const errorResult = (code) => ({ isError: true, structuredContent: { ok: false, code, message: "Denied." }, content: [{ type: "text", text: "Denied." }] });

function fixture({ scopes = ["plaivra.full_access"], changeList = (list) => list, changeRead = (name, data) => data, noPlan = false } = {}) {
  const expected = expectedToolsForScopes(scopes);
  const calls = [];
  const transport = async (url, init) => {
    assert.equal(String(url), "https://plaivra.example/api/mcp");
    assert.equal(init.redirect, "error");
    const request = JSON.parse(init.body);
    const name = request.params?.name;
    const authorized = new Headers(init.headers).get("authorization") === `Bearer ${token}`;
    calls.push({ method: request.method, name, args: request.params?.arguments, authorized });
    const rpc = (result) => Response.json({ jsonrpc: "2.0", id: request.id, result });
    if (!authorized) return rpc(errorResult("invalid_token"));
    if (request.method === "tools/list") return rpc({ catalogVersion: manifest.catalogVersion, tools: changeList(expected.map(({ name, scopes: required }) => ({
      name, inputSchema: { type: "object" }, outputSchema: name === "search_foods" ? { type: "object", required: ["ok", "foods"], properties: { ok: { type: "boolean", const: true }, foods: { type: "array" } }, additionalProperties: false } : { type: "object" },
      securitySchemes: [{ type: "oauth2", scopes: required }],
      annotations: { readOnlyHint: MCP_PUBLIC_TOOL_RISK[name] === "read", destructiveHint: MCP_PUBLIC_TOOL_RISK[name] === "high" },
    }))) });
    assert.equal(MCP_PUBLIC_TOOL_RISK[name], "read", "acceptance must never call write tools");
    if (!expected.some((tool) => tool.name === name)) return rpc(errorResult("insufficient_scope"));
    if (request.params.arguments.user_id) return rpc(errorResult("invalid_input"));
    let data = readResult(name);
    if (name === "get_plaivra_status") data = { ...data, scopes };
    if (noPlan && ["get_training_planning_context", "get_workout_adjustment_context"].includes(name)) data = { ...data, sections: {} };
    data = changeRead(name, data);
    return rpc({ structuredContent: data, content: [{ type: "text", text: JSON.stringify(data) }] });
  };
  return { calls, transport };
}

test("full catalog and all thirteen reads use only discovered owned plan ids, with no writes or private report data", async () => {
  const { calls, transport } = fixture();
  const report = await runChatgptAcceptance({ ...config, transport });
  assert.equal(report.status, "passed");
  assert.equal(report.publicToolCount, 34);
  assert.equal(report.readsPassed, 13);
  assert.equal(report.writeToolsExecuted, 0);
  assert.ok(calls.some((call) => call.name === "get_workout_plan_by_id" && call.args.plan_id === plan));
  assert.ok(calls.some((call) => !call.authorized));
  assert.doesNotMatch(JSON.stringify(report), /private@example|fixture-secret-token|00000000-0000/);
});

test("partial scopes use section-specific write-implies-read and all-of context rules", async () => {
  const scopes = ["plaivra.nutrition.write"];
  const expected = expectedToolsForScopes(scopes).map((tool) => tool.name);
  assert.ok(expected.includes("get_daily_execution_context"));
  assert.ok(expected.includes("search_foods"));
  assert.ok(expected.includes("add_food_log"));
  assert.ok(!expected.includes("get_nutrition_planning_context"));
  assert.ok(!expected.includes("get_plaivra_status"));
  const { transport } = fixture({ scopes });
  const report = await runChatgptAcceptance({ ...config, expectedScopes: scopes, transport });
  assert.equal(report.status, "passed");
  assert.equal(report.coverage, "scoped");
  assert.equal(report.readsPassed, 3);
});

test("equal-size wrong catalog, duplicate, or changed scope fails before any tool call", async () => {
  for (const changeList of [
    (list) => [...list.slice(0, -1), { ...list.at(-1), name: "get_user_profile" }],
    (list) => [...list.slice(0, -1), list[0]],
    (list) => [{ ...list[0], securitySchemes: [{ type: "oauth2", scopes: ["plaivra.admin"] }] }, ...list.slice(1)],
  ]) {
    const { transport, calls } = fixture({ changeList });
    const report = await runChatgptAcceptance({ ...config, transport });
    assert.equal(report.status, "failed");
    assert.equal(calls.filter((call) => call.method === "tools/call").length, 0);
  }
});

test("missing plan is not counted as passing, and acceptance never invents an id", async () => {
  const { transport, calls } = fixture({ noPlan: true });
  const report = await runChatgptAcceptance({ ...config, transport });
  assert.equal(report.status, "incomplete");
  assert.equal(report.readsPassed, 12);
  assert.equal(calls.some((call) => call.name === "get_workout_plan_by_id"), false);
});

test("leaked secrets and server errors fail without copying sensitive responses to the report", async () => {
  const { transport } = fixture({ changeRead: (name, data) => name === "search_foods" ? { ...data, access_token: token } : data });
  const report = await runChatgptAcceptance({ ...config, transport });
  assert.equal(report.status, "failed");
  assert.equal(report.readsPassed, 12);
  assert.doesNotMatch(JSON.stringify(report), /fixture-secret-token|access_token/);
});

test("endpoint accepts only HTTPS or local HTTP and rejects embedded credentials and URL suffixes", () => {
  assert.equal(String(assertAcceptanceOrigin("https://plaivra.example/")), "https://plaivra.example/api/mcp");
  assert.equal(String(assertAcceptanceOrigin("http://127.0.0.1:3000")), "http://127.0.0.1:3000/api/mcp");
  for (const base of ["http://plaivra.example", "https://user:pass@plaivra.example", "https://plaivra.example/private", "https://plaivra.example/?secret=x"]) assert.throws(() => assertAcceptanceOrigin(base));
  assert.throws(() => expectedToolsForScopes(["plaivra.admin"]));
});

test("malformed JSON-RPC identity and missing required success fields fail closed", async () => {
  const { transport } = fixture({ changeRead: (name, data) => name === "search_foods" ? { ok: true } : data });
  const report = await runChatgptAcceptance({ ...config, transport });
  assert.equal(report.status, "failed");
  assert.equal(report.checks.find((entry) => entry.name === "search_foods").code, "invalid_output_contract");
  const bad = await runChatgptAcceptance({ ...config, transport: async () => Response.json({ jsonrpc: "2.0", id: 999, result: {} }) });
  assert.equal(bad.status, "failed");
  assert.equal(bad.checks[0].code, "invalid_json_rpc");
});

test("private keys in textual JSON and unredacted bearer strings are rejected", async () => {
  for (const text of ['{"connection_id":"internal-value"}', "Bearer a-different-private-token"]) {
    const { transport } = fixture();
    const report = await runChatgptAcceptance({ ...config, transport: async (url, init) => {
      const response = await transport(url, init);
      if (JSON.parse(init.body).params?.name !== "search_foods") return response;
      const body = await response.json();
      body.result.content = [{ type: "text", text }];
      return Response.json(body);
    } });
    assert.equal(report.status, "failed");
    assert.equal(report.checks.find((entry) => entry.name === "search_foods").code, "private_output_detected");
    assert.doesNotMatch(JSON.stringify(report), /internal-value|different-private-token/);
  }
});
