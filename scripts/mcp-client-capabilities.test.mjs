import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

test("client prompt runtime imports only the lightweight public capabilities", () => {
  const runtime = source("lib/ai/prompt-runtime.ts");
  assert.doesNotMatch(runtime, /from ["']@\/lib\/mcp\/(?:tools|public-surface|context-projections)["']/);
  assert.match(runtime, /from ["']@\/lib\/mcp\/public-tool-capabilities["']/);
  const catalog = source("lib/mcp/public-tool-capabilities.ts");
  assert.doesNotMatch(catalog, /\bimport\s/);
});

test("lightweight capabilities retain the exact reviewed public tools and read/write counts", async () => {
  const { MCP_PUBLIC_TOOL_NAMES, MCP_PUBLIC_WRITE_TOOL_NAMES, MCP_PUBLIC_TOOL_RISK } = await import("../lib/mcp/public-tool-capabilities.ts");
  const manifest = JSON.parse(source("docs/chatgpt-app/public-tool-catalog.json"));
  assert.deepEqual(MCP_PUBLIC_TOOL_NAMES, manifest.publicTools);
  assert.equal(MCP_PUBLIC_TOOL_NAMES.length, 34);
  assert.equal(MCP_PUBLIC_WRITE_TOOL_NAMES.length, 21);
  assert.equal(MCP_PUBLIC_TOOL_NAMES.filter((name) => MCP_PUBLIC_TOOL_RISK[name] === "read").length, 13);
  assert.deepEqual(MCP_PUBLIC_TOOL_NAMES.filter((name) => MCP_PUBLIC_TOOL_RISK[name] === "high"), ["delete_food_log", "delete_meal_plan_item", "delete_workout_plan"]);
});
