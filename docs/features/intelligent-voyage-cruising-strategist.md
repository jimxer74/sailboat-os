# SailboatOS — Intelligent Voyage and Cruising Strategist with Digital Pilot

**Date:** 18 December 2026  
**Status:** Proposed functional and technical concept; documentation only, not implementation authorization or navigation advice.  
**Authority:** [VISION](../../VISION.md), [ROADMAP](../../ROADMAP.md), [AGENTS](../../AGENTS.md), [AI-SDLC](../governance/AI-SDLC.md).  
**Baseline reviewed:** main at 16e42f95db390c0f2191302e92ebbcc1b2500920; selective document and stay-module inspection, not a complete implementation audit.

## 1. Owner insight and product promise

The owner identifies three concrete needs:
- "Planning to cross from Menorca to Sardinia, find best weather window."
- "I am sailing today from Ithaca to Preveza, is it OK today and what is best route and when should I leave?"
- "Recommend next island in Cyclades to visit, where should I sail, taking into consideration the weather, sailability, comfort, good anchorages etc."

A further long-term insight is that skippers traditionally read pilot books, charts, maps, cruising guides and local information to familiarize themselves with new cruising grounds, local sea conditions, marinas and anchorages. This knowledge should become usable by the intelligent voyage planner itself, rather than remain separate reading material.

Move from route-centric optimization (given endpoints and times) toward intention-centric planning (find worthwhile destinations, windows, routes, stays and alternatives). Optimize the whole sailing experience, not merely ETA or distance. Match the particular yacht, skipper, crew, environment and evolving intentions. Reduce repeated research and interpretation while preserving the skipper's navigational responsibility and familiarity with source materials.

Five complementary capabilities within the existing Voyage Intelligence pillar:
1. Intelligent Navigator — daily passages, routing and departure windows.
2. Intelligent Meteorologist — forecasts, uncertainty, changes and opportunities; reuse [Proactive Weather Intelligence](proactive-weather-intelligence.md).
3. Intelligent Digital Pilot — regional nautical, geographical and practical cruising knowledge.
4. Intelligent Cruising Strategist — destination discovery, stay suitability, multi-stage decisions and option preservation.
5. Personal Sailing Intelligence — yacht performance, comfort, preferences and experience; reuse [Yacht Digital Twin](yacht-digital-twin-design.md).

These are logical capabilities, not five new products, agents or services. Existing canonical five-pillar product structure is unchanged.

## 2. Baseline and gaps

| Existing foundation (documented or selectively inspected) | Extension hypothesis |
| --- | --- |
| [Voyage wizard](voyage-wizard.md), [corridor](voyage-corridor-contract.md), [schedule](voyage-schedule-contract.md) | Intent requests, regional endpoint discovery, multiple candidate corridors and departure search |
| [Passage recommendation](voyage-recommendation.md) | Consistent briefs across modes; user preference and stay-aware comparison |
| [Rolling routing](voyage-rolling.md) and stress/ensemble replay | Strategic positioning, forecast evolution, opportunity loss and multi-stage policy |
| [HR38 comfort score](../comfort-score.md) | Learned motion and performance calibration, duration, workload and arrival experience |
| [voyage-stays.ts](../../apps/web/src/voyage-stays.ts) | Existing three curated stay examples, broad review sectors and forecast checks for up to 24 h; extend rather than duplicate after validating contracts |
| [Anchorage data research](../anchorage-data-sources.md), [chart packs](chart-packs.md) | Licensed/source-linked regional knowledge, verified directional shelter, candidate search and offline packages |
| [Data quality](data-quality-and-health.md), [simulation](simulation-and-validation.md) | Explicit missing/stale evidence, deterministic benchmarks, realistic owner evaluation |

No assumption that every engine capability is integrated into the UI, that all forecast regions work, or that coastline screening checks depths/restrictions. Current scores and polar assumptions are not validated at sea. Inventory actual code and tests before implementation.

