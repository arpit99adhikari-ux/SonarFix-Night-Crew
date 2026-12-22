
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKFLOW = path.join(ROOT, "omega_workflow.js");
const JOURNAL = path.join(ROOT, "supervisor-journal.json");

const SIX_HOURS = 6 * 60 * 60 * 1000;
const CYCLE_INTERVAL = 30 * 60 * 1000;
const RETRY_DELAY = 2 * 60 * 1000;

const RUN_ONCE = process.argv.includes("--once");
const RESUME = process.argv.includes("--resume");

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function save(data) {
  const temp = JOURNAL + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(temp, JOURNAL);
}

function load() {
  if (!fs.existsSync(JOURNAL)) return null;
  return JSON.parse(fs.readFileSync(JOURNAL, "utf8"));
}

function createSession() {
  const now = Date.now();

  return {
    status: "running",
    startedAt: new Date(now).toISOString(),
    endsAt: new Date(now + SIX_HOURS).toISOString(),
    completedCycles: 0,
    failedCycles: 0,
    interruptedCycles: 0,
    currentCycle: null,
    history: []
  };
}

function shouldResumeWorkflow() {
  const workflowJournal = path.join(ROOT, "workflow-journal.json");

  if (!fs.existsSync(workflowJournal)) {
    return false;
  }

  try {
    const saved = JSON.parse(fs.readFileSync(workflowJournal, "utf8"));

    // Resume only an unfinished journal. A completed prior cycle must start fresh.
    return (
      saved.status !== "completed" &&
      saved.agents &&
      Object.keys(saved.agents).length > 0
    );
  } catch (error) {
    console.error("Could not read workflow journal; refusing automatic resume:", error.message);
    return false;
  }
}

function runWorkflow() {
  return new Promise(resolve => {
    const args = shouldResumeWorkflow()
      ? [WORKFLOW, "--resume"]
      : [WORKFLOW];

    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      stdio: "inherit"
    });

    child.once("error", error => {
      console.error("Launch error:", error.message);
      resolve({ status: "failed" });
    });

    child.once("close", (code, signal) => {
      resolve({
        status: code === 0 ? "completed" : "failed",
        exitCode: code,
        signal
      });
    });
  });
}

async function main() {
  let session;

  if (RESUME) {
    session = load();

    if (!session) {
      throw new Error("No saved session found.");
    }

    if (session.status === "completed") {
      throw new Error("Session already completed. Start a new session.");
    }

    if (session.currentCycle !== null) {
      console.log("Previous cycle was interrupted.");

      session.interruptedCycles++;
      session.history.push({
        cycle: session.currentCycle,
        status: "interrupted",
        timestamp: new Date().toISOString()
      });

      session.currentCycle = null;
      session.status = "paused";
      save(session);

      console.log("Interrupted cycle will NOT be repeated automatically.");
      console.log("Inspect workflow-journal.json and fix-log.jsonl.");
      console.log("After checking them, run node supervisor.js --resume again.");
      return;
    }

    const endTime = new Date(session.endsAt).getTime();

    if (!Number.isFinite(endTime)) {
      throw new Error("Invalid session end time in supervisor journal.");
    }

    if (Date.now() >= endTime) {
      session.status = "completed";
      session.finishedAt = new Date().toISOString();
      save(session);

      console.log("The six-hour session has already reached its deadline.");
      return;
    }

    session.status = "running";
    console.log("Resuming saved six-hour session.");
  } else {
    session = createSession();
    console.log("Starting a fresh six-hour session.");
  }

  save(session);

  const endTime = new Date(session.endsAt).getTime();

  let cycle =
    session.completedCycles +
    session.failedCycles +
    session.interruptedCycles;

  while (RUN_ONCE || Date.now() < endTime) {
    cycle++;

    session.currentCycle = cycle;
    session.lastExecutionAt = new Date().toISOString();
    save(session);

    console.log(`\nStarting execution cycle ${cycle}...`);

    const result = await runWorkflow();

    session.history.push({
      cycle,
      status: result.status,
      exitCode: result.exitCode ?? null,
      timestamp: new Date().toISOString()
    });

    if (result.status === "completed") {
      session.completedCycles++;
    } else {
      session.failedCycles++;
    }

    session.currentCycle = null;
    save(session);

    if (Date.now() >= endTime) {
      break;
    }

    if (RUN_ONCE) {
      break;
    }

    const delay =
      result.status === "completed" ? CYCLE_INTERVAL : RETRY_DELAY;

    await sleep(Math.min(delay, Math.max(0, endTime - Date.now())));
  }

  if (Date.now() >= endTime) {
    session.status = "completed";
    session.finishedAt = new Date().toISOString();
    console.log("\nSix-hour session finished.");
  } else {
    session.status = "paused";
    console.log("\nSingle-cycle test finished.");
    console.log("Six-hour session remains paused, not completed.");
  }

  session.currentCycle = null;
  save(session);

  console.log("\nSupervisor summary:");
  console.log(`Completed: ${session.completedCycles}`);
  console.log(`Failed: ${session.failedCycles}`);
  console.log(`Interrupted: ${session.interruptedCycles}`);
  console.log(`Session status: ${session.status}`);
}

main().catch(error => {
  console.error("Supervisor error:", error.message);
  process.exitCode = 1;
});
