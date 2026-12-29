# SailboatOS — Conceptual knowledge landscape (first cruising cycle)

2026-12-29 · UX-06A · Exploratory consolidation. Owner agreed to continue with A: consolidate concepts; B: explore the nature of intelligence; C: revisit the coherent user experience. This is A, with a bridge to B. It is not a data schema, ontology technology selection, software architecture, feature backlog, safety assessment or implementation authorization.

## 1. Purpose and relationship to existing product direction

The first cycle of owner narratives spans life at anchor, strategic cruising, weather-window awareness, passage deliberation, underway adaptation/watchkeeping, approach, anchoring and settling. The aim here is to discover a small shared vocabulary and relationships that explain those situations and support reasoning about novel combinations, without encoding one feature per anecdote.

This complements [VISION](../../VISION.md), [Yacht Digital Twin](../features/yacht-digital-twin-design.md), [Intelligent First Mate](../features/intelligent-first-mate-design.md), [Risk, Resilience and Emergency Intelligence](../features/risk-resilience-emergency-intelligence.md) and [Voyage lifecycle](../features/voyage-lifecycle-management.md). Those existing designs already identify vessel configuration, evidence, models, capabilities/dependencies, intent, tasks, attention, risk and explicit lifecycle decisions. Reuse those meanings; do not create a competing twin, intent store, route library, risk engine or sixth pillar. This document consolidates user-experience discoveries, not changes to existing contracts or approval of a proposed architecture. The original [context model](CONTEXT-MODEL.md) remains the context/attention projection reference. [Design philosophy](DESIGN-PHILOSOPHY.md) governs simplicity, relevance and progressive disclosure.

## 2. Three levels of meaning

1. World knowledge: what exists, its state, relationships, capabilities, limitations and observations. Persistent knowledge (equipment, preferences, place characteristics) differs from dynamic state (wind, position, fuel, crew activity) and the evidence for each.
2. Situational understanding: how those elements interact at a place and time under an intention, what may change, what is uncertain, and what the implications are for this yacht and crew. Expected trajectories, hazards, exposure, concerns, opportunities and available options belong here. These are contextual interpretations rather than permanent properties of raw readings.
3. Human decision and experience: what is worth attention, comparison, preparation or action; what has been decided, actually done and learned. This includes doing nothing, waiting, exploring alternatives and explicitly withdrawing an intention. A concise brief is a projection of this understanding, not the knowledge model itself.

A forecast is evidence about a possible future, not the future itself. A plan describes a desired future, not a forecast or actual state. An opportunity is a possibility, not a decision. A human decision is not evidence that the action occurred. These distinctions must survive every context transition.

## 3. Shared world concepts

The grouping is intentionally provisional. No inference that one family equals a table, service, UI panel or model.

| Concept family | Distinct concepts and example properties | Why it matters |
| --- | --- | --- |
| Actor and role | Person, crew, skipper, watchkeeper, shore contact; relevant capability, consent, responsibility, current activity and availability | Who intends, observes, decides, acts or can respond; no inferred consent/watch transfer |
| Yacht and equipment | Individual vessel, configuration, component, subsystem, dependency, installed/available/unknown status, condition, behavior, verified limits | What the actual yacht can do; shared dependencies and failures matter |
| Capability | Ability to perform an operation in a specified context, prerequisites, limiting conditions, fallback, evidence | Installed autopilot is not verified steering capability; listed service is not accessible replenishment |
| Resource | Usable quantity, capacity, consumption/generation, reserve, source/sink, replenishment, dependencies | Fuel, water, energy, provisions, spare parts and their future availability; distinguish finite physical quantities from reported human capacity |
| Human capacity | Reported fatigue/stress/comfort, experience, workload, rest opportunity, readiness, attention | What crew can sustainably do, not an invented fatigue score or sleep authorization |
| Place and space | Region, route/corridor, site/anchorage/berth, spatial geometry, depth/datum, seabed, exposure, access, environmental constraints, familiarity | Same place can be suitable for one yacht/period and not another |
| External entity | Traffic, other vessels, obstacles, neighboring anchors (when known), services and facilities, external commitments | Other entities have their own motion, status and uncertain observation; AIS is not complete coverage |
| Environment | Wind, wave systems, tide/current, visibility, daylight, precipitation, local phenomena, convective events | Conditions affect resources, motion, access, response and exposure; forecast vs observed distinct |
| Activity and operation | Rest, cook, sail, motor, reef, approach, anchor, go ashore, replenish, repair, inspect | What is happening or could be done; prerequisites, workload and consequences |
| Intention and preference | Strategic aim, tentative tactical objective, confirmed passage, immediate activity, desired arrival/rest; soft preference, explicit constraint and external commitment | Meaning is relative to the crew's purpose; do not infer commitment or change hard limits |

