
// Fixer Agent - SonarFix Night Crew
// ES module, designed for Omega orchestration.
// Reads plan.json and demo-project/findings.json.
// Requires explicit human approval before modifying source code.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

// ============================================================
// CONFIGURATION
// ============================================================

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = MODULE_DIR;
const DEMO_REPO = path.join(REPO_ROOT, "demo-project");

const PLAN_FILE = path.join(REPO_ROOT, "plan.json");
const FINDINGS_FILE = path.join(DEMO_REPO, "findings.json");
const LOG_FILE = path.join(REPO_ROOT, "fix-log.jsonl");
const BACKUP_DIR = path.join(REPO_ROOT, "backups");
const TARGET_FILE = path.join(DEMO_REPO, "app.js");

// ============================================================
// PATH SECURITY
// ============================================================

function isPathInside(rootPath, candidatePath) {
  const relative = path.relative(rootPath, candidatePath);

  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

// Scout records filenames relative to demo-project.
// Example: app.js -> demo-project/app.js

function resolveTargetPath(file) {
  if (typeof file !== "string" || !file.trim()) {
    throw new Error("Invalid source filename");
  }

  let relativeName = file.trim().replace(/[\\/]+/g, path.sep);

  if (path.isAbsolute(relativeName)) {
    throw new Error("Absolute source paths are not allowed");
  }

  const demoPrefix = `demo-project${path.sep}`;

  if (relativeName.toLowerCase().startsWith(demoPrefix.toLowerCase())) {
    relativeName = relativeName.slice(demoPrefix.length);
  }

  const demoRootReal = fs.realpathSync(DEMO_REPO);
  const candidate = path.resolve(demoRootReal, relativeName);

  if (!isPathInside(demoRootReal, candidate)) {
    throw new Error(`Path escapes demo-project: ${file}`);
  }

  if (!fs.existsSync(candidate)) {
    throw new Error(`Source file not found: ${file}`);
  }

  const realCandidate = fs.realpathSync(candidate);

  if (!isPathInside(demoRootReal, realCandidate)) {
    throw new Error(`Source resolves outside demo-project: ${file}`);
  }

  if (!fs.statSync(realCandidate).isFile()) {
    throw new Error(`Source path is not a file: ${file}`);
  }

  return realCandidate;
}

function isWithinRepo(filePath) {
  try {
    const demoRootReal = fs.realpathSync(DEMO_REPO);
    const candidateReal = fs.realpathSync(filePath);

    return isPathInside(demoRootReal, candidateReal);
  } catch {
    return false;
  }
}

// ============================================================
// RUNTIME SETUP AND AUDIT LOG
// ============================================================

function ensureRuntimeFiles() {
  if (!fs.existsSync(DEMO_REPO) ||
      !fs.statSync(DEMO_REPO).isDirectory()) {
    throw new Error(`Demo repository folder not found: ${DEMO_REPO}`);
  }

  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  if (!fs.existsSync(LOG_FILE)) {
    fs.writeFileSync(LOG_FILE, "", {
      encoding: "utf8",
      flag: "wx"
    });
  }
}

function logFix(operation, details = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    operation,
    ...details
  };

  fs.appendFileSync(
    LOG_FILE,
    `${JSON.stringify(entry)}\n`,
    "utf8"
  );
}

function logBackupError(errorType, details = {}) {
  logFix("backup_error", {
    type: errorType,
    ...details
  });
}

// ============================================================
// FINDING AND PLAN VALIDATION
// ============================================================

function normalizeFindingPath(value) {
  if (typeof value !== "string") return "";

  return value
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^demo-project\//i, "");
}

function findFindingByLine(findings, file, line) {
  if (!Array.isArray(findings)) return null;

  const wantedFile = normalizeFindingPath(file);
  const wantedLine = Number(line);

  return findings.find((finding) => {
    const findingFile = normalizeFindingPath(finding?.file);

    const findingLine = Number(
      finding?.line ?? finding?.startLine
    );

    return (
      findingFile === wantedFile &&
      findingLine === wantedLine
    );
  }) ?? null;
}

function isProcessingItem(item) {
  return Boolean(
    item &&
    typeof item.file === "string" &&
    item.file.trim() &&
    Number.isInteger(Number(item.line)) &&
    Number(item.line) >= 1 &&
    typeof item.issue === "string" &&
    item.issue.trim() &&
    item.approval === "Not required"
  );
}

