# SonarFix Night Crew

### An AI-powered autonomous code quality and repair workflow

SonarFix Night Crew is a multi-agent system designed to identify potential code quality issues, plan fixes, request human approval for proposed repairs, and generate reports.

The project uses AI-powered agents orchestrated through the Omega workflow engine.

## Architecture

The system consists of four agents:

1. **Scout Agent**
   - Scans the target project.
   - Identifies potential code issues.
   - Generates structured findings.

2. **Planner Agent**
   - Analyses findings.
   - Assigns severity and repair recommendations.
   - Identifies issues requiring manual approval.

3. **Fixer Agent**
   - Processes approved repair proposals.
   - Requests explicit human approval before applying changes.
   - Creates backups and verifies applied patches.
   - Skips issues requiring manual review.

4. **Reporter Agent**
   - Summarises findings and repair activity.
   - Generates Markdown and JSON reports.
   - Reports verified repairs and audit-log integrity.

## Orchestration

The Omega workflow coordinates the agents in sequence:

Scout → Planner → Fixer → Reporter

The execution supervisor supports:
- Single-cycle testing.
- Six-hour scheduled execution.
- Execution history and session journaling.
- Detection of interrupted cycles.
- Safe pausing instead of blindly repeating interrupted work.

## Safety Features

- Human approval before applying eligible fixes.
- Manual-review handling for sensitive issues.
- File-path validation.
- Backups before modifications.
- Patch verification.
- Append-only repair audit log.

## Project Structure

```text
SonarFix-Night-Crew/
├── demo-repo/
├── reports/
├── backups/
├── scout.js
├── planner.js
├── fixer.js
├── reporter.js
├── omega_workflow.js
├── supervisor.js
├── plan.json
├── fix-log.jsonl
├── workflow-journal.json
├── supervisor-journal.json
├── package.json
└── .env
```

## Requirements

- Node.js
- npm
- NVIDIA API key for AI-powered analysis and planning

## Installation

Clone the repository and enter its directory:

```bash
git clone YOUR_REPOSITORY_URL
cd SonarFix-Night-Crew
```

Install dependencies:

```bash
npm install
```

Create a `.env` file in the project root:

```env
NVIDIA_API_KEY=your_nvidia_api_key
```

Never commit `.env` or expose your API key.

## Running the Project

Run one test cycle:

```bash
node supervisor.js --once
```

Start the six-hour supervisor session:

```bash
node supervisor.js
```

Resume a paused session:

```bash
node supervisor.js --resume
```

If an interrupted cycle is detected, inspect the workflow journal and repair audit log before running the resume command again.

## Generated Reports

The Reporter Agent generates:

- `reports/morning-report.md`
- `reports/morning-report.json`

These reports summarise findings, severity, approval requirements, and verified repairs.

## Current Limitations

- Interrupted-cycle detection is implemented, but automatic restoration of an interrupted Omega workflow is not claimed.
- Some findings, including potentially dangerous code patterns, require manual review.
- Repair outcomes depend on the planner's recommendations and human approval.

## Project Goal

The goal is to demonstrate how multiple AI agents can collaborate in a controlled software-quality workflow, combining automated analysis with human oversight and auditable repair operations.

---

**Project:** SonarFix Night Crew  
**Category:** Multi-Agent AI / Developer Tools  
**Status:** MVP – Integration and validation