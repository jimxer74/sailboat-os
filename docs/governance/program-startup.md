> **Historical administrative policy — migration #46 (21 Dec 2026).** Active workflow: [AGENTS.md](../../AGENTS.md), [DELIVERY.md](../../DELIVERY.md), [SAFETY.md](../../SAFETY.md). Existing safety/release requirements, issue-specific restrictions and historical evidence remain; this notice supersedes administrative process only.

# SailboatOS — Program mobilization and startup

**Status:** Proposed setup checklist and starter backlog; no GitHub settings, issues, assignments or deployments are implied by this file.  
Read [AI-SDLC](AI-SDLC.md), [work item templates](work-item-templates.md), [AGENTS.md](../../AGENTS.md), [roadmap](../../ROADMAP.md) and [development schedule](../DEVELOPMENT_PLAN.md).

## 1. Start small and establish a verified baseline

At the previous repository inspection on 18 Dec 2026 the repository was private, default branch main, and issue/PR searches returned no open results; this is a point-in-time limited search, not proof of no work. Recheck before setup. Existing specifications, commits, local work and CI must not be discarded. The prior fixed tool ownership model is retired; existing work needs explicit transition/assignment, not automatic reassignment.

Mobilization owner decisions: endorse v1 operating model; identify actual available agents/environments and access; decide who is delegated program lead/integrator; approve initial WIP/capacity and first pilot. Retain dated baseline (bench through May 2027, boat access June earliest) until changed by owner.

## 2. Setup checklist (not yet executed)

- [ ] Verify remote main, CI workflows/check names, branch settings, repository permissions and current open issues/PRs; obtain owner/local agent report of unpushed work without modifying it.
- [ ] Record baseline revision, supported environments, current capability evidence and known gaps; distinguish implemented from proposed and test configuration from actual results.
- [ ] Configure one GitHub Project or issue-only equivalent; agree minimal fields, views, priority and risk labels, milestone names and permissions; do not duplicate sources of truth.
- [ ] Configure protected main/PR/required review/checks if supported; otherwise document manual enforcement. Owner approves settings changes and recovery access. Ensure valid review path for single-human team; no fictitious approving accounts or rubber stamps.
- [ ] Decide worktree/branch convention, actual agent access and independent review arrangements; test clean clone, scoped commit and PR workflow using harmless pilot.
- [ ] Establish requirement/hazard/ADR links and architecture baseline; inventory existing design/decision records first.
- [ ] Establish reproducible CI baseline (npm ci, npm run typecheck, npm test, npm run build); record outcomes; don't report passing unless executed/verified.
- [ ] Confirm simulator/replay inventory, isolated bench mode and data provenance, available Pi/GPS and actual physical access. No hardware status assumed.
- [ ] Seed only approved epics and near-term slices after deduplication; assign issue IDs and dependencies.
- [ ] Agree weekly program report and two-week review cadence; update existing scheduled review if explicitly requested, avoid duplicate automation.
- [ ] Demonstrate first complete loop: issue -> assignment -> isolated PR -> review -> CI -> bench acceptance -> owner decision and status.
- [ ] Retrospective after two cycles: keep necessary governance, remove administrative duplication.

## 3. Suggested program epics (seed candidates, not existing issues)

| Candidate | Outcome | Initial dependency / evidence | Initial treatment |
| --- | --- | --- | --- |
| GOV | Repeatable SDLC and integrated oversight | Owner approval, GitHub workflow pilot | First enabling setup |
| CORE | Stable Signal K, recorder, quality, alarms, deployment and recovery | Actual baseline and live/sim separation | Protect existing foundation |
| SIM | Realistic reusable simulation and verification | Existing fake-boat, replay, fixtures and contracts | Early enabling priority |
| VOY | Useful, robust voyage planning | Existing implementation and contract review | Continue approved scope |
| WX | Persistent weather change and window awareness | Forecast provenance, Voyage contracts | Discover/bench slice; advanced nowcast research only |
| OPS | First Mate and operational workflows | Context, simulation, user need | Small experiments after readiness |
| TWIN | Vessel knowledge and dependencies | Boat profile/evidence schema, verified facts | Incremental design and slice |
| RISK | Mission risk, resilience and emergency reference | Twin dependencies, owner-reviewed procedures | Manual risk/mitigation first |
| WATCH | Watchkeeper awareness and independent safety | AIS evidence, radar limitation, replay | Preserve existing constraints |
| UX/SHORE | Unified product experience and shore assistance | Real use evidence, privacy and optional connectivity | Needs-based filtering |
| ASSURE | Integrated quality, architecture, safety and releases | CI, traceability, test/rollback evidence | Continuous cross-cutting lane |

