# SailboatOS — technical reference links

**Simulation boundary:** [Simulation and validation](docs/features/simulation-and-validation.md) defines reusable scenarios, separate qualification/execution and isolated observations/forecasts. Optional LLM authorship is untrusted declarative input; no direct product or vessel writes. Preserve v0.1 and its fixed regression unchanged; evolve richer simulation only for useful new-version UI-led slices. No legacy simulator hookup; reuse selected code as appropriate. Independent alarms remain independent.

Read only the relevant reference when needed. Existing accepted technical contracts remain; drafts do not authorize development. The 29 Dec clean-slate contextual presentation direction is prepared in PR #86; see [integration plan](docs/ux/INTEGRATION-PLAN.md). Preserve the v0.1 implementation and specialist workflows as-is. Build the next contextual version independently, reusing suitable data/analytical contracts and code below when beneficial. No requirement to share runtime, state or navigation with v0.1, or to migrate legacy records. Maintain a coherent state authority inside the new version, avoid needless reimplementation and isolate simulation from actual vessel data. Physical state and selected/active intention remain distinct. The exact route/component boundaries are implementation choices for the first UI-led slice; shared data or safety changes retain focused review. No change to existing provider/release restrictions.

- [Vision](VISION.md), [roadmap](ROADMAP.md), [development plan](docs/DEVELOPMENT_PLAN.md)
- [Technical architecture](docs/architecture.md)
- [Voyage implementation status](docs/features/voyage-implementation-status.md), [historical planner UI handover](docs/features/voyage-planning-ui-handover.md), [weather sources](docs/weather-data-sources.md)
- [Watchkeeper specification](docs/features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md), [shared timeline and attention policy](docs/features/watchkeeper-human-interface.md), [audio/voice](docs/features/audio-and-voice-assistant.md), [phase 1](docs/features/watchkeeper-phase1.md)
- [Digital Twin](docs/features/yacht-digital-twin-design.md), [motion learning](docs/specs/vessel-motion-learning.md), [First Mate](docs/features/intelligent-first-mate-design.md), [Proactive Weather](docs/features/proactive-weather-intelligence.md), [Risk and Emergency](docs/features/risk-resilience-emergency-intelligence.md)
- [Service](docs/service.md), [release/rollback](docs/release-and-rollback.md), [bench baseline](docs/bench-baseline.md)
- [Agent rules](AGENTS.md), [safety](SAFETY.md)

## Shared intelligence architecture — 22 December 2026

This is the logical responsibility map for incremental development, not a deployed service inventory, mandatory package layout or authorization to implement. Follow the [prioritized engineering backlog](docs/engineering-reconciliation-backlog.md), using the current reconciled priorities rather than older sequence prose. Existing Voyage verification, Watchkeeper corrections and shared decision continuity remain relevant; contextual UI is an incremental second consumer of existing capabilities. Reuse the TypeScript/Signal K foundation and extract common contracts when a useful slice needs them; avoid a platform rewrite, duplicate databases, message brokers and parallel agent streams.

| Concern | Authoritative logical responsibility | Reuse / maturity |
| --- | --- | --- |
| Observations, source identity, freshness and quality | Signal K + shared data-quality rules | Existing foundation; stricter use-case checks may narrow eligibility, never weaken alarm rules |
| Historical observed telemetry | Existing recorder read/export/replay APIs; future bounded high-rate capture and shared session references | Existing low-rate recorder; E10 motion/context capture pending |
| External forecasts and warnings | Shared weather acquisition, qualification, cache and future versioned history; Proactive Weather owns change/exposure monitoring | Reuse existing Voyage weather adapters; E08 history pending; no new provider access |
| Vessel facts, configuration, sail state, model versions and equipment capability | Existing boat config remains authoritative for alarms; incremental Digital Twin overlay and shared performance/sail-state contracts | E09; current invented polar and manual Watchkeeper state are not a measured Twin |
| Passage alternatives, ETA, weather-routing constraints and sensitivity | Voyage Intelligence | Existing MapLibre and engine contracts; no duplicate routing in other pillars |
| Traffic/observed sailing concerns and candidate preventive options | Watchkeeper Intelligence | Existing observer and advisory prototype; E02/E03 correctness first; forecast-driven advice uses shared weather/vessel inputs |
| Maintenance and resource analyses | Vessel/Engineer Intelligence using Twin evidence | Incremental; do not duplicate topology or invent measurements |
| Intent, operational phase, tasks, dependencies, workload and preparation windows | First Mate | Proposed; consumes domain assessments, does not recompute them |
| Mission risks, barriers, residual risk and approved emergency procedures | Risk, Resilience and Emergency Intelligence | Proposed; references Twin capability graph; offline QRH independently accessible |
| Advisory identity/revision, timing, lifecycle, prioritization, deduplication and presentation | Shared decision contract and Attention Management policy, introduced through Watchkeeper timeline (E07) | Domain evaluators own validity and evidence; First Mate owns task lifecycle; one shared notification/decision history policy, not multiple competing managers |
| Audio and conversation | Shared audio delivery and grounded read-only voice interface | Current browser beep is convenience only; E05 independent audio, E07 deterministic speech, E12 full conversation |
| Shore coordination and sharing | Cruising Companion, explicit owner consent and privacy policy | No automatic operational notifications or new access |
| Independent hard-threshold alarms | Existing local alarm engine and independent delivery path | Always separate from all intelligence, Twin, forecasts, attention manager, UI and LLM; dependable audio remains E05 |

### Shared information flow and authority

Qualified observations + forecast evidence + confirmed human intent/state → domain calculations using applicable vessel models → structured evidence-linked assessments/proposals → shared attention policy → timeline, contextual evidence, spoken advisories → human assessment/decision/manual execution → outcome evidence/reassessment. Alarm evaluation and required delivery bypass this advisory chain. The planned QRH must remain accessible even if the chain fails. No execution or vessel-command interface is implied.

Use stable identities, explicit versions and origin (observed/forecast/simulated/replay/hypothetical as applicable), units, timestamps, quality, coverage and evidence references. Proposal issue/review/expiry times are separate from predicted event time. Domain evaluators withdraw invalid proposals; attention management cannot override domain eligibility or suppress independent alarms. Acknowledgement, acceptance, physical action and observed outcome remain distinct. First Mate's tasks retain their own completion semantics, linked to shared decisions; an approved mitigation task cannot certify its risk barrier. LLM summarizes/explains verified records only. Use bounded persistence and retention, explicit clock/replay and additive contracts; preserve historical evidence.

Implement one owner-selected vertical slice at a time under [AGENTS.md](AGENTS.md) and [DELIVERY.md](DELIVERY.md); focused independent review for safety/material shared-contract changes per [SAFETY.md](SAFETY.md). Do not require all future components before a useful fixture-based UI slice. Validate reuse when a second consumer needs the contract. No code change, operational approval or hardware selection follows from this map.

Use the existing local Windows development environment. No separate Preview architecture or packaging prerequisite. Operational yacht installation remains separate.
