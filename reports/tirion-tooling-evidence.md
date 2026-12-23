# Tirion Tooling Evidence

**Project:** SonarFix Night Crew  
**Date documented:** 23 December 2026

## Tirion environment

Tirion was part of the development workflow for this project.

| Item | Recorded detail |
|---|---|
| CLI version | Tirion v0.6.0.998 |
| Build model provider | NVIDIA |
| Model configuration | NVIDIA Nemotron through an OpenAI-compatible provider |
| Workspace | `SonarFix-Night-Crew` |
| CLI commands used | `tirion`, `tirion auth login --setup`, `/resume`, `/help`, `/config`, `/import`, `tirion doctor` |

## What this documents

This file records the Tirion CLI and model configuration used while working in the SonarFix Night Crew project workspace. Tirion was used as a development assistant during project work, including Planner-related investigation and assistance.

## Telemetry status

The `tirion doctor` check reported telemetry enabled, with the configured endpoint:

`https://events.sonardata.io/asc`

At the time of that check:
- Trace uploads were enabled.
- No summaries, pending records, delivery records, or queued bytes were reported.
- The CLI reported that nothing had been sent yet.

Therefore, this document does **not** claim that Tirion telemetry traces were generated or uploaded. It also does not claim that the telemetry endpoint independently verified this project's work.

## Related project execution evidence

The six-hour supervisor run is documented separately:

[Six-Hour Supervisor Run Log](./six-hour-supervisor-run.md)

That run log records 12 completed supervisor cycles, with 0 failed and 0 interrupted cycles. It is project execution evidence, not Tirion telemetry evidence.

## Evidence limitations

This is a transparent, repository-maintained record of the Tirion environment and the CLI status observed during development. It is not an exported Tirion trace, a platform-issued verification badge, or an independently signed proof of tool usage.
