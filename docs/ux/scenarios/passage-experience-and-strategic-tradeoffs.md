# UX-03.2 — Passage experience and strategic trade-offs

2026-12-29 · Exploratory discovery from owner narration. Extends [weather-window awareness](weather-window-awareness.md) and [cruising intent](cruising-intent.md). Not a feature specification, verified comfort model, safety envelope, retrospective route endorsement or architecture decision.

## Owner narrative — Palma to Sardinia
After about five days in a marina in Palma de Mallorca, the crew was looking for a roughly three-day passage to Sardinia. Moderate prevailing headwinds were expected to persist for a week or longer. The longer-term aim was the Ionian. The crew perceived better opportunities for a subsequent Sardinia-to-Sicily leg if they reached Sardinia sooner. They knowingly chose an unattractive immediate passage: one or two days of motoring into headwind and seas, then expected beam wind on the final day. The potential downstream opportunity mattered more to the decision than optimizing the next passage in isolation.

These are the owner's remembered circumstances and reasoning, not reconstructed historical weather, verified voyage track, proof that the later opportunity materialized, or evidence that the departure was objectively safe or optimal.

## Discovery A — A weather window has strategic context
A good passage is not necessarily a good overall journey choice; an unpleasant passage may be an acceptable deliberate trade-off if it enables a useful subsequent opportunity. Waiting for better conditions locally can consume time, resources, marina costs or downstream flexibility; leaving now can consume fuel and crew endurance. Both have opportunity costs. Consider staying, departing, different destination/staging point, and shorter or split legs without presuming feasibility. Arrival time, crew recovery, preparations, fuel/water access and onward weather coverage matter to whether a downstream window is usable. Compare total elapsed journey time including waiting/recovery, not just next-leg speed. A forecast that supports the next leg may not cover an entire subsequent leg; distinguish current forecast-supported analysis, partial evidence and longer-term speculation. Do not equate early indications with reliable onward opportunities. Preserve forecast versions and comparable assumptions when examining changes. Do not use knowledge acquired after the decision to justify it retrospectively.

Conceptual entities/relationships: strategic objective → tentative passage chain; candidate arrival → future feasible departure/arrival intervals; exposure → crew state/recovery; motoring → fuel/reserves; waiting → resource, shelter, comfort and missed-opportunity effects; uncertainty → option flexibility. No required itinerary, optimization algorithm or technical implementation implied.

## Discovery B — Owner's subjective experience references
These are preferences, contextual examples and approximate planning tolerances, NOT universal wave-height thresholds, verified HR38 capability, or navigational limits. Values reported by owner, not measured/calibrated; whether wave heights represent significant height or individual observed waves is unspecified. Do not silently convert them into a numerical rule.

| Situation | Owner's description |
| --- | --- |
| Ideal | Gentle waves, beam to broad reach, wind >15 kn in the described example, enough to sail at roughly 6–7 kn. |
| Mediterranean short-period seas, a little over 1 m | Acceptable on following or quartering seas, not desired head-on. |
| Mediterranean head seas | Roughly 0.5–1 m may be tolerable depending on period and passage context. |
| Atlantic coast of Portugal | About 2 m with 8–10 s period can be comfortable if sufficient wind to sail rather than motor. |
| Ocean following seas | About 3 m with a long rolling 12 s period may be acceptable when running. |
| Long ocean passage into wind and waves | Owner would avoid planning prolonged head-on exposure; a short leg may be acceptable. |

Owner states personal unacceptable comfort conditions are probably well below dangerous conditions for the yacht. Do not infer the latter from the former. Separate desirable, tolerable, deliberately undesirable but potentially worthwhile, crew-declared unacceptable, and independently established safety/operating limits or unknown capability. A mission-specific willingness to accept discomfort does not override the latter two; explicitly review preferences when conflicts arise. No actual offshore departure recommendation.

## Discovery C — Experience is conditional and time-dependent
Relevant variables: relative wind and relative sea directions (independent; wind sea and swell may differ), wave height/period/steepness and combined sea state, vessel response and speed, sail configuration/propulsion, exposure duration and sequence, sea-state trend, crew rest/workload and mission. Period is meaningful together with height, direction and vessel encounter; larger long-period following seas may be perceived as more comfortable than lower steep head seas, but no universal inference of safety. Sufficient sail-driving wind changes motion and propulsion trade-off; no assumed benefit in every condition. Separate comfort, sailing quality, progress, propulsion and workload rather than reducing to maximum wind/wave or one unexplained score. Investigate long continuous adverse segments, cumulative exposure, improvement after a difficult section, difficult arrival after fatigue, and opportunity to recover before subsequent passage. These are conceptual relationships, not a prescribed mathematical model.

## UX hypothesis — show the deliberate trade-off
A concise proposal might say: "No attractive direct sailing window identified locally. Departing sooner could position you for a possible onward window from Sardinia, at the cost of a difficult first part of this passage and additional fuel. Waiting may improve crew comfort but delay the onward opportunity." Include forecast/coverage uncertainty, material constraints and unassessed factors immediately. Show optional evidence: passage experience timeline, wind/wave relationships, propulsion and fuel, wait vs departure vs alternative staging, downstream window and recovery assumptions, comparable forecast change/sensitivity. Avoid implying that onward benefit is guaranteed, that one route is safe, or that unpleasant conditions are acceptable without skipper review. If the onward weather cannot be assessed, say so. If all alternatives lack evidence, abstain.

Explore alternative authored briefings, not a required UI panel: "wait for comfort"; "explore an acceptable trade-off for strategic progress"; "consider other staging"; no proposal when evidence insufficient. Potential AI synthesis may relate these concerns and explain trade-offs using authoritative evidence; no prescribed architecture, autonomous decisions, fabricated calculations, or changes to safety constraints.

## Questions to explore next
- How does a skipper recognize that an onward opportunity is sufficiently credible to influence today's decision, and how much uncertainty is acceptable?
- How much uninterrupted difficult sailing/motoring is worth tolerating on a short leg versus multi-day/offshore leg? What does recovery at the destination mean?
- What minimum information makes a deliberately unattractive option understandable, including fuel, wave-relative motion, expected change and arrival readiness?
- How do actual passage experiences and changing crew preferences inform future estimates without turning anecdotes into hard thresholds?

Discovery status only. Do not add a standalone feature/backlog item or technical design from this story. Revisit alongside other operational-state explorations.

## Collaborative and adaptive decision extension (UX-03.3)
See [collaborative passage exploration and adaptive intent](collaborative-passage-exploration.md). Crew discussion can challenge strategic benefit; compare sustained conditions, changes and maneuvers, timing and daylight arrival. Candidate stopovers/alternatives may remain unused as actual wind and resource/crew conditions change. Do not equate strategic intent with a confirmed route or destination.

## Encountered weather and crew confidence (UX-04.2)
See [experienced conditions and confidence](underway-conditions-and-confidence.md). Forecast true wind is not encountered apparent wind; planned course changes and speed affect exposure. Consider subjective severity, temporal outlook, observed system response and uncertainty separately from validated operating limits.
