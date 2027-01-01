# SailboatOS — Product vision

**Canonical product direction · 17 December 2026 · Owner-approved expansion of scope. 29 December 2026 experience and delivery direction clarified by owner; integration via PR #86 pending.**

SailboatOS is a local-first intelligent operating companion for recreational sailing yachts that learns the individual vessel, anticipates operational needs, coordinates the entire sailing experience and supports the skipper in making better-informed decisions, particularly during short-handed and single-handed sailing.

The goal is not merely better instruments, weather routing or an intelligent autopilot. It is to reduce the operational and cognitive burden of a skipper who must act as navigator, first mate, engineer, watchkeeper, household manager and shore liaison. Automate information gathering, analysis, preparation, planning, documentation and approved communication before considering physical control.

## Product experiences and pillars

| Experience | Intelligence pillar | Core question |
| --- | --- | --- |
| SailboatOS Voyage | Voyage Intelligence | Where and when should we sail, and what alternatives remain? |
| SailboatOS First Mate | Operational Intelligence | What needs attention or preparation next, and what tasks conflict? |
| SailboatOS Watchkeeper | Watchkeeper Intelligence | What developing situations require human review? |
| SailboatOS Engineer | Vessel Intelligence | How is this yacht behaving, and what resources or capabilities remain? |
| SailboatOS Cruising Companion | Cruising & Shore Intelligence | How can we manage life aboard, ownership, arrivals and coordination ashore? |

These are logical intelligence responsibilities, not five required user-facing sections, separate apps or claims of implementation. The shared Yacht Digital Twin, operational state and evidence layer connect all five. Voyage Intelligence is a substantial existing capability; the clean-slate contextual experience and incremental integration are the current evolution direction. ROADMAP alone sets the next selected work.

**Proactive Weather Intelligence and Weather Watchkeeping:** The [proposed design](docs/features/proactive-weather-intelligence.md) makes persistent weather awareness a cross-cutting product capability, not just an input to routing. Based on owner cruising experience, reduce repeated manual weather checks underway, at anchor, in marinas and ashore through meaningful forecast-change detection, thunderstorm/squall awareness, anchorage exposure, standing weather-window discovery and contextual preparation advisories. Support horizons from immediate threats to strategic cruising outlooks, with explicit uncertainty, freshness, coverage and degraded monitoring. The skipper retains decisions, independent weather awareness and proper lookout; no new control authority or implementation claim.

## Context-aware experience and evolution — 29 December 2026

SailboatOS is a complementary intelligent companion, not the sole view of navigation or yacht systems. The skipper continues to use independent charts, radar, wind instruments and specialist tools. Reduce continuous avoidable mental effort by maintaining qualified context, anticipating implications, comparing alternatives and corroborating or challenging the skipper's understanding with evidence. A known relationship may need quantification, not rediscovery. Aim for calibrated confidence, not agreement or increased trust for its own sake.

Build a clean-slate next-version context-aware experience. Preserve v0.1 as a reference concept and reusable codebase, without a requirement to integrate the new UI, simulation, services or state with it. Selectively reuse good code and qualified analytical/data contracts; do not constrain the new experience to the old screens or workflows. The contextual experience is simple by default with direct detailed evidence and specialist access. Physical situation, intentions, predicted conditions, decisions and actual outcomes are distinct. Independent alarms, source limitations, proper lookout and human authority remain essential.

Development is UI-led and concept/specification-supported: select small usable experiences, make them work in the existing application early, evaluate with the owner and refine the corresponding logic and documentation. Begin predominantly deterministically; preserve long-term aspirations for discovery, learning and bounded cognitive autonomy as evidence and foundations mature. Real-world sailing experience informs subsequent design; no extensive further conceptual or bench research programme is a prerequisite to ordinary development. Correctness/failure checks and separately authorized operational trials remain necessary.