## 3. User journeys and planning modes

| Mode | Question | Result |
| --- | --- | --- |
| Weather window | When should I cross to Sardinia within the next week? | Candidate windows, trade-offs, uncertainty, arrival and review deadline |
| Daily passage | Can I sail Ithaca–Preveza today? | Departure alternatives, candidate corridors, expected conditions and necessary checks |
| Destination discovery | Where should I sail tomorrow? | Ranked feasible or conditional destinations including anchorages, reasons and alternatives |
| Multi-day cruising | Plan an enjoyable week in the Cyclades | Sail/stay/reposition sequence with fallback options and future flexibility |
| Dynamic passage | Forecast changed; continue, alter or divert? | Compare current approved plan with alternatives from actual position |
| Strategic ocean planning | How should I position for a low developing in three days? | Scenario-based route strategies, remaining forecast coverage and decision points |
| Stay intelligence | Can I stay here until Friday? | Time-varying exposure, evidence gaps, preparation and exit options |
| Regional familiarization | What should I know before cruising this region? | Personalized, source-linked regional briefing and missing-data checklist |

One simple interface: natural-language or equivalent structured requests, a short recommendation, map/timeline when relevant, expandable evidence, alternative options and a visible next review. Preserve the existing wizard as an explicit manual workflow and fallback. Avoid making a chat or LLM a prerequisite for planning. No automatic route export or commands.

## 4. Owner acceptance scenario A — Menorca to Sardinia

Interpret region-level origin/destination as candidate locations, not arbitrary centroids. Resolve ambiguous endpoints and departure range using current fix, selected yacht profile and explicit user confirmation where material. Consider user-selected coastal departure/arrival options and independently reviewed approach/access constraints. Do not silently assume every port or island is usable.

Search departure times across the forecast-backed horizon, including wait/no-departure. Use coarse time sampling followed by bounded refinement near promising intervals and threshold transitions. Simulate the passage at each departure using time-varying wind, waves, current where covered, boat polars, propulsion choices and route geometry. Assess predeparture conditions, passage, arrival and intended stay. No full crossing ETA when a route extends beyond valid weather coverage; show partial stages separately.

Compare earliest acceptable, comfortable, robust, fastest and least-motoring alternatives. Identify opening/closing edges at the resolution actually tested, duration and continuity of a window, tolerance for delays and slower boat performance, risks of waiting and potential loss of later alternatives. A sampled gap is not proof no option exists between samples. If no qualifying window exists, report that explicitly within the searched domain.

Example synthetic fixture: residual swell early in the week, a moderate favorable period, then deterioration. Expected behavior: later departure may outrank earliest because of comfort; an alternative with slightly later ETA but more weather headroom may be preferable. Replayed slower performance and earlier weather arrival should reduce window margins or invalidate candidates. No actual weather or departure time is asserted here.

## 5. Owner acceptance scenario B — Ithaca to Preveza today

Resolve exact starting and arrival locations and origin-local meaning of today, with timezone-aware UTC computation. Compare departure times from now through the available day; allow wait/tomorrow as a distinct alternative if requested conditions cannot be established. Evaluate sheltered vs exposed corridor alternatives only where geometry and independent navigational checks support them. Include local effects such as sea breezes, headland acceleration, channeling, directional swell and currents when evidence supports them. Do not infer local wind from terrain alone as a verified forecast.

Compare sailing percentage and points of sail, duration, continuous discomfort, gusts, arrival daylight, current/access windows, fuel/energy and necessary preparations. For a route involving constrained channels, bridge openings or restricted waters, require current official or independently verified information; mark missing critical evidence. Example synthetic case: morning departure improves comfort; later departure reduces motoring but exposes the yacht to stronger wind and more difficult arrival. Output rationale, alternative times and conditions that would trigger review, not a categorical guarantee that it is OK to sail.

## 6. Owner acceptance scenario C — next Cyclades island

