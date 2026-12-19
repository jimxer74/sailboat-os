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

First proposed evidence gate: runtime baseline and workload isolation on the Pi bench, as defined in the target design. No new delivery dates, work assignments, code, hardware or merge authority are implied.
