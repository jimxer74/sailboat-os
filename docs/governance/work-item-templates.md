> **Historical administrative policy — migration #46 (21 Dec 2026).** Active workflow: [AGENTS.md](../../AGENTS.md), [DELIVERY.md](../../DELIVERY.md), [SAFETY.md](../../SAFETY.md). Existing safety/release requirements, issue-specific restrictions and historical evidence remain; this notice supersedes administrative process only.

# SailboatOS — SDLC work item and evidence templates

Use [AI-SDLC](AI-SDLC.md). Copy the relevant template into a GitHub issue/PR or versioned document; native issue forms can be configured later. Delete irrelevant fields with a reason; do not invent evidence. Example IDs below are illustrative and are not actual issues or completed tests.

## Epic / capability issue

- Outcome and practical sailing problem:
- Vision/roadmap/spec links:
- Scope and exclusions:
- Value hypothesis and baseline workflow:
- Dependencies and risks:
- Target milestone and gate:
- Candidate slices (links, not unapproved implementation):
- Accountable human / lead:
- Evidence needed to accept outcome:
- Status and maturity separately:
- Owner decision / date:

## Feature / experiment issue

Title: [Feature] <small outcome>

- Parent epic:
- Need, evidence and user/context:
- Smallest useful intervention; alternatives including no new feature:
- In scope / explicitly out of scope:
- Acceptance criteria (Given/When/Then, including failure and negative paths):
- Existing code/contracts and affected paths:
- Risk tier, hazard/requirement/ADR links:
- Dependencies, assumptions and unresolved questions:
- Simulation scenario and later physical validation:
- Expected usefulness, comparison baseline, retain/simplify/defer criterion:
- Target milestone/gate, size and confidence:
- Assigned agent/session, reviewer, human owner:
- Base SHA and branch/worktree:
- PR / test evidence / follow-up issues:
- Owner approval and status:

## Technical task / spike / defect

- Parent / affected revision and environment:
- Problem or question; reproducible steps:
- Expected vs actual (mark unknowns):
- Impact and risk tier:
- Allowed scope; exclusions:
- Acceptance criteria or spike timebox and decision:
- Regression scenario:
- Assignee/reviewer, base SHA/branch:
- Evidence, findings, follow-up:

## Feasibility slice / expansion decision (G0/F)

- Capability and hardest feasibility/usefulness uncertainty:
- Smallest end-to-end slice (input -> behavior -> observable output -> verification):
- Reused components, representative fixture/environment and explicit non-goals:
- Technical, integration, failure and usefulness acceptance criteria:
- One primary implementer, independent reviewer, branch/base and risk tier:
- Timebox and token/cost/session or iteration ceiling; stop conditions:
- Actual revision, checks and results; observed token/cost/effort if available:
- What remains unproven (live source, scale, hardware, real-world value):
- Recommendation: proceed with next bounded slice / simplify / targeted follow-up / defer / stop:
- Remaining work estimate, dependencies, proposed budget and owner expansion decision/date:

A complete design is not evidence; an approved feasibility slice is not approval for the full program. Do not inflate a spike into a feature implementation or omit required safety checks.

## Agent dispatch packet

```text
Issue:
Role and agent/session:
Goal and approved scope:
Do not change:
Read first (vision, AGENTS, feature spec, contracts/ADRs):
Base revision:
Branch / separate worktree:
Permitted paths and shared-interface claims:
Dependencies and related active issues:
Acceptance criteria:
Risk tier / hazards / safety constraints:
Required checks and scenario evidence:
Reviewer and integration route:
Stop/escalate conditions:
Deliverable: PR + handoff; no independent merge/deployment.
```

Agent checks scope and baseline before editing. Unavailable environment/permissions are blockers, not permission to guess. For read-only roles specify no writes. For test execution do not claim results unless actually run.

## Agent handoff / PR body

- Closes or relates to issue (only close if defined gate is met):
- Summary and rationale:
- Changes / excluded items / baseline and resulting SHA:
- Architecture and compatibility impact; ADR link or not applicable:
- Risk tier, hazards/controls and safety boundary check:
- Tests: command, environment, revision, pass/fail/skipped/not run, link:
- Scenario results and usefulness notes:
- Data quality, offline, isolation, security/privacy impact:
- Migration/rollback / limitations:
- Independent review requested:
- Remaining work, blockers, next decision:
- Agent tool/model if known (no private reasoning or secrets):

