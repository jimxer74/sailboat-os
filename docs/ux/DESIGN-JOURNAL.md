# UX design journal

## 2026-12-28 — Foundation
Owner direction: extremely simple/intuitive default UI; optional in-depth access to underlying weather and analytics; design around actual sailing decisions and current mission. Owner selected context-aware hybrid (option C), extending the discussion from Voyage to yacht/crew operational state. Iteration and revisiting earlier decisions explicitly welcome. Owner approved starting the UX initiative after concern that written requirements often dilute when implemented.

**Direction:** one contextual experience with underlying specialist intelligence, independent physical state and planning intent, attention management, decision-first presentation, progressive disclosure, reference prototypes and lean scenario-based implementation handoffs.
**Exploratory:** exact state vocabulary, adaptive home layout, component language, context precedence, navigation and prototype details. Do not assume approval of each screen. No production implementation approved.

Alternatives considered: destination-first (efficient for known destination but poor continuity), mission-first (good intent capture but can ask redundant questions), context-aware hybrid (selected direction). Feature-centric panels remain useful as expert views but not the primary structure.

## Next experiments
UX-01 contextual home (initial reference); UX-02 life at anchor (normal, opportunity, deterioration, unknown); UX-03 opportunity discovery; UX-04 specific passage; UX-05 committed passage and preparation; UX-06 underway; UX-07 disruptions/replanning; UX-08 arrival; UX-09 moored/maintenance; UX-10 learning. Sequence may change based on findings.

Open questions: when to show normal telemetry; whether to use a timeline vs a concise next event; how to handle crew ashore; how to show monitoring gaps without noise; when to prompt for state confirmation; whether one or several relevant decisions should be visible; actual phone/desktop ergonomics. Next owner review: run initial prototype, compare the three anchored situations and context changes, identify what feels unnecessary or missing.

Status: initial prototype **exploratory**. No acceptance or operational claims.

## 2026-12-29 — UX-02.1 anchor outlook
Owner emphasis: simple visual weather for today/tomorrow/next days, expected duration of anchorage protection, positive direction/time sailing windows, and forward energy balance driven by solar weather and planned consumption. Example: conserve optional induction cooking today when cloudy days follow. Design hypothesis: one connected outlook, conditional exposure and energy forecasts, optional what-if detail. [Scenario and numerical fixture](scenarios/anchor-weather-energy.md) · [interactive reference](reference-designs/anchor-outlook.html). All data fictional, no production implementation approved. Revisit primary density, reserve model and weather detail after owner feedback.

## 2026-12-29 — UX-02.2 cruising intent
Owner example: a flexible summer aim to reach the Ionian from Motril, with no predefined itinerary, choosing legs by weather windows. Add an independent strategic intent above tactical opportunities and individual passages. Timeframe optional/soft by default; rest, waiting, detours and changing intent valid; no goal pressure or invented arrival ETA. [Scenario](scenarios/cruising-intent.md) · [interactive reference](reference-designs/cruising-intent.html). Exploratory; no production implementation approved.

## 2026-12-29 — UX-02.3 freshwater autonomy
Owner context: no watermaker currently; freshwater tank refills depend on marina visits. Forecast usable water at current consumption, identify replenishment options, and combine a suitable weather window, strategic cruising intent and qualified refill stop. Avoid independent competing water/sailing cards or assuming a marina water service is available. [Scenario](scenarios/freshwater-autonomy.md) · [interactive reference](reference-designs/freshwater-opportunities.html). Fictional quantities and candidates; exploratory, no implementation approval.

## 2026-12-29 — UX-02.3 fuel extension
Owner identifies fuel as another top resource, often harder to replenish than water. Weather-led replenishment opportunities should support cruising intent. Fuel inventory and time priority also change passage alternatives: sail-first when fuel is constrained, motoring-assisted when ample fuel and schedule justify it. [Fuel design](scenarios/fuel-autonomy.md). Preserve explicit preferences, reserve and evidence boundaries. Exploratory, no production implementation.

