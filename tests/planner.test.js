
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPlan, safeLog } from "../planner.js";

function setup(findings = [{ file: "app.js", line: 5, issue: "Console log found" }]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "planner-test-"));
  fs.mkdirSync(path.join(root, "demo-project"));
  fs.writeFileSync(
    path.join(root, "demo-project", "findings.json"),
    JSON.stringify(findings)
  );
  return root;
}

function fakeFetch(answer, ok = true) {
  return async () => ({
    ok,
    json: async () => answer
  });
}

const logger = { log() {}, error() {} };

test("safeLog removes line breaks and tabs", () => {
  assert.equal(safeLog("hello\nworld\t!"), "hello world !");
});

test("Planner handles missing API key", async () => {
  const root = setup();
  const result = await createPlan({ workspaceRoot: root, apiKey: "", logger });
  assert.equal(result, null);
});

test("Planner handles missing findings file", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "planner-test-"));
  const result = await createPlan({ workspaceRoot: root, apiKey: "fake", logger });
  assert.equal(result, null);
});

test("Planner handles empty findings", async () => {
  const root = setup([]);
  const result = await createPlan({ workspaceRoot: root, apiKey: "fake", logger });
  assert.deepEqual(result, []);
});

test("Planner handles invalid findings JSON", async () => {
  const root = setup();
  fs.writeFileSync(path.join(root, "demo-project", "findings.json"), "{bad");
  const result = await createPlan({ workspaceRoot: root, apiKey: "fake", logger });
  assert.equal(result, null);
});

test("Planner handles findings that are not an array", async () => {
  const root = setup();
  fs.writeFileSync(path.join(root, "demo-project", "findings.json"), "{}");
  const result = await createPlan({ workspaceRoot: root, apiKey: "fake", logger });
  assert.equal(result, null);
});

test("Planner marks findings omitted from a partial table for manual review", async () => {
  const root = setup([
    { file: "app.js", line: 5, issue: "Console log found" },
    { file: "app.js", line: 10, issue: "Debugger statement found" }
  ]);

  const answer = `| File | Line | Priority | Action | Approval |
| --- | --- | --- | --- | --- |
| app.js | 5 | High | Review logging | Not required |`;

  const result = await createPlan({
    workspaceRoot: root,
    apiKey: "fake",
    fetchImpl: fakeFetch({ choices: [{ message: { content: answer } }] }),
    logger
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].approval, "Not required");
  assert.equal(result[1].approval, "Required");
  assert.equal(result[1].manualReview, true);
  assert.equal(result[1].priority, null);
});

test("Planner creates a plan from a valid Markdown table", async () => {
  const root = setup([
    { file: "app.js", line: 5, issue: "Console log found" },
    { file: "app.js", line: 10, issue: "eval found", code: "eval(input)" }
  ]);

  const answer = `| File | Line | Priority | Action | Approval |
| --- | --- | --- | --- | --- |
| app.js | 5 | **High** | Remove console log | Not required |
| app.js | 10 | Critical | Remove eval | Not required |`;

  const result = await createPlan({
    workspaceRoot: root,
    apiKey: "fake",
    fetchImpl: fakeFetch({ choices: [{ message: { content: answer } }] }),
    logger
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].priority, "High");
  assert.equal(result[0].approval, "Not required");
  assert.equal(result[1].approval, "Required");

  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(root, "plan.json"), "utf8")),
    result
  );
});

test("Planner uses safe defaults when API returns an error", async () => {
  const root = setup();

  const result = await createPlan({
    workspaceRoot: root,
    apiKey: "fake",
    fetchImpl: fakeFetch({}, false),
    logger
  });

  assert.equal(result[0].priority, "Medium");
  assert.equal(result[0].approval, "Required");
});

test("Planner handles network errors", async () => {
  const root = setup();

  const result = await createPlan({
    workspaceRoot: root,
    apiKey: "fake",
    fetchImpl: async () => {
      throw new Error("Network error");
    },
    logger
  });

  assert.equal(result[0].action, "Review manually");
});

test("Planner marks missing Markdown tables for manual review", async () => {
  const root = setup();

  const result = await createPlan({
    workspaceRoot: root,
    apiKey: "fake",
    fetchImpl: fakeFetch({
      choices: [{ message: { content: "No table here" } }]
    }),
    logger
  });

  assert.equal(result[0].manualReview, true);
  assert.equal(result[0].approval, "Required");
});

test("Planner handles an empty model answer", async () => {
  const root = setup();

  const result = await createPlan({
    workspaceRoot: root,
    apiKey: "fake",
    fetchImpl: fakeFetch({
      choices: [{ message: { content: "" } }]
    }),
    logger
  });

  assert.equal(result[0].manualReview, true);
});

test("Planner handles invalid response JSON", async () => {
  const root = setup();

  const result = await createPlan({
    workspaceRoot: root,
    apiKey: "fake",
    fetchImpl: async () => ({
      ok: true,
      json: async () => {
        throw new Error("Invalid JSON");
      }
    }),
    logger
  });

  assert.equal(result[0].priority, "Medium");
});
