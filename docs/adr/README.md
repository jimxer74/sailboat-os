# Architecture decision records

**Status:** All 15 decisions owner-approved on 19 December 2026; formal lifecycle acceptance pending independent review and integration.  
**Authority:** [AI-SDLC](../governance/AI-SDLC.md), [Agent instructions](../../AGENTS.md), [Target runtime architecture](../runtime-platform-architecture.md).

IDs are stable; status values proposed, accepted, superseded or rejected. All records below are **Proposed (owner approved)**, not implementation or operational release authorization. The owner decision below applies to each linked ADR and supersedes its earlier pending-owner statements; the original decision text is preserved. Human product owner Jani is decision approver; independent architect and safety/security reviewers as applicable remain to be assigned. Existing constraints and decisions stay in force. Record decision date, reviewer evidence and owner acceptance before changing status; retain rejected/superseded history and link successor records. No routine exception to prohibited vessel command or safety independence boundaries.

| ID | Decision | Status |
| --- | --- | --- |
| ADR-001 | [Controlled Linux base platform](001-controlled-linux-base.md) | Proposed — owner approved |
| ADR-002 | [Retain Node.js and TypeScript](002-node-typescript-runtime.md) | Proposed — owner approved |
| ADR-003 | [Signal K marine observation boundary](003-signalk-marine-observations.md) | Proposed — owner approved |
| ADR-004 | [Modular monolith with selective isolation](004-modular-monolith-isolation.md) | Proposed — owner approved |
| ADR-005 | [Independent deterministic alarm execution](005-independent-deterministic-alarms.md) | Proposed — owner approved |
| ADR-006 | [SQLite and managed local files](006-local-persistence.md) | Proposed — owner approved |
| ADR-007 | [Shared operational state and domain contracts](007-shared-state-domain-contracts.md) | Proposed — owner approved |
| ADR-008 | [Bounded scheduling and calculation workers](008-bounded-computation-workers.md) | Proposed — owner approved |
| ADR-009 | [PWA primary user interface](009-pwa-primary-client.md) | Proposed — owner approved |
| ADR-010 | [Optional AI node and controlled gateway](010-optional-ai-gateway.md) | Proposed — owner approved |
| ADR-011 | [No mandatory cloud runtime dependency](011-offline-first.md) | Proposed — owner approved |
| ADR-012 | [Versioned releases and controlled rollback](012-versioned-release-rollback.md) | Proposed — owner approved |
| ADR-013 | [Resource-aware workload prioritization](013-energy-aware-workload-priority.md) | Proposed — owner approved |
| ADR-014 | [Simulation-first validation and live separation](014-simulation-isolation.md) | Proposed — owner approved |
| ADR-015 | [Opportunistic cloud computing and hybrid intelligence](015-opportunistic-cloud-intelligence.md) | Proposed — owner approved |

## Owner approval

**Owner decision (19 December 2026):** Jani approved the target runtime/platform architecture, hybrid cloud extension and all ADRs 001–015 in the SailboatOS project conversation: “Architecture is approved with all adrs”. Approved design revision: `0710ee7017010818b9cc53de2d62c4b6b0940e78` ([PR #7](https://github.com/jimxer74/sailboat-os/pull/7)). The approval covers the architectural direction and decisions as written, including their conditions and limitations. Independent review, applicable technical verification and authorized integration remain separate gates. No implementation, procurement, cloud spend, operational risk acceptance, deployment or merge authority is inferred. Formal ADR lifecycle status remains Proposed until the review gate is met.

## Architecture, experiment and capability gates

These gates are distinct; architecture acceptance does not require a completed implementation. They refine, rather than replace, the [AI-SDLC](../governance/AI-SDLC.md) G0/F, G1–G3 and operational release gates.

| Gate | Required evidence | Decision and authority |
| --- | --- | --- |
| A — Architecture direction / ADR acceptance | Owner decision on the reviewed design revision; independent architecture review, applicable safety/security/privacy design review, consistency with existing constraints, alternatives, documented assumptions, conditional decisions, verification plan and unresolved implementation evidence; documentation/links and applicable CI verified; blocking design findings resolved | Owner-approved direction can be formally Accepted after independent review and authorized documentation integration. Acceptance is not implementation or operational approval. No future worker, migration, hardware or provider test is required merely to accept its proposed architecture. |
| F — Bounded feasibility authorization (G0/F and G1) | Specific issue, hypothesis, exact baseline, permitted paths, risk and affected contracts, fixture/bench plan, measurable acceptance and stop thresholds, safe isolation/rollback, time/cost ceiling, implementer and independent reviewer; prerequisite evidence needed for safe execution | Owner authorizes only the defined experiment; applicable architecture/safety review before execution. Unknown implementation outcomes are the purpose of the experiment, not a circular prerequisite. No production enablement, uncontrolled network use or scope expansion. |
| C — Implemented capability acceptance (G2/G3 and separate operational release) | Actual evidence at exact implementation revision: required regression, contract, failure, resource/containment, hardware/provider, recovery and usefulness checks applicable to the intended environment; independent verification, resolved blockers, limitations and rollback; explicit owner decision on further investment and residual risk | Authorized integration and bench acceptance follow applicable G2/G3. Production/onboard enablement and operational release remain separately authorized with required environment-specific evidence. A fixture result cannot establish live readiness. |

An accepted conditional ADR remains conditional. For example, Lite OS driver compatibility is verified before committing the actual onboard configuration, and worker containment and rollback are proved before enabling the affected capability, not before accepting the design. Failed experiments return to the owner for simplify/defer/reconsider decisions; no silent waiver. Record which gate is being evaluated, exact revision, evidence, decision owner and outstanding checks. Existing safety constraints remain non-waivable through ordinary ADR acceptance.

First proposed evidence gate: runtime baseline and workload isolation on the Pi bench, as defined in the target design. No new delivery dates, work assignments, code, hardware or merge authority are implied.
