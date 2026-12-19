# Architecture decision records

**Status:** Proposed runtime/platform ADR set (including hybrid intelligence extension), 19 December 2026.  
**Authority:** [AI-SDLC](../governance/AI-SDLC.md), [Agent instructions](../../AGENTS.md), [Target runtime architecture](../runtime-platform-architecture.md).

IDs are stable; status values proposed, accepted, superseded or rejected. All records below are **Proposed**, not implementation or operational release authorization. Human product owner Jani is decision approver; independent architect and safety/security reviewers as applicable remain to be assigned. Existing constraints and decisions stay in force. Record decision date, reviewer evidence and owner acceptance before changing status; retain rejected/superseded history and link successor records. No routine exception to prohibited vessel command or safety independence boundaries.

| ID | Decision | Status |
| --- | --- | --- |
| ADR-001 | [Controlled Linux base platform](001-controlled-linux-base.md) | Proposed |
| ADR-002 | [Retain Node.js and TypeScript](002-node-typescript-runtime.md) | Proposed |
| ADR-003 | [Signal K marine observation boundary](003-signalk-marine-observations.md) | Proposed |
| ADR-004 | [Modular monolith with selective isolation](004-modular-monolith-isolation.md) | Proposed |
| ADR-005 | [Independent deterministic alarm execution](005-independent-deterministic-alarms.md) | Proposed |
| ADR-006 | [SQLite and managed local files](006-local-persistence.md) | Proposed |
| ADR-007 | [Shared operational state and domain contracts](007-shared-state-domain-contracts.md) | Proposed |
| ADR-008 | [Bounded scheduling and calculation workers](008-bounded-computation-workers.md) | Proposed |
| ADR-009 | [PWA primary user interface](009-pwa-primary-client.md) | Proposed |
| ADR-010 | [Optional AI node and controlled gateway](010-optional-ai-gateway.md) | Proposed |
| ADR-011 | [No mandatory cloud runtime dependency](011-offline-first.md) | Proposed |
| ADR-012 | [Versioned releases and controlled rollback](012-versioned-release-rollback.md) | Proposed |
| ADR-013 | [Resource-aware workload prioritization](013-energy-aware-workload-priority.md) | Proposed |
| ADR-014 | [Simulation-first validation and live separation](014-simulation-isolation.md) | Proposed |
| ADR-015 | [Opportunistic cloud computing and hybrid intelligence](015-opportunistic-cloud-intelligence.md) | Proposed |

First proposed evidence gate: runtime baseline and workload isolation on the Pi bench, as defined in the target design. No new delivery dates, work assignments, code, hardware or merge authority are implied.
