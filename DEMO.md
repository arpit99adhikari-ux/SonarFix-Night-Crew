# SonarFix Night Crew – Demo Guide

## Overview

SonarFix Night Crew is an AI-powered multi-agent system that analyzes code quality issues, prepares repair plans, requests human approval, and generates reports.

## Demo Workflow

The system follows four main stages:

1. **Scout Agent**
   - Scans the target project.
   - Identifies potential code quality issues.
   - Generates structured findings.

2. **Planner Agent**
   - Reviews the findings.
   - Creates a structured repair plan.
   - Identifies changes that require manual review.

3. **Fixer Agent**
   - Reviews proposed fixes.
   - Requests human approval before applying changes.
   - Verifies approved repairs.

4. **Reporter Agent**
   - Generates a Markdown report.
   - Generates a JSON report.
   - Summarizes findings, approvals, and verified repairs.

## Running the Demo

Install dependencies:

```bash
npm install
```

Configure your NVIDIA API key in `.env`.

Run one execution cycle:

```bash
node supervisor.js --once
```

## Expected Results

During execution:

- Scout analyzes the demo project.
- Planner prepares a repair plan.
- Fixer requests human decisions.
- Reporter generates the final reports.

Generated reports:

```text
reports/
├── morning-report.md
└── morning-report.json
```

## Human Approval and Safety

The Fixer does not automatically apply every proposed change.

Some findings, including potentially risky or ambiguous changes, are skipped for manual review. Approved changes are backed up and verified.

## Project Goal

The goal is to demonstrate how multiple AI agents can collaborate in an autonomous code-quality workflow while keeping humans in control of potentially risky modifications.

**Project:** SonarFix Night Crew  
**Status:** MVP – Integration and validation
