
import test from "node:test";
import assert from "node:assert/strict";
import { generateReport } from "../reporter.js";

test("Reporter generates both morning reports successfully", async () => {
  const result = await generateReport();

  assert.equal(result.success, true);
  assert.ok(result.summary);
  assert.ok(result.markdownPath.endsWith("morning-report.md"));
  assert.ok(result.jsonPath.endsWith("morning-report.json"));
});

test("Reporter returns valid finding counts", async () => {
  const result = await generateReport();

  assert.equal(typeof result.summary.totalFindings, "number");
  assert.equal(typeof result.summary.verifiedRepairs, "number");
  assert.ok(result.summary.totalFindings >= 0);
});