The destination is a decision variable. Start from the yacht's confirmed position (or clearly labeled hypothetical origin), intended departure range, region, maximum sailing hours, sailing vs motoring preference, stay duration, desired general direction and destination preferences. Generate candidate islands and concrete harbours/anchorages from the Digital Pilot, grouped by destination.

Filter cheaply by distance/time bounds, relevant region and known restrictions; do not treat straight-line distance as a navigable route. Compute real candidate passages through existing engines for a bounded shortlist, then assess arrival, stay and exit. Where no authoritative navigability or shelter data exists, clearly label candidate as conditional or unknown. Do not use a generic review rating as a proxy for safety. Include staying put as an option.

Compare passage sailability and comfort, weather evolution, overnight directional wind/swell protection, depth/access, holding ground evidence, alternative anchorages, provisioning and personal attractions (quiet, villages, beaches, nature, novel destinations). Recommend specific places to investigate with traceable sources and limitations, not just islands. A pleasant passage to a poor overnight destination must not outrank a suitable whole experience solely due to passage score.

Synthetic fixture: from a curated Cyclades starting point, a candidate with the best beam-reaching conditions becomes exposed after a wind shift; a less direct alternative has better verified stay suitability. Expected behavior: explain the changed ranking and remaining checks. Use test places and values explicitly labeled synthetic; no current recommendation for real Greek anchorages.

## 7. Multi-day and strategic planning

Model planning as a time-expanded graph: states include location, time, intended stay, resource estimates, vessel capability, crew preferences, commitments and relevant forecast run. Actions include sail, motor within limits, wait/stay, reposition, divert and review. Edges consume time/resources and carry exposure, comfort, uncertainty and provenance. Destinations have time-dependent occupancy suitability; transitions must satisfy departure/arrival constraints. Prune infeasible and dominated paths; maintain a bounded beam or Pareto frontier, and disclose search limits. Include the option value of remaining alternatives after forecast deterioration.

Receding-horizon planning: compare plans after fresh forecast, measured progress, capability changes, reserve changes, destination evidence updates or explicit user request. Retain the skipper-approved plan and present a diff with reasons; do not silently replace it. Introduce hysteresis and review thresholds to avoid advice churn. Allow strategic deviation even if distance increases when scenario evidence shows improved future exposure, provided hard constraints and resource feasibility remain satisfied. Weather beyond the reliable horizon is strategic outlook, not precision route guidance.

Example synthetic week: use early favorable sailing days to reach a reviewed sheltered location ahead of a multi-day windy period, stay, then resume travel. Compare with direct or day-by-day greedy planning. Account for the option to remain in place and the cost of missed opportunities. Standing intentions (e.g. westbound within ten days, quiet anchorages, prioritize sailing) may drive positive opportunity advisories via the existing weather-watch design. User-configurable notifications, material changes only, no implication of continuous fresh data offline.

## 8. Decision model: constraints before preferences

- Hard constraints: user-confirmed vessel/crew operating bounds, known navigational restrictions, route coverage requirements, mandatory timing and required resource reserves. Known violations are excluded from recommendations; unresolved critical constraints produce conditional/unknown states and explicit checks, not a passing score. No claim of safety from meeting configured thresholds.
- Objectives: time underway and elapsed including waiting, time sailing, propulsion fuel/energy, comfort, maximum and continuous exposure, workload, scenario robustness, destination suitability, flexibility and personal interests. Keep raw measures and units visible.
- Preferences: editable permanent profile and explicit trip overrides; distinguish preferred from mandatory. Do not silently learn or relax safety constraints. A comfort preference may be flexible; an accepted hard constraint is not.
- Candidate status: meets evaluated constraints, marginal/low margin, known exceeded, or insufficient evidence. Separate route, forecast, vessel capability and destination statuses. Conditional candidates may be presented for investigation, not represented as cleared.
- Ranking: preserve non-dominated alternatives; normalize only comparable metrics with disclosed ranges, weights and missing-data policy. Prefer intelligible lexicographic or threshold-based MVP rules over arbitrary opaque 0–100 scores. Never allow high enjoyment or speed to compensate for a failed hard constraint. Show sensitivity to preference changes and why each alternative was retained or excluded.

Sailability is predicted time/distance under sail, wind-angle distribution, usable wind range, tack/gybe workload, modeled VMG and required motoring — not just average wind. Comfort includes directional wave components, period, steepness, encounter frequency, observed roll/pitch/acceleration, slamming, heel, continuous and cumulative discomfort, helm activity, weather exposure and arrival workload. Preserve existing HR38 deterministic model and its confidence handling; calibrate against actual owner feedback and motion data, including increasing/decreasing sea state. Do not assume one point of sail or sea angle is universally comfortable.

## 9. Digital Pilot — environment counterpart of the Yacht Digital Twin

The Twin models the yacht; the Cruising Environment Model represents the surrounding nautical world. Local knowledge must be both readable for familiarization and machine-usable for planning, not merely a chat search over documents.

| Domain | Example facts / conditional observations |
| --- | --- |
| Regional sailing | Seasonal wind regimes, typical local sea breezes, regional practices |
| Local sea and weather | Currents, tidal streams, wind acceleration, katabatic effects, swell and wind-against-current regions |
| Geography and navigation | Coastlines, depths, channels, headlands, hazards, approaches, chart coverage |
| Anchorages | Position/area, holding ground, depth/datum, directional wind and swell exposure, swing, landing, alternatives |
| Harbours and marinas | Approach, draft/access, opening times, mooring practices, services, contacts |
| Regulations | Restrictions, marine parks, notices, seasonal rules and their validity |
| Cruising interests | Quietness, villages, beaches, nature, shore access and personal preferences |
| Logistics and resilience | Supplies, water/fuel, maintenance, shelter alternatives, emergency services |
| Personal knowledge | Logbook visits, observed effects, actual yacht performance, owner notes |

Layer slowly changing geography and published sailing directions separately from seasonal patterns, volatile facilities/restrictions, forecasts, observed conditions, temporary hazards, traffic and personal experience. Seasonal climatology is a prior for broad planning, not a substitute for forecasts or current official warnings.

User journeys: (a) regional orientation before arrival with key source reading and knowledge gaps; (b) contextual local effects in route evaluation; (c) arrival brief of relevant approach information, limitations, mooring practices and checks; (d) identify stays for a forecast change and intended duration; (e) explain predicted discomfort with evidence of local sea effects; (f) recall personal experience and compare with present forecast. Deliver via Voyage and First Mate rather than a separate mandatory app.

## 10. Knowledge acquisition, licensing and validation

Candidate sources: official charts and hydrographic sailing directions, notices to mariners, harbour authority publications, permitted pilot books and cruising guides, meteorological studies, open geographical datasets, licensed community information, owner notes and sensor/logbook history. Satellite imagery may provide supplementary context but cannot establish depths or navigability. Distinguish authoritative navigation information, contextual descriptions, community reports and inferred hypotheses.

Existing [anchorage source research](../anchorage-data-sources.md) documents Navily link-out constraints and open-data candidates; do not treat that historical research as proof of today's license or API availability. Verify permissions, attribution, permitted transformations, caching, redistribution, expiry, regional coverage and update processes per source before use. Purchase or possession of a pilot book does not establish rights for bulk extraction, embedding, redistribution or automated processing. Prefer licensed datasets, manual factual notes where permitted, links to external sources and owner-supplied observations. No unauthorized scraping, bypassing access controls or bulk replication. Keep proprietary knowledge packs private and within permitted use. Obtain qualified review for navigation-relevant assertions.

