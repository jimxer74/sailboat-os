# SailboatOS — One coherent contextual experience (UX-06C)

2026-12-29 · Exploratory research. Builds on [A: knowledge landscape](CONCEPTUAL-KNOWLEDGE-LANDSCAPE.md), [B: intelligence exploration](INTELLIGENCE-EXPLORATION.md), [experience model](EXPERIENCE-MODEL.md) and [design philosophy](DESIGN-PHILOSOPHY.md). Owner agreed to continue before independent peer review. This is a candidate experience and research stimulus, not an accepted UI, architecture, backlog, actual AI demonstration, navigation system or implementation authorization.

[Interactive cruising-cycle reference](reference-designs/cruising-cycle.html) — download the single HTML file and open locally in a browser. Fictional, offline, no vessel/service access. Lab controls deliberately separate from the proposed skipper experience. Earlier references remain complementary; this is not a replacement product.

## 1. Research question

Can the same simple, stable experience serve the skipper throughout changing yacht/crew contexts while providing enough depth, direct control, independent evidence and safety awareness? Can useful assistance emerge without a permanent card per concern, a mandatory wizard or reliance on a chat session? What should be left out? The null alternative is a well-designed conventional navigation/technical interface with direct specialist views and ordinary alerts; context-driven presentation may not improve human outcomes and may hide information or cause automation bias.

A principle to investigate: **a consistent interaction language with contextually variable content, not a different interface for every context**. Stable controls and orientation must not depend on AI. The five existing product pillars cooperate conceptually; no extra pillar or new navigation engine implied. Do not duplicate Navily, bookings, primary charts or independent radar/alarms.

## 2. Four complementary ways to engage

| Interaction | When | What it provides | Boundary |
| --- | --- | --- | --- |
| Glance | Open the app, routine check, cockpit | Current situation, material concerns and next relevant development; selected intent and coverage | No all-clear; preserve direct instrument/independent evidence access |
| Notice | Evidence-backed meaningful change, preparation horizon | Concise timely advisory; optional opportunity is less prominent than material concern | Independent alarms separate; no notification merely because content can be generated |
| Discuss | Crew wants to spar, question or compare possibilities | Natural inquiry, counterarguments, alternate intentions, follow-up, what would change decision | A conversation is not a decision, action or verified feasibility assessment |
| Investigate | Crew chooses to examine details or manually plan | Existing map, weather time/route exploration, instruments, resource and vessel analysis, sources and assumptions | No AI required; retain manual control and return to same decision context |

These are interaction patterns, not four tabs or services. A direct specialist view may be the starting point at any time. Voice is a candidate modality for glance/notice/discuss, especially underway, not a replacement for independent alarms or a new commitment. User can correct, dismiss and revisit optional ideas. Discussion can be initiated from a concern or directly; it must not force repeated data entry or become a gate to analytics. An alert is not resolved by dismissal of an optional idea.

## 3. Stable orientation and progressive disclosure

- Stable context header: actual physical situation (or unknown), relevant place/time, explicitly selected/active intent and visible degraded/simulation status. Strategic cruising goal can be compact and persistent but not dominate immediate threats.
- Main experience: one dominant decision/review if justified; otherwise a concise quiet situation and relevant readings/outlook. Core safety-relevant evidence gaps and independent alarms always remain prominent. Navigation, threat and sailing awareness recurrent underway; no new widgets merely to fill space.
- Level 1: why it matters now, action horizon if supported, decision or question, material unknowns. Level 2: supporting comparisons, reasoning, conditions and alternatives. Level 3: qualified underlying inputs, provenance/time/coverage, models, assumptions and existing specialist views. Evidence accessible even when optional synthesis is unavailable. No critical warning hidden behind disclosure.
- Stable affordances: view evidence, explore/discuss, return, optional dismiss; explicit distinguish draft/compare, confirmed selection, actual operation and completion. No consequential state changes through preview or inferred context. Real instrument and alarm paths stay independent.
- Visual hypothesis: calm typographic hierarchy; compact mobile default, larger displays may pair decision with existing map/detail; no automatic layout jump during interaction; day/night and touch/focus/reduced motion considerations. No obligatory green status, composite confidence score, celebratory action or attention-seeking animation. Real-time hazard detection is not simulated by a pretty screen.

## 4. One fictional cruising journey

The reference follows a composite scenario inspired by, but not a replay of, owner narratives. Unnamed anchorages/destinations; no chart, actual route or weather assessment. Fictional resource fixture: 45 L before departure, 44 L during passage, 43 L approaching and 42 L during/after anchoring, with a 15 L planning reserve throughout. These are authored observations, not a fuel consumption model or evidence of actual endurance; at first anchor water 105 L, reserve 30 L, 30 L/day nominal. Later water quantities deliberately not specified because time/consumption not simulated. Fuel concern remains visible until confirmed refill; no suggestion closes it. A listed fuel service is unconfirmed. Crew's flexible regional aim remains eastbound; proposed destination, selected plan, actual physical context and completion separate. Fictional timings and comparisons are authored, not forecast or routing outputs.