## 2026-12-29 — UX-02.4 crew and shore opportunities
Owner example: dinner in a nearby town while anchored, with adequate current energy but cloudy days ahead; going ashore can be enjoyable and avoid induction use. Correlate crew interests, shore access, weather/shelter and energy autonomy into one optional opportunity. [Scenario](scenarios/crew-shore-opportunities.md). Do not imply safe unattended anchoring or verified restaurant access. Exploratory, no production implementation.

## 2026-12-29 — UX-02.5 consolidation and discovery principle
Owner clarifies anecdotes/use cases are exploratory probes for shared concepts, data and relationships, not automatic features. Avoid premature technical design. Explore AI as a possibly non-deterministic orchestrator of connected concerns, opportunities and intentions, grounded in deterministic evidence/relationships and controlled safety boundaries. Consolidate life at anchor through authored alternative briefings (same facts, different optional proposals or none), with missing/changed evidence variants. [Synthesis](scenarios/anchor-synthesis.md) · [integrated reference](reference-designs/anchor-synthesis.html). No actual AI, architecture decision, feature selection or implementation approval.

## 2026-12-29 — UX-03.1 weather-window awareness
Owner describes the continuous mental process of watching potential passage windows while anchored, often a week ahead for longer passages, then reconsidering as forecasts change, close or favor alternative targets. Desirable experience: gentle waves, beam to broad reach, enough wind for roughly 6–7 kn; motoring is less desirable but sometimes best. Discover candidate windows, forecast evolution, robustness and route-dependent comfort/sailing tradeoffs as shared concepts. [Exploration](scenarios/weather-window-awareness.md). No feature or architecture selection.

## 2026-12-29 — UX-03.2 passage experience and strategic trade-offs
Owner's Palma-to-Sardinia narrative: after about five marina days, persistent moderate headwinds made the next three-day leg unattractive, but potential Sardinia-to-Sicily opportunities and the Ionian aim justified accepting 1–2 unpleasant motoring days before expected beam wind. Owner's contextual wave/period/direction/sailing preferences and difference between crew tolerance and actual yacht safety limits preserved in [exploration](scenarios/passage-experience-and-strategic-tradeoffs.md). Discover downstream opportunity cost, exposure duration, recovery and intent-bound trade-offs; no retrospective safety/optimality claim, technical design or feature approval.

## 2026-12-29 — UX-03.3 collaborative passage exploration and adaptive intent
Owner describes crew sparring to reach shared departure decisions, followed by detailed whole-passage weather analysis, comparing departure hours/days and destinations. Ease of sailing, sustained favorable wind, motoring, maneuvers, relative comfort, elapsed duration and daylight arrival at unfamiliar destinations matter. Sardinia-to-Sicily example: possible NW Sicily rest/fuel stop was not realized; actual wind angle favored continuing to Aeolian Islands. Discover collaborative deliberation, experience trajectories, reversible what-if scenarios, arrival suitability and conditional destination intent. [Exploration](scenarios/collaborative-passage-exploration.md). No technical architecture, verified historic assessment, implementation or feature approval.

## 2026-12-29 — UX-04.1 underway anticipation and option preservation
Owner recounts Sardinia departure in light drifter conditions, anticipated S/SE strengthening overnight, insufficient early southing for NW Sicily, reefed before dark, chose more manageable 50–60° AWA over pushing near 40°, accepted northerly deviation, then reached towards Aeolian Islands as wind eased and shifted south. Reported night rougher than expected. Discover future option reachability, option erosion, preparation timing, observed vs expected experience and deliberate adaptation. [Narrative and conceptual exploration](scenarios/underway-anticipation-and-option-preservation.md). No retrospective verification, operational advice, feature or architecture approval.

## 2026-12-29 — UX-04.2 encountered weather and grounded confidence
Owner describes forecast colors masking tight apparent angles in Sardinia–Sicily; Roscoff–Brest broad-reaching 16–18 kn apparent increasing to about 30 kn apparent after a turn, with reefing easier beforehand in hindsight. Rough-night concerns: worsening/easing and duration, violent motion, breakage, system condition, course-keeping, autopilot, sail balance and weather helm; distinguish felt severity from verified operating evidence. [Exploration](scenarios/underway-conditions-and-confidence.md). No retrospective verification, feature or architecture approval.

