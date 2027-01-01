# SailboatOS — Cycle 0 remote baseline

**Snapshot date:** 18 December 2026  
**Scope:** Remote GitHub evidence only; documentation workflow pilot for #2 under mobilization epic #1.  
**Status:** Proposed evidence record; independent review completed for original PR head, findings addressed in this revision; revised-head checks, review of corrections and owner acceptance required before merge.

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

This verifies the recorded remote CI results, not an independent rerun or full production build on Windows/Pi. It is not dockside or underway evidence. The original PR head `5e42423bc58d2f88a45a1f864298f868b4aef94a` also passed [push CI 50296690145](https://github.com/jimxer74/sailboat-os/actions/runs/50296690145) and [PR CI 50296714851](https://github.com/jimxer74/sailboat-os/actions/runs/50296714851). The [independent review](https://github.com/jimxer74/sailboat-os/pull/4#issuecomment-7840879674) inspected successful jobs 155140098599 and 155140178819 and the individual install/test/typecheck/web-build steps. These results apply to the original head, not later revisions. Verify checks on the final head in PR #4 before merge. The separate reviewer used the same GitHub login as the author and therefore recorded a comment rather than a formal approval; the owner retains the manual acceptance decision.

## Capability evidence and limitations

The [README](../../README.md), [bench baseline](../bench-baseline.md) and [development schedule](../DEVELOPMENT_PLAN.md) document existing Signal K playback, local alarms, boat configuration, web app and historical Windows bench checks. The 13 December bench document reports 145 tests, type checking and production build successful at that time, and 14 of 15 configured simulated inputs received. Do not equate this historical report with a fresh run or verified onboard sensors. Current feature-by-feature implementation and test inventory is not complete. First Mate, Digital Twin, Risk/Resilience, Weather and expanded simulation design documents are not implementation evidence.

The [separate read-only cloud inventory](https://github.com/jimxer74/sailboat-os/issues/3#issuecomment-7840880077) reports a clean `work` checkout at `11241bfaf71567fc225b6decfa272a0cb8528b67`, zero commits ahead and 112 behind the baseline main, with retired agent instructions. Node/npm, Docker Compose and replay fixture are available; dependencies and web build output are absent. No local tests, simulations or changes were performed. This is a report from that specific cloud environment, not evidence about the owner's Windows PC or boat.

Unknown: owner-side local branches/unpushed changes, active agent sessions, Windows/Pi/live GPS availability, actual onboard integration, GitHub Projects availability, current full build and integrated offline/recovery evidence. Obtain owner-side read-only inventory and use the exact approved remote revision in a new isolated checkout for future tests. Do not modify the stale checkout or running services merely to reconcile the inventory.

## Interim governance

Use [issue tracking](https://github.com/jimxer74/sailboat-os/issues) and linked short-lived branches/PRs; no new tracking service. Until branch enforcement and review access are confirmed, manually enforce scope, independent review, required CI, owner approval and merge discipline. Do not change visibility or purchase upgrades just to enable controls; evaluate separately if needed. No automatic merging or deployment. Start with one bounded pilot; do not scale agents or feature backlog without the G0/F evidence-based decision.

Mobilization epic #1, baseline pilot #2, and follow-on reconciliation/feasibility discovery #3 are the initial work queue. No permanent tool ownership. The owner retains release and scope decisions. Existing [AI-SDLC](AI-SDLC.md), [templates](work-item-templates.md) and [startup plan](program-startup.md) remain authoritative.

## Documentation rollback

Before merge, leave or close the draft if rejected; main remains unchanged. After merge, if the record is incorrect or must be withdrawn, create a scoped revert PR for the documentation addition (or remove only this file in a corrective PR after inspecting subsequent edits), verify the diff and applicable checks, and obtain owner approval. Do not reset main, revert unrelated work or alter operational software. Record the superseding decision in #2.

**Acceptance pending:** verify revised-head CI and review the corrections, then obtain explicit Jani acceptance and merge authorization in PR #4. The original-head review and CI are complete; no formal GitHub approval was possible with the shared login. Application code and repository settings unchanged.