function isManualReviewRequired(item, matchingFinding) {
  const issue = String(item?.issue ?? "").toLowerCase();

  const code = String(
    matchingFinding?.code ??
    matchingFinding?.source ??
    ""
  ).toLowerCase();

  return (
    issue.includes("eval") ||
    code.includes("eval(") ||
    issue.includes("todo") ||
    issue.includes("fixme")
  );
}

// ============================================================
// SOURCE LINE VERIFICATION
// ============================================================

function lineMatchesIssue(sourceLine, issue) {
  const issueLower = String(issue ?? "").toLowerCase();

  if (
    issueLower.includes("console.log") ||
    issueLower.includes("console log")
  ) {
    return /\bconsole\s*\.\s*log\s*\(/.test(sourceLine);
  }

  if (issueLower.includes("debugger")) {
    const trimmedLine = sourceLine.trim();
    return trimmedLine === "debugger" || trimmedLine === "debugger;";
  }

  if (
    issueLower.includes("todo") ||
    issueLower.includes("fixme")
  ) {
    return /\b(TODO|FIXME)\b/i.test(sourceLine);
  }

  if (issueLower.includes("eval")) {
    return /\beval\s*\(/.test(sourceLine);
  }

  return false;
}

function locateVerifiedLine(filePath, reportedLine, issue) {
  if (!isWithinRepo(filePath)) return null;

  try {
    const content = fs.readFileSync(filePath, "utf8");

    const lines = content.split(/\r\n|\n/);
    const lineNumber = Number(reportedLine);

    if (
      !Number.isInteger(lineNumber) ||
      lineNumber < 1 ||
      lineNumber > lines.length
    ) {
      return null;
    }

    // First check the exact line reported by Scout.
    if (lineMatchesIssue(lines[lineNumber - 1], issue)) {
      return lineNumber;
    }

    // Reconcile an off-by-one scanner result only when
    // exactly one adjacent line matches.

    const adjacent = [lineNumber - 1, lineNumber + 1].filter(
      (candidate) =>
        candidate >= 1 &&
        candidate <= lines.length &&
        lineMatchesIssue(lines[candidate - 1], issue)
    );

    return adjacent.length === 1 ? adjacent[0] : null;

  } catch {
    return null;
  }
}

// ============================================================
// PROPOSAL GENERATION
// ============================================================

export function generateProposedDiff(item, filePath, actualLine) {
  if (!isWithinRepo(filePath)) {
    return {
      patch: null,
      error: "Target is outside demo-project"
    };
  }

  try {
    const content = fs.readFileSync(filePath, "utf8");
    const lines = content.split(/\r\n|\n/);

    const lineNumber = Number(actualLine);

    if (
      !Number.isInteger(lineNumber) ||
      lineNumber < 1 ||
      lineNumber > lines.length
    ) {
      return {
        patch: null,
        error: "Line number is outside the source file"
      };
    }

    const before = lines[lineNumber - 1];

    if (!lineMatchesIssue(before, item.issue)) {
      return {
        patch: null,
        error: "Source line no longer matches the finding"
      };
    }

    const indent = before.match(/^\s*/)?.[0] ?? "";
    const issueLower = item.issue.toLowerCase();

    let after;

    if (
      issueLower.includes("console.log") ||
      issueLower.includes("console log")
    ) {
      // Only comment out a standalone console.log statement.
      // Do not discard other statements on the same line.

      const trimmedStatement = before.trim();
      const compactStatement = trimmedStatement.replaceAll(" ", "").replaceAll("\t", "");
      const startsWithConsoleLog = compactStatement.startsWith("console.log(");
      const endsWithCall = compactStatement.endsWith(")") || compactStatement.endsWith(");");
      if (!startsWithConsoleLog || !endsWithCall) {
        return {
          patch: null,
          error: "console.log is not a standalone statement; manual edit required"
        };
      }

      after = `${indent}// logging disabled by SonarFix`;

    } else if (issueLower.includes("debugger")) {

      after = `${indent}// breakpoint removed by SonarFix`;

    } else {

      return {
        patch: null,
        error: "This issue type requires manual review"
      };
    }

    return {
      patch: {
        filePath,
        displayFile: path.relative(REPO_ROOT, filePath),
        line: lineNumber,
        issue: item.issue,
        before,
        after
      }
    };

  } catch (error) {
    return {
      patch: null,
      error: error.message
    };
  }
}

function formatPatch(patch) {
  return [
    `File: ${patch.displayFile}`,
    `Line: ${patch.line}`,
    `Issue: ${patch.issue}`,
    "",
    `- ${patch.before}`,
    `+ ${patch.after}`
  ].join("\n");
}

// ============================================================
// EXPLICIT HUMAN APPROVAL
// ============================================================

async function requestUserApproval(patch) {
  console.log("\n" + "=".repeat(60));

  console.log(
    `PROPOSED FIX: ${patch.displayFile}:${patch.line}`
  );

  console.log(`Issue: ${patch.issue}`);
  console.log("=".repeat(60));

  console.log(formatPatch(patch));

  console.log("=".repeat(60));
  console.log("Options: [A]pply / [R]eject / [S]kip");

  // Without an interactive terminal, fail safely.

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log("No interactive terminal detected; skipping safely.");

    logFix("skipped_non_interactive", {
      file: patch.displayFile,
      line: patch.line,
      issue: patch.issue
    });

    return "skip";
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    rl.question("Your choice (A/R/S): ", (answer) => {
      rl.close();

      const choice = String(answer ?? "").trim().toLowerCase();

      if (choice === "a") resolve("apply");
      else if (choice === "r") resolve("reject");
      else resolve("skip");
    });
  });
}

