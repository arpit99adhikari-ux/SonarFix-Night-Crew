# SonarFix Night Crew

### An AI-powered autonomous code quality and repair workflow

SonarFix Night Crew is a multi-agent AI system designed to identify potential code quality issues, analyse findings, plan repairs, request human approval, and generate detailed reports.

The project uses AI-powered agents orchestrated through the Omega workflow engine.

## Architecture

The system consists of four specialized agents:

### 1. Scout Agent
- Scans the target project.
- Identifies potential code issues.
- Generates structured findings.

### 2. Planner Agent
- Analyses findings.
- Assigns severity and repair recommendations.
- Identifies issues requiring manual approval.

### 3. Fixer Agent
- Processes repair proposals.
- Requests explicit human approval before applying eligible changes.
- Creates backups and verifies applied patches.
- Skips issues requiring manual review.

### 4. Reporter Agent
- Summarises findings and repair activity.
- Generates Markdown and JSON reports.
- Reports verified repairs and audit-log integrity.

## Orchestration

The Omega workflow coordinates the agents in sequence:

**Scout → Planner → Fixer → Reporter**

The execution supervisor supports:
- Single-cycle testing.
- Six-hour execution sessions.
- Execution history and session journaling.
- Detection of interrupted cycles.
- Safe pausing rather than blindly repeating interrupted work.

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
│   ├── app.js
│   └── findings.json
├── reports/
│   ├── morning-report.md
│   └── morning-report.json
├── scout.js
├── planner.js
├── fixer.js
├── reporter.js
├── omega_workflow.js
├── supervisor.js
├── plan.json
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
└── README.md
```

Runtime files such as backups, audit logs, and execution journals are generated locally and are not included in the repository.

## Requirements

- Node.js
- npm
- NVIDIA API key

## Installation

Clone the repository:

```bash
git clone https://github.com/arpit99adhikari-ux/SonarFix-Night-Crew.git
cd SonarFix-Night-Crew
```

Install dependencies:

```bash
npm install
```

Create your local environment file using the provided template:

```bash
cp .env.example .env
```

On Windows PowerShell, use:

```powershell
Copy-Item .env.example .env
```

Add your NVIDIA API key to `.env`:

```env
NVIDIA_API_KEY=your_nvidia_api_key_here
```

**Never commit or share your `.env` file or API key.**

## Running the Project

Run one test cycle:

```bash
node supervisor.js --once
```

Start a six-hour supervisor session:

```bash
node supervisor.js
```

Resume a paused session:

```bash
node supervisor.js --resume
```

If an interrupted cycle is detected, inspect the workflow journal and repair audit log before attempting to resume.

## Generated Reports

The Reporter Agent generates:

- `reports/morning-report.md`
- `reports/morning-report.json`

These reports summarise findings, severity, approval requirements, and verified repairs.

## Current Limitations

- Interrupted-cycle detection is implemented, but automatic restoration of an interrupted Omega workflow is not claimed.
- Some findings, including potentially dangerous code patterns, require manual review.
- Repair outcomes depend on planner recommendations and human approval.

## Project Goal

The goal is to demonstrate how multiple AI agents can collaborate in a controlled software-quality workflow, combining automated analysis, human oversight, and auditable repair operations.

---

**Project:** SonarFix Night Crew  
**Category:** Multi-Agent AI / Developer Tools  
**Status:** MVP – Integration and validation