Existing roadmap identifiers (OPS, ARR, TWIN, RES, ALT, HUMAN, ANCH, EMERG, ENG, SHORE) remain valid; map overlaps to a single canonical issue/epic rather than create duplicates. Strategic specs are not an instruction to populate dozens of tickets.

Before opening any major new feature stream, select one bounded end-to-end feasibility slice with a timebox and resource ceiling, one implementer and proportionate independent verification. Require evidence and an explicit owner decision before multiplying agent assignments or token expenditure. Apply the G0/F gate in [AI-SDLC](AI-SDLC.md); do not pre-build a full capability or orchestrator merely to test its feasibility.

## 4. First two-week cycle proposal

One primary delivery objective: establish a trustworthy integration and verification baseline with a working SDLC pilot. One supporting nonconflicting lane may inventory simulation and architecture. No new major product feature required.

| Sequence | Proposed slice | Acceptance evidence |
| --- | --- | --- |
| 1 | Baseline inventory and workstream transition | Current remote SHA, actual local work report, evidence-based feature maturity, owner-confirmed assignments |
| 2 | GitHub tracking and PR workflow pilot | Minimal board/labels or issue filters, one scoped issue/PR, independent review and actual checks, no unrelated edits |
| 3 | Core reliability test review | Existing commands and scenario coverage inventoried, missing evidence tracked, real test result or explicit blocker |
| 4 | Simulation discovery | Inventory existing fake-boat/recording/replay capabilities; choose smallest reusable multi-event fixture; no rewrite |
| 5 | Program checkpoint | Owner reviews evidence, open risks, review capacity and next slice; baseline plan and constraints preserved |

If existing implementation is actively underway, transition it into a tracked issue/branch and review without losing code. Do not freeze useful work solely to create administrative artifacts. If live GPS/Pi is available, prioritize safe bench verification under existing plans; if unavailable use simulated evidence and mark physical gap.

## 5. Suggested initial milestones

Use existing schedule as authoritative until owner changes it. Proposed gates rather than new dates: M0 program baseline and first tracked delivery; M1 stable local data/recorder/alarm and recovery evidence; M2 useful voyage/weather and scenario-based verification; M3 bench release candidate with offline endurance and rollback; M4 dockside survey/commissioning (June 2027 earliest); M5 supervised observation and first authorized onboard release. Each milestone links accepted slices, risks, dependencies, gate evidence and forecast confidence.

## 6. Initial program risks to review

| Risk hypothesis | Mitigation / decision needed |
| --- | --- |
| AI implementation outruns human review | WIP limit, independent review, small PRs, track queue |
| Conflicting agent edits / local work lost | Issue-scoped paths, separate worktrees, serialized shared contracts |
| Detailed designs drive feature bloat | Need filter, baseline comparison, simulation usefulness gates |
| CI evidence confused with sea readiness | Separate maturity, physical gates and owner authority |
| Simulation unrealistic or leaks into live mode | Scenario provenance, isolation/fault tests, later real recordings |
| Hidden external dependencies compromise offline core | Architecture review, stale/missing coverage and offline tests |
| Actual vessel access or hardware delayed | Preserve dated assumptions, reschedule only with owner approval |
| Safety boundary drift or misleading advice | Hazard traceability, independent alarms, explicit stop and review |
| Provider/model access or cost changes | Tool-neutral assignment, portable issue context, measured capacity/cost |

These are initial hypotheses; create and prioritize actual risk issues after owner review, not claim confirmed incidents.

## 7. Initial standing instructions for the team

Use repository AGENTS.md and AI-SDLC as the process context. For each task provide the issue, allowed scope, revision, criteria, evidence and reviewer. Assign roles to available tools as best fits; no permanent Codex/Grok division. Program lead proposes the work queue, human owner approves commitments and operational risk, architects/reviewers protect contracts and safety, integrator controls the merge queue. Agents report actual results with links and escalate blockers.

The program is ready to mobilize when the owner approves the pilot and assignments. Operational readiness is not implied. No repository settings or automated orchestrator are required for the first manual cycle; automate only proven repetitive steps.
