import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

test("Omega workflow starts safely in test mode", () => {
  const workflowPath = path.resolve("omega_workflow.js");

  const result = spawnSync(
    process.execPath,
    [workflowPath, "--test-startup"],
    {
      encoding: "utf8",
      timeout: 10000
    }
  );

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Omega startup test passed/);
});