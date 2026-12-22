
// Reporter Agent - SonarFix Night Crew
// Reads Scout findings, Planner priorities, and Fixer audit events.
// Produces a Markdown morning report and a JSON summary.
// ES module, designed for future Omega orchestration.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ============================================================
// CONFIGURATION
// ============================================================

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = MODULE_DIR;

const FINDINGS_FILE = path.join(REPO_ROOT, "demo-project", "findings.json");
const PLAN_FILE = path.join(REPO_ROOT, "plan.json");
const LOG_FILE = path.join(REPO_ROOT, "fix-log.jsonl");

const REPORT_DIR = path.join(REPO_ROOT, "reports");
const MARKDOWN_FILE = path.join(REPORT_DIR, "morning-report.md");
const JSON_FILE = path.join(REPORT_DIR, "morning-report.json");

// ============================================================
// FILE READERS
// ============================================================

function readJson(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label} not found: ${filePath}`);
  }

  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readJsonLines(filePath) {
  if (!fs.existsSync(filePath)) {
    return { entries: [], malformedLines: [] };
  }

  const entries = [];
  const malformedLines = [];

  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);

  lines.forEach((line, index) => {
    if (!line.trim()) return;

    try {
      const value = JSON.parse(line);

      if (value && typeof value === "object" && !Array.isArray(value)) {
        entries.push(value);
      } else {
        malformedLines.push(index + 1);
      }
    } catch {
      malformedLines.push(index + 1);
    }
  });

  return { entries, malformedLines };
}

// ============================================================
// DATA NORMALIZATION
// ============================================================

function normalizeFile(value) {
  if (typeof value !== "string") return "";

  return value
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^demo-project\//i, "");
}

function findingKey(file, line) {
  return `${normalizeFile(file)}:${Number(line)}`;
}

// ============================================================
// LATEST FIXER RUN
// ============================================================

function selectLatestRun(entries) {
  const completionIndexes = [];

  entries.forEach((entry, index) => {
    if (entry.operation === "fixer_complete") {
      completionIndexes.push(index);
    }
  });

  if (completionIndexes.length >= 2) {
    return entries.slice(
      completionIndexes[completionIndexes.length - 2] + 1
    );
  }

  if (completionIndexes.length === 1) {
    return entries.slice(0);
  }

  return entries;
}

// ============================================================
// FINDING STATUS
// ============================================================

function statusFromEvents(planItem, events) {
  if (planItem?.approval === "Required") {
    return "Manual review required";
  }

  if (planItem?.approval !== "Not required") {
    return "Blocked: invalid approval value";
  }

  if (!events.length) return "Pending";

  const latest = events[events.length - 1];
  const operation = latest.operation;

  const statusMap = {
    applied_and_verified: "Applied and verified",
    applied: "Applied (legacy log entry)",
    skipped_by_user: "Proposed; skipped by user",
    skipped_non_interactive: "Proposed; skipped (non-interactive)",
    rejected: "Rejected by user",
    manual_review_required: "Manual review required",
    eval_related_skipped: "Manual review required",
    skipped_required: "Manual review required",
    skipped_required_or_invalid: "Manual review required",
    original_line_verify_failed: "Needs attention: source verification failed",
    invalid_target_path: "Needs attention: invalid source path",
    no_matching_finding: "Needs attention: Scout finding not matched",
    diff_generation_failed: "Needs attention: proposal generation failed",
    apply_failed: "Failed to apply",
    verification_failed_restored: "Failed; original restored",
    verify_failed_after_write: "Failed; verification/restore event recorded",
    backup_failure: "Failed: backup could not be created",
    backup_error: "Failed: backup error"
  };

  return statusMap[operation] ?? `Activity recorded: ${operation ?? "unknown"}`;
}

// ============================================================
// PRIORITY COUNTS
// ============================================================

function countByPriority(items) {
  const counts = {
    Critical: 0,
    High: 0,
    Medium: 0,
    Low: 0,
    Unspecified: 0
  };

  for (const item of items) {
    const priority = String(item.priority ?? "").trim().toLowerCase();

    if (priority === "critical") counts.Critical++;
    else if (priority === "high") counts.High++;
    else if (priority === "medium") counts.Medium++;
    else if (priority === "low") counts.Low++;
    else counts.Unspecified++;
  }

  return counts;
}

function escapeTableCell(value) {
  return String(value ?? "—")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ");
}

// ============================================================
// REPORT GENERATION
// ============================================================

function buildReport({
  findings,
  plan,
  allLogEntries,
  latestRunEvents,
  malformedLines,
  generatedAt
}) {
  const planByKey = new Map();

  for (const item of plan) {
    planByKey.set(findingKey(item.file, item.line), item);
  }

  const eventMap = new Map();

  for (const event of latestRunEvents) {
    if (!event.file || event.line === undefined || event.line === null) {
      continue;
    }

    const key = findingKey(event.file, event.line);

    if (!eventMap.has(key)) {
      eventMap.set(key, []);
    }

    eventMap.get(key).push(event);
  }

  // Match Scout findings with Planner and Fixer information.

  const items = findings.map((finding) => {
    const key = findingKey(finding.file, finding.line);

    const planItem = planByKey.get(key) ?? null;
    const events = eventMap.get(key) ?? [];

    return {
      file: finding.file,
      line: finding.line,
      issue: finding.issue ?? "Unspecified finding",
      code: finding.code ?? "",
      priority: planItem?.priority ?? "Unspecified",
      action: planItem?.action ?? "Review manually; no matching plan item.",
      approval: planItem?.approval ?? "Missing plan item",
      status: planItem
        ? statusFromEvents(planItem, events)
        : "Missing plan item",
      latestOperation: events.at(-1)?.operation ?? null
    };
  });

  const priorityCounts = countByPriority(items);

  const statusCounts = {
    "Applied and verified": 0,
    "Proposed; skipped by user": 0,
    "Rejected by user": 0,
    "Manual review required": 0,
    "Pending": 0,
    "Needs attention": 0,
    "Other": 0
  };

  for (const item of items) {
    if (
      item.status.startsWith("Needs attention") ||
      item.status.startsWith("Failed")
    ) {
      statusCounts["Needs attention"]++;
    } else if (Object.hasOwn(statusCounts, item.status)) {
      statusCounts[item.status]++;
    } else {
      statusCounts.Other++;
    }
  }

  const latestCompletion = [...latestRunEvents].reverse().find(
    (entry) => entry.operation === "fixer_complete"
  );

  const verifiedRepairs = statusCounts["Applied and verified"];
  const total = items.length;

  const generatedLocal = new Date(generatedAt).toLocaleString();

  // Build Markdown morning report.

  const lines = [
    "# SonarFix Night Crew — Morning Report",
    "",
    `**Generated:** ${generatedLocal}  `,
    `**Project:** ${path.basename(REPO_ROOT)}  `,
    "**Report scope:** Latest Fixer run and current Scout/Planner data",
    "",
    "## Executive summary",
    "",
    `- **Findings detected:** ${total}`,
    `- **Critical:** ${priorityCounts.Critical} · **High:** ${priorityCounts.High} · **Medium:** ${priorityCounts.Medium} · **Low:** ${priorityCounts.Low}`,
    `- **Manual approval required:** ${items.filter(item => item.approval === "Required").length}`,
    `- **Repairs applied and verified in latest run:** ${verifiedRepairs}`,
    `- **Proposals skipped by user:** ${statusCounts["Proposed; skipped by user"]}`,
    `- **Items needing attention:** ${statusCounts["Needs attention"]}`,
    "",
    "## Finding-by-finding status",
    "",
    "| File | Line | Priority | Issue | Approval | Latest status |",
    "|---|---:|---|---|---|---|",
    ...items.map(item =>
      `| ${escapeTableCell(item.file)} | ${escapeTableCell(item.line)} | ${escapeTableCell(item.priority)} | ${escapeTableCell(item.issue)} | ${escapeTableCell(item.approval)} | ${escapeTableCell(item.status)} |`
    ),
    "",
    "## Recommended next actions",
    ""
  ];

  const criticalItems = items.filter(
    item => item.priority === "Critical"
  );

  const manualItems = items.filter(
    item => item.approval === "Required"
  );

  const skippedItems = items.filter(
    item => item.status === "Proposed; skipped by user"
  );

  const attentionItems = items.filter(
    item =>
      item.status.startsWith("Needs attention") ||
      item.status.startsWith("Failed")
  );

  let actionNumber = 1;

  if (criticalItems.length) {
    lines.push(
      `${actionNumber++}. **Address critical findings first.** ${criticalItems.map(item => `${item.issue} (${item.file}:${item.line})`).join("; ")}.`
    );
  }

  if (manualItems.length) {
    lines.push(
      `${actionNumber++}. **Complete manual security/quality review** for: ${manualItems.map(item => `${item.issue} (${item.file}:${item.line})`).join("; ")}.`
    );
  }

  if (skippedItems.length) {
    lines.push(
      `${actionNumber++}. **Revisit skipped proposals** when ready to approve or reject them: ${skippedItems.map(item => `${item.issue} (${item.file}:${item.line})`).join("; ")}.`
    );
  }

  if (attentionItems.length) {
    lines.push(
      `${actionNumber++}. **Investigate Fixer errors** before further repairs: ${attentionItems.map(item => `${item.issue} (${item.file}:${item.line}) — ${item.status}`).join("; ")}.`
    );
  }

  if (actionNumber === 1) {
    lines.push("1. Review pending items and run the next scheduled scan.");
  }

  lines.push(
    "",
    "## Latest Fixer run",
    "",
    `- **Audit events in latest run window:** ${latestRunEvents.length}`,
    `- **Audit log entries parsed overall:** ${allLogEntries.length}`,
    `- **Malformed JSONL lines:** ${malformedLines.length}`,
    `- **Last recorded Fixer summary:** ${latestCompletion?.summary ? JSON.stringify(latestCompletion.summary) : "No fixer_complete summary found"}`,
    "",
    "## Notes",
    "",
    "- A proposal marked **skipped by user** was not applied.",
    "- A finding marked **manual review required** was intentionally not repaired automatically.",
    "- Only audit events marked **applied_and_verified** count as verified repairs.",
    "- This report summarizes available findings, plans and audit logs. It does not independently rescan source code or run tests.",
    ""
  );

  const json = {
    generatedAt,
    project: path.basename(REPO_ROOT),

    sourceFiles: {
      findings: path.relative(REPO_ROOT, FINDINGS_FILE),
      plan: path.relative(REPO_ROOT, PLAN_FILE),
      auditLog: path.relative(REPO_ROOT, LOG_FILE)
    },

    counts: {
      totalFindings: total,
      priorities: priorityCounts,
      statuses: statusCounts,
      manualApprovalRequired: manualItems.length,
      verifiedRepairs,
      malformedAuditLines: malformedLines.length
    },

    findings: items,

    latestRun: {
      events: latestRunEvents,
      fixerSummary: latestCompletion?.summary ?? null
    }
  };

  return {
    markdown: lines.join("\n"),
    json
  };
}

// ============================================================
// MAIN REPORTER FUNCTION
// ============================================================

export async function generateReport() {
  const findings = readJson(FINDINGS_FILE, "Scout findings");
  const plan = readJson(PLAN_FILE, "Planner plan");

  if (!Array.isArray(findings)) {
    throw new Error("findings.json must contain an array");
  }

  if (!Array.isArray(plan)) {
    throw new Error("plan.json must contain an array");
  }

  const { entries, malformedLines } = readJsonLines(LOG_FILE);

  const latestRunEvents = selectLatestRun(entries);
  const generatedAt = new Date().toISOString();

  const report = buildReport({
    findings,
    plan,
    allLogEntries: entries,
    latestRunEvents,
    malformedLines,
    generatedAt
  });

  fs.mkdirSync(REPORT_DIR, { recursive: true });

  fs.writeFileSync(
    MARKDOWN_FILE,
    report.markdown,
    "utf8"
  );

  fs.writeFileSync(
    JSON_FILE,
    JSON.stringify(report.json, null, 2) + "\n",
    "utf8"
  );

  console.log("\nSonarFix Night Crew — Reporter Agent");
  console.log("=".repeat(48));

  console.log(`Findings: ${report.json.counts.totalFindings}`);
  console.log(`Critical: ${report.json.counts.priorities.Critical}`);
  console.log(`High: ${report.json.counts.priorities.High}`);

  console.log(
    `Manual approval required: ${report.json.counts.manualApprovalRequired}`
  );

  console.log(
    `Verified repairs in latest run: ${report.json.counts.verifiedRepairs}`
  );

  console.log(
    `Malformed audit lines: ${report.json.counts.malformedAuditLines}`
  );

  console.log("\nReports written:");
  console.log(`- ${path.relative(REPO_ROOT, MARKDOWN_FILE)}`);
  console.log(`- ${path.relative(REPO_ROOT, JSON_FILE)}`);

  return {
    success: true,
    markdownPath: MARKDOWN_FILE,
    jsonPath: JSON_FILE,
    summary: report.json.counts
  };
}

// ============================================================
// ENTRY POINT
// ============================================================

// Safe to import for future Omega orchestration.
// Importing does not execute generateReport().

const invokedPath = process.argv[1]
  ? path.resolve(process.argv[1])
  : null;

const currentPath = path.resolve(
  fileURLToPath(import.meta.url)
);

if (invokedPath && invokedPath === currentPath) {
  generateReport().catch(error => {
    console.error("Reporter failed:", error.message);
    process.exitCode = 1;
  });
}
