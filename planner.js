import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

const FINDINGS_FILE = path.join(
  process.cwd(),
  "demo-project",
  "findings.json"
);

const apiKey = process.env.NVIDIA_API_KEY;

function safeLog(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return String(text ?? "").replaceAll(String.fromCharCode(13), " ").replaceAll(String.fromCharCode(10), " ").replaceAll(String.fromCharCode(9), " ");
}

async function createPlan() {
  if (!apiKey) {
    console.log("NVIDIA API key not found.");
    return;
  }

  if (!fs.existsSync(FINDINGS_FILE)) {
    console.log("findings.json not found.");
    console.log("Run Scout first: node scout.js demo-project");
    return;
  }

  const findings = JSON.parse(
    fs.readFileSync(FINDINGS_FILE, "utf8")
  );

  if (findings.length === 0) {
    console.log("No findings to prioritise.");
    return;
  }

  console.log("\n🌙 SONARFIX NIGHT CREW");
  console.log("🧠 Planner is reading Scout's findings...");
  console.log(`📋 Received ${findings.length} findings.\n`);

  const response = await fetch(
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

  const data = await response.json();

  if (!response.ok) {
    console.log("NVIDIA API request failed. Details were not printed for security.");
    // Write plan.json with default values
    const defaultPlanItems = findings.map(f => ({
      file: f.file,
      line: f.line,
      issue: f.issue,
      priority: "Medium",
      action: "Review manually",
      approval: "Required"
    }));
    fs.writeFileSync(
      path.join(process.cwd(), "plan.json"),
      JSON.stringify(defaultPlanItems, null, 2)
    );
    return;
  }

  const answer = data.choices?.[0]?.message?.content;

  // --- begin parsing block ---
  // Helper: turn a "│ … │ … │" column into a trimmed string
	function colValue(rowCells, headerIdx) {
	  const cells = rowCells.map(c => c.trim());
	  return headerIdx >= 0 && headerIdx < cells.length ? cells[headerIdx] : null;
	}

  // Helper: normalize plan values (strip Markdown, normalize priority/approval)
	function normalizePlanValue(value, type) {
	  if (value === null || value === undefined) return null;
	  // Strip Markdown formatting (**, backticks, extra whitespace)
	  let normalized = String(value).replace(/\*\*/g, '').replace(/`/g, '').trim();
	  // General whitespace cleanup
	  normalized = normalized.replace(/^\s+|\s+$/g, '');
	  if (type === 'priority') {
	    // Normalize to Lowercase and validate against allowed values
	    normalized = normalized.toLowerCase();
	    if (['critical', 'high', 'medium', 'low'].includes(normalized)) {
	      return normalized.charAt(0).toUpperCase() + normalized.slice(1);
	    }
	    return 'Medium'; // default fallback
	  }
	  if (type === 'approval') {
	    normalized = normalized.toLowerCase();
	    if (normalized === 'required') return 'Required';
	    if (normalized === 'not required') return 'Not required';
	    return 'Required'; // default fallback for security
	  }
	  return normalized;
	}

	// 1️⃣ Locate the Markdown table in the answer text
	const tableMatch = answer.match(/^\|[^\r\n]*\|(?:\r?\n\|[^\r\n]*\|)+/m);
	if (!tableMatch) {
	  const fallbackItems = findings.map(f => ({
	    file: f.file,
	    line: f.line,
	    issue: f.issue,
	    priority: null,
	    action: null,
	    approval: "Required",
	    manualReview: true
	  }));
	  fs.writeFileSync(
	    path.join(process.cwd(), "plan.json"),
	    JSON.stringify(fallbackItems, null, 2)
	  );
	  console.log("⚠️ No Markdown table found in planner answer – all items marked for manual review.");
	} else {
	  const tableLines = tableMatch[0].split('\n');
	  const headerRow = tableLines[0];
	  const headerCells = headerRow.split('|').map(c => c.trim().replace(/^\/$/, ''));
	  const getIdx = name => {
	    const lower = headerCells.map(h => h.toLowerCase()).indexOf(name.toLowerCase());
	    return lower;
	  };
	  const idxFile   = getIdx('File');
	  const idxLine   = getIdx('Line');
	  const idxPriority = getIdx('Priority');
	  const idxAction   = getIdx('Action');
	  const idxApproval = getIdx('Approval');
	  const rowMap = new Map();
	  for (let i = 2; i < tableLines.length; i++) {
	    const line = tableLines[i].trim();
	    if (!line.startsWith('|')) continue;
	    const cells = line.split('|').map(c => c.trim().replace(/^\/$/, ''));
	    const file   = colValue(cells, idxFile);
	    const lineNum = colValue(cells, idxLine);
	    const priority = normalizePlanValue(colValue(cells, idxPriority), 'priority');
	    const action   = normalizePlanValue(colValue(cells, idxAction), 'action');
	    const approval = normalizePlanValue(colValue(cells, idxApproval), 'approval');
	    if (file !== null && lineNum !== null) {
	      const key = `${file.trim()}:${lineNum.trim()}`;
	      rowMap.set(key, { priority, action, approval });
	    }
	  }
	  const planItems = findings.map(f => {
	    const key = `${f.file}:${f.line}`;
	    const tableEntry = rowMap.get(key) || {};
	    let priority = tableEntry.priority ?? null;
	    let action   = tableEntry.action   ?? null;
	    let approval = tableEntry.approval ?? null;
	    // Security rule: force approval to "Required" if finding involves eval
	    const issueLower = (f.issue || '').toLowerCase();
	    const codeUsesEval = (f.code || '').includes('eval(');
	    if (issueLower.includes('eval') || codeUsesEval) {
	      approval = 'Required';
	    }
	    // Ensure no null or empty priority, action or approval
	    if (priority === null || priority === '') priority = 'Medium';
	    if (action === null || action === '') action = 'Review manually';
	    if (approval === null || approval === '') approval = 'Required';
	    return {
	      file: f.file,
	      line: f.line,
	      issue: f.issue,
	      priority,
      action,
      approval
    };
	  });
	  fs.writeFileSync(
	    path.join(process.cwd(), "plan.json"),
	    JSON.stringify(planItems, null, 2)
	  );
	  console.log(`✅ plan.json written with ${planItems.length} items.`);
	}
	
  
  if (!answer) {
    console.log("No final plan received.");
    console.log("The model did not return a complete plan.");
    return;
  }

  console.log("================================");
  console.log("🧠 PLANNER REPAIR PLAN");
  console.log("================================\n");
  console.log("Planner response processed. See plan.json for the generated repair plan.");

  console.log("\nPlanner finished.");
}

createPlan().catch(error => {
  console.error("Planner failed:", error.message);
});
