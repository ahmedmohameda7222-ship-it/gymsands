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

test("first-visit startup metrics retain failed tap observations and exclude unavailable byte totals", () => {
  const base = { mode: "first-visit", engine: "webkit", from: "/dashboard", to: "/calories" };
  const [result] = summarizeNavigationSamples([
    { ...base, outcome: "ok", initialHeadingObservedMs: 200, initialNextJsRequests: 4, initialNextJsEncodedBytes: 1200, feedbackMs: 15, commitMs: 40, headingMs: 80 },
    { ...base, outcome: "failed", initialHeadingObservedMs: 400, initialNextJsRequests: 6, initialNextJsEncodedBytes: null },
    { ...base, outcome: "failed" },
  ]);
  assert.deepEqual(result.initialHeadingObservedMs, { count: 2, missing: 1, p50: 200, p75: 400, p95: 400 });
  assert.deepEqual(result.initialNextJsRequests, { count: 2, missing: 1, p50: 4, p75: 6, p95: 6 });
  assert.deepEqual(result.initialNextJsEncodedBytes, { count: 1, missing: 2, p50: 1200, p75: 1200, p95: 1200 });
  assert.equal(result.failed, 2);
});

test("performance CI uses a local mock-auth smoke before the separate full benchmark", () => {
  const source = readFileSync(new URL("./run-rendered-qa.mjs", import.meta.url), "utf8");
  assert.match(source, /--navigation-benchmark-smoke/);
  assert.match(source, /firstVisitCount: 1, warmCount: 1/);
  const workflow = readFileSync(new URL("../.github/workflows/mobile-navigation-performance.yml", import.meta.url), "utf8");
  assert.match(workflow, /QA_BASE_URL: http:\/\/localhost:3000/);
  assert.match(workflow, /QA_MOCK_AUTH_BUILD_VALUE: "true"/);
  assert.match(workflow, /NEXT_PUBLIC_PLAIVRA_PRODUCTION_QA: "true"/);
  assert.match(workflow, /npx playwright install --with-deps chromium webkit/);
  assert.match(workflow, /--navigation-benchmark --navigation-benchmark-smoke/);
  assert.match(workflow, /QA_EVIDENCE_DIR: ci-reports\/navigation-benchmark-full[\s\S]*run: node scripts\/run-rendered-qa\.mjs --navigation-benchmark\n/);
  assert.match(workflow, /ref: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/);
  assert.doesNotMatch(workflow, /secrets\.|pull_request_target|continue-on-error/);
  assert.match(workflow, /if: always\(\)[\s\S]*uses: actions\/upload-artifact@v4/);
});
