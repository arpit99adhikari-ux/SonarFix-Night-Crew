
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function safeLog(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return String(text ?? "")
    .replaceAll("\r", " ")
    .replaceAll("\n", " ")
    .replaceAll("\t", " ");
}

function normalizePlanValue(value, type) {
  if (value === null || value === undefined) return null;

  let normalized = String(value)
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .trim();

  if (type === "priority") {
    normalized = normalized.toLowerCase();
    if (["critical", "high", "medium", "low"].includes(normalized)) {
      return normalized.charAt(0).toUpperCase() + normalized.slice(1);
    }
    return "Medium";
  }

  if (type === "approval") {
    normalized = normalized.toLowerCase();
    if (normalized === "required") return "Required";
    if (normalized === "not required") return "Not required";
    return "Required";
  }

  return normalized;
}

function defaultPlan(findings, manualReview = false) {
  return findings.map(f => ({
    file: f.file,
    line: f.line,
    issue: f.issue,
    priority: manualReview ? null : "Medium",
    action: manualReview ? null : "Review manually",
    approval: "Required",
    ...(manualReview ? { manualReview: true } : {})
  }));
}

function parsePlan(answer, findings) {
  const tableMatch = answer.match(/^\|[^\r\n]*\|(?:\r?\n\|[^\r\n]*\|)+/m);

  if (!tableMatch) {
    return defaultPlan(findings, true);
  }

  const tableLines = tableMatch[0].split(/\r?\n/);
  const headers = tableLines[0].split("|").map(c => c.trim());
  const getIndex = name =>
    headers.findIndex(h => h.toLowerCase() === name.toLowerCase());

  const indexes = {
    file: getIndex("File"),
    line: getIndex("Line"),
    priority: getIndex("Priority"),
    action: getIndex("Action"),
    approval: getIndex("Approval")
  };

  const rowMap = new Map();

  for (let i = 2; i < tableLines.length; i++) {
    const cells = tableLines[i].split("|").map(c => c.trim());
    const get = index =>
      index >= 0 && index < cells.length ? cells[index] : null;

    const file = get(indexes.file);
    const line = get(indexes.line);

    if (file === null || line === null || !file || !line) continue;

    rowMap.set(`${file}:${line}`, {
      priority: normalizePlanValue(get(indexes.priority), "priority"),
      action: normalizePlanValue(get(indexes.action), "action"),
      approval: normalizePlanValue(get(indexes.approval), "approval")
    });
  }

  return findings.map(f => {
    const entry = rowMap.get(`${f.file}:${f.line}`);

    // A partial model table must never make an omitted finding look
    // like a reviewed, actionable plan item.
    if (!entry) {
      return {
        file: f.file,
        line: f.line,
        issue: f.issue,
        priority: null,
        action: "Review manually; Planner omitted this finding.",
        approval: "Required",
        manualReview: true
      };
    }

    let priority = entry.priority || "Medium";
    let action = entry.action || "Review manually";
    let approval = entry.approval || "Required";

    const issue = (f.issue || "").toLowerCase();
    const code = f.code || "";

    if (issue.includes("eval") || code.includes("eval(")) {
      approval = "Required";
    }

    return {
      file: f.file,
      line: f.line,
      issue: f.issue,
      priority,
      action,
      approval
    };
  });
}

export async function createPlan({
  workspaceRoot = process.cwd(),
  apiKey = process.env.NVIDIA_API_KEY,
  fetchImpl = fetch,
  logger = console
} = {}) {
  const findingsFile = path.join(
    workspaceRoot,
    "demo-project",
    "findings.json"
  );
  const planFile = path.join(workspaceRoot, "plan.json");

  if (!apiKey) {
    logger.log("NVIDIA API key not found.");
    return null;
  }

  if (!fs.existsSync(findingsFile)) {
    logger.log("findings.json not found.");
    logger.log("Run Scout first: node scout.js demo-project");
    return null;
  }

  let findings;

  try {
    findings = JSON.parse(fs.readFileSync(findingsFile, "utf8"));
  } catch (error) {
    logger.error("Could not read findings:", error.message);
    return null;
  }

  if (!Array.isArray(findings)) {
    logger.error("Findings file must contain an array.");
    return null;
  }

  if (findings.length === 0) {
    logger.log("No findings to prioritise.");
    return [];
  }

  logger.log("\n🌙 SONARFIX NIGHT CREW");
  logger.log("🧠 Planner is reading Scout's findings...");
  logger.log(`📋 Received ${findings.length} findings.\n`);

  let response;

  try {
    response = await fetchImpl(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "nvidia/nemotron-3.5-lightning-30b-a3b",
          messages: [
            {
              role: "system",
              content: `You are Planner in SonarFix Night Crew.

Analyze every supplied code finding.

Return ONLY a Markdown table.

Use these exact column headers:
| File | Line | Priority | Action | Approval |

Rules:
- Include every finding.
- Priority must be Critical, High, Medium, or Low.
- Action must give a recommended next step.
- Approval must be exactly Required or Not required.
- eval with user input must be Critical and Required.
- Never claim fixes have been applied.`
            },
            {
              role: "user",
              content: JSON.stringify(findings, null, 2)
            }
          ],
          max_tokens: 2000
        })
      }
    );
  } catch (error) {
    logger.error("Planner API request failed:", error.message);
    const plan = defaultPlan(findings);
    fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));
    return plan;
  }

  if (!response.ok) {
    logger.log("NVIDIA API request failed. Details were not printed for security.");
    const plan = defaultPlan(findings);
    fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));
    return plan;
  }

  let data;

  try {
    data = await response.json();
  } catch (error) {
    logger.error("Could not read NVIDIA response:", error.message);
    const plan = defaultPlan(findings);
    fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));
    return plan;
  }

  const answer = data.choices?.[0]?.message?.content;

  if (!answer || typeof answer !== "string") {
    logger.log("No final plan received.");
    logger.log("The model did not return a complete plan.");
    const plan = defaultPlan(findings, true);
    fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));
    return plan;
  }

  const plan = parsePlan(answer, findings);

  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));

  if (!answer.match(/^\|[^\r\n]*\|(?:\r?\n\|[^\r\n]*\|)+/m)) {
    logger.log("No Markdown table found. Items marked for manual review.");
  } else {
    logger.log(`✅ plan.json written with ${plan.length} items.`);
  }

  logger.log("\nPlanner finished.");
  return plan;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  createPlan().catch(error => {
    console.error("Planner failed:", error.message);
    process.exitCode = 1;
  });
}
