import "dotenv/config";

import {
  createOmega,
  defineWorkflow,
  inputStep,
  toolStep,
  outputStep,
  tool
} from "@future-agi/omega-core";

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline/promises";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);

// ==========================================
// PROJECT CONFIGURATION
// ==========================================

const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));

process.env.OMEGA_TOOL_JOURNAL_DIR = path.join(
  PROJECT_ROOT,
  "omega-tool-journals"
);

const JOURNAL_PATH = path.join(
  PROJECT_ROOT,
  "workflow-journal.json"
);

let activeJournal;

// ==========================================
// CUSTOM JOURNAL SYSTEM
// ==========================================

async function saveJournal() {
  const temporaryPath = `${JOURNAL_PATH}.tmp`;

  await fs.writeFile(
    temporaryPath,
    JSON.stringify(activeJournal, null, 2),
    "utf8"
  );

  await fs.rename(temporaryPath, JOURNAL_PATH);
}

async function readJournal() {
  const content = await fs.readFile(JOURNAL_PATH, "utf8");
  return JSON.parse(content);
}

async function runAgentWithJournal(agentName, agentFunction) {
  if (activeJournal.agents[agentName]?.status === "completed") {
    console.log(`\n${agentName} already completed. Skipping.`);
    return activeJournal.agents[agentName].result;
  }

  console.log(`\nStarting ${agentName}...`);

  activeJournal.status = "running";
  activeJournal.currentAgent = agentName;

  activeJournal.agents[agentName] = {
    status: "running",
    startedAt: new Date().toISOString()
  };

  await saveJournal();

  try {
    const result = await agentFunction();

    activeJournal.agents[agentName] = {
      status: "completed",
      completedAt: new Date().toISOString(),
      result
    };

    activeJournal.currentAgent = null;

    await saveJournal();

    return result;
  } catch (error) {
    activeJournal.agents[agentName] = {
      status: "failed",
      failedAt: new Date().toISOString(),
      error: error.message
    };

    activeJournal.status = "failed";
    activeJournal.currentAgent = null;

    await saveJournal();

    throw error;
  }
}

// ==========================================
// NODE PROCESS RUNNER
// ==========================================

async function runNodeFile(filename, args = []) {
  const { stdout, stderr } = await execFileAsync(
    process.execPath,
    [filename, ...args],
    {
      cwd: PROJECT_ROOT,
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024
    }
  );

  return {
    status: "completed",
    file: filename,
    output: stdout.trim(),
    warnings: stderr.trim()
  };
}

// ==========================================
// AGENT 1 — SCOUT
// ==========================================

const scoutTool = tool({
  name: "run_scout",
  description: "Run Scout to scan demo-project and generate findings.",

  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false
  },

  execute: async () => {
    return await runAgentWithJournal("scout", async () => {
      console.log("\n========== SCOUT ==========");

      return await runNodeFile("scout.js", ["demo-project"]);
    });
  }
});

// ==========================================
// AGENT 2 — PLANNER
// ==========================================

const plannerTool = tool({
  name: "run_planner",
  description: "Run Planner to create the repair plan.",

  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false
  },

  execute: async () => {
    return await runAgentWithJournal("planner", async () => {
      console.log("\n========== PLANNER ==========");

      return await runNodeFile("planner.js");
    });
  }
});

// ==========================================
// AGENT 3 — FIXER
// ==========================================

const fixerTool = tool({
  name: "run_fixer",
  description: "Run Fixer with individual user approval for every proposed change.",

  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false
  },

  execute: async () => {
    return await runAgentWithJournal("fixer", async () => {
      console.log("\n========== FIXER ==========");

      const { fixPlan } = await import("./fixer.js");

      const terminal = createInterface({
        input: process.stdin,
        output: process.stdout
      });

      try {
        const result = await fixPlan({
          approvalHandler: async () => {
            while (true) {
              const answer = (
                await terminal.question(
                  "\nYour decision — [A]pply / [R]eject / [S]kip: "
                )
              ).trim().toLowerCase();

              if (answer === "a" || answer === "apply") {
                return "apply";
              }

              if (answer === "r" || answer === "reject") {
                return "reject";
              }

              if (answer === "s" || answer === "skip") {
                return "skip";
              }

              console.log("Please enter A, R, or S.");
            }
          }
        });

        return {
          status: "completed",
          result: result ?? "Fixer finished."
        };
      } finally {
        terminal.close();
      }
    });
  }
});