## 2026-12-29 — UX-04.3 normal underway and watchkeeping workload
Owner identifies course, external threats and sail suitability as the three main concerns; offshore traffic/wind/course versus coastal navigation and local hazards. Night monitoring competes with crew rest; reducing workload for short-handed sailing is a central value aspiration. [Exploration](scenarios/underway-watch-and-attention.md). Proper human lookout remains required; no unattended or sleep interval assurance, current radar access limitation preserved. No feature or architecture approval.

## 2026-12-29 — UX-04.4 watch continuity and deliberate pacing
Owner describes handover starting with threats (AIS/radar/land), navigation, weather, sail plan, course, overall situation and changes/incidents. Crew relief, limiting conditions and daylight arrival can justify considering deliberate slowing or heaving to rather than maximizing progress. [Exploration](scenarios/watch-handover-and-deliberate-pacing.md). Retain human lookout, qualified feasibility and explicit authority; no feature or architecture approval.

## 2026-12-29 — UX-04.5 consolidation and UX-05.1 opening
Owner agrees to consolidate underway exploration and continue to approach/arrival. [Underway synthesis](scenarios/underway-synthesis.md) connects navigation, external threats and sailing to shared intent, encountered conditions, capability/response, human capacity, place, time, evidence and decision continuity; no new feature backlog or architecture. [Approach/arrival opening](scenarios/approach-and-arrival.md) is an authored discovery probe pending owner narrative. No separate prototype or production changes.

## 2026-12-29 — UX-05.2 arrival suitability and preparation
Owner explicitly rejects duplicating Navily; uses it for research, reports and marina bookings, AIS as partial crowding signal, satellite imagery for shore access. Prefers flat sand, 5–10 m, adequate space and shelter through next day for rest. Reports 50 m chain + 40 m rope rode (interpretation to verify before operational use), anchor securing and windlass/remote checks. Chipiona story illustrates retaining sails in rough following seas until shelter versus lowering earlier for maneuvering room. [Exploration](scenarios/arrival-suitability-and-preparation.md). No provider access, maneuver recommendation, universal scope or implementation approved.

## 2026-12-29 — UX-05.3 anchoring, settlement and changing exposure
Owner describes surveying depth, bottom and neighbors by motor, avoiding seagrass, difficulty predicting settled position and repeated attempts for holding/room. Kastos narrative: apparently good sandy anchorage, regional thunderstorm possibility seen as mainly mainland, reported 40–60 kn gust front while ashore, nearby boats reportedly dragged, own anchor held. Discover intended vs actual spatial arrangement, dynamic exposure, response/return capability and coverage limitations; successful outcome does not prove safety. [Exploration](scenarios/anchoring-settlement-and-convective-risk.md). No retrospective verification, operational advice, feature or architecture approval.

## 2026-12-29 — UX-06A conceptual knowledge consolidation
Owner agrees to continue with the three successive exercises A (knowledge landscape), B (nature of intelligence) and C (coherent UX). [Knowledge landscape](CONCEPTUAL-KNOWLEDGE-LANDSCAPE.md) consolidates the first cruising cycle into world knowledge, situational interpretation and human decisions/experience; aligns with existing Vision/Twin/First Mate/RREI and records reusable relationships, semantic boundaries and gaps. Grouping and names exploratory; no competing architecture, schema, feature backlog, production changes or safety validation. B and C remain separate next experiments.

## 2026-12-29 — UX-06B intelligence exploration and review preparation
Owner agrees to continue after proposing independent Claude/Codex/optional Grok peer review of the completed A–C research baseline. [Intelligence exploration](INTELLIGENCE-EXPLORATION.md) distinguishes reasoning activities, compares strong deterministic and human baselines with on-demand/proactive AI, records preliminary literature pointers, thought experiments, falsification conditions and validation plan. A hybrid remains a hypothesis, not a selected architecture. No experiment or review run, no product changes. Next C: coherent experience; then freeze review material and dispatch independently when authorized.
