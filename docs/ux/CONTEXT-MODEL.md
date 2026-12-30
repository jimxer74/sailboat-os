# Context model (exploratory)

The experience is derived from parallel state dimensions, not a single exclusive mode or a menu. Reuse the proposed [Yacht Digital Twin](../features/yacht-digital-twin-design.md), [Voyage lifecycle](../features/voyage-lifecycle-management.md) and [Proactive Weather](../features/proactive-weather-intelligence.md) contracts; this is a logical UX model, not a service/schema mandate.

| Dimension | Examples |
| --- | --- |
| Physical situation | anchored, moored (marina/quay/buoy), underway, ashore/laid up, unknown |
| Operational phase | resting, preparing, departing, passage execution, approaching, arriving, maintenance |
| Mission and intent | none, exploring, planned, selected, active, suspended, completed; multiple future candidates possible |
| Environment | observed wind/sea state, forecast, changes, location/shelter, time/daylight, uncertainty |
| Yacht | configuration, available capabilities, equipment/resource state, dependencies, operating limits |
| Crew | confirmed aboard/ashore, experience, workload, reported fatigue, preferences and watch needs |
| Evidence/time | origin, observation/retrieval/validity times, coverage, trust, simulation, missing/stale/contradictory inputs |

A boat may be anchored while preparing a selected future passage and monitoring another weather window. Do not make those mutually exclusive. Time runs through every dimension.

## Evidence and transitions
Physical inference is separate from explicit skipper intention. Movement/anchor watch/shore power may suggest a state, never prove it alone. A stale/conflicting state is unknown or requires confirmation. GPS movement cannot start a passage; nearing a destination cannot finish it; an advisory acknowledgement is not an action report. Consequential lifecycle changes require the explicit confirmation and validity rules of the existing Voyage contract. Preserve selected/active plans across screen changes. Never erase unresolved concerns due to refresh, missing data or change in view. Keep alarm path independent.

## Relevance and attention
Derive a small view model from context plus candidate events. Each candidate has identity, affected mission/location/capability, source and validity, consequence, time horizon, uncertainty, status, proposed decision and links to evidence. Group related findings by cause and affected decision. Sort by urgency and impact, not pillar of origin; do not imply absence of concerns when evidence is unavailable. De-duplicate, expire or withdraw according to evidence; show stale and unresolved independently. Do not suppress or delay independent alarms. A stable context header and access to specialist views persist.

Priority example (not a numerical risk algorithm):
- Independent alarm: existing alert path, immediate visibility.
- Material decision or evidence gap: prominent, clear deadline if supported.
- Preparation: upcoming timeline, actionable at relevant time.
- Contextual update: concise summary.
- Optional opportunity: unobtrusive and never competes with a hazard.
- Routine telemetry and expert details: on demand.

## Example projections
Anchored + no intent + adequate evidence → quiet briefing, weather outlook, optional opportunity. Anchored + selected future voyage → selected plan, changed forecast, departure preparation. Anchored + potential worsening exposure → review shelter, evidence and alternatives. Underway + active plan → progress, next decision, weather/traffic concerns, deviations. Underway + no confirmed active plan → underway evidence only; offer confirmation/planning without fabricating a passage. Moored + maintenance → readiness, resources, tasks. Uncertain context → clarify without losing known facts.

No automatic weather polling or new provider access is authorized by this design.

## Strategic cruising intent (UX-02.2)
Separate persistent cruising region/objective and optional flexible timeframe from tactical opportunities and the operational passage lifecycle. A boat can have a strategic aim with no next passage committed. Use it to interpret relevance, not to change weather evidence, relax constraints, impose a schedule or automatically select a passage. See [cruising intent and opportunity-driven cruising](scenarios/cruising-intent.md).

## Resource and opportunity correlation (UX-02.3)
Resource autonomy is a forward-looking context dimension, not just a tank reading. Correlate depletion/reserve horizon, replenishment capability, weather/route feasibility, and cruising intent to surface one meaningful decision. Replenishment is an unconfirmed proposal until the actual event is observed or entered; a listed marina service is not confirmed access. See [freshwater autonomy](scenarios/freshwater-autonomy.md).

## Fuel-aware opportunity and passage context
Fuel and freshwater are finite resources that can change the relevance of destinations and opportunities. Propulsion demand is route-dependent; available fuel, engine consumption evidence, reserves, confirmed refuel access and current mission tradeoffs inform routing alternatives without silently changing constraints or preferences. See [fuel autonomy](scenarios/fuel-autonomy.md).

## Crew activity and lifestyle opportunities (UX-02.4)
Tentative crew activities and shore intentions coexist with physical state, cruising intent and passage lifecycle. Correlate weather/shelter, practical shore access, destination knowledge, user preferences and resource impact; do not infer consent or optimize away enjoyment. See [crew intentions and shore opportunities](scenarios/crew-shore-opportunities.md).

## Stay, Plan and Sail — primary viewpoints (owner direction, 30 December 2026)

The next version has only three primary views: **Stay** — moored at anchor, on a mooring ball or in a marina; **Plan** — planning and exploring next passage opportunities; **Sail** — currently in an active passage (including motoring or mixed propulsion). Approach and arrival preparation are subordinate activities within Sail, not separate primary pages. [Plan](../features/passage-planning-next.md) is a workspace for exploring where, when and how to sail, including waiting, before any commitment. It may be used while physically staying at anchor, on a mooring ball or in a marina. Keep the chosen page distinct from reported physical context, strategic goal, tactical intention, tentative candidate, preparation selection, committed passage and actual passage lifecycle. A page change must not change actual yacht state, alarms or warning relevance. Preserve explicit reports and historical choice through forecast revisions. Reuse existing windows, reserve assessment and v0.1 routing tools selectively. The consolidated Stay page is a view of stationary situations, not permission to assume a physical state when unknown. Selecting Sail is not evidence that the yacht is underway or a command to activate a passage; show an appropriate no-active-passage state if needed. These are presentation labels, not a required migration or reduction of physical-context, operational-phase or scenario values. Existing approach and arrival research remains relevant to Sail.

