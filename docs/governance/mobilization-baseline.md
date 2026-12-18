# SailboatOS — Cycle 0 remote baseline

**Snapshot date:** 18 December 2026  
**Scope:** Remote GitHub evidence only; documentation workflow pilot for #2 under mobilization epic #1.  
**Status:** Proposed evidence record; independent review and owner acceptance pending.

## Verified baseline

| Item | Observed result |
| --- | --- |
| Repository | Private, default branch main; connector reports pull/push/admin permissions |
| Baseline revision | [16e42f95db390c0f2191302e92ebbcc1b2500920](https://github.com/jimxer74/sailboat-os/commit/16e42f95db390c0f2191302e92ebbcc1b2500920) |
| Open issues / PRs before setup | Direct remote lists returned none |
| Published releases | Release list returned none (tags not assessed) |
| Main protection | Branch response reports protected=false; detailed protection endpoint denied integration access |
| Rulesets | API returned 403 with upgrade/public-repository requirement; no ruleset configuration verified |
| Existing labels | accessibility, bug, documentation, duplicate, enhancement, good first issue, help wanted, invalid, question, wontfix |
| Workflow | [CI](../../.github/workflows/ci.yml), push and pull_request, Ubuntu, Node 22, job test |

## CI evidence

[Baseline workflow run 50294953639](https://github.com/jimxer74/sailboat-os/actions/runs/50294953639) completed successfully for the baseline push. The returned job 155134230374 (test) and the following individual steps report success:

- npm ci
- npm test
- npm run typecheck
- npm run build -w @sailboat/web

This verifies the recorded remote CI results, not an independent rerun or full production build on Windows/Pi. It is not dockside or underway evidence. PR-specific checks and independent review for this record are separate and pending.

## Capability evidence and limitations

The [README](../../README.md), [bench baseline](../bench-baseline.md) and [development schedule](../DEVELOPMENT_PLAN.md) document existing Signal K playback, local alarms, boat configuration, web app and historical Windows bench checks. The 13 December bench document reports 145 tests, type checking and production build successful at that time, and 14 of 15 configured simulated inputs received. Do not equate this historical report with a fresh run or verified onboard sensors. Current feature-by-feature implementation and test inventory is not complete. First Mate, Digital Twin, Risk/Resilience, Weather and expanded simulation design documents are not implementation evidence.

Unknown: local branches and unpushed changes; active agent sessions; current hardware availability and configuration; current Windows/Pi/live GPS status; actual onboard integration; GitHub Projects availability; independent reviewer identity and access; current full build and integrated offline/recovery evidence. The owner or authorized local agent must report local state without destructive changes. No runtime, hardware or local state was inspected in this remote-only step.

## Interim governance

Use [issue tracking](https://github.com/jimxer74/sailboat-os/issues) and linked short-lived branches/PRs; no new tracking service. Until branch enforcement and review access are confirmed, manually enforce scope, independent review, required CI, owner approval and merge discipline. Do not change visibility or purchase upgrades just to enable controls; evaluate separately if needed. No automatic merging or deployment. Start with one bounded pilot; do not scale agents or feature backlog without the G0/F evidence-based decision.

Mobilization epic #1, baseline pilot #2, and follow-on reconciliation/feasibility discovery #3 are the initial work queue. No permanent tool ownership. The owner retains release and scope decisions. Existing [AI-SDLC](AI-SDLC.md), [templates](work-item-templates.md) and [startup plan](program-startup.md) remain authoritative.

**Acceptance pending:** independent review of this record and its PR, PR CI verification, and owner decision. Application code and repository settings unchanged.
