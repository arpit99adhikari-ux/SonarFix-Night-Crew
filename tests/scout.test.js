import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  safeLog,
  safeResolve,
  scanFile,
  scanDirectory,
  analyseFinding,
  startScout
} from "../scout.js";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "scout-test-"));
}

function quietLogger() {
  return {
    log() {},
    error() {},
    warn() {}
  };
}

test("safeLog converts values and removes line breaks and tabs", () => {
  assert.equal(safeLog("hello\nworld\t!"), "hello world !");
  assert.equal(safeLog(123), "123");
  assert.equal(safeLog(null), "null");
});

test("safeResolve accepts paths inside the workspace", () => {
  const root = makeTempDir();

  try {
    assert.equal(safeResolve(root, "demo"), path.join(root, "demo"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("safeResolve rejects invalid and outside paths", () => {
  const root = makeTempDir();

  try {
    assert.throws(() => safeResolve(root, ""), /valid path/);
    assert.throws(() => safeResolve(root, "../outside"), /outside/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("scanFile finds code-quality issues and ignores clean lines", () => {
  const root = makeTempDir();
  const file = path.join(root, "sample.js");
  const findings = [];

  try {
    fs.writeFileSync(
      file,
      'console.log("hello");\ndebugger;\neval("x");\n// TODO fix this\nconst ok = true;',
      "utf8"
    );

    scanFile(file, root, findings);

    assert.equal(findings.length, 4);
    assert.equal(findings[0].line, 1);
    assert.equal(findings[1].issue, "Debugger statement found");
    assert.equal(findings[2].issue, "Use of eval found");
    assert.equal(findings[3].issue, "TODO or FIXME comment found");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("scanFile handles a missing file safely", () => {
  const root = makeTempDir();
  const findings = [];

  try {
    scanFile(path.join(root, "missing.js"), root, findings);
    assert.equal(findings.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("scanDirectory scans source files and skips ignored folders", () => {
  const root = makeTempDir();
  const findings = [];

  try {
    fs.mkdirSync(path.join(root, "src"));
    for (const folder of ["node_modules", "coverage", "tests", "runs", "reports", "omega-tool-journals"]) {
      fs.mkdirSync(path.join(root, folder));
      fs.writeFileSync(path.join(root, folder, "ignored.js"), "debugger;", "utf8");
    }

    fs.writeFileSync(
      path.join(root, "src", "app.js"),
      'console.log("found");',
      "utf8"
    );

    fs.writeFileSync(
      path.join(root, "notes.txt"),
      "eval('ignored');",
      "utf8"
    );

    scanDirectory(root, root, findings);

    assert.equal(findings.length, 1);
    assert.equal(findings[0].file, path.join("src", "app.js"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("scanDirectory safely handles a missing directory", () => {
  const root = makeTempDir();
  const findings = [];

  try {
    scanDirectory(path.join(root, "missing"), root, findings);
    assert.equal(findings.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("analyseFinding handles a successful NVIDIA response", async () => {
  let called = false;

  await analyseFinding(
    { issue: "Test issue" },
    0,
    1,
    {
      apiKey: "test-key",
      logger: quietLogger(),
      fetchImpl: async () => {
        called = true;
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: "Test analysis" } }]
          })
        };
      }
    }
  );

  assert.equal(called, true);
});

test("analyseFinding handles an unsuccessful API response", async () => {
  const messages = [];
  const logger = {
    log: (...args) => messages.push(args.join(" ")),
    error: (...args) => messages.push(args.join(" ")),
    warn() {}
  };

  await analyseFinding(
    { issue: "Test issue" },
    0,
    1,
    {
      apiKey: "test-key",
      logger,
      fetchImpl: async () => ({
        ok: false,
        json: async () => ({})
      })
    }
  );

  assert.ok(messages.some(message =>
    message.includes("NVIDIA API request failed")
  ));
});

test("analyseFinding handles an empty answer", async () => {
  const messages = [];
  const logger = {
    log: (...args) => messages.push(args.join(" ")),
    error: (...args) => messages.push(args.join(" ")),
    warn() {}
  };

  await analyseFinding(
    { issue: "Test issue" },
    0,
    1,
    {
      apiKey: "test-key",
      logger,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ choices: [] })
      })
    }
  );

  assert.ok(messages.some(message =>
    message.includes("No final answer received")
  ));
});

test("analyseFinding handles a network error", async () => {
  const messages = [];
  const logger = {
    log: (...args) => messages.push(args.join(" ")),
    error: (...args) => messages.push(args.join(" ")),
    warn() {}
  };

  await analyseFinding(
    { issue: "Test issue" },
    0,
    1,
    {
      apiKey: "test-key",
      logger,
      fetchImpl: async () => {
        throw new Error("Test network error");
      }
    }
  );

  assert.ok(messages.some(message =>
    message.includes("AI analysis failed")
  ));
});

test("startScout reports a missing API key without scanning", async () => {
  const result = await startScout({
    apiKey: "",
    logger: quietLogger()
  });

  assert.deepEqual(result, []);
});

test("startScout rejects an unsafe project path", async () => {
  const root = makeTempDir();

  try {
    const result = await startScout({
      workspaceRoot: root,
      projectPath: "../outside",
      apiKey: "test-key",
      logger: quietLogger()
    });

    assert.deepEqual(result, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("startScout reports a missing project directory", async () => {
  const root = makeTempDir();

  try {
    const result = await startScout({
      workspaceRoot: root,
      projectPath: "missing",
      apiKey: "test-key",
      logger: quietLogger()
    });

    assert.deepEqual(result, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("startScout writes findings and uses the injected API", async () => {
  const root = makeTempDir();
  const project = path.join(root, "project");
  let apiCalled = false;

  try {
    fs.mkdirSync(project);

    fs.writeFileSync(
      path.join(project, "app.js"),
      'console.log("test");',
      "utf8"
    );

    const findings = await startScout({
      workspaceRoot: root,
      projectPath: "project",
      apiKey: "test-key",
      logger: quietLogger(),
      fetchImpl: async () => {
        apiCalled = true;
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: "Safe test analysis" } }]
          })
        };
      }
    });

    assert.equal(findings.length, 1);
    assert.equal(apiCalled, true);

    const saved = JSON.parse(
      fs.readFileSync(path.join(project, "findings.json"), "utf8")
    );

    assert.equal(saved.length, 1);
    assert.equal(saved[0].issue, "Console log found");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("scanFile ignores directories", () => {
  const root = makeTempDir();
  const findings = [];

  try {
    const directory = path.join(root, "folder");
    fs.mkdirSync(directory);

    scanFile(directory, root, findings);

    assert.equal(findings.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("scanDirectory ignores unsupported files", () => {
  const root = makeTempDir();
  const findings = [];

  try {
    fs.writeFileSync(
      path.join(root, "notes.txt"),
      "console.log('ignored');",
      "utf8"
    );

    scanDirectory(root, root, findings);

    assert.equal(findings.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("startScout handles an empty project", async () => {
  const root = makeTempDir();
  const project = path.join(root, "project");

  try {
    fs.mkdirSync(project);

    const findings = await startScout({
      workspaceRoot: root,
      projectPath: "project",
      apiKey: "test-key",
      logger: quietLogger(),
      fetchImpl: async () => {
        throw new Error("API should not be called");
      }
    });

    assert.deepEqual(findings, []);
    assert.deepEqual(
      JSON.parse(
        fs.readFileSync(path.join(project, "findings.json"), "utf8")
      ),
      []
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("analyseFinding handles an invalid JSON response", async () => {
  const messages = [];
  const logger = {
    log: (...args) => messages.push(args.join(" ")),
    error: (...args) => messages.push(args.join(" ")),
    warn() {}
  };

  await analyseFinding(
    { issue: "Test issue" },
    0,
    1,
    {
      apiKey: "test-key",
      logger,
      fetchImpl: async () => ({
        ok: true,
        json: async () => {
          throw new Error("Invalid JSON");
        }
      })
    }
  );

  assert.ok(messages.some(message =>
    message.includes("AI analysis failed")
  ));
});