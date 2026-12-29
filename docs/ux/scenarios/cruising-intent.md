# UX-02.2 — Cruising intent and opportunity-driven cruising

2026-12-29 · Exploratory. Owner's real cruising example: last summer the overarching aim was to get from Motril, Spain, to the Greek Ionian region. Aim established well before the first leg; not a fixed must-do or predefined route. Individual passages chosen according to weather windows. Preserve flexibility and enjoyment rather than turning cruising into a schedule. Extends [anchor outlook](anchor-weather-energy.md) and [context model](../CONTEXT-MODEL.md). Companion [interactive reference](../reference-designs/cruising-intent.html) uses fictional opportunities; not route advice or a retrospective assessment.

## Intent hierarchy
- Strategic cruising intent: broad region or objective, approximate target period (optional), flexibility, preferred rhythm/comfort, relevant constraints and optional intermediate interests. Persists across passages, rest days and location changes. No requirement to specify destination port or waypoints.
- Tactical opportunities: rolling weather-supported possibilities to wait, explore or make progress via feasible candidate regions/passages. A weather window is not a qualified route. Show why a candidate matters in relation to intent.
- Operational passage: existing Voyage lifecycle, specific destination/route, selected revision and explicit preparation/activation. Never auto-select, activate, replace or complete based on strategic intent.

A yacht may be anchored, have no next passage, yet have an active cruising intent. Intent is independent of physical and passage state. Can explore a leisure passage unrelated to intent, rest, go ashore, change destination region, pause or abandon intent at any time. A goal with no date is valid. A target date or preferred period is a soft aspiration by default; only owner can explicitly specify a genuine external deadline. Even a hard deadline never overrides operating limits, evidence gaps, weather, safety, rest or skipper choice. Avoid guilt, countdowns and pressure to sail.

## Minimal definition
Example natural-language entry: "I'd like to reach the Ionian this summer from Motril. No fixed route; choose comfortable passages when the weather is right."
Structured proposal: target region Ionian Sea; origin from current confirmed position or user entry; preferred period summer (clarify year or dates only when material); flexibility preferred, not mandatory; no mandatory intermediate stops; default stored comfort/rest/motoring preferences remain editable. Do not invent exact deadline, daily mileage, arrival port or actual route. Allow review/edit/save/pause/archive. No new planning wizard each morning. Retain revision/history when changed. Primary context might read "Cruising towards the Ionian · flexible timing". If no intent, omit goal progress and offer ordinary local opportunities. An intended future region is not a navigation waypoint.

## Primary at-anchor experience
Retain UX-02.1 weather, shelter and energy. Add a short goal line under location only when relevant. Surface one or two material opportunities, explained in plain language: time, plausible direction or candidate region if evidenced, how it may support the goal, why it is attractive, tradeoffs, what remains unassessed. "Tomorrow afternoon: possible eastbound window — worth exploring for your Ionian aim." No demand to act. If today is favorable locally but direction doesn't help, optional enjoyment still valid. If no good window, explicitly "No suitable progress opportunity identified within the assessed forecast"; avoid false certainty with missing data. If waiting preserves crew rest or yields a better window, show that as a legitimate option. Never infer no window beyond coverage. An anchorage concern or independent alarm takes precedence; do not make route progress a safety recommendation. Energy outlook conditional on staying; compare alternative passage energy only after qualified inputs.

## Strategic intelligence and rolling exploration
Use geographic feasibility (navigable sea, land, relevant restrictions, feasible stopping/arrival options), vessel/crew and mission constraints rather than direct bearing to target or straight-line distance. Treat broad directional screening as a hypothesis. Later, generate limited candidate branches using qualified route/forecast services, passage duration, daylight, arrival shelter, weather changes, comfort, rest, motor/fuel/energy and progress toward region. Detours or temporary backwards movement can be valuable if they avoid exposure or improve subsequent options. Do not manufacture route assessments from wind alone, presume port access, or claim a route optimal. Keep exact legs unresolved until selected. Later weather beyond the qualified forecast horizon is unknown; distinguish seasonal context/typical conditions from forecasts and from scenario estimates. Never extrapolate near-term forecast across a whole summer itinerary.