// ==========================================
// AGENT 4 — REPORTER
// ==========================================

const reporterTool = tool({
  name: "run_reporter",
  description: "Generate the final Markdown and JSON reports.",

  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false
  },

  execute: async () => {
    return await runAgentWithJournal("reporter", async () => {
      console.log("\n========== REPORTER ==========");

      const { generateReport } = await import("./reporter.js");

      const result = await generateReport();

      return {
        status: "completed",
        result: result ?? "Reports generated."
      };
    });
  }
});

// ==========================================
// OMEGA WORKFLOW
// ==========================================

const nightCrewWorkflow = defineWorkflow({
  id: "sonarfix-night-crew",

  name: "SonarFix Night Crew",

  description: "Coordinate Scout, Planner, Fixer and Reporter.",

  steps: [
    inputStep("start"),
    toolStep("scout", scoutTool, { input: {} }),
    toolStep("planner", plannerTool, { input: {} }),
    toolStep("fixer", fixerTool, { input: {} }),
    toolStep("reporter", reporterTool, { input: {} }),
    outputStep("finish")
  ]
});

// Create Omega after configuring the journal directory.
const omega = createOmega({
  approvalMode: "deny"
});

// ==========================================
// START WORKFLOW
// ==========================================

export async function startNightCrew() {
    if (process.argv.includes("--test-startup")) {
    console.log("Omega startup test passed.");
    return;
  }
  const resumeRequested = process.argv.includes("--resume");

  console.log("\n==================================");
  console.log("       SONARFIX NIGHT CREW");
  console.log("==================================");

  try {
    if (resumeRequested) {
      activeJournal = await readJournal();

      // SAFETY: Never automatically restart an interrupted Fixer.
      if (activeJournal.agents?.fixer?.status === "running") {
        throw new Error(
          "Fixer was interrupted. Verify the source files and fix-log.jsonl manually before resuming."
        );
      }

      if (
        activeJournal.status === "completed" ||
        !activeJournal.agents
      ) {
        throw new Error(
          "There is no unfinished workflow available to resume."
        );
      }

      console.log("\nResuming previous workflow...");

    } else {
      activeJournal = {
        status: "running",
        startedAt: new Date().toISOString(),
        currentAgent: null,
        agents: {}
      };

      await saveJournal();

      console.log("\nStarting a fresh workflow...");
    }

    const result = await omega.runWorkflow(
      nightCrewWorkflow,
      {}
    );

    activeJournal.currentAgent = null;

    if (result.status === "succeeded") {
      activeJournal.status = "completed";
      activeJournal.completedAt = new Date().toISOString();

      console.log("\nOmega workflow completed successfully.");

    } else {
      activeJournal.status = "failed";
      activeJournal.error =
        result.output?.error || "Omega workflow did not succeed.";

      console.error("\nOmega workflow failed.");
    }

    await saveJournal();

    console.log("\n==================================");
    console.log("       WORKFLOW FINISHED");
    console.log("==================================");

    console.log(result);
    console.log("\nJournal saved successfully.");

    if (result.status !== "succeeded") {
      process.exitCode = 1;
    }

  } catch (error) {
    if (activeJournal) {
      activeJournal.status = "failed";
      activeJournal.error = error.message;

      await saveJournal();
    }

    console.error("\nWORKFLOW FAILED:");
    console.error(error);

    process.exitCode = 1;
  }
}

void startNightCrew();