# UX-03.1 — Weather window awareness before passage commitment

2026-12-29 · Exploratory discovery, not a feature specification, algorithm, provider authorization or architecture decision. Extends [cruising intent](cruising-intent.md), [anchor synthesis](anchor-synthesis.md) and [fuel autonomy](fuel-autonomy.md).

## Owner's experience
While at anchor, a skipper is often already mentally planning the next passage. They repeatedly inspect Windy and similar forecasts for possible windows, even a week before a longer passage, matching them to likely targets. Forecasts change substantially as the date approaches: a promising window can narrow, move, disappear, reopen, or favor a different target. Planning is not an isolated action initiated by a route wizard. It is an ongoing process of watching, interpreting and revising possibilities before commitment.

Owner's desirable sailing experience: gentle waves, beam to broad reach and enough wind for boat speeds around 6–7 kn. Motoring is generally less desirable, but can be the best choice in particular circumstances. These are personal preferences/illustrative aspirations, not universal thresholds, measured polars or mandatory safety criteria.

## Concept discovery
- Strategic cruising intent: broad region/timeframe; independent of specific passage.
- Tentative passage intention: one or more likely target regions/destinations, preferred duration/arrival/time and current interest. Can coexist with rest or shore activity and remain unresolved.
- Candidate weather window: a time-dependent possibility for a specific direction, destination or candidate route, with assessment scope and evidence. A regional weather window is not route feasibility.
- Forecast evolution: how successive issue/retrieval versions change the expected conditions and implications for the same candidate. Preserve comparable baseline and latest evidence; distinguish run change, route/assumption change and missing data.
- Window sensitivity: how much the outcome changes if departure shifts, wind/waves differ, boat speed is lower, or timing/arrival changes. Distinguish forecast agreement/stability from route robustness. A stable forecast is not guaranteed accurate; one changed run is not proof of trend; no invented probabilities.
- Sailing experience: expected point of sail, attainable speed and time sailing vs motoring, wave height/period/direction relative to boat, comfort, workload, gusts and wind transitions; time spent in unfavorable conditions and most demanding segment. Distinguish these from safety/operating limits. Use actual vessel/crew evidence where available, unknown where not.
- Time and options: arrival daylight/shelter, crew rest, resources, alternative destinations, and ability to wait; trade-offs rather than shortest route alone.

## Thought process to explore
Early awareness (e.g. 5–7 days if evidence supports) identifies possibilities and uncertainties, not approved departure. Follow promising candidates without requiring a fully specified route or repeated parameter entry. As comparable forecasts become available, reassess how the window and relative merits change, including alternatives and waiting. Nearer the decision, examine actual passage conditions, route and arrival, relevant constraints and preparation; let skipper decide whether to commit. A monitored candidate, draft plan, selected passage and active passage are distinct. A closing window may mean wait, sail elsewhere, or consider another propulsion strategy; never pressure departure or silently change confirmed intent.

Assess weather along the passage at the expected encounter time, not only departure/arrival or a daily average. Longer legs require sufficient forecast coverage; uncovered remainder explicitly unknown. Route heading and attainable speed affect relative wind, relative waves and arrival timing; sail/engine choices affect speed, comfort, consumption and exposure. Consider route/destination alternatives, departure-time flexibility and waiting together. A weather window is a period in which a *particular proposed journey* may fit the crew's objectives and constraints, not just good weather at the anchorage.

Examples of competing experiences: comfortable but slow sail; efficient beam reach with uncomfortable cross seas; gentler seas with motoring; fast route with excessive exposure; later better sailing window but difficult arrival or insufficient reserve. Do not rank with a universal score or fixed angle/speed threshold. Consider distributions/segments and concrete tradeoffs; 6–7 kn is an aspiration, not a promise. Hard limits, uncertainties and qualified calculations remain authoritative. AI-assisted synthesis may identify alternative proposals, explain what changed and suggest what to investigate; no AI fabrication of evidence, clearance or critical calculations.

## Illustrative evolving scenario (not a forecast)
At an unspecified Mediterranean anchorage, skipper has a flexible Ionian cruising intent, tentatively interested in a longer eastbound passage.
- Six days ahead: early indication of westerly conditions and gentler seas late in the forecast; note incomplete passage/arrival assessment. No booking/departure action.
- Four days ahead: candidate still visible; comparable update suggests timing later and possible stronger cross seas, worth revisiting. Avoid presenting a precise new window without coverage.
- Two days ahead: original candidate narrows or closes under updated conditions; another destination or a shorter passage might become more attractive, but not yet evaluated. Waiting is valid. Preserve earlier evidence and explain withdrawal.
- One day ahead: qualified candidate assessment (only if available) can support detailed comparison of a comfortable sail, motoring-assisted option or waiting; retain limitations and explicit skipper authority.

These are authored alternative states, not actual forecasts, dates, routes, model probabilities or required system outcomes. They reveal data/concept connections and interaction hypotheses only.

## UX hypotheses
At anchor, retain a small persistent contextual indication of watched possibilities and material changes; avoid making skipper open full planner repeatedly. Example: "Watching a possible eastbound window later this week. Timing remains uncertain." Later: "The window has shifted later; stronger cross seas reduce its appeal." Show last assessment/coverage and the most consequential change in plain language. Optional supporting view: comparable forecast history, window over time, point of sail/wind/wave timeline, boat speed/motoring, comfort drivers, departure-time sensitivity, alternative targets and evidence. Do not introduce permanent panels for each concept. No extra suggestion may be appropriate. Escalate only consequential changes in relevance or action horizon; no artificial urgency, repeated forecast-noise notifications, or promise of continuous monitoring when unavailable. No automatic weather polling or new provider access authorized.

## Questions for next experience discussion
What makes the skipper start watching a window? What distinguishes attractive, tolerable and unacceptable passage conditions for different mission profiles? How does duration affect willingness to accept a short unpleasant segment vs prolonged discomfort? How should wind/wave direction, period, trend and vessel motion interact with point of sail, speed, sail changes and motoring? How early does a likely window change preparations? What makes the skipper stop watching, switch destination or commit? Which changes justify an advisory rather than passive display? What can be expressed in one glance without sacrificing material uncertainty?

The aim is discovering the skipper's mental model and shared knowledge, not choosing a technical solution or adding a backlog item. Revisit as we explore opportunity-to-passage transitions.

## Owner narrative extension (UX-03.2)
The [Palma-to-Sardinia story](passage-experience-and-strategic-tradeoffs.md) reveals downstream window opportunities, the cost of waiting and mission-dependent comfort. Do not isolate next-leg weather-window quality from the subsequent journey or extrapolate forecast beyond coverage. Preserve subjective wave/period/direction tolerances as contextual examples, not hard thresholds.

## Detailed exploration extension (UX-03.3)
[Collaborative passage exploration](collaborative-passage-exploration.md) describes the transition from watching opportunities to testing departure timing, route and target variations with the crew. Window attractiveness can be invalidated by detailed experience, arrival or resource analysis; a favorable window alone does not establish feasibility.