## Review record

Issue/PR/revision; reviewer and independence; review scope; findings with file/line or evidence, severity, rationale and recommended resolution; tests inspected/run (distinct); architecture/safety requirements checked; open uncertainties; disposition approve/request changes/block; owner decision if required. A review of code is not an operational trial.

## ADR

Title: ADR-<next available ID> — <decision>
Status: proposed / accepted / superseded / rejected
Date, owner, related issue and architecture baseline
Context and quality attributes; alternatives (including simplest/no change); decision and rationale; consequences/tradeoffs; safety/security/data/compatibility implications; verification and rollback; approver/date; revisit/supersession condition.

## Hazard / risk / dependency / decision issue

- ID and kind: HAZ / program risk / assumption / issue / dependency / decision
- Scenario or statement, evidence and date:
- Consequence, severity/likelihood or uncertainty (do not fabricate precision):
- Existing barrier and evidence; required control/requirement:
- Action, accountable owner, due gate, dependency:
- Verification evidence and residual risk:
- Status, escalation and owner acceptance:
- Review trigger / related issues:

For safety hazards record initiating events, foreseeable misuse, common-cause failures, and explicit coverage limitations where relevant. Residual risk acceptance is a human decision; no generic AI waiver.

## Requirement and verification trace

| Requirement ID | Source / measurable requirement | Hazard / feature issue | Implementation PR / revision | Test or scenario | Result / evidence | Environment and maturity |
| --- | --- | --- | --- | --- | --- | --- |
| REQ-EXAMPLE | Local alarm remains independent of weather service | HAZ-EXAMPLE / feature link | Pending | Simulated service outage | Not run | Planned |

Use stable IDs for enduring constraints and consequential acceptance criteria. Small ordinary issue criteria can use AC-1, AC-2 local to the issue. Trace only meaningful requirements rather than every UI detail. Link to evidence, do not copy huge logs or private data into Git.

## Scenario and usefulness trial

- Scenario ID, purpose, fixture version, seed/clock:
- Revision, environment, config and data provenance:
- Preconditions, event timeline, normal/fault/ambiguous states:
- Expected safety invariants and test assertions:
- Baseline human workflow:
- Observed behavior (distinguish observed from expected):
- Workload: interactions, time to recognize change, nuisance/missed notices, feedback:
- Result by assertion; unexpected behavior and limitations:
- Decision keep/simplify/combine/revise/defer; human reviewer:
- Next gate or actual yacht test required:

## Release readiness record

Version/tag/SHA, supported scope, artifact/config/schema/lockfile, environment, verification links, open defects/hazards and residual uncertainty, known limitations, installation and rollback procedure, backup/restore rehearsal, independent equipment and lookout, owner approval and date. Operational release requires separate human authorization; no CI-only clearance.

## Weekly program brief

Period, baseline and accessible sources; overall status and rationale; planned versus completed accepted outcomes; feature workflow/maturity; merged/open PRs and CI; dependencies and blocked work; hazards, architecture decisions and debt; test and usefulness evidence; capacity, cost/effort and confidence where observed; top owner decisions; next ranked priorities with acceptance criteria; missing evidence and limitations. Read-only unless explicitly authorized.

## Example: first weather change slice (illustrative, not approved)

Need: skipper repeatedly checks forecasts at anchor and may miss changes. Smallest intervention: persist two comparable fixture forecast runs and show one material change with provenance; no thunderstorm prediction or new remote service. Criteria: given same location and valid time, a fixture gust revision beyond a reviewed threshold produces one evidence-linked advisory; duplicate/restart does not repeat it; stale or mismatched coverage is explicit; independent alarms unchanged. Scenario: calm baseline, worsening revision, duplicate, offline expiry. Evaluate manual checks and notice relevance with owner. Actual forecast sources, threshold and architecture must be agreed before live use. Result: not run, not implemented by this example.