Ingestion pipeline: register source and rights -> import permitted material -> segment and geographically reference -> extract proposed structured claims with original reference -> validate units/directions/datum/validity and conflicts -> human review according to consequence -> publish a versioned regional dataset -> index for spatial and semantic queries. Untrusted imported text is data, never agent instructions. Do not automatically promote LLM extractions to authoritative facts. Preserve contradictory reports, source dates, uncertainty and correction history instead of averaging conflicts away. Expired restrictions or missing updates remain unknown.

## 11. Proposed information model and queries

Logical contracts for design discussion only; do not change existing APIs without review.

| Record | Essential fields |
| --- | --- |
| SourceRecord | id, title, publisher, edition/version, locator/page, publication/retrieval dates, geographic extent, license/access/attribution, update/expiry policy |
| Place | stable id, names/aliases, type, geometry, coordinate precision, region, linked sources, review state |
| NauticalClaim | subject/location, predicate, typed value and units, conditions (direction/time/season/threshold), source reference, validity, review status, confidence/quality, conflict links |
| AnchorageProfile | place id, approach/anchoring areas if verified, depth datum/range, wind and swell sectors separately, fetch/shelter evidence, holding ground, constraints, facilities, fallback locations |
| RegionalPack | id/version, bounds, manifests, sources/rights, contents, checksums, validity/coverage and gaps |
| VoyageIntent | origin/destination optional, candidate region, departure window/timezone, duration/stay, direction, constraints, preferences and profile versions |
| PlanningSnapshot | confirmed fix/time, forecast run ids, source versions, chart coverage, Twin capability state, observations and quality |
| CandidatePlan | id, route/legs and stay stages, assumptions, constraint findings, objectives, scenario outcomes, uncertainty, evidence references, review time |
| Recommendation | input/snapshot ids, selected or no selection, ranked alternatives, why/why not, evidence, unknowns, checks, expiration, change summary |

Use WGS84 geometry and UTC instants with explicit display zone; document bearings as from/toward, wave period, tide/datum, knots/metres/hours and conventions. Use spatial indexing and structured predicates for deterministic computations (e.g. anchorages within reach with known directional exposure), semantic retrieval for contextual explanations (e.g. describe local sailing practices). A relational/geospatial store plus local full-text search may be sufficient for the MVP; a vector index or knowledge graph is optional only if demonstrated useful. Never require graph infrastructure for a few dozen places.

Illustrative claim (fictional): Bay X has a reported southerly swell exposure, from 135–225 degrees, under prolonged southerly conditions; source and page recorded, review pending, no numerical wave-height threshold established. Such a claim can prompt a review, but cannot provide a fabricated safe wave limit or definitive shelter prediction.

## 12. Anchorage suitability: passage, stay and exit

Assess each candidate across the entire intended interval, not at arrival only. Wind and swell shelter are different and may depend on direction, period, fetch, local geography, refraction/diffraction, gusts and wind shifts. Start with reviewed directional sectors and explicit gaps, not invented precision. Later validate higher-resolution exposure models against local observations. Offshore forecast grids may not resolve bay-level wind or wave behavior.

Consider draft and water level against verified depth/datum, available swing room and anchoring constraints, reported holding ground, exit conditions and nearby alternatives. Crowding, actual holding and berth availability remain unverified unless independently observed/confirmed. Forecast suitability is not assurance of holding or safety; maintain separate anchor alarm and proper watch.

Output timeline of evidence-backed conditions for arrival, night, next day and departure. Highlight forecast changes during the intended stay, missing information and reasons a destination is unsuitable or conditional. If coverage stops before departure, mark remaining interval unknown. Do not reuse the existing 24 h evaluator beyond its contract without tests and review. Provide direct links to permitted pilot/harbour references and external chart checks.

## 13. Regional intelligence packs and offline operation

Extend the existing regional map/chart-pack concept with separate, versioned knowledge layers. Potential regions: Ionian, Cyclades/Aegean, Western Mediterranean (Balearics/Sardinia/Corsica), Atlantic, Baltic/Nordic archipelagos. Scope is illustrative, not a delivery commitment. Start with a small region where existing routing and owner review are available.

