# SailboatOS product concept

**29 Dec 2026 status:** historical concept and v0.1 reference, not the current development specification. [VISION](../VISION.md), [ROADMAP](../ROADMAP.md) and [integration plan](ux/INTEGRATION-PLAN.md) govern the clean-slate next version. No legacy integration, migration or completion requirement.

> **Vision update (17 December 2026):** The canonical [whole-project vision](../VISION.md) and [strategic roadmap](../ROADMAP.md) expand the original three pillars to five, adding Operational and Cruising & Shore Intelligence and the shared digital twin. This earlier concept remains a technical and historical reference; existing specifications and safety requirements are preserved.

**Status as of 13 December 2026.** The v0 foundation now includes an optional [bench recorder](history.md) and a [simulated voyage comparison](voyage-demo.md). The broader architecture remains proposed. SailboatOS stays observe and advise only. Items that cannot be settled from a desk are marked **[Unverified / check on boat.]**

Updated 13 December 2026 using the complete 12 December handbook (chapters 1–11), the local HR38 implementation and the [Intelligent Watchkeeper](features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) proposal. The original roadmap and v0 catalogue below record the 13 December concept baseline, not the current implementation inventory. For current maturity and remaining work, use the [development schedule](DEVELOPMENT_PLAN.md), [Voyage implementation status](features/voyage-implementation-status.md) and [Watchkeeper specification](features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md).

## Contents

