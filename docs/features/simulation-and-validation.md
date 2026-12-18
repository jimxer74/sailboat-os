# SailboatOS — Simplicity, relevance and simulation-led validation

**Date:** 18 December 2026  
**Status:** Product principle and proposed engineering approach; not a claim that the expanded simulator exists.  
**Authority:** [VISION.md](../../VISION.md), [ROADMAP.md](../../ROADMAP.md), [AGENTS.md](../../AGENTS.md).

## 1. Explore broadly; implement selectively

Deep analysis and ambitious design are valuable for understanding the operating environment, discovering opportunities, identifying dependencies and anticipating safety issues. They do not automatically justify new product features. A specification is a hypothesis about usefulness, not a commitment to implement every idea.

SailboatOS should remain simple to operate, relevant to the skipper's actual needs, and economical to develop and maintain. Complexity inside the system is justified only when it delivers a meaningful benefit that cannot reasonably be achieved more simply. Prefer reducing cognitive load to adding information, screens, settings, notifications or AI services.

Practical utility often cannot be judged until a feature is tried in a realistic environment. Expect trial and error, including discovery that an apparently promising feature is redundant, distracting, too difficult to use, or less useful than a simpler alternative. Treat simplification, consolidation, deferral and removal of nonessential features as positive product outcomes. Preserve compatibility and review safety dependencies before removing existing behaviour; mandatory safety and reliability requirements are not optional experiments.

## 2. Need and usefulness filter

Before committing implementation effort, document a short feature hypothesis:

- Which real sailing task, decision, difficulty or risk is addressed? Who experiences it and in what conditions?
- What does the skipper currently do, and how frequently or seriously does the problem matter? Is the evidence owner experience, observed behaviour, a safety requirement or merely an assumption?
- What is the smallest useful intervention? Could existing functionality, a simple rule or a better workflow solve it without a new screen, model or service?
- What measurable benefit is expected (time, attention, fewer missed preparations, improved awareness, reliability)? What additional interaction, nuisance alerts, resource use, maintenance or dependencies might it create?
- How can the hypothesis be tested on the bench and subsequently on the yacht? What results would justify keeping, simplifying, deferring or retiring it?

Prioritize credible recurring needs, material decision improvements and safety/reliability obligations over novelty and feature count. Frequency alone must not rule out rare but high-consequence hazards. Avoid arbitrary numerical scoring that conceals uncertain evidence. When value is uncertain, use an inexpensive, reversible prototype or scenario first. Retain the canonical roadmap, safety requirements and owner approval of scope/ownership.

## 3. Simulation as a product discovery environment

The [existing bench baseline](../bench-baseline.md) documents a 160-second anchored-vessel loop in [fake-boat](../../services/fake-boat/src/scenario.ts), with Signal K playback, AIS, battery, bilge and anchor-drag events. Build on that foundation and existing recorder, dropout, Voyage and Watchkeeper replay capabilities. Inventory them before adding anything; do not rewrite working generators or duplicate existing test engines.

A richer simulation environment should let the owner experience the actual product through realistic situations and discover which features help, distract or overlap before the yacht becomes available. It serves both engineering verification (does the system behave as specified?) and product discovery (does that behaviour actually help?). Prefer integrated scenarios running the normal app, Signal K contracts and advisory services rather than a separate mock UI that hides integration issues.

## 4. Proposed bench capabilities

| Capability | Purpose |
| --- | --- |
| Versioned scenario library | Repeatable multi-hour/day/week operational stories with defined initial state, event timeline, assumptions and expected invariant behaviour |
| Controlled simulation clock | Pause, step, accelerate and reset supported evaluators; deterministic seeds and replay; test real-time integration separately where services depend on wall clock |
| Consistent vessel and environment | Position, heading, speed, wind, waves, power, equipment, traffic and confirmed skipper intent vary coherently where model support exists |
| Weather evolution | Replay successive forecast runs, weather observations, warning updates and uncertain storm development; distinguish forecast from simulated truth |
| Fault injection | Sensor dropouts, stale/invalid values, GPS/AIS loss, shared power dependencies, communication interruption, restart and storage pressure |
| Interactive scenario controls | Select scenario and inject bounded events through bench-only interfaces; change intended destination or operational phase manually |
| Ground truth and evidence | Versioned fixture expectations, event journal, advisory timeline, source quality, independent alarm results and owner observations |
| Recorded-data replay | Import sanitized actual yacht recordings later, preserve timestamps, provenance and gaps; compare synthetic assumptions with observed behaviour |