Each downloadable pack has manifest, bounding region, source/rights metadata, issue/version, checksums, validity, spatial/semantic indexes, explicit gaps, separate chart coverage references and update/rollback mechanism. Separate public and private licensed/user layers; obey offline retention and redistribution permissions. No unlicensed chart bundling. Support partial downloads, integrity checks, atomic activation, previous known-good pack rollback and low-storage behavior. Keep the skipper's own notes distinct and exportable under owner control.

Core retrieval, candidate generation, calculations and cached forecast evaluation must work offline on supported hardware. Display age and coverage; stale weather never silently becomes a fresh recommendation. Historical seasonal knowledge can inform familiarization offline but not current passage clearance. If an LLM is absent, use structured queries and template briefs. Preserve independent chartplotter and pilot materials.

## 14. Architecture and data flow

    User intent / standing plan / existing wizard
          |
    Intent resolver (optional LLM or deterministic form)
          |
    Voyage orchestrator -> snapshot and evidence resolution
          |
          +-- Digital Pilot: candidate places, constraints, source retrieval
          +-- Weather intelligence: forecasts, warnings, history, uncertainty
          +-- Existing route / departure / rolling / comfort engines
          +-- Stay and exit evaluator
          +-- Twin / risk / resource capability and preferences
          |
    Deterministic constraint checks + multi-objective comparison
          |
    Recommendation, alternatives, evidence and review triggers
          |
    Skipper decision / First Mate preparation / recorded feedback

Start in existing TypeScript codebase with pure functions and adapters. Reuse existing corridor, forecast, quality, recommendation and UI contracts; do not duplicate data stores or add services prematurely. Dependency direction: calculations consume immutable snapshots and structured reviewed claims; the LLM maps questions to typed intents and turns verified results into readable explanations, never fabricates calculations, sources, coordinates, chart restrictions or weather. Validate model tool arguments; read-only planning tools with bounded compute; require explicit confirmation for persistent intent changes. No command interfaces.

Candidate discovery can use spatial query -> coarse screen -> top-K engine evaluations -> detailed stay/risk checks -> Pareto comparison -> bounded refinement. Record candidate search coverage, budgets, timeouts, canceled/superseded results and data-fetch/cache reuse. Benchmark on laptop and target hardware before increasing search size or installing new dependencies. Avoid redundant weather downloads: plan shared forecast corridors/tiles within provider terms and actual supported contracts. Ensure multi-day computation is cancelable and does not starve live data or independent alarms.

## 15. Uncertainty, evidence and changing plans

Track distinct uncertainty: meteorological/model spread, vessel performance, geographical chart/coverage, destination/local knowledge, and resource/capability evidence. Maintain issue/retrieval/validity times and source resolution. Do not manufacture probability of safe passage from ensemble counts. Existing wind ensembles and sensitivity replays are useful, but wave/current shared assumptions and scenario limitations must be disclosed.

Extend scenario analysis incrementally to changes in forecast issue, timing, wind/wave direction and period, speed reduction, propulsion availability, local conditions and arrival delays. Distinguish scenario sensitivity tests (no assigned likelihood) from actual ensemble evidence. Compare same valid times and locations across forecast runs. Detect window opening/closing and changes in decision deadlines; report meaningful changes with rationale. A new recommendation is advisory; user controls commitment.

## 16. Learning and personal cruising profile

Owner-editable profile: preferred sailing angles, comfort thresholds/weights, daily passage duration, arrival daylight, willingness to motor, quiet vs serviced stays, budget if relevant, interests and visited destinations. Separate vessel constraints, crew preferences and temporary mission overrides. A rejected recommendation is not sufficient evidence to infer a permanent preference.

