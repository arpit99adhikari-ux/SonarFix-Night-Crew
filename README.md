# SonarFix Night Crew

### A human-supervised, multi-agent AI workflow for code quality analysis and repair

SonarFix Night Crew is an experimental developer-tool project that coordinates specialized AI agents to inspect a codebase, reason about findings, prepare repair recommendations, apply only eligible approved changes, and produce an auditable report.

The project is built around a simple principle: **AI can assist with code repair, but potentially risky changes should remain under human control.**

> **Project status:** MVP — integration, testing, and validation in progress.

## What it does

The workflow is designed to:

1. Inspect a target project for potential code-quality issues.
2. Turn findings into structured analysis and repair recommendations.
3. Respect approval and manual-review requirements before changing files.
4. Record the outcome and generate reports.

## Multi-agent architecture

| Agent | Responsibility |
|---|---|
| **Scout** | Scans the target project and identifies potential issues. |
| **Planner** | Analyses findings, assesses severity, and prepares repair recommendations. |
| **Fixer** | Processes eligible repair proposals, respects approval requirements, and verifies applied patches. |
| **Reporter** | Summarises findings and repair activity in Markdown and JSON reports. |
| **Omega / Supervisor** | Orchestrates the workflow and manages repeated execution sessions. |

### Workflow

`Scout → Planner → Fixer → Reporter`

The Supervisor manages execution cycles and maintains a session journal. It supports a single-cycle run, a six-hour session, execution history, interrupted-cycle detection, and safe pausing rather than blindly repeating an interrupted cycle.

## Safety and auditability

- Human approval is required before eligible fixes are applied.
- Findings that need additional judgement are left for manual review.
- File paths are validated before changes.
- Backups are created before modifications.
- Applied patches are verified.
- Repair activity is recorded in an append-only audit log.
- An interrupted cycle is not automatically treated as a successfully restored workflow.

## Technology

- JavaScript / Node.js
- npm
- NVIDIA Nemotron through the NVIDIA API
- Multi-agent orchestration with the project’s Omega workflow and Supervisor

## Getting started

### Requirements

- Node.js 22.18 or newer (required by Omega packages)
- npm
- An NVIDIA API key

### 1. Clone the repository

```bash
git clone https://github.com/arpit99adhikari-ux/SonarFix-Night-Crew.git
cd SonarFix-Night-Crew
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure the environment

Create a local environment file from the example:

**Windows PowerShell**
```powershell
Copy-Item .env.example .env
```

**macOS / Linux**
```bash
cp .env.example .env
```

Add your key to `.env`:

```env
NVIDIA_API_KEY=your_nvidia_api_key_here
```

**Never commit your `.env` file or expose your API key.**

### 4. Run the workflow

Run one execution cycle:

```bash
node supervisor.js --once
```

Start a six-hour supervisor session:

```bash
node supervisor.js
```

Resume a paused session when it is safe to do so:

```bash
node supervisor.js --resume
```

If an interrupted cycle is detected, inspect the workflow journal and repair audit log before attempting to resume.

## Reports and evidence

Project reports and supporting evidence are kept in the [reports directory](reports/).

| Evidence | Description |
|---|---|
| [Six-hour supervisor run](reports/six-hour-supervisor-run.md) | Session journal summary and cycle-by-cycle results. |
| [Tirion tooling evidence](reports/tirion-tooling-evidence.md) | Documents the Tirion CLI development-tooling setup and its reported telemetry state. |
| [Morning report — Markdown](reports/morning-report.md) | Human-readable workflow report. |
| [Morning report — JSON](reports/morning-report.json) | Structured workflow report. |

### Six-hour supervisor session — 23 December 2026

The recorded supervisor journal reports:

- **12 completed cycles**
- **0 failed cycles**
- **0 interrupted cycles**
- **Session window:** 10:14:18–16:14:18 UTC (15:44:18–21:44:18 IST)

This confirms the supervisor's recorded six-hour execution session and cycle statuses. It does **not** mean that twelve code repairs were completed. In the final recorded workflow execution, the Planner did not return a complete plan, the Fixer applied zero repairs, and one item remained for manual review. See the [full run log](reports/six-hour-supervisor-run.md) for the details.

### Screenshots

The following screenshots are stored in the reports folder as supporting project evidence:

- [Screenshot 2026-12-23 152300](reports/Screenshot%202026-12-23%20152300.png)
- [Screenshot 2026-12-23 153515](reports/Screenshot%202026-12-23%20153515.png)
- [Screenshot 2026-12-23 153534](reports/Screenshot%202026-12-23%20153534.png)
- [Screenshot 2026-12-23 153547](reports/Screenshot%202026-12-23%20153547.png)
- [Screenshot 2026-12-23 153659](reports/Screenshot%202026-12-23%20153659.png)
- [Screenshot 2026-12-23 153811](reports/Screenshot%202026-12-23%20153811.png)
- [Screenshot 2026-12-23 154026](reports/Screenshot%202026-12-23%20154026.png)

## Project structure

```text
SonarFix-Night-Crew/
├── demo-project/
│   ├── app.js
│   └── findings.json
├── reports/
│   ├── morning-report.md
│   ├── morning-report.json
│   ├── six-hour-supervisor-run.md
│   ├── tirion-tooling-evidence.md
│   └── supporting screenshots
├── scout.js
├── planner.js
├── fixer.js
├── reporter.js
├── omega_workflow.js
├── supervisor.js
├── tests/
│   ├── scout.test.js
│   ├── planner.test.js
│   ├── fixer.test.js
│   └── reporter.test.js
├── plan.json
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
└── README.md
```

Runtime files such as local backups, audit logs, and execution journals are generated during use and may remain local rather than being committed.

## Current limitations

- The project is an MVP; integration and validation are ongoing.
- Some findings require manual review rather than automatic repair.
- A successful supervisor cycle does not necessarily mean a repair was applied.
- Interrupted-cycle detection is implemented, but automatic restoration of an interrupted Omega workflow is not claimed.
- Tirion telemetry configuration is documented separately; this repository does not claim that telemetry traces were uploaded or independently verified.

## Project goal

SonarFix Night Crew explores how multiple AI agents can collaborate on software quality tasks while keeping humans in control of potentially risky code changes. The aim is to combine automated inspection, structured planning, guarded repair, and transparent reporting in one workflow.

---

**Project:** SonarFix Night Crew  
**Category:** Multi-Agent AI / Developer Tools  
**Status:** MVP — Integration and validation