| Snapshot | Minimal experience / dominant question | Optional exploration |
| --- | --- | --- |
| 1. At anchor | Weather outlook, water reserve horizon, fuel planning concern; rest today | Possible eastbound window or no optional idea |
| 2. Considering tomorrow | Compare candidate timing and destination alternatives; no departure committed | Discuss trade-off between rest, fuel stop and progress; direct detailed planning |
| 3. Preparing | Example skipper-selected candidate; still anchored. Forecast overnight increase, review preparation timing | Compare encountered wind and sail preparation assumptions |
| 4. Enjoyable offshore | Underway; glanceable course/intent, AWS/AWA, threat coverage. No new advisory when routine | Inspect forecast and instruments |
| 5. Demanding night | Stronger encountered wind and course adaptation; original fuel-stop option under review, uncertain easing; no safety assurance | Discuss alternatives, actual vessel response and exposure |
| 6. Handover | Threats first, navigation, current sail/weather, reported change and remaining uncertainty | Inspect chronology; human handover remains required |
| 7. Approaching | Alternative destination selected in fixture; daylight/approach/preparation and shelter review | Compare actual arrival options with Navily/chart/local evidence (not provided) |
| 8. Anchoring | Survey and verify actual holding/swinging space; no automatic acceptance | Inspect assumptions and observations, retain uncertainty |
| 9. Settled | Crew reports anchoring complete and passage completed in fixture; rest and future shelter; fuel still unresolved | Revisit replenishment or quiet day |

Fixtures are independent snapshots in an illustrative sequence, not a physical simulator or evidence that these transitions are feasible. In lab, selecting a snapshot represents a reported/confirmed state already supplied in the fixture, not an action. No actual route, equipment operation, anchor alarm, watch transfer, reservation, service, sound or notification simulated as operational. No persistent user data.

## 5. Negative states and meaningful choice

Reference controls support three alternate content policies (quiet, authored insight, authored second perspective) applied to the same evidence. Neither is an actual inference engine or ranking. A useful optional idea may differ or be absent; mandatory facts/concerns/coverage cannot. Dismiss only current optional content; changing lab fixture deliberately resets the illustration, not a proposal for actual persistence semantics. Provide authored discussion probes with conditional alternatives, no fake chat/AI or feasibility claims. Direct evidence is accessible without discussion.

Additional independently selectable lab conditions:
- Forecast unavailable: suppress forecast-dependent claims and options; preserve present readings, resource concern and independent navigation/alarms.
- Synthesizer unavailable: same essential content and evidence, no optional generated insight. Show limitation in plain language.
- Simulated independent alert: prominent above optional content, invariant across policies and disclosures; suppress discretionary idea in this lab fixture. No implication of alarm completeness/clearance. Onboard proper lookout and existing equipment remain necessary.
The controls are separate so multiple failures can coexist. No future app may let an LLM hide independent alarms or equate silence with safety. Current Axiom/Quantum Wi-Fi radar remains independent, AIS coverage partial; no direct radar track claim. A shore activity is not a safe unattended-yacht conclusion. No unverified route, reefing, steering, anchor coordinates, maneuver or sleep advice.

## 6. Competing presentation hypotheses

Compare (P0) familiar specialist-first interface with direct evidence, (P1) stable contextual glance plus direct specialist access, (P2) P1 plus optional proactive insight and on-demand sparring. Hold evidence, critical alarms and analytical tools fixed. Compare proactive vs on-demand separately from content quality and AI vs deterministic generation; do not make a poor specialist comparator. A map-centric, voice-assisted or simple text brief may be more effective in some contexts; no layout chosen as final. C is about human interaction, not proof of B. Avoid novelty bias; a quiet dashboard with no AI may win.

Evaluate ordinary and abnormal scenarios, cross-context continuity (fuel not resolved on arrival), recognition of alarms and limitations without expansion, distinction between idea/selected plan/actual state, ability to access evidence without chat, time/accuracy of understanding and decisions, interruptions, correction/dismissal, false confidence/automation bias, and phone/night usability. Include independent experienced skippers with different boats and crew arrangements after peer review. Counterbalance order and isolate content/presentation; don't ask users merely which UI looks better. Numerical success thresholds and sample design remain to be agreed before validation. Never hide a safety failure inside an average score. Offline authored prototypes are stimuli only, no operational tests authorized.

## 7. Candidate qualitative checks for the reference

- Each of nine snapshots shows physical context, intended/actual distinction, material fuel concern, coverage and context-specific review.
- Missing forecast withdraws future weather claims; current observed example values remain independent.
- Synthesis failure/quiet does not remove essential concern or evidence. Simulated independent alert visible regardless of settings, including when synthesis is unavailable; optional content cannot compete with it.
- Optional dismissal does not remove resource concern or alert. No action to commit or operate vessel; switching fixtures is explicitly an experiment.
- Evidence and discussion reachable via ordinary controls, keyboard focus visible, mobile layout without intentional horizontal overflow; actual browser/assistive technology testing still required.
- Authored scenario alternatives show multiple valid possibilities, not a benchmark proving superiority.

## 8. Research handoff

A, B and C now have a first authored exploratory baseline. Next prepare the frozen research dossier and review protocol: hypotheses, evidence register (owner anecdote vs authored fixture vs literature vs implementation evidence), competing approaches, known gaps, critical questions, same immutable commit for each reviewer, independent reviews before comparison. No scientific validation or peer review conducted; AI reviewers are critical assistants, not substitutes for domain experts or independent human experiments. Owner reviews and authorizes dispatch; no additional governance system. No production changes, feature backlog, architecture, equipment purchase, new service or integration approved by this exercise.

## Reference verification (2026-12-29)
Read back from GitHub; checked JavaScript syntax, unique IDs and absence of network APIs with connect-src none. Executed render logic in a mocked DOM across 9 snapshots × 3 policies × 2 forecast states × 2 synthesis states × 2 simulated alert states = 216 combinations; checked alert, missing outlook, synthesis notice, proposal visibility, fuel continuity, readings and coverage. Tested dismissal, evidence disclosure, authored question and next snapshot. Initial harness did not initialize HTML hidden attributes and produced a false failure; corrected mock and reran successfully. These are logic checks, not actual browser/phone/assistive technology or user tests, no safety or AI capability validation. Prototype remains exploratory.