Capture accepted/rejected alternatives and reasons, actual passage metrics, motion/helm load where available, owner comfort reports, observed local weather, anchorage stay and lessons. Attach observations to time/place/source and yacht configuration. Compare predictions with outcomes and propose versioned changes to polar/comfort/local models; require review for material or safety-related changes. Do not overwrite official or reviewed facts with a single personal observation. Keep logs local and owner-controlled; no automatic public sharing.

## 17. User experience and cross-pillar integration

Provide a short brief: recommendation or no established option; rationale; departure/arrival range and window; conditions and key trade-offs; stay/exit assessment; assumptions and evidence age; independent verification checklist; alternative and next review. Expand into map and time-series comparison on demand. Regional briefing should identify knowledge gaps and link original sources. No fabricated citations or falsely precise confidence scores. Keep advice distinct from alarm UI.

First Mate consumes accepted voyage intent, preparation tasks, arrival brief and next decision time. Risk/Resilience consumes capability dependencies and contingencies; resource models estimate endurance and reserves. Watchkeeper consumes context read-only; no route steering or lookout substitution. Cruising Companion supplies shore interests and logistics. Weather Intelligence detects material forecast changes and opportunities. Digital Twin maintains yacht-specific state; Digital Pilot maintains environment facts. Avoid duplicate alerts and overlapping ownership by using shared contracts after review.

## 18. Safety, security and degraded modes

Observe and advise only. No vessel control, silent route upload, autonomous distress or change to independent alarm paths. Raymarine/Axiom/Quantum and autopilot boundaries remain unchanged. Proper lookout, official charts/notices, seamanship, independent navigation equipment and skipper judgment remain mandatory. No certification, guarantee of navigability, safe anchorage or safe weather window. Land clearance is not depth or regulatory clearance. Official restrictions and verified hazards cannot be traded for comfort.

| Failure | Required behavior |
| --- | --- |
| Missing/stale forecast or partial horizon | Explicitly mark unassessed portions; no false destination ETA or clearance; suggest review/refresh |
| Unknown depth/restriction/approach | Conditional investigation only; require independent verification |
| Unreviewed extracted claim or conflicting reports | Show provenance and conflict; no promotion to hard navigation facts |
| Forecast or yacht performance changes | Invalidate affected results; compare alternatives, keep last accepted plan identifiable |
| Missing position / wrong timezone / ambiguous destination | Ask for or expose necessary confirmation; do not silently pick |
| Offline, LLM failure, exhausted compute budget | Structured/manual fallback; report incomplete search; independent alarms unaffected |
| Tampered regional pack or malicious source text | Reject invalid pack, preserve previous version; treat text as untrusted data |
| Simulation replay | Clearly labeled and isolated; no operational notifications or equipment commands |

No new operational authority or onboard deployment is authorized by this document.

## 19. Feasibility-first roadmap and candidate slices

Follow [simulation-led validation](simulation-and-validation.md) and the AI-SDLC investment gate. Proposed order is not a change to the canonical roadmap, assignment or schedule. Choose one timeboxed slice with owner-approved budget, stop conditions, independent review and demonstrated utility before expansion.

| Slice | Small independently verifiable outcome | Dependencies |
| --- | --- | --- |
| V1 — Daily passage intent | One structured or natural-language request invokes existing engine and produces an evidence-linked comparison; Ithaca–Preveza fixture | Existing UI/engine contracts, deterministic replay |
| V2 — Crossing window | Sample/refine departure windows and explain wait vs leave with sensitivity; Menorca–Sardinia fixture | Forecast coverage, window and rolling engines |
| V3 — Destination discovery | Curated 20–50 places as a possible eventual pilot dataset; first spike may use 5–10 reviewed or synthetic places | Local catalogue, top-K routing, stay checks |
| V4 — Digital Pilot knowledge | Source-linked regional familiarization and one reviewed directional exposure claim changes ranking | Rights, schema and manual verification |
| V5 — Whole stay | Arrival plus multi-day stay and exit timeline with coverage gaps | Extend stay contract only after review |
| V6 — Multi-day strategy | Compare greedy itinerary with bounded sail/stay/reposition search | Candidate and stay contracts |
| V7 — Standing opportunity | Forecast-run changes trigger deduplicated opportunity review | Weather intelligence |
| V8 — Strategic ocean | Scenario-based anticipatory positioning; uncertainty and coverage clearly exposed | Rolling engine, validated forecast/polar data |
| V9 — Experience learning | Recorded vs predicted and owner-reviewed updates | Twin, recorder/logbook, real data after approved trials |