// ============================================================
// BACKUP CREATION
// ============================================================

function createBackup(filePath) {
  if (!isWithinRepo(filePath)) {
    logBackupError("path_escape", {
      file: filePath
    });

    return false;
  }

  try {
    const relative = path.relative(DEMO_REPO, filePath);

    const backupPath = path.join(
      BACKUP_DIR,
      `${relative}.${Date.now()}.bak`
    );

    fs.mkdirSync(path.dirname(backupPath), {
      recursive: true
    });

    fs.copyFileSync(filePath, backupPath);

    // Verify backup contents match the original.

    const original = fs.readFileSync(filePath);
    const backup = fs.readFileSync(backupPath);

    if (!original.equals(backup)) {
      fs.rmSync(backupPath, { force: true });

      logBackupError("backup_verification_failed", {
        file: filePath
      });

      return false;
    }

    return backupPath;

  } catch (error) {
    logBackupError("backup_failed", {
      file: filePath,
      reason: error.message
    });

    return false;
  }
}

// ============================================================
// APPLY APPROVED PATCH
// ============================================================

function applyPatch(patch) {
  const {
    filePath,
    line,
    before,
    after,
    issue
  } = patch;

  if (!isWithinRepo(filePath)) {
    return {
      success: false,
      applied: false,
      message: "Path outside demo-project blocked"
    };
  }

  let content;
  let lines;
  let newline;

  try {
    content = fs.readFileSync(filePath, "utf8");

    newline = content.includes("\r\n") ? "\r\n" : "\n";

    lines = content.split(/\r\n|\n/);

  } catch (error) {
    return {
      success: false,
      applied: false,
      message: `Read failed: ${error.message}`
    };
  }

  const index = line - 1;

  // Recheck that the source has not changed since approval.

  if (
    index < 0 ||
    index >= lines.length ||
    lines[index] !== before
  ) {
    return {
      success: false,
      applied: false,
      message: "Source line changed after proposal; no edit made"
    };
  }

  // Backup must succeed before writing.

  const backupPath = createBackup(filePath);

  if (!backupPath) {
    return {
      success: false,
      applied: false,
      message: "Backup failed; no edit made"
    };
  }

  lines[index] = after;

  const updatedContent = lines.join(newline);

  try {
    fs.writeFileSync(filePath, updatedContent, "utf8");

    // Verify the exact replacement.

    const verifyContent = fs.readFileSync(filePath, "utf8");
    const verifyLines = verifyContent.split(/\r\n|\n/);

    if (
      verifyLines[index] !== after ||
      lineMatchesIssue(verifyLines[index], issue)
    ) {
      // Restore original file if verification fails.

      fs.copyFileSync(backupPath, filePath);

      logFix("verification_failed_restored", {
        file: patch.displayFile,
        line,
        issue,
        backup: path.relative(REPO_ROOT, backupPath)
      });

      return {
        success: false,
        applied: false,
        message: "Post-write verification failed; original restored"
      };
    }

    return {
      success: true,
      applied: true,
      backupPath,
      message: "Patch applied and verified"
    };

  } catch (error) {

    try {
      fs.copyFileSync(backupPath, filePath);

      return {
        success: false,
        applied: false,
        message: `Write/verification failed; original restored: ${error.message}`
      };

    } catch (restoreError) {

      return {
        success: false,
        applied: false,
        message: `Write failed (${error.message}) and restore failed (${restoreError.message}); backup at ${backupPath}`
      };
    }
  }
}