Context is not an eleventh independent domain: it is the time-bounded combination of relevant state, actors, intentions and evidence across these concepts. A yacht may be anchored, preparing a passage and planning a shore activity simultaneously. Offshore/coastal, night/day, sail/motor, watch/off-watch, steady/degraded are separate dimensions. Anchored, moored or underway is physical situation; candidate/selected/active/completed is passage lifecycle. Neither replaces the other.

## 4. Shared interpretation and decision concepts

| Concept | Meaning and essential distinctions |
| --- | --- |
| Observation / report | What a source measured, witnessed or reported, with time, location, units, scope and quality. Reports and measurements are not interchangeable. |
| State | A current or historical characterization supported by evidence; unknown, stale and conflicting are meaningful. A quiet alarm does not establish safety. |
| Event / change | Something occurred or a relevant state changed; distinguish actual event, forecast revision and anticipated event. A forecast change is not a physical event. |
| Expectation / projection | Conditional future state or trajectory from qualified evidence/model and assumptions. Includes alternative scenarios, uncertainty, time horizon and model limitations. |
| Hazard | Source or situation with potential for harm; may exist irrespective of immediate intention. |
| Exposure / vulnerability | How the yacht/crew could encounter or be affected by a hazard; includes duration, spatial relationship and actual capability/dependencies. |
| Risk / resilience | Contextual adverse outcomes, their consequence, likelihood where supportable, uncertainty, barriers and ability to respond/recover. No invented probability or aggregate score hiding material unknowns. |
| Concern | A currently relevant question/adverse implication or significant evidence gap worthy of consideration; not automatically an alarm or verified hazard. |
| Opportunity | A plausible favorable consequence of an action, waiting or changed context relative to one or more intentions. Not inherently assessed or recommended. |
| Alternative / scenario | A candidate course of action or no action under explicit assumptions; possible, assessed, rejected and withdrawn are distinct. Counterfactuals are not observations. |
| Consequence / trade-off | Expected or observed impact on intention, constraints, resources, comfort, workload, exposure, arrival or future options, including indirect effects. |
| Decision | Explicit human choice with reasons and relevant assumptions; not a generated suggestion, acknowledgement or executed action. Preserve earlier decisions rather than rewrite them. |
| Action / task / outcome | Proposed/prepared/confirmed/executed/verified where appropriate; distinguish completion report and evidence. Actual outcome feeds learning. |
| Attention need | Communication relevance and action horizon; not a replacement for independent alarms or a guarantee of complete hazard detection. |

Example: a forecast of an S–SE wind shift is evidence for a projection. With present position, plausible vessel motion and the crew's sailing preferences it may imply declining suitability of a NW Sicily stop. That is a concern; assessing earlier positioning or another destination is an alternative; the skipper decides. The observed later course and destination are outcomes. The narrative cannot establish a validated counterfactual route.

## 5. Relationship vocabulary