Start with scripted event timelines and reusable fixtures, not a high-fidelity physics engine, 3D world or comprehensive vessel simulator. Add fidelity only when a specific test or discovery question requires it. Multi-hour/week scenario replay should not force the user to wait in real time; retain separate real-time soak, power and recovery tests.

## 5. Initial scenario candidates

| Scenario | Discovery question |
| --- | --- |
| Quiet days at anchor and routine sailing | Does the system remain calm, useful and understandable without unnecessary interaction? |
| Forecast wind shift, rising swell and a narrowing relocation window | Is the warning early, actionable and less burdensome than manual forecast checking? |
| Thunderstorm develops unexpectedly; weather feeds subsequently fail | Are uncertainty and degraded coverage obvious, and are useful preparations surfaced without false reassurance? |
| Multi-day passage with changing forecasts and departure opportunities | Does continuous reassessment improve decisions compared with repeated manual planning? |
| Shore leave with intermittent yacht connection | Are forecast and vessel-state changes relevant, and is loss of monitoring clear? |
| Passage with traffic, arrival preparations and simultaneous weather advisories | Are the most important items clear without conflicting tasks or alert overload? |
| Energy deficit, equipment degradation and shared power failure | Are actual capability losses and useful mitigation reviews distinguished from raw alarms? |
| Sensor failures, offline period and restart | Are data quality, recovery and independent local alarm behaviour correct? |

Include normal and uneventful periods, near misses, false positives and ambiguous evidence, not just dramatic incidents. Never optimize exclusively for scripted success. Ground-truth events and expected safety invariants belong in test fixtures, not as inputs to the production decision logic.

## 6. Trial-and-error workflow

1. Identify a practical need and document the current workflow/baseline.
2. Select or add a representative scenario; implement only the smallest viable experiment if needed.
3. Run the existing workflow and proposed workflow under the same evidence, including missing data and normal conditions.
4. Let the owner use the actual interface, note what was helpful, confusing, unnecessary or missed; record interactions, time to recognize important changes, nuisance alerts, errors and resource cost where measurable.
5. Review the evidence and decide: keep, simplify, combine, revise, defer or retire. Record the rationale, limitations, and next verification gate.
6. Repeat in representative dockside and supervised underway trials after commissioning; update earlier decisions based on actual use.

Keep verification of algorithm correctness and fault handling separate from usefulness assessment. Passing unit tests or synthetic scenarios cannot establish operational safety or real-world value. Record concept, prototype, bench verified, dockside verified and underway validated separately. A feature can be technically correct and still unnecessary. A rare safety function can remain essential even when it is seldom used.

## 7. Isolation and safety

Simulation is an explicitly selected, isolated bench mode with clear persistent visual and data provenance labels. Never mix simulated targets, forecasts or vessel readings into live mode. Use separate data stores, ports and credentials as appropriate, disable real remote notifications and all external vessel-facing writes in simulation, and use disposable fixtures. Do not feed a simulated alarm to operational distress or notification systems. Test mode transitions, startup and restart for leakage. No simulated scenario authorizes physical commands, reduced lookout or changes to safety limits.

The Raymarine Axiom and Quantum Wi-Fi link remain independent; synthetic radar observations, if ever needed for research, do not imply supported live radar access. Independent deterministic local alarms must not depend on the simulation controller, AI or internet. Simulated faults must never affect real equipment. Actual hardware, power, RF, weather-source coverage, sensor accuracy, human behaviour and real seamanship require separate validation.

## 8. Incremental roadmap and acceptance

First inventory existing scenario generators, test fixtures, recorder replay and weather cache contracts. Establish a small reusable scenario format and deterministic playback interface only where current facilities are insufficient. Retain the current 160-second baseline as a regression fixture. Next add a calm baseline, evolving anchorage weather scenario and one combined fault scenario; prove repeatability, mode isolation, evidence export and a simple owner review workflow. Expand to longer voyage and cross-domain scenarios only when feature discovery requires them.

Acceptance for the first proposed slice: reproducible initial state and event order; same seeded input/revision yields equivalent deterministic results; visible simulation provenance; no live-mode leakage or external commands; existing alarm and baseline tests preserved; easy reset and review; at least one recorded feature-usefulness experiment with a reasoned keep/change/defer decision.

Protect existing bench stabilization and commissioning dates. This is a proposed enabling capability and product discipline, not a new delivery commitment or an assigned implementation workstream. Agree ownership with the owner and existing agents before changing shared code. No new hardware, LLM or elaborate simulation platform is a prerequisite.