Recommended initial experiment: one of V1/V2 if priority is reuse, or a very small V3+V4 end-to-end feasibility spike if the primary uncertainty is whether local knowledge improves decisions. For the latter, use a curated Ionian fixture for existing routing coverage and a Cyclades synthetic acceptance fixture for the owner's use case. No extra hardware, agents, global dataset or mandatory LLM. Demonstrate a destination changing rank due to reviewed stay/local knowledge, and a missing claim producing a conditional result. Establish timebox and owner acceptance before coding.

## 20. Acceptance and assurance matrix

| Scenario | Required invariant / evidence |
| --- | --- |
| Menorca crossing | Reproducible search, compare alternatives, why wait, full-passage or explicit partial coverage; slower speed/early deterioration stress |
| Ithaca daily passage | Local date, departure alternatives, verified access constraints, arrival effects and clear no-established-option behavior |
| Cyclades discovery | Generate places, route actual candidates, stay/exit affects ranking; explain rejected/conditional candidates |
| Regional briefing | Source-linked local knowledge, validity and coverage; no invented pilot-book claims |
| Changing exposure overnight | Wind and swell directions handled separately; missing interval unknown |
| Forecast revision | Only material changes prompt review, accepted plan remains identifiable |
| Offshore strategic detour | Compare direct/longer routes under identical scenarios; no unsupported extension beyond horizon |
| Data rights/conflicts | No unlicensed ingestion, unreviewed safety claims or invented facts |
| Offline and stale evidence | No network dependence for cached/manual workflows; clear expiry and failure modes |
| Constraints versus preferences | Known violation cannot be rescued by high comfort, attractiveness or speed |
| Replay and failure injection | Deterministic fixtures; no simulated operational notification, independent alarm performance preserved |

Use existing routing benchmarks and recorder/replay where practical; test timezones, direction wrap-around, datum/units, forecast gaps, candidate truncation, cancellation, input validation, licensing and provenance, contradictory evidence and deterministic results. Measure decision quality with owner walkthroughs, time saved versus manual planning, number of meaningful alternatives, accuracy of explanations, false-confidence failures, compute/memory and data requests. No target numbers are accepted yet; agree measurable criteria and resource budget at G0/F. Independent review precedes integration; at-sea usefulness and safety validation require separate authorization.

## 21. Open design decisions and handoff

- Which first slice best proves practical value without disrupting active work?
- How to choose candidate endpoints and approved chart/official source coverage across regions?
- Which pilot books and datasets may legally be indexed, extracted, stored or distributed? What permissions are needed?
- Which regional pack representation and review workflow is sufficient before considering a knowledge graph?
- How to estimate directional shelter and local effects with appropriate uncertainty and calibration?
- What owner preferences, hard limits, resource reserves and planning horizons should be confirmed?
- What compute and forecast-provider budgets are acceptable, and how to measure search usefulness?
- Which cross-pillar contracts require architecture and safety review?

This specification records product hypotheses from the owner's discussion, not approved implementation scope. Existing routing work and release plan are preserved. No live forecasts were obtained, routing or software tests executed, nautical data imported, or vessel equipment changed. All scenarios are intended for simulation and later independently reviewed trials. Owner approval of priorities and scope, independent design review, and feasibility evidence remain outstanding.