Focus on meaningful relationships rather than an exhaustive graph. Distinguish:
- Composition and dependency: yacht contains equipment; capability depends on functioning equipment, power, configuration, crew, environment and evidence. Two devices may share one limiting dependency.
- Spatial/temporal relation: located at, moving towards, exposed to, within a time interval, precedes, overlaps, available until; relative direction is not an absolute bearing. Use appropriate reference frames and datums.
- Physical relationship: motion and wind vectors affect apparent wind; consumption affects remaining resource; geometry limits potential rode reach. Qualified calculations need defined inputs, assumptions and domain limits.
- Conditional prediction: future weather and vessel performance may affect arrival, comfort, workload and resource needs. This is not a guaranteed causal outcome.
- Goal and constraint relation: action supports/conflicts with intention, preference or explicit constraint; feasibility assessed separately from desirability. A preference is not a safety limit.
- Opportunity/dependency relation: destination may enable rest or replenishment if access and services are qualified; an earlier action can preserve later options.
- Evidence relation: observation supports/contradicts/limits claim; model derives projection from inputs; coverage applies to a particular assessment. New evidence may supersede a projection without erasing history.
- Decision relation: concern motivates review; alternative addresses concern/serves goal; human decision selects or rejects; outcome informs learning. Correlation is not automatically causation.

Relationships can be conditional, time-dependent, uncertain or incomplete. Deterministic representation and qualified arithmetic do not make every real-world relationship deterministic or known. Avoid claiming forecast, comfort, holding, equipment health or human behavior can be predicted exactly.

## 6. Reusable reasoning patterns traced to narratives

| Pattern | Example chain | Source |
| --- | --- | --- |
| Anticipate resource balance | Cloud/irradiance + solar capability + expected usage -> possible reserve deficit -> discretionary consumption or replenishment choice | [anchor weather and energy](scenarios/anchor-weather-energy.md) |
| Combine opportunities | Strategic aim + window + candidate route + qualified services + reserves -> explore sailing/replenishment together | [freshwater](scenarios/freshwater-autonomy.md), [fuel](scenarios/fuel-autonomy.md), [cruising intent](scenarios/cruising-intent.md) |
| Look beyond local optimum | Immediate passage discomfort vs potential onward weather window + crew recovery -> strategic trade-off | [Palma narrative](scenarios/passage-experience-and-strategic-tradeoffs.md) |
| Preserve options | Current trajectory + later wind + achievable sailing characteristics -> changing candidate reachability -> review before option erodes | [Sardinia narrative](scenarios/underway-anticipation-and-option-preservation.md) |
| Anticipate transitions | Course change + wind vector + speed + sail state -> changed apparent wind and preparation needs | [Roscoff narrative](scenarios/underway-conditions-and-confidence.md) |
| Evaluate timing of preparation | Current sea/motion and future maneuvering space -> compare where/when a task is manageable | [Chipiona narrative](scenarios/arrival-suitability-and-preparation.md) |
| Protect human capacity | Exposure sequence + workload + reported fatigue + arrival timing -> evaluate pacing, recovery and alternatives | [watch and pacing](scenarios/watch-handover-and-deliberate-pacing.md) |
| Compare expected with actual | Intended anchor position + rode and geometry + observed settled position -> investigate difference and reassess | [anchoring narrative](scenarios/anchoring-settlement-and-convective-risk.md) |
| Understand response capability | Convective uncertainty + anchorage exposure + neighbors + crew ashore + communication/return limits -> review shore intention and readiness | [Kastos narrative](scenarios/anchoring-settlement-and-convective-risk.md) |
| Maintain decision continuity | Current intent + confirmed changes/reasons + unresolved concerns -> shared handover and subsequent reassessment | [watch handover](scenarios/watch-handover-and-deliberate-pacing.md) |
| Understand dependency resilience | Steering capability depends on drive, steering mechanism, electrical supply, control and human fallback -> common-mode failures may invalidate redundancy | [RREI](../features/risk-resilience-emergency-intelligence.md), not a newly explored owner incident |

These are reusable reasoning patterns, not required IF/THEN rules, services or widgets. Each arrow needs a qualified relation; an incomplete chain may only justify an inquiry or abstention. Distinguish an overlooked possibility from verified feasibility.