1. [Bottom line](#bottom-line)
2. [Product vision and principles](#1-product-vision-and-principles)
3. [System architecture](#2-system-architecture)
4. [Capability catalogue](#3-capability-and-feature-catalogue)
5. [Safety and operational boundaries](#4-safety-and-operational-boundaries)
6. [Data and integration](#5-data-and-integration-architecture)
7. [Voyage Intelligence and multi-objective routing](#6-voyage-intelligence-and-multi-objective-routing)
8. [Hardware and deployment](#7-hardware-and-deployment-strategy)
9. [Proposed roadmap](#8-proposed-roadmap)
10. [Development guidelines](#9-development-guidelines)
11. [Decisions and open questions](#10-decisions-assumptions-and-open-questions)
12. [Reconciliation with the repository and the HR38](#reconciliation-with-the-repository-and-the-hr38)
13. [Glossary](#11-glossary)

## Bottom line

- The handbook widens SailboatOS from a local alarm and instrument layer into a **whole-yacht, locally capable decision-support system**. It keeps every standing rule: advisory, local-first, certified equipment preserved, deterministic alarms independent of AI, cloud, and internet.
- Its proposed first substantial application is **Voyage Intelligence**: comparing routes by boat performance, wind, waves, currents, forecast uncertainty, crew comfort and workload, safety margins, daylight arrival, and energy, and showing the trade-offs instead of one "best" route.
- The existing v0 is the foundation the handbook asks to preserve. It is a TypeScript/Node stack on Signal K, with deterministic local alarms, a phone-first configurable dashboard, and an append-only JSONL logbook. The handbook's Python modules belong beside it as separate services, not as a rewrite.
- The hardware direction matches [vision-and-jetson-concept.md](vision-and-jetson-concept.md): the Raspberry Pi 4 stays the 24/7 core, and a Jetson Orin Nano Super is a later, switchable candidate that must be validated before purchase.
- Development starts on a laptop. Voyage Intelligence can be prototyped there without AI hardware and without a boat.

## 1. Product vision and principles

SailboatOS helps a cruising skipper plan a passage, understand the boat and anticipate developing situations. Three long-term pillars connect the ten capability areas below.

| Pillar | Skipper’s question | Product direction |
| --- | --- | --- |
| Voyage Intelligence | Where and when should we sail? | Compare routes and departure windows for this boat and crew. First development priority after v0. |
| Vessel Intelligence | How is the boat performing? | Learn from measured sailing performance, energy use, equipment condition and maintenance history. |
| Watchkeeper Intelligence | What needs attention next? | The proposed [Intelligent Watchkeeper](features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) relates traffic to wind, sea state, sail configuration and vessel limits, especially on short-handed offshore watches. |

A change in one area can invalidate advice in another. For example, a wind shift could make a previously considered course introduce a gybe. Watchkeeper should withdraw that suggestion and explain what changed. The skipper retains the watch and makes the decision.

Ten product principles:

1. **Safety first.**
2. **Advisory, not autonomous.**
3. **Local-first resilience.**
4. **Preserve certified equipment.**
5. **Deterministic core, AI at the edge.**
6. **Vessel-specific intelligence.**
7. **Human-readable reasoning.**
8. **Incremental and modular.**
9. **Graceful degradation.**
10. **Data provenance.**

The proposed first substantial application is **Voyage Intelligence**. It evaluates routes across boat polars or measured performance, wind, waves, currents and uncertainty, crew comfort, fatigue and workload, safety margins, arrival timing, and energy constraints. It shows the trade-offs rather than pretending that one route is objectively perfect. See [section 6](#6-voyage-intelligence-and-multi-objective-routing).

These principles agree with the repository's own principles in [README.md](../README.md). Two wordings differ and are aligned in [Reconciliation](#reconciliation-with-the-repository-and-the-hr38): "operating" system, and weather routing that "runs in the cloud".

## 2. System architecture

The handbook describes a layered pipeline:

1. Marine instruments.
2. Signal K and adapters.
3. Ingestion, validation, timestamps, and quality.
4. A normalised vessel and voyage state.
5. The state splits into **deterministic services** (alarms, limits, calculations, rules) and **analytical services** (weather, performance, routing, energy, maintenance).
6. A **decision-support layer**: trade-offs, explanations, confidence, provenance.
7. A **local AI assistant**. It is not a privileged control layer. It calls approved services and never bypasses deterministic safeguards.
8. A dashboard or mobile web UI, and notifications.

The proposed **Watchkeeper Intelligence Engine** sits in the decision-support layer. It reassesses traffic, environmental, sailing and vessel evidence as observations arrive or expire. Its loss must leave local alarms operational. Any future research into supervised or pre-authorised steering requires a separate safety decision and independent deterministic supervision. No such control path exists in v0.

Persistence: SQLite is discussed for early development, behind repository interfaces. Write volume and retention should be evaluated before high-rate time series.

A conceptual Python module layout is proposed: `core`, `weather`, `vessel`, `crew`, `routing`, `optimisation`, `monitoring`, `ai_assistant`. The handbook says explicitly: **do not force-rewrite the existing Signal K data layer and app; inspect and preserve them first.**

Failure isolation is strict:

- An AI failure never disables deterministic alarms.
- Loss of internet never stops local processing.
- A camera failure never affects Signal K.
- A dashboard restart never interrupts certified equipment.

Security: local network by default, and never expose control interfaces to the internet. v0 has no control interface at all.

## 3. Capability and feature catalogue

Ten areas. They are prospective, unless already in v0. The "In v0 today" column is added here.

| # | Area | Handbook content | In v0 today |
| --- | --- | --- | --- |
| 1 | Navigation and voyage awareness | Position, course, SOG, heading, passage planning, route alternatives, ETA, watch handover and log summaries. The certified plotter stays authoritative. | Chart widget (observe-only), logbook v1, Nav page from the layout. No planning or ETA. |
| 2 | Voyage Intelligence and multi-objective routing | Polars, wind, waves, currents, uncertainty, comfort, fatigue, workload, safety margins, daylight arrival, avoidance zones, energy. Pareto or component-level trade-offs, never collapsed into one unexplained score. | [Preveza to Corfu demo](voyage-demo.md) with locally saved scenarios and two synthetic weather runs. Fixed-speed ETA, peak wind and waves, time above chosen limits and weather gaps. |
| 3 | Weather and sea-state intelligence | Ingest and cache forecasts, track age, source and uncertainty, compare forecast with observed onboard conditions, and visually distinguish forecast, observation, estimate, and AI explanation. | Historical baseline: no forecast source at the time. Open-Meteo point routing is now partly implemented; see [current Voyage status](features/voyage-implementation-status.md). |
| 4 | Vessel performance and sailing intelligence | Vessel profile, polars or empirical curves calibrated from real sailing data, actual against expected performance, leeway and current, sail configuration notes, detection of persistent deviation. | Wind dial and apparent-wind alarm. No polars, no performance log. |
| 5 | Collision and floating-hazard awareness | A daylight-first forward marine IP/RTSP camera for floating hazards that AIS and radar do not show. Conservative, sensor-fused warnings with confidence and limitations. Night detection is harder and costlier. Never claim clear water from an absence of detections. | AIS target list and CPA/TCPA highlight. See [vision-and-jetson-concept.md](vision-and-jetson-concept.md). |
| 6 | Crew comfort, fatigue and workload | Motion-exposure proxies, watch schedule and demanding arrival periods, handover summaries. No unsupported medical or psychological claims. Optional and user-controlled. | Nothing. Motion data depends on attitude being on the bus. **[Unverified / check on boat.]** |
| 7 | Energy management | Battery state, voltage, current and charge sources, major-load tracking, energy balance and autonomy, conservation suggestions, accounting for the draw of onboard compute and sensors. Never treat a state-of-charge estimate as a safety guarantee. | House-bank current from the SmartShunt, battery alarms. Per-Renogy paths show "not available". |
| 8 | Technical monitoring and maintenance | Engine and electrical measurements, run time and service intervals, maintenance log, parts and notes, evidence-based trend detection without diagnosing a mechanical fault from a single reading. | Nothing. Engine RPM on NMEA 2000 is unverified. |
| 9 | Local AI assistant | Natural-language questions on current state, explaining route comparisons and alerts, summarising weather, passage, and watch handovers, searching local manuals, checklists and maintenance logs, exploring scenarios through approved deterministic services. Never fabricates sensor values, citations, or actions. | Nothing. Hardware research in [local-llm-hardware.md](local-llm-hardware.md). |
| 10 | Logging, history and learning | Voyage and route history, observed against forecast, polar calibration, energy and maintenance logs, exportable records. Adaptive learning must be inspectable and never silently alter safety limits. | Logbook v1 (append-only, CSV export). Optional bounded SQLite bench history with JSONL export and offline replay. |

## 4. Safety and operational boundaries

- **Fundamental advisory rule.** No autonomous autopilot control. In this repository the parked notes [autopilot-control.md](autopilot-control.md) and [mob-detection.md](mob-detection.md) are separate, explicit, future, opt-in and hardware-armed research topics. They are not default behaviour, and nothing in them is built.
- **Existing equipment stays independent.** The Raymarine Axiom 7 and the Wi-Fi-only Quantum radar are untouched. No interception of the radar Wi-Fi, and no power for a Jetson from the NMEA 2000 backbone.
- **Deterministic and AI responsibilities are split.** Alarms, limits and safety rules are deterministic code. AI explains and summarises.
- **Hazard detection communication.** Say what was seen, in which direction, how old it is, with what confidence, from which source, and with what limitations. No false precision on range. An absence of detection is not a clear path.
- **Alarm hierarchy.** Informational, caution, urgent. An auditable history. AI notices are never styled as certified alarms. In this repository they should also never look like the local alarm engine's alarms.
- **Degraded operation.** Test each of the eight failure cases below independently and in combination.
- **Verification and testing** before onboard use.

| Failure | Required behaviour |
| --- | --- |
| Internet unavailable | Continue local processing and alarms. Show pending deliveries. |
| Forecast provider unavailable | Show cached source and age. Flag expired or unavailable forecasts. |
| Signal K disconnected | Show loss of live data and withdraw dependent advice. |
| Individual sensor missing or stale | Mark affected values and suppress unsupported estimates. |
| Camera offline or obscured | Show lost coverage. Never infer clear water. |
| AI unavailable | Keep deterministic results and alerts accessible. |
| Storage full or database unavailable | Report recording gaps and preserve live alarm processing. |
| Low voltage or shutdown | Indicate loss of service where possible. Revalidate inputs after restart. |

These are design requirements. Verify each on the intended hardware. Physical controls and certified instruments must remain independent.

## 5. Data and integration architecture

- **Signal K** is the marine foundation.
- **MQTT only if justified.** Do not add a second broker merely because it is listed.
- **Data Quality Contract.** Every value carries `value`, `unit`, `source`, `observation timestamp`, `ingestion timestamp`, `validity`, `freshness`, and `confidence`. States are explicit: `valid`, `stale`, `missing`, `invalid`, `estimated`. A missing value is never turned into zero. Internal units are consistent, and true and apparent wind, and magnetic and true heading, are never mixed.
- **SQLite** behind repository interfaces.
- **External forecasts** are cached offline, with clear provenance and expiry.
- **An RTSP camera** is modular.
- **Privacy is local by default.**

v0 already follows the "missing is not zero" rule: a quiet bus shows `--` rather than a fake zero. Signal K itself carries a source and a timestamp per value, which covers part of the contract. Validity, freshness, and confidence states are not yet a formal contract.

## 6. Voyage Intelligence and multi-objective routing

The [multi-region validation plan](features/multi-region-routing-validation.md) establishes three permanent test regions. The Mediterranean remains the primary coastal benchmark, the Baltic stresses archipelago routing, and the Atlantic tests ocean-scale planning. The proposed suite grows from 130 to 550 cases including synthetic controls. Coverage gaps and independent nautical evidence are tracked separately from route quality.

When the direct search grid is blocked by mapped land, the planner tries a wider eight-direction A* search before evaluating weather and timing along the detour. The offline map supports dragging, zooming and searching the initial Corfu catalogue. The [routing engine](features/voyage-corridor-contract.md) accepts eight mandatory waypoints. The original bench form exposes two. Each alternative visits them in order and the selected passage shows estimated passing times. Local place references remain subject to the same land checks as entered coordinates.

The crew can [start with two offshore locations](voyage-demo.md#start-with-your-own-endpoints) entered as coordinates or chosen on the map. A custom search builds a corridor around those points and uses its geometry for coastline checks, weather requests, sailing manoeuvres and forecast replays. The current bench search accepts sections from 0.1 NM and up to 300 NM of combined direct distance. The original Preveza–Corfu demonstration remains available separately.

The [planning workflow prototype](voyage-demo.md#plan-a-passage) generates candidate paths and departure options, checks mapped land using [Ionian, Baltic and eastern Atlantic detail and worldwide Natural Earth coverage](voyage-demo.md#offline-land-screening), applies an optional 0–2 NM shore margin to custom trips and compares trade-offs using either simulation or cached DWD wind and wave forecasts from 21–93 Open-Meteo points. Reviewed coastal and depth constraints, vessel performance and calibrated comfort models remain required for operational route optimization.

Custom trips now use regional coastline data and finer searches near harbour entrances and narrow passages. Depth and approach hazards remain unverified. The [continuous passage planner](voyage-demo.md#continuous-multi-day-passages) supports up to five UTC dates in the interface. The [eastern Atlantic engine](features/voyage-corridor-contract.md#ocean-integration-for-grok) supports ten UTC dates and 1,000 NM in bench tests. Forecast coverage can end earlier. The [departure comparison engine](features/voyage-schedule-contract.md#comparing-departure-windows) evaluates sampled departure times against one forecast and compares time underway, absolute arrival, crew comfort and robustness within a shared arrival allowance. The [rolling ocean engine](features/voyage-rolling.md) compares forecast-backed stages from updated positions and identifies the remaining weather uncertainty. [Stage uncertainty checks](features/voyage-rolling.md#forecast-uncertainty-and-route-robustness) replay weather changes and optional wind ensemble members, separating known breaches from missing coverage. The skipper can compare a more robust alternative within the agreed arrival allowance. The [passage recommendation](features/voyage-recommendation.md) explains the chosen track, quantifies the cost of waiting, flags weather uncertainty and gives conditions for replanning. The [interactive weather planner](features/voyage-schedule-contract.md#step-3-weather-advisories--15-december-2026) also shows review-only routes with exceeded limits and checked-track timing estimates when forecast coverage is incomplete. Full recommendation display is pending. [Unsuccessful searches](voyage-demo.md#when-the-planner-cannot-find-a-route) identify rejected points or the constraints encountered at the furthest search step. The crew can explicitly choose a nearby alternative and rerun the checks. Scheduled stops remain deferred.

The [directional comparison](voyage-demo.md#reading-the-directional-comparison) evaluates incoming wind and wave bearings against each leg's course. It compares headwind exposure separately and gives short-period and oncoming waves extra weight in the crew preference calculation. The [speed models](voyage-demo.md#compare-speed-models) offer fixed speed, sailing only and sailing with motor fallback. An invented bench polar relates true wind speed and angle to boat speed. HR38 calibration remains outstanding.

Optional [tacking and gybing](voyage-demo.md#compare-tacking-and-gybing) adds sailing alternatives between grid points, compares manoeuvre counts and includes estimated turn time in arrival and weather calculations. The map and passage table show the turns. Manoeuvre timing and geometry remain bench assumptions.

Optional [surface currents](voyage-demo.md#compare-ocean-currents) adjust heading, ground speed and forecast sampling times in all three speed models. The crew can repeat the search with the same cached weather to compare routes with and without currents.

The planner highlights [wind against current](voyage-demo.md#wind-against-current) on the selected track and shows the coincident wind, current and wave conditions for review. The optional [crew comfort comparison](voyage-demo.md#compare-crew-comfort) ranks feasible alternatives by sustained and total time outside editable preferences for steepness, encounter period and opposing flow. It retains the wave-only choice and leaves forecast wave heights unchanged.

[Weather sensitivity tests](voyage-demo.md#test-each-route-against-weather-changes) replay shortlisted departures and paths under changes in wind, waves and timing. They report the first failed constraint, missing coverage or the revised arrival and conditions. The scenarios carry no probability estimates and leave the original ranking unchanged.

The optional [wind ensemble comparison](voyage-demo.md#compare-wind-ensemble-forecasts) replays each option with 40 DWD ICON-EU wind members and common wave and current fields. It distinguishes completed, failed and unknown outcomes and summarises arrivals, motor time and crew exposure among completions. These model shares remain uncalibrated.

Crews can also rank every generated candidate within the primary forecast arrival allowance by how many members meet all hard limits. Ties favour completions within crew preferences when enabled, then completions within the arrival allowance. The primary forecast choice remains visible for comparison.

Destination planning should let the crew compare anchorages and marinas for the entire intended stay, choose a preferred stop and a fallback, and eventually route to a reviewed approach for each. The active workflow currently links to [Navily](https://www.navily.com/) for destination review. The earlier Corfu stay prototype is parked while core passage planning takes priority.

**Inputs**

- Vessel: profile, polars or measured performance.
- Weather: wind, waves, currents, uncertainty, forecast age.
- Crew: comfort, fatigue, workload, watch schedule.
- Route: alternatives, constraints, arrival timing.

**Hard constraints and soft objectives are kept separate.**

- Hard constraints: the user's vessel and weather limits, exclusion zones, authoritative navigation restrictions, safety margins.
- Soft objectives: passage time, wave exposure, comfort, crew workload, daylight arrival, sensitivity to the forecast.

**Route evaluation**

1. Generate explainable candidate routes.
2. Sample forecasts by position and expected passage time.
3. Estimate speed from polars or measured performance. Label any baseline assumption.
4. Calculate duration and environmental exposure.
5. Estimate comfort and workload only where models support them.
6. Apply hard constraints and flag violations.
7. Compare feasible routes across the remaining objectives.
8. Present a short list with reasons and uncertainty.
9. Let the skipper adjust priorities and repeat the comparison.

**Explainability contract.** For each route: ETA, conditions, comfort and workload drivers, constraint margins, forecast age and uncertainty, and why each route differs from the others.

**Nine deterministic test scenarios:**

1. Stable wind.
2. Increasing wind.
3. Head seas against following seas.
4. A shorter route with worse comfort.
5. A longer route with better safety margins or comfort.
6. A forecast change between calculations.
7. Missing wind or wave data.
8. Missing vessel performance data.
9. Daylight versus night arrival.

**Deliverable.** On a laptop, load a vessel profile, endpoints or route candidates and a documented forecast fixture. Compare at least two alternatives with ETAs, expected conditions, trade-offs, assumptions and missing data. No dedicated AI hardware is required.

Relation to the roadmap: the existing "Weather routing agent" and "Time-series log" notes are the same track in earlier form. Two differences are reconciled below: the roadmap note lets the agent run in the cloud, and it speaks of proposing route changes underway. The handbook's version is local-first and shows trade-offs. Routing is advice in both.

## 7. Hardware and deployment strategy

- **Laptop first.** Windows 11, WSL2 with Ubuntu 24.04, VS Code, Git, Python, SQLite. The laptop has 16 GB of RAM.
- **Future candidate:** NVIDIA Jetson Orin Nano Super, 8 GB. Validate workload, memory, thermals, power, cooling, and endurance before buying. See [vision-and-jetson-concept.md](vision-and-jetson-concept.md) for the verified power input (9–20 V), 0–35 °C kit rating, and 8 GB memory budget.
- **Local LLM** behind a swappable, model-independent interface.
- **Marine resilience:** 12 V electrical supply, heat, moisture, and storage endurance.
- **Boat core.** The Raspberry Pi 4 (4 GB) bench kit is the planned onboard core. Onboard validation remains open.

## 8. Proposed roadmap

The [dated development plan](DEVELOPMENT_PLAN.md) schedules these capabilities against boat availability. Development uses a bench and simulated data through May 2027, with onboard survey, wiring and setup starting in June 2027 at the earliest. It includes a capacity assumption, release scope and acceptance evidence.

The handbook proposes the following sequence. Existing v0 work overlaps several phases. The numbers describe development order, without certifying completion.

| Phase | Outcome |
| --- | --- |
| 0. Discovery | Map and preserve the existing app, Signal K paths, tests and limitations. |
| 1. Workbench | Reproduce local setup, builds, tests and playback. |
| 2. Vessel state | Show data quality and subsystem health on the dashboard. Test stale, missing and invalid observations. |
| 3. Voyage prototype | Demonstrate a repeatable comparison of two routes as described in section 6. |
| 4. Vessel and crew | Add calibrated performance, motion and workload estimates, limits and forecast sensitivity. |
| 5. Weather and passage | Cache forecasts, compare them with observations and monitor the passage offline. |
| 6. Technical and energy | Track energy balance, maintenance and evidence for abnormal trends. |
| 7. Daylight hazards | Test isolated camera processing and measure misses and false alerts in representative conditions. |
| 8. Local assistant | Ground explanations in validated data. Test missing inputs, unsupported answers and offline use. |
| 9. Onboard integration | Measure compute and power needs, test recovery and coexistence, and conduct supervised trials. |

The [Intelligent Watchkeeper](features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) has its own five phases. Its replay work can build on phases 1–2. Later assessments depend on vessel and environmental evidence. Neither camera deployment nor onboard trials authorise steering. Record assumptions, test results, limitations and a rollback plan for each release. See the [project roadmap](../ROADMAP.md).

## 9. Development guidelines

- Inspect before changing.
- A non-destructive change policy.
- Engineering principles: typed code, testable code, domain logic independent of UI and AI, explicit failures, structured logging, configuration separate from code.
- Safety rules.
- A definition of done.

These match the repository: TypeScript throughout, `npm test` and a type check in CI, JSON config files, and missing values shown as missing.

## 10. Decisions, assumptions and open questions

The handbook has an established-direction table, open product and technical questions, an onboard validation checklist, and a change-control rule: append decisions with date, reason, and alternatives, and mark superseded decisions rather than erasing history. The change-control rule is adopted here.

### Chapter 10 questions the repository already answers

| Question | Answer from the repository |
| --- | --- |
| Reference boat | 1980 Hallberg-Rassy 38, ashore in Greece until spring. The boat file is `packages/boat-config/boats/hr38.json` (JSON, not YAML). |
| Marine data layer | Signal K server 2.38.0. SeaTalk NG comes in through a MacArthur HAT on the Pi later. Victron over Bluetooth with `signalk-victron-ble`. |
| Signal K paths in use | For example `electrical.batteries.house.current`, `electrical.batteries.renogy1.current` to `renogy4.current`, `environment.wind.*`. House current is positive when charging. |
| Is MQTT used? | No. v0 uses Signal K WebSocket, HTTP, and ntfy. |
| Dashboard technology | TypeScript web app (`apps/web`), a mobile-first installable PWA. Freeboard-SK and KIP are the tablet chart options. |
| Language of the core | TypeScript/Node, Node 22 or newer. No Python in the repo. |
| Storage | Logbook entries in `data/logbook/entries.jsonl`. Layouts and the boat file are JSON. No SQLite. |
| Development host | Jani's Windows 11 PC runs the fake boat with `npm run local`. |
| Onboard computer | Raspberry Pi 4 (4 GB), SanDisk High Endurance 64 GB microSD, USB GPS: the ordered bench kit. MacArthur HAT deferred. |
| Navigation equipment | Raymarine Axiom 7, Raymarine Quantum radar over Wi-Fi only to the Axiom, SeaTalk NG, AIS, EV-200 autopilot from the Axiom. |
| House power | 400 Ah LiFePO4, SmartShunt, two 350 W solar panels on Victron MPPT 100/20s, Rutland 1200 wind generator, Renogy DC-DC 60 A. |
| Safety role | Observe and advise. The boat file has `commandedSystems: []`. |

### Still open

- Which measured performance inputs should eventually replace the assumed 5 kn?
- Sources and licences for forecasts, polars, and maritime vision datasets. Forecast sources are compared in [weather-data-sources.md](weather-data-sources.md) (research only).
- Where heavy analysis runs: laptop, a later Jetson, or the cloud when online. The principle is that alarms never depend on it.
- Whether and when SQLite replaces JSON and JSONL for structured history.
- Whether attitude is on the SeaTalk NG bus (needed for comfort and motion proxies, and for camera horizon compensation). **[Unverified / check on boat.]**
- Whether engine RPM and other engine data reach NMEA 2000 (needed for maintenance monitoring). **[Unverified / check on boat.]**
- Which approved read-only sources, if any, can provide radar tracks and pilot feedback? How will Watchkeeper performance be evaluated at sea?

## Reconciliation with the repository and the HR38

### What already exists in v0

From the local project files as of 13 December 2026

- A TypeScript/Node workspace: `apps/web` (the PWA), `services/alarm-engine` (Signal K subscriber, rules, logbook, layouts API), `services/fake-boat`, `services/ntfy-stub`, and `scripts/supervisor.mjs`.
- Signal K ingestion and local deterministic alarms.
- A phone-first configurable dashboard: Home, layout pages, Manage, Configure, Wind, logbook.
- The logbook in JSONL, append-only, with CSV export.
- The HR38 profile in `packages/boat-config/boats/hr38.json`.
- The ordered Raspberry Pi 4 bench kit. The software runs at home on the Windows 11 PC against a playback log.

One correction to a path sometimes quoted: the alarm engine and the ntfy stub live under `services/`, not `apps/`, and the boat file is JSON.

### Decisions

| Topic | Decision |
| --- | --- |
| TypeScript/Node core against Python modules | Keep the v0 Signal K, alarm, logbook, and UI core in TypeScript/Node. Chapters 2 and 9 say to inspect and preserve it. Python fits as separate sidecar services for Voyage Intelligence, weather and polars, and Jetson vision (TensorRT), reading Signal K over WebSocket or HTTP. A Python service failure must not affect alarms. |
| Pi 4 core against Jetson-only | Two tiers, as in [vision-and-jetson-concept.md](vision-and-jetson-concept.md). The Pi 4 is the 24/7 core. The Jetson is a switched candidate for vision and heavier analysis. Laptop-first development comes before either. |
| MQTT | Not used in v0. Keep it out until a multi-process Jetson, vision, or Python setup genuinely needs a bus. Signal K already carries live data and notifications. |
| Storage | JSONL for logbook entries and JSON for layouts and the boat file stay. SQLite behind repository interfaces is a clean future step for Voyage Intelligence scenarios, maintenance logs, and structured history. High-rate time series need a write-volume and retention check first. |
| Autopilot and MOB boundary | Advisory only by default. No autonomous steering. [autopilot-control.md](autopilot-control.md) and [mob-detection.md](mob-detection.md) stay separate, parked, hardware-armed research topics. |
| Cloud routing | The roadmap's weather-routing note says the agent runs in the cloud while the uplink is up. The handbook is local-first. Reconciled as: routing runs on the boat (laptop, or later the Jetson) where it can, and a cloud model is optional, only when online, and never required. Forecasts are cached with provenance and expiry. |
| "Operating" system | Read as decision support and information. SailboatOS does not operate the boat. Steering, engine, windlass, bilge pump, and seacocks stay out of scope. |
| Alarm styling | AI and decision-support notices are visually distinct from the deterministic alarm engine's alarms. |
| 13 December 2026 · Handbook | The complete handbook supersedes the partial summary from 12 December. Section 8 restores the proposed sequence alongside the existing project roadmap. |
| 13 December 2026 · Watchkeeper | Treat integrated watch assistance as a long-term pillar because traffic and sailing conditions interact. Preserve the advisory boundary and keep control research separate. |
| 13 December 2026 · Voyage demo | Use fictional corridors and adjustable constant speed for a repeatable comparison while verified HR38 performance and route data are unavailable. Defer polar-based and geographic evaluation. |
| 13 December 2026 · Passage selection | The owner chose Preveza to Corfu at 5 kn, superseding the fictional corridors. The demo assumes Mandraki as the endpoint and uses approximate itinerary distances with synthetic weather. |
| 13 December 2026 · Weather bench | Keep Windy.com for visual review. Test DWD wind and waves through Open-Meteo in a [separate single-point panel](voyage-demo.md#real-forecast-at-the-ionian-test-point) with a manual refresh and local expiry. The route simulator remains independent until time and location coverage are established. |

### Tensions and caveats found

- **Forecast data needs an uplink.** Forecasts are fetched when the boat is online, then cached. Routing must degrade to "forecast stale or missing", which is one of the test scenarios.
- **Polars are not recorded.** No designer or measured polar for the HR38 is in the repository. Hull dimensions are not in the boat file. Measured polars require verified sailing observations. The bench recorder captures simulated data.
- **Crew comfort needs motion data.** Without attitude on the bus, comfort and fatigue proxies are weak. Keep the handbook's rule: no medical or psychological claims.
- **Energy autonomy figures are estimates.** The SmartShunt state of charge is an estimate. The handbook already says never to treat it as a safety guarantee.
- **Maintenance monitoring needs data sources.** Engine hours and RPM are unverified on the bus.

## 11. Glossary

| Term | Meaning |
| --- | --- |
| AIS | Automatic Identification System. Positions and identities broadcast by equipped vessels. Absence of AIS does not mean absence of an object. |
| AI assistant | The local language-model helper. Explains and summarises, calls approved services, and is never a control layer. |
| Deterministic service | Code whose output follows fixed rules from its inputs: alarms, limits, calculations. |
| Forecast | A prediction from an external weather source, with an age, a source, and uncertainty. |
| Local-first | Works on the boat with no internet. The cloud is optional. |
| MQTT | A lightweight publish/subscribe message protocol. Not used in v0, and added only if justified. |
| NMEA 2000 | The marine data network standard. SeaTalk NG is Raymarine's version of it. |
| Polar data | Boat speed as a function of true wind speed and true wind angle. |
| RTSP | Real Time Streaming Protocol, used by IP cameras. |
| Signal K | The open marine data standard and server that is the bus of SailboatOS. |
| Stale data | A value that is too old to trust, shown as stale rather than as current. |
| Vessel state | The normalised, quality-tagged picture of the boat at a moment. |
| Voyage Intelligence | Multi-objective comparison of routes, with trade-offs explained. |

## Related documents

- [vision-and-jetson-concept.md](vision-and-jetson-concept.md): Jetson and forward-camera floating-hazard concept.
- [local-llm-hardware.md](local-llm-hardware.md): local language-model hardware research.
- [autopilot-control.md](autopilot-control.md) and [mob-detection.md](mob-detection.md): parked research topics.
- [logbook.md](logbook.md): logbook v1.
- [weather-data-sources.md](weather-data-sources.md): historical marine weather source research; partial point-source implementation exists. Broader gridded sources remain proposed.
- [ROADMAP.md](../ROADMAP.md): later work.