Progress should be framed as geographic/strategic context rather than percent complete or a fixed ETA when route is undetermined. On demand: approximate remaining distances for explicitly labeled candidate corridors (not direct-to-target nav route), possible branches, assumptions on achievable cruising rhythm/rest/weather waiting, target slack as conditional scenario ranges only if evidence sufficient. No fixed schedule implied. If an aspiration looks increasingly difficult based on qualified scenarios, explain uncertainty and choices (extend timeframe, revise target, pause, reconsider) rather than force faster sailing. If not enough data, say "Target feasibility not assessed." A deadline cannot be inferred merely from a season. No invented missed-window alerts.

## Reference storyboard (fictional)
1. Owner enters broad flexible Ionian aim while still in Motril. Goal persists; no passage created.
2. At an intermediate anchorage (unspecified), tomorrow afternoon has a possible eastbound weather window, today has a local leisure opportunity, waiting is also valid. At default view show compact goal + one opportunity.
3. Select "Explore this window": retain current position, strategic goal as context, tentative departure interval, preferred direction; expose unassessed route/arrival; open a draft, no route calculation or commit.
4. Goal paused: same weather evidence, strategic relevance removed, local opportunities remain. Goal timing preference changes: update interpretation, not forecast or safety boundaries.
5. Forecast unavailable: suppress unsupported opportunity, keep confirmed goal, show evidence gap. No new weather service or polling authorized.
6. Deteriorating shelter: concern precedes opportunity; no implication that eastbound departure is a mitigation without route assessment.
7. Selected or active passage: keep committed operational plan independent; tactical alternatives cannot silently replace it. Completing a leg does not complete cruising intent; owner confirms final objective reached.

## Acceptance examples
- Without a cruising intent, anchorage remains useful; adding intent changes relevance, not weather data.
- Region and optional flexible timeframe supported, no forced waypoint sequence, no required date, no implied route/ETA/progress percentage.
- Positive opportunity explained by relevance; waiting/local enjoyment legitimate; no pressure or "behind schedule" framing.
- Different horizons visually/semantically distinct. Exploring a candidate preserves existing plan and is reversible.
- Stale/missing forecast, unassessed destination/route and target feasibility remain visible. No fabricated opportunities or safety guarantee.
- Exact UI, naming, opportunity generation and persistence architecture are exploratory. Standalone reference demonstrates interpretation only; no actual routing, weather, alerts, storage or boat commands. Future implementation requires qualified evidence and agreed UX revision, normal Windows app verification.

## Replenishment as an opportunity criterion (UX-02.3)
A suitable candidate passage may combine strategic progress with replenishing freshwater. Compare local refill, combined passage/stop and waiting against actual reserve and qualified conditions; do not assume water availability from marina presence or let strategic progress override reserve or safety. See [freshwater autonomy](freshwater-autonomy.md).

## Resource-aware strategic opportunities
See [fuel autonomy](fuel-autonomy.md) and [freshwater autonomy](freshwater-autonomy.md). Resource availability can influence destination discovery and route alternatives, including motoring strategy. Never interpret strategic timing as authority to consume reserve, override hard limits, or silently change confirmed passage preferences.

## Weather-window awareness (UX-03.1)
The transition from strategic intent to a committed passage can span days of continuous monitoring of tentative destinations and forecast windows. See [weather-window awareness](weather-window-awareness.md) for evolution, sensitivity, sailing experience and switching/waiting without commitment.

## Deliberate strategic trade-offs (UX-03.2)
The [Palma narrative](passage-experience-and-strategic-tradeoffs.md) illustrates that an unattractive immediate leg may be considered to enable a possible onward window. Compare waiting, departure and alternatives including crew recovery, fuel and forecast coverage. Strategic benefit cannot override safety or establish later opportunity certainty.
