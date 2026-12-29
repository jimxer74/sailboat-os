# UX-04.5 — Integrated underway intelligence: conceptual synthesis

2026-12-29 · Exploratory consolidation agreed by owner. Builds on [anticipation and option preservation](underway-anticipation-and-option-preservation.md), [experienced conditions and confidence](underway-conditions-and-confidence.md), [watch and attention](underway-watch-and-attention.md), [watch continuity and deliberate pacing](watch-handover-and-deliberate-pacing.md), [collaborative passage exploration](collaborative-passage-exploration.md) and [anchor synthesis](anchor-synthesis.md). Anecdotes are discovery evidence, not a feature backlog, selected architecture or implementation authorization.

## The underlying human problem
While underway the skipper continually maintains an understanding of (1) whether navigation is appropriate to the current intention and constraints, (2) external threats requiring attention and (3) whether sailing/propulsion is appropriate. This is a continuous human responsibility, not a series of app interactions. Future conditions, yacht response, crew endurance and remaining options affect all three. Offshore, coastal, approach, day/night, sail/motor, rough/calm conditions and watch arrangements are independent contextual dimensions, not mutually exclusive screens.

The desired outcome is calibrated situational understanding with less repetitive interpretation, earlier recognition of meaningful changes and preserved decision flexibility. Night workload and short-handed rest are particularly valuable aspirations. They do not authorize replacing proper lookout or sleeping while on watch. Independent navigation equipment and critical alarms remain essential; the present Axiom/Quantum Wi-Fi radar has no supported direct SailboatOS track interface. AIS absence is not absence of hazards. Visual, radar, chart and other coverage must be explicitly qualified.

## Consolidated conceptual landscape
Reuse the anchor model rather than create a separate underway ontology.

| Concept family | Underway interpretation | Cross-context relationships |
| --- | --- | --- |
| Context and intent | actual physical state, confirmed navigation plan, tactical alternatives, strategic aim, desired pacing, watch arrangements | anchor/shore intentions and passage plans persist independently |
| Environment and encounter | observed/predicted wind, waves, current, local conditions, relative wind and sea, traffic | weather changes both shelter and encountered conditions; yacht motion changes exposure |
| Vessel capability and response | actual configuration, achievable performance, motion, steering demand, monitored equipment, constraints | technical condition and resources influence feasible activities/alternatives |
| Human capacity | preferences, reported fatigue, workload, readiness, rest and watch responsibility | crew experience and recovery affect destination, pace and timing |
| Place and hazard | chart/local geography, destination access and suitability, static/dynamic threats, replenishment | place affects shelter, arrival, hazard exposure and future opportunities |
| Time and trajectory | expected future conditions, remaining exposure, action horizon, recovery, daylight, arrival | current actions alter future position, reserves and reachable options |
| Evidence and uncertainty | original and latest forecast, observation, reported event, inference, freshness, coverage, validation | distinguish fact, qualified prediction, subjective experience and unknown |
| Decision and continuity | concerns, opportunities, alternatives, assumptions, reasons, explicit choices, actual outcome | previous reasoning can be revisited, handed over and learned from |

The three primary questions are different views of the same situation, not three mandatory apps. The same wind shift can alter sail balance, navigational progress, traffic encounters, autopilot demand, fatigue and destination attractiveness. An opportunity can simultaneously address multiple concerns.

## Recurring reasoning relationships
- Environmental forecast + route + vessel speed/heading -> encountered conditions -> sailing response and preparation; compare sensitivity, not merely true wind colors.
- Current position/trajectory + later conditions + vessel capabilities -> future option reachability. Preserve alternatives if justified; do not infer a maneuver is safe.
- Observed experience vs original/latest expectation -> material divergence -> reassess or learn. Stable forecasts are not necessarily accurate.
- Exposure duration/sequence + motion/workload + reported crew condition -> readiness/recovery; next leg and arrival may depend on it. No fabricated fatigue score.
- Desired arrival context + timing + pacing -> changed exposure, drift, resources and readiness. Slowing, heaving to or stopping may be worth examining, not automatically preferable or safe; proper lookout continues.
- External threats + qualified evidence + time/action horizon -> attention need; incomplete data remain incomplete.
- Prior decisions and reasons + meaningful changes + unresolved concerns -> watch handover and future decision continuity.

These are conceptual dependencies, not algorithms, data schemas, sensor purchases or a requirement to build each relationship as a feature.

## One conceptual experience, varying emphasis
Normal offshore: glanceable course/intent, threat assessment scope, encountered wind/sailing; quiet if nothing further is supported. Coastal: approach navigation and local hazards gain prominence; threats and sailing remain relevant. Before a transition: surface meaningful preparation/reassessment earlier than the difficult conditions themselves. Demanding night: current trend, likely remaining exposure (or unknown), actual monitored yacht response and review needs; no false all-clear. Deliberate pacing: maintain passage intent and distinguish slowing/hove-to from accidental progress loss. Watch handover: threats first, then navigation, weather/sail plan and changes/incidents; human transfer and independent inspection. Approaching: increase focus on arrival readiness, route constraints, destination suitability and unresolved replenishment/rest concerns.

Avoid a new dashboard for each situation. Keep core information stable, show only material changes and optional depth. Separate current observed state, expected outlook and ideas to explore. Do not equate discomfort with danger or apparent comfort with safety. Unverified limits and unmonitored systems remain unknown.

## Responsibility hypothesis and attention
Deterministic and qualified evidence/calculations/constraints support critical assessments, state and independent alarms. AI may be useful for synthesizing cross-domain consequences, formulating possibilities, comparing reasons, answering questions and making a concise human-readable handover. This is an open hypothesis; neither one rule per anecdote nor mandatory AI for every decision is intended. A possible insight is not a verified alternative, recommendation to maneuver or selected plan. Independent alarms cannot be suppressed by synthesis. Silence is not an all-clear. No automatic helm/sails/engine, watch transfer, route change, new provider polling or sleep interval guidance. If synthesis fails, essential information and independent warnings remain accessible.

Explore the attention distinction: independent immediate alarm; time-sensitive evidence-backed advisory; anticipatory review; passive awareness; on-demand analysis. No numerical priority policy yet. Minimize redundant interpretation rather than remove required checks. Distinguish watchkeeper from off-watch crew; fatigue alone does not establish a safe opportunity for rest.

## Discovery outcomes and open questions
The same underlying concepts explain life at anchor and underway: intent, evidence, environment, place, resource/capability, human capacity, time, concern/opportunity and consequence. Underway adds salience to encountered conditions, dynamic reachability, preparation timing, attention, response and decision continuity. They need not be separate technical systems. Success of later experience tests should include relevance, evidence fidelity, proper treatment of unknowns, no false reassurance, preservation of safety/authority, low cognitive burden, useful optional depth and context continuity. Do not require exact optional AI wording or one optimal suggestion.

Next explore [approach and arrival](approach-and-arrival.md) to close the first cruising cycle. Then revisit common concepts across all states before any product feature selection or technical architecture. This synthesis intentionally does not create another standalone UI prototype; earlier exploratory references remain useful.