// ============================================================
// MAIN FIXER FUNCTION
// ============================================================

// Importing this module does not execute the repair workflow.
// Omega can call fixPlan() directly.

export async function fixPlan({
  approvalHandler = requestUserApproval,
  planItems: providedPlanItems,
  findings: providedFindings
} = {}) {
  console.log("\n\nSonarFix Night Crew - Fixer Agent\n");
  console.log("=".repeat(50));

  try {
    ensureRuntimeFiles();

  } catch (error) {
    console.error(`Fixer setup failed: ${error.message}`);

    return {
      success: false,
      error: "setup_failed",
      message: error.message
    };
  }

  // ----------------------------------------------------------
  // LOAD PLAN
  // ----------------------------------------------------------

 let planItems;

try {
  if (providedPlanItems !== undefined) {
    if (!Array.isArray(providedPlanItems)) {
      throw new Error("Provided plan items must be an array");
    }

    planItems = providedPlanItems;

  } else {
    if (!fs.existsSync(PLAN_FILE)) {
      logFix("plan_not_found", {
        path: PLAN_FILE
      });

      return {
        success: false,
        error: "plan_not_found"
      };
    }

    planItems = JSON.parse(
      fs.readFileSync(PLAN_FILE, "utf8")
    );
  }

  if (!Array.isArray(planItems)) {
    throw new Error("plan.json must contain an array");
  }

  console.log(`Loaded ${planItems.length} items from plan.json`);

} catch (error) {
  logFix("plan_parse_error", {
    reason: error.message
  });

  return {
    success: false,
    error: "plan_parse_error",
    message: error.message
  };
}

  // ----------------------------------------------------------
  // LOAD FINDINGS
  // ----------------------------------------------------------

 let findings;

try {
  if (providedFindings !== undefined) {
    if (!Array.isArray(providedFindings)) {
      throw new Error("Provided findings must be an array");
    }

    findings = providedFindings;

  } else {
    if (!fs.existsSync(FINDINGS_FILE)) {
      logFix("findings_not_found", {
        path: FINDINGS_FILE
      });

      return {
        success: false,
        error: "findings_not_found"
      };
    }

    findings = JSON.parse(
      fs.readFileSync(FINDINGS_FILE, "utf8")
    );
  }

  if (!Array.isArray(findings)) {
    throw new Error("findings.json must contain an array");
  }

  console.log(
    `Loaded ${findings.length} findings from demo-project/findings.json`
  );

} catch (error) {
  logFix("findings_parse_error", {
    reason: error.message
  });

  return {
    success: false,
    error: "findings_parse_error",
    message: error.message
  };
}
  // ----------------------------------------------------------
  // RESULTS
  // ----------------------------------------------------------

  const results = {
    total: planItems.length,
    skipped_required: 0,
    processed: 0,
    applied: 0,
    rejected: 0,
    skipped_by_user: 0,
    errors: 0
  };
  // ----------------------------------------------------------
  // PROCESS EACH PLAN ITEM
  // ----------------------------------------------------------

  for (const item of planItems) {

    const {
      file,
      line,
      issue,
      priority,
      action,
      approval
    } = item ?? {};

    // Fail closed: only exact "Not required" is eligible.

    if (!isProcessingItem(item)) {

      results.skipped_required++;

      logFix("skipped_required_or_invalid", {
        file,
        line,
        issue,
        approval
      });

      console.log(
        `SKIPPED (approval/plan validation): ${file ?? "?"}:${line ?? "?"} - ${issue ?? "unknown issue"}`
      );

      continue;
    }

    // Match the original Scout finding.

    const matchingFinding = findFindingByLine(
      findings,
      file,
      line
    );

    if (!matchingFinding) {

      results.errors++;

      logFix("no_matching_finding", {
        file,
        line,
        issue
      });

      console.log(
        `No matching Scout finding for ${file}:${line}; skipping.`
      );

      continue;
    }

    console.log(
      `Matched finding: ${matchingFinding.issue ?? issue} (from Scout)`
    );

    // Security-sensitive findings require manual review.

    if (isManualReviewRequired(item, matchingFinding)) {

      results.skipped_required++;

      logFix("manual_review_required", {
        file,
        line,
        issue
      });

      console.log(
        `MANUAL REVIEW REQUIRED: ${file}:${line} - ${issue}`
      );

      continue;
    }

    // Resolve app.js to demo-project/app.js.

    let targetPath;

    try {
      targetPath = resolveTargetPath(file);

    } catch (error) {

      results.errors++;

      logFix("invalid_target_path", {
        file,
        line,
        issue,
        reason: error.message
      });

      console.log(
        `Invalid target path for ${file}: ${error.message}`
      );

      continue;
    }

    // Verify the original source line.

    const actualLine = locateVerifiedLine(
      targetPath,
      line,
      issue
    );

    if (!actualLine) {

      results.errors++;

      logFix("original_line_verify_failed", {
        file,
        line,
        issue
      });

      console.log(
        `Could not safely verify ${file}:${line} (or its adjacent lines); skipping.`
      );

      continue;
    }

    if (actualLine !== Number(line)) {

      console.log(
        `Scout line ${line} reconciled to actual source line ${actualLine}.`
      );

      logFix("source_line_reconciled", {
        file,
        reported_line: Number(line),
        actual_line: actualLine,
        issue
      });
    }

    // Generate a structured proposal.

    const proposal = generateProposedDiff(
      { ...item, file: targetPath },
      targetPath,
      actualLine
    );

    if (!proposal.patch) {

      results.errors++;

      logFix("diff_generation_failed", {
        file,
        line,
        issue,
        reason: proposal.error
      });

      console.log(
        `Could not generate safe proposal for ${file}:${line}: ${proposal.error}`
      );

      continue;
    }

    // Request explicit human approval.

    let decision;

    try {
      decision = await approvalHandler(proposal.patch);

    } catch (error) {

      results.errors++;

      logFix("approval_prompt_failed", {
        file,
        line,
        issue,
        reason: error.message
      });

      continue;
    }

    results.processed++;

    if (decision === "skip") {

      results.skipped_by_user++;

      logFix("skipped_by_user", {
        file,
        line,
        issue
      });

      continue;
    }

    if (decision === "reject") {

      results.rejected++;

      logFix("rejected", {
        file,
        line,
        issue
      });

      continue;
    }

    if (decision !== "apply") {

      results.skipped_by_user++;

      logFix("invalid_or_missing_approval", {
        file,
        line,
        issue
      });

      continue;
    }

    // Apply only after explicit approval.

    logFix("approved", {
      file,
      line,
      issue
    });

    const applyResult = applyPatch(proposal.patch);

    if (applyResult.applied) {

      results.applied++;

      logFix("applied_and_verified", {
        file,
        line,
        issue,
        backup: path.relative(
          REPO_ROOT,
          applyResult.backupPath
        )
      });

      console.log(
        `Applied and verified: ${file}:${line}`
      );

    } else {

      results.errors++;

      logFix("apply_failed", {
        file,
        line,
        issue,
        message: applyResult.message
      });

      console.log(
        `Could not apply ${file}:${line}: ${applyResult.message}`
      );
    }
  }

  // ----------------------------------------------------------
  // FINAL SUMMARY
  // ----------------------------------------------------------

  console.log("\n" + "=".repeat(50));
  console.log("FIXER SUMMARY");
  console.log("=".repeat(50));

  console.log(`Total items: ${results.total}`);
  console.log(`Skipped (approval/manual review): ${results.skipped_required}`);
  console.log(`Processed proposals: ${results.processed}`);
  console.log(`Applied: ${results.applied}`);
  console.log(`Rejected: ${results.rejected}`);
  console.log(`Skipped by user: ${results.skipped_by_user}`);
  console.log(`Errors: ${results.errors}`);

  console.log(`\nAudit log: ${LOG_FILE}`);
  console.log(`Backups: ${BACKUP_DIR}`);

  console.log("\nFixer finished.");

  logFix("fixer_complete", {
    summary: results,
    plan_items: planItems.length
  });

  return {
    success: results.errors === 0,
    summary: results
  };
}