## 7. Time, space and evidence as cross-cutting dimensions

Time horizons overlap: seconds/minutes (independent alarms, immediate decisions); hours (maneuver/preparation, watch, near-term exposure); days (weather windows, reserves, recovery, stay); weeks/months (strategic cruising, maintenance and mission readiness). A long-term concern may warrant action now if its preparation lead time is long. A near-term forecast is not necessarily more accurate than a longer-range forecast in every situation. Keep observation/issue/retrieval/validity times and source coverage distinct.

Place and motion change consequences: regional weather is not local wind, forecast wind is not encountered wind, vessel position is not anchor position, current neighboring AIS position is not swing clearance, listed berth/fuel availability is not confirmed access. Location, reference frame, resolution and uncertainty are relevant properties, not decorative details.

Evidence categories: measured, manually reported, external listing, confirmed commitment, deterministic derived value, qualified forecast/model estimate, subjective judgment, unassessed hypothesis, unknown/stale/conflicting, simulation. Use appropriate provenance, time, unit/reference frame, scope, assumptions and coverage. Do not mix authored historical recollections with logged facts; do not convert an anecdote into a verified limit. Preserve original prediction/plan to compare with actual outcome. Data that do not exist cannot be acquired simply by asking an AI to reason harder.

## 8. Cross-context continuity test

An unresolved fuel concern can persist while anchored, be a reason to consider a weather window, influence propulsion choice, motivate a conditional stop, survive a change in destination, and remain relevant after anchoring. It ends or changes when actual replenishment/usage, preference or evidence supports that change, not simply because a screen or passage status changed. The same applies to crew recovery, an equipment fault or a booking. Conversely, an option can be explicitly withdrawn without erasing why it mattered.

A new independent hazard or critical alarm remains prominent regardless of context, opportunity or preferred arrival. No synthesis may suppress or delay it. All relevant coverage gaps survive changes in presentation. Proper lookout, independent navigation and human authority remain necessary. No automatic course/sail/engine/windlass actions, no sleep interval or unattended safety promise. Current Wi-Fi Quantum remains independent; AIS-only cannot establish comprehensive target awareness. No duplicate Navily/booking platform; external knowledge may be incorporated only when legitimately available or skipper-provided, with source/freshness and access limits.

## 9. Scope and gaps

The first cycle primarily concerns cruising operation. It is not an exhaustive yacht model. Existing Twin, First Mate and RREI designs extend to maintenance/technical condition, common dependencies, failure/recovery, emergency preparedness, ownership, marina/shore, refit and seasonal commissioning. More owner narratives may be useful for those contexts. Do not create a new domain for each experience if shared concepts suffice; add distinctions only when meaningful. Existing operational and safety contracts remain authoritative. Names and groupings are proposed, not agreed final ontology or architecture. No review of actual runtime data completeness, external API access, legal rules, real vessel limits or model accuracy has been undertaken for this consolidation.

## 10. Bridge to exercise B — explore intelligence

Using this vocabulary, explore how different concerns/opportunities can be recognized, combined, questioned and prioritized. Compare direct deterministic calculation, qualified model estimates, human deliberation, deterministic context selection, and flexible AI-assisted candidate synthesis. Evaluate whether flexible synthesis finds useful new associations while preserving material facts, unknowns, constraints and authority. The model may suggest asking a question or comparing alternatives, not invent feasibility. Essential independent evidence and alarms remain available without AI. An example can be useful without defining a feature. No new orchestrator, rules framework, LLM choice, technical graph or UI design selected. Exercise C will revisit a single coherent contextual experience only after B clarifies these responsibilities. Preserve simplicity and evidence depth; do not show this conceptual model as a skipper dashboard.

## Exercise B continuation
See [nature of the intelligence](INTELLIGENCE-EXPLORATION.md) for competing reasoning approaches, possible intelligence cycle, authored probes, falsifiable hypotheses and later validation. A deterministic contextual system is a substantive comparator; AI must earn incremental value. No architecture decision.
