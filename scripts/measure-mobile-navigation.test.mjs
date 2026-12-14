import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { assertLocalBenchmarkUrl, summarizeNavigationSamples } from "./measure-mobile-navigation.mjs";

test("benchmark cannot target production or a credentialed URL", () => {
  assert.equal(assertLocalBenchmarkUrl("http://localhost:3000"), "http://localhost:3000");
  assert.equal(assertLocalBenchmarkUrl("http://127.0.0.1:3000/"), "http://127.0.0.1:3000");
  for (const url of ["https://plaivra.com", "http://localhost.evil.test:3000", "http://user:pass@localhost:3000", "http://localhost:3000/private", "http://localhost:3000/?token=x"]) {
    assert.throws(() => assertLocalBenchmarkUrl(url));
  }
});
test("percentiles include successful count and expose missing or failed samples", () => {
  const samples = [
    { mode: "warm", engine: "webkit", from: "/dashboard", to: "/calories", outcome: "ok", feedbackMs: 16, commitMs: 50, headingMs: 100 },
    { mode: "warm", engine: "webkit", from: "/dashboard", to: "/calories", outcome: "ok", feedbackMs: null, commitMs: 100, headingMs: 200 },
    { mode: "warm", engine: "webkit", from: "/dashboard", to: "/calories", outcome: "failed" },
  ];
  const [result] = summarizeNavigationSamples(samples);
  assert.equal(result.attempted, 3);
  assert.equal(result.failed, 1);
  assert.deepEqual(result.feedbackMs, { count: 1, missing: 1, p50: 16, p75: 16, p95: 16 });
  assert.deepEqual(result.commitMs, { count: 2, missing: 0, p50: 50, p75: 100, p95: 100 });
});
test("normal rendered QA stays enabled; benchmark is an explicit separate invocation", () => {
  const source = readFileSync(new URL("./run-rendered-qa.mjs", import.meta.url), "utf8");
  assert.match(source, /process\.argv\.includes\("--navigation-benchmark"\)/);
  assert.match(source, /runMobileNavigationBenchmark\(/);
  assert.match(source, /QA_MOCK_AUTH_BUILD_VALUE !== "true"/);
  assert.match(source, /runNutritionV1Qa\(/);
});