## Shared relationships and flexible synthesis (UX-02.5)
This context model is a conceptual knowledge landscape, not a mandated schema or algorithm. Explore cross-domain dependencies and consequences, and whether AI-assisted synthesis can surface meaningful combinations beyond authored examples. Trustworthy evidence, qualified calculations and constraints remain authoritative; flexible proposal generation cannot invent facts, suppress material concerns or alter confirmed intentions. No technical architecture decision is implied. See [integrated anchor exploration](scenarios/anchor-synthesis.md).

## Continuous tentative passage awareness (UX-03.1)
A tentative passage interest and watched candidate window can persist independently of strategic intent and selected/active plans. Forecast evolution, window timing sensitivity and sailing experience affect relevance; distinguish evidence stability from route robustness and feasibility. See [weather-window awareness](scenarios/weather-window-awareness.md).

## Conditional passage experience and downstream opportunities (UX-03.2)
A tentative leg's value depends on arrival state and possible later windows, not just immediate weather or speed. Comfort depends on relative wind/wave direction, height/period/steepness, propulsion, motion, duration, recovery, crew and mission. Subjective preferences differ from safety/operating limits. See [passage experience](scenarios/passage-experience-and-strategic-tradeoffs.md).

## Collaborative deliberation and adaptive passage intent (UX-03.3)
Tentative scenarios, crew questions and counterproposals, passage-specific preferences, candidate destinations/stopovers and their decision conditions can coexist with confirmed navigation intent. Route/time/propulsion comparisons change predicted experience and arrival/resource outcomes; distinguish altered assumptions from changed evidence. Keep candidate possibilities, verified alternatives and selected plan semantically separate. See [collaborative passage exploration](scenarios/collaborative-passage-exploration.md).

## Underway anticipation and option preservation (UX-04.1)
Present position, course, vessel state and actions change future reachability of tentative destinations under evolving weather, resource and crew constraints. Anticipatory preparation can be relevant before adverse conditions arrive; observed conditions and crew experience may diverge from forecasts. Distinguish deliberate adaptation, preference-based withdrawal, modeled infeasibility and unassessed options from actual navigation hazards. See [underway exploration](scenarios/underway-anticipation-and-option-preservation.md).

## Encountered conditions and grounded confidence (UX-04.2)
Course and velocity alter experienced apparent wind and relative sea state; future maneuvers and weather evolution may change preparation needs. During demanding conditions, correlate observed yacht/crew response, forecast trajectory, remaining exposure, evidence quality and relevant review needs. Distinguish subjective discomfort from verified safety margins and monitored from unmonitored systems. See [experienced conditions and confidence](scenarios/underway-conditions-and-confidence.md).

## Watch, attention and coverage (UX-04.3)
Navigation context, external hazards, sailing balance, crew watch/rest arrangements, visibility and evidence coverage determine underway attention needs. Distinguish immediate independent alarms, time-sensitive advisories and passive evidence. A quiet view or lack of targets does not establish safety or replace human lookout. See [underway watch and attention](scenarios/underway-watch-and-attention.md).

## Watch continuity and intentional pacing (UX-04.4)
Retain current intent, material changes, unresolved threats and reasons across human watch handovers. Desired progress may include deliberate slowing, waiting underway or relief, independently of passage lifecycle; heaving to does not imply stationary, anchored or safe unattended. Pacing changes exposure, arrival suitability and crew endurance. See [watch continuity and deliberate pacing](scenarios/watch-handover-and-deliberate-pacing.md).

## Integrated underway and arrival transition (UX-04.5 / UX-05.1)
See [underway synthesis](scenarios/underway-synthesis.md) for shared conceptual families and reasoning relationships. Approach/arrival changes relevance progressively: destination suitability, preparation, navigation and arrival readiness become prominent; actual physical state and passage completion require separate confirmation. Preserve outstanding resource/crew/technical concerns and strategic intent across the transition. [Initial arrival exploration](scenarios/approach-and-arrival.md) was an initial hypothetical probe; see the subsequent owner narrative below.

## Complementary place knowledge and context-dependent preparation (UX-05.2)
Do not duplicate Navily. Explore relationships between skipper/external place knowledge, intended stay, future weather, vessel-specific equipment, scope/depth/space constraints, partial occupancy evidence and arrival readiness. Preparation timing balances present and future operating conditions; earlier is not universally better. Distinguish external listing, request and confirmed booking/access. See [arrival suitability and preparation](scenarios/arrival-suitability-and-preparation.md).

## Anchoring settlement and exposure (UX-05.3)
Distinguish candidate area, intended drop, actual release/set, settled yacht and possible future swing/veer envelope; neighboring yacht positions do not establish anchor positions or clearance. Local observations, environmental constraints, vessel/rode configuration and changing weather inform assessment. A shore intention changes response capability; consider event uncertainty, return access, communications and coverage without asserting unattended safety. See [anchoring and changing exposure](scenarios/anchoring-settlement-and-convective-risk.md).

## Shared conceptual landscape (UX-06A)
The [conceptual knowledge landscape](CONCEPTUAL-KNOWLEDGE-LANDSCAPE.md) consolidates concepts and relations across anchor, passage and arrival. This context model remains the UX projection of overlapping physical state, intentions, environment, yacht, crew and evidence. Do not equate state, forecast, concern, opportunity, decision and outcome, or introduce parallel authoritative stores. No technical model or feature commitment implied.
