
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fixPlan, generateProposedDiff } from "../fixer.js";

const demoDir = path.resolve("demo-project");

function testSource(source, issue) {
  const dir = fs.mkdtempSync(path.join(demoDir, "coverage-test-"));
  const filePath = path.join(dir, "test.js");

  try {
    fs.writeFileSync(filePath, source, "utf8");

    return generateProposedDiff(
      { issue },
      filePath,
      1
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("Fixer skips items that require human approval", async () => {
  const testPlan = [
    {
      file: "app.js",
      line: 6,
      issue: "Console log found",
      approval: "Required"
    },
    {
      file: "app.js",
      line: 10,
      issue: "Debugger statement found",
      approval: "Required"
    }
  ];

  const testFindings = [
    {
      file: "app.js",
      line: 6,
      issue: "Console log found"
    },
    {
      file: "app.js",
      line: 10,
      issue: "Debugger statement found"
    }
  ];

  const result = await fixPlan({
    planItems: testPlan,
    findings: testFindings
  });

  assert.equal(result.success, true);
  assert.equal(result.summary.total, 2);
  assert.equal(result.summary.skipped_required, 2);
  assert.equal(result.summary.applied, 0);
  assert.equal(result.summary.errors, 0);
});

test("Fixer accepts a standalone console.log statement", () => {
  const result = testSource('  console.log("hello");', "console.log found");

  assert.ok(result.patch);
  assert.equal(result.patch.after, "  // logging disabled by SonarFix");
});

test("Fixer rejects a console.log line with an invalid ending", () => {
  const result = testSource(
    'console.log("hello"); // extra text',
    "console.log found"
  );

  assert.equal(result.patch, null);
  assert.match(result.error, /manual edit required/);
});

test("Fixer rejects a line that does not start with console.log", () => {
  const result = testSource(
    'if (true) console.log("hello");',
    "console.log found"
  );

  assert.equal(result.patch, null);
  assert.match(result.error, /manual edit required/);
});

test("Fixer safely proposes removing a debugger statement", () => {
  const result = testSource("debugger;", "debugger found");

  assert.ok(result.patch);
  assert.equal(result.patch.after, "// breakpoint removed by SonarFix");
});