**Learning-led development in lockstep — 1 January 2027.** SailboatOS explores a novel product space whose feasibility and practical value cannot be fully specified in advance. Broad theoretical analysis can guide discovery, but sophisticated concepts and analytical models should not advance substantially ahead of their working user experience. Deliver each small concept slice end to end, with real implemented analytical behavior, a usable contextual UI and representative interactive simulation. The owner can then experiment with alternatives, inspect supporting evidence, judge usefulness and cognitive load, and shape the next increment. Accept the slower pace imposed by human feedback as a necessary investment in learning; optimize for demonstrated useful outcomes rather than theoretical feature completeness, agent throughput or token consumption. Expand, revise, simplify or abandon a hypothesis based on evidence. Time-box necessary technical investigations and foundation work; preserve independent safety, correctness and later real-world verification requirements. See [AGENTS.md](AGENTS.md) for the lightweight delivery rule.

See the [integration plan](docs/ux/INTEGRATION-PLAN.md) for the transition proposal, [UX philosophy](docs/ux/DESIGN-PHILOSOPHY.md) for experience principles, and [R1 synthesis and owner responses](docs/ux/peer-review/R1/CRITICAL-SYNTHESIS.md) for research evidence. These research materials do not independently authorize features or supersede SAFETY, current delivery rules or the owner-selected roadmap. Full documentation reconciliation remains a T0 task.

**Passage understanding — 1 January 2027.** Reduce the skipper's need to assemble a mental model across weather, routing and sailing tools. Watch emerging opportunities according to predictability and passage robustness; Compare meaningful alternatives; Simulate the geographical weather context, graphical sail plan, yacht-relative sea/wind conditions and anticipated crew activities. Preserve the skipper's tentative choice and explain consequential forecast changes. Comfort depends on interacting conditions, propulsion and exposure, not a single weather value. See [owner-approved Simulate direction](docs/features/passage-simulate.md).

## Strategic principles

- **Simplicity and relevance — explore broadly, implement selectively.** Filter feature proposals strictly by demonstrated practical need, expected usefulness, cognitive and maintenance cost, and safety obligations. Prefer the smallest effective solution; specifications are hypotheses, not commitments. Use varied, reusable realistic bench simulations (including optionally generated scenarios with qualified reproducible execution) and later onboard trial and error to retain, simplify, combine or defer features based on evidence. See [simulation-led validation](docs/features/simulation-and-validation.md). Never trade away required safety or reliability for simplicity.
- Human attention is a scarce resource. Reduce interpretation and task conflicts instead of multiplying displays and notifications.
- Learn the individual boat: measured performance, systems, normal behaviour, dependencies and service history. Never silently change safety limits.
- Optimize the whole voyage, not just speed or distance: comfort, workload, energy, fuel, water, forecast uncertainty, arrival, contingency and crew preferences.
- Anticipate before reacting: preparation opportunities, decision deadlines, future exposure and predicted resource deficits.
- Support graceful degradation of the yacht itself: distinguish equipment faults from lost evidence and explain remaining verified capabilities.
- Retrofit older yachts using open protocols and existing marine equipment. Preserve independent physical fallbacks.
- Local-first, boat-agnostic, deterministic safety core; optional external data cached with age, provenance and coverage.
- Owner-controlled data, sharing and privacy. No mandatory account, telemetry or cloud reliance for core functions.
- Explanations must expose evidence, assumptions, uncertainty, limitations and alternatives. Missing data is not zero or evidence of safety.

## Safety boundary (unchanged)

**Cross-cutting Risk, Resilience and Emergency Intelligence:** The [proposed RREI design](docs/features/risk-resilience-emergency-intelligence.md) establishes mission-specific risk review, common-mode capability analysis, verified mitigations, dynamic risk accumulation, reviewed emergency procedures, independent offline preparedness and safety learning across all five pillars. It adds no control or safety certification and must never become a critical dependency itself.

Observe and advise only. No vessel command path is authorized. No steering, autopilot engagement, engine, windlass, bilge pump, seacock or lights control. Current navigation equipment remains independent and authoritative; the HR38 Raymarine Quantum Wi-Fi link must not be joined, bridged or intercepted. The EV-200 remains controlled from Axiom. Local deterministic alarms are independent of UI, planning, watchkeeper, AI and internet. The system does not replace a proper lookout, certified equipment, navigation judgment or distress systems. COLREG Rule 5 applies; no recommendation may imply permission to sleep without a proper lookout. Autonomous control research requires a separate explicit owner decision, safety case and review; existing parked items remain parked. No autonomous distress transmission or remote control is authorized. External sharing is opt-in and limited to owner-approved recipients and content.

