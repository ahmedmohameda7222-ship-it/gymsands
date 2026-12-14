import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../.github/workflows/exercise-library-locale-runtime.yml", import.meta.url), "utf8");
const report = await readFile(new URL("./run-exercise-library-locale-qa.mjs", import.meta.url), "utf8");

test("both locale and Train evidence inherit the exact checked-out PR head, not the merge-ref SHA", () => {
  const job = workflow.slice(workflow.indexOf("  locale-runtime:"));
  const beforeSteps = job.slice(0, job.indexOf("    steps:"));
  const checkout = job.match(/ref: (\$\{\{[^\n]+\}\})/u)?.[1];
  const reportHead = beforeSteps.match(/QA_HEAD_SHA: (\$\{\{[^\n]+\}\})/u)?.[1];
  const verifiedHead = job.match(/EXPECTED_HEAD: (\$\{\{[^\n]+\}\})/u)?.[1];
  assert.equal(checkout, "${{ github.event.pull_request.head.sha || github.sha }}");
  assert.equal(reportHead, checkout, "Reports must inherit the same head as checkout");
  assert.equal(verifiedHead, checkout, "Integrity must verify the same head as checkout");
  assert.match(beforeSteps, /QA_WORKFLOW_RUN_ID: \$\{\{ github\.run_id \}\}/u);
  assert.match(job, /test "\$\(git rev-parse HEAD\)" = "\$EXPECTED_HEAD"/u);
});

test("locale runtime report includes its exact-head and workflow-run provenance", () => {
  const reportObject = report.slice(report.lastIndexOf("const report = {"));
  assert.match(reportObject, /headSha: process\.env\.QA_HEAD_SHA \|\| null/u);
  assert.match(reportObject, /workflowRunId: process\.env\.QA_WORKFLOW_RUN_ID \|\| null/u);
});