## Lifecycle and stakeholders

Support seasonal preparation, voyage planning, departure, sailing, arrival, anchoring, living aboard, maintenance, shore coordination and post-voyage learning. Primary users are single-handed skippers and sailing couples; families, inexperienced crew, liveaboards, remote workers, owners, instructors, technicians, marinas, trusted shore contacts and emergency responders are additional perspectives. Insurer, resale and environmental value are hypotheses to validate, not requirements to collect or disclose private data.

## Architecture direction

The [Yacht Digital Twin detailed design](docs/features/yacht-digital-twin-design.md) specifies the shared vessel knowledge, capability graph, evidence, predictive models and scenario isolation that support all five pillars. It is proposed and incremental; Signal K and independent alarms remain unchanged.

```mermaid
flowchart TD
  SK[Signal K and verified adapters] --> DQ[Data quality and provenance]
  SK --> AL[Independent deterministic alarms]
  DQ --> HIST[Recorder and replay]
  DQ --> TWIN[Yacht digital twin and operational state]
  HIST --> TWIN
  TWIN --> V[Voyage Intelligence]
  TWIN --> O[Operational Intelligence]
  TWIN --> W[Watchkeeper Intelligence]
  TWIN --> E[Vessel Intelligence]
  TWIN --> C[Cruising and Shore Intelligence]
  V --> UI[Read-only advisory UI and optional assistant]
  O --> UI
  W --> UI
  E --> UI
  C --> UI
  AL --> UI
```

Arrows describe data flow only. Keep TypeScript/Node and Signal K, Raspberry Pi core, separate recorder and independent alarms. Add optional compute only for measured needs. Do not rewrite functioning modules. Extend the existing boat JSON through versioned additive contracts; separate verified equipment facts, observed state, learned models, crew preferences, private records and assumptions. Use a task/workflow engine, event correlation, resource forecasting, contingency planning and local knowledge retrieval as isolated services or pure modules. AI may explain approved results, never bypass deterministic limits.

## Development governance

[AGENTS.md](AGENTS.md) and [DELIVERY.md](DELIVERY.md) define current lean development: one owner-selected end-to-end task, focused checks and CI, direct delivery to the existing Windows app. [SAFETY.md](SAFETY.md) preserves technical safety, evidence requirements and operational release boundaries. The [historical AI-native SDLC](docs/governance/AI-SDLC.md) is reference evidence, not a routine workflow gate. The human owner retains scope, risk and operational release authority. Implementation is UI-led, concept/specification-supported and guided by practical usefulness, realistic simulation and later real-world learning, not feature count.

## Evidence and success

Distinguish concept, specified, prototype, bench verified, dockside verified and underway validated. Track usefulness, forgotten noncritical preparations, time to retrieve information or reassess a voyage, task conflicts, nuisance advisories, resource forecast errors, offline resilience and independent alarm operation. Establish baselines through simulated replay and later real use. Do not claim safety improvement or market uniqueness without evidence.

## Canonical document hierarchy

1. This file defines the current product vision and enduring safety boundaries.
2. [ROADMAP.md](ROADMAP.md) defines strategic priorities, dependencies and gates.
3. [Development schedule](docs/DEVELOPMENT_PLAN.md) defines calendar/readiness targets and commissioning commitments; ROADMAP is the only current task sequence.
4. [Strategic opportunity analysis](docs/strategic-opportunities.md) records the research hypotheses and feature catalogue.
5. [Architecture](ARCHITECTURE.md) and current feature specifications define technical and behavioral contracts; [UX references](docs/ux/README.md) support selected UI work. Historical or exploratory designs and peer reviews are evidence, not requirements or task authorization.
6. [Original product concept](docs/product-concept.md), [architecture](docs/architecture.md) and existing feature specifications remain technical and historical references; older three-pillar descriptions are superseded by this vision, not by changes to safety or validated technical contracts.
7. [Agent coordination](AGENTS.md) remains authoritative for ownership and safe collaboration. New implementation ownership requires owner assignment.
