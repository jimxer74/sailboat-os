# SailboatOS — Passage-wide sailplan determination and optimization

**Date:** 19 December 2026  
**Status:** Proposed Voyage Intelligence feature, requested by owner; design documentation, not implementation or operational authorization.  
**Baseline:** main at 16e42f95db390c0f2191302e92ebbcc1b2500920. Selective source and documentation review, no live measurements or tests.  
**Related:** [Vision](../../VISION.md), [Roadmap](../../ROADMAP.md), [AI-SDLC](../governance/AI-SDLC.md), [Voyage wizard](voyage-wizard.md), [schedule contract](voyage-schedule-contract.md), [rolling routing](voyage-rolling.md), [recommendations](voyage-recommendation.md), [comfort](../comfort-score.md), [Yacht Digital Twin](yacht-digital-twin-design.md), [helm-load monitor](autopilot-load-monitor.md), [Risk and Resilience](risk-resilience-emergency-intelligence.md). Extends the separately proposed [Intelligent Voyage and Cruising Strategist / Digital Pilot (PR #5)](https://github.com/jimxer74/sailboat-os/pull/5); does not require that PR to be merged for a first experiment.

## 1. Owner requirement and product vision

A sailplan is determined throughout the passage, taking into account the complete actual sail inventory, skipper preferences, yacht capabilities, physics modelling and polars.

Voyage planning must eventually optimize not just where to sail and when to leave, but **how to sail each part of the passage**. A route is inseparable from the sail configuration used to achieve its predicted performance. Sail selection influences speed, point of sail, VMG, achievable headings, heel, leeway, balance, motion, workload, steering demand, fuel use and the time/location at which the yacht encounters subsequent weather.

Output a coherent passage-wide sailplan, including initial configuration, planned transitions, preparation opportunities, alternatives, conditions that trigger reassessment and explicit unknown stretches. Treat sail configuration as a decision variable within the route and departure optimization, rather than decorating a completed route with a wind-speed-based reefing table.

Example questions:
- Which sails should I expect to use on this crossing, and when should I prepare for changes?
- Can I sail most of the passage using a single simple configuration, even if slower?
- Is it worthwhile setting my light-air sail for the first part, considering the effort to take it down and expected strengthening wind?
- How does a conservative sailplan compare with a performance-oriented plan for the same route?
- Could a different route or departure avoid a difficult sail change at night?
- What is the effect on arrival, comfort and energy if I reef earlier or leave a particular sail stowed?

All recommendations advisory only, with the skipper making and executing decisions. No claim of safety, automatic reefing, sail handling, steering, course upload or change to independent alarm rules.

## 2. Existing foundation and gap

| Existing baseline | Extension |
| --- | --- |
| [HR38 boat profile](../../packages/boat-config/boats/hr38.json) records equipment.rig: mainsail with three reefs, genoa, staysail, drifter, mainsheet traveller and pole-out capability | Versioned inventory of individual sails, geometry, conditions, rigging, compatibility, condition, availability and limits |
| [voyage-polar.ts](../../apps/web/src/voyage-polar.ts) contains a single example polar explicitly labelled invented bench data, or one provided PolarTable | Configuration-specific polar/physics models with coverage, calibration and uncertainty; no assumption the example is HR38 performance |
| [voyage-schedule.ts](../../apps/web/src/voyage-schedule.ts) supports fixed/sail/fallback propulsion, current and weather inputs | Joint stateful sail/propulsion transitions and rescheduling; preserve current generic planning mode |
| [voyage-manoeuvres.ts](../../apps/web/src/voyage-manoeuvres.ts) and existing route constraints | Distinguish sailing manoeuvres from sail handling; account for state-dependent feasibility, time, workload and exposure |
| [watchkeeper-advisory.ts](../../apps/web/src/watchkeeper-advisory.ts) includes skipper-declared SailState: mode, main down/full/R1/R2/R3, genoa off/full/reefed, staysail, drifter, poledOut, origin | Shared observed state adapter and planned sail configuration model; do not silently expand or reinterpret the existing contract |
| [helm-load.ts](../../apps/web/src/helm-load.ts) uses sail-plan-keyed baselines and advisory options | Compare expected vs observed heel/helm/current and calibrated load, without changing its safety boundaries |
| [comfort-score](../comfort-score.md) and route comparison | Include sailplan-specific motion/balance evidence where available, time and workload; separate existing comfort scoring from hard limits |
| [rolling routing](voyage-rolling.md), uncertainty and forecast-run comparison | Update candidate sail schedules as conditions/actual progress change |

Current forecast documentation notes gusts not available in the route contract; verify actual coverage before using gust forecasts. Current legs carry midpoint and peaks, not every weather sample. A route-wide sail schedule must sample relevant positions/times, preserve extremes and gaps, and not treat a midpoint as all conditions. Existing code and fixtures remain intact until an approved slice changes them. No claim of validated sail-specific HR38 polars or onboard sail measurements.

## 3. Complete sail inventory and rig capability model

Maintain a boat-specific, extensible inventory of actual sails, not a generic yacht-type catalogue. Stable sail IDs allow several sails of the same type with distinct performance, condition and usage limits. Include storm and light-air sails only if confirmed aboard; no inference that the HR38 carries a spinnaker, code zero, storm jib or trysail.

For each sail record:
- ID/name, type, cut, area, dimensions (where measured), material and condition, acquisition/service dates.
- Availability (on board, stowed, rigged, deployed, unavailable, damaged, unknown), current reef/furl state and supported reef states, valid handling configurations.
- Required rig/support equipment: stay, furler, halyard, sheets, pole, track, attachment and crew requirements, compatibility with other sails and relevant equipment condition.
- Reviewed use envelope: wind reference (true/apparent), wind-angle sectors, sustained/gust conditions, other environmental/handling constraints, source and uncertainty. Manufacturer/sailmaker information and skipper-approved limitations are distinct from estimated model performance. Unknown is not unlimited.
- Performance model reference (polar/physics model, coverage and revision), uncertainty and measured history.

Yacht model: measured or sourced hull dimensions/displacement/loading, ballast and righting-moment data where available, rig geometry, sail plan, aerodynamic center of effort, lateral resistance, rudder/steering capability, stability/load constraints, equipment condition and motion/performance history. Avoid fabricating hull dimensions absent from current HR38 profile. A simplified model is not a structural or stability certification.

### HR38 initial inventory (recorded, not surveyed)

| Component | Existing record | Required additional information |
| --- | --- | --- |
| Mainsail | Full, R1, R2, R3, down | Area and geometry at each reef, reviewed envelopes, reef handling constraints |
| Genoa | Full, reefed, off | Actual area, supported furling states and efficiency, rig constraints |
| Staysail | Present | Geometry, stay/furler arrangement, compatibility and handling |
| Drifter | Present | Geometry, applicable wind/angle envelope and handling constraints |
| Pole-out capability | Present | Eligible headsails, pole and rig constraints, deployment and removal |
| Mainsheet traveller | Present | Balance/trim options; no autonomous operation |

The complete inventory is owner-maintained and reviewed; configuration generation only includes compatible, available combinations. A recorded sail is not automatically suitable in all forecast conditions. Unknown dimensions, condition or limits remain visible. Manual additional sails and configuration combinations require explicit owner review.

## 4. Sail configuration and transition model

A configuration is an immutable combination of individual sail IDs, reef/furl states, tack/side, poled-out or other support arrangement, and propulsion mode (sailing, motorsailing if explicitly modeled, motoring, unknown). Optional modeled trim/balance settings can be recorded only where useful. Distinguish the plan from skipper-confirmed observed state; predictions never overwrite what is actually deployed.

Use a compatibility graph or reviewed allowed configuration list. Exclude impossible combinations and missing/failed equipment. Do not assume arbitrary percentages of furling are equally efficient. Discrete reef/furl states suffice initially.

A transition is an explicit action between states: reef/unreef, furl/unfurl, hoist/lower/change sail, deploy/remove pole, tack/gybe, switch propulsion where permitted. Each has preconditions, expected duration/range, possible temporary reduction of propulsion, crew/deck workload, handling/weather limits, sequence dependencies, and review requirements. No invented operational step-by-step procedures; link reviewed skipper procedures where available.

Changing directly from one state to another may be impossible without intermediate states. Tack/gybe changes are not automatically sail inventory changes; avoid double-counting maneuver duration and workload. A skipper may lock a configuration for a leg, declare a sail unavailable, restrict transitions or specify current actual state. Unknown starting state makes the initial transition conditional; never assume bare poles from default placeholder values.

## 5. Performance modelling: configuration-specific polars

A conventional single boat polar maps true wind speed and angle to expected boat speed through water. For this feature use a family of models keyed by sail configuration and boat/loading revision:

    STW = polar(config, TWS_water, abs(TWA_water), model_revision)
          adjusted by reviewed sea-state/loading/calibration model

A model may also return achievable heading/leeway, heel, helm demand and uncertainty if separately supported. Do not infer these from speed alone. Preserve current PolarTable interpolation behavior for legacy calls. Define model axes, units, wind frame, interpolation and valid domain explicitly; distinguish zero performance from missing coverage. No silent extrapolation, no sail choice based on invented polar values. If an aggregate optimal-sail polar is supplied, do not misrepresent it as the performance of each sail.

Performance model provenance hierarchy: measured/config-specific data and validated sailmaker/VPP models where available; reviewed physical/empirical estimates with explicit limitations; synthetic fixtures only in simulation. No one source is automatically trustworthy without checking applicable loading, condition and measurement assumptions.

Per-configuration polars can be represented as sparse tables or parametric surfaces. Interpolate within reviewed coverage. Reef/furl performance is not simply full-sail speed multiplied by sail area; hull resistance, balance, aerodynamic efficiency and sea state change nonlinearly. Where a configuration lacks data, mark it unassessed or use a clearly reviewed bounded estimate with reduced confidence. Preserve a generic-polar planning mode without claiming a complete optimized sail schedule.

## 6. Physics and Velocity Prediction Program (VPP) direction

Long-term model should connect sail aerodynamics, hydrodynamics and equilibrium rather than rely solely on lookup tables. Separate a calibrated offline model generator from a lightweight onboard evaluator; full VPP need not run at every route step.

At each candidate speed, heading and configuration:
- Determine apparent wind from the wind and yacht velocity vectors in a consistent reference frame. For ground-referenced meteorological wind use ground velocity; for water-referenced true wind use water-relative velocity. Convert wind-from to velocity-toward before vector operations; derive angle relative to heading, not COG. Current is added to water-relative motion for ground track once, not twice.
- Estimate aerodynamic drive, side force and heeling moment from apparent wind, configuration geometry, force coefficients, interactions and reviewed valid ranges. Generic dynamic pressure q = 0.5 * rho_air * V_apparent^2; force scale q * effective area * coefficient. This is a modelling relationship, not an actual structural load estimate.
- Estimate hull/appendage resistance, side force and leeway, wave-added resistance and steering effects with available yacht-specific data.
- Solve approximate equilibrium of drive vs resistance, lateral forces and heeling vs restoring moment; where data supports it evaluate yaw balance and steering effort. Convergence, physical consistency and domain coverage are explicit. If equilibrium unavailable, return unknown/infeasible as appropriate, not a fabricated speed.
- Produce configuration-specific speed surfaces and optional heel/leeway/helm proxies with uncertainty. Distinguish quasi-steady averages from dynamic roll, slamming, gust and rig loads. No claim a simple VPP establishes seaworthiness, sail/rig strength or safe heel limits.

The required actual HR38 hull, displacement/load, rig and sail data are not yet established. Begin with discrete reviewed illustrative or supplied polars and calibrated observations; progressively add physical corrections after evidence. Avoid CFD or a complex dynamic simulator until decision value is demonstrated. Treat model-derived envelopes separately from approved equipment/crew constraints. Never substitute predicted equilibrium for sailmaker/owner-reviewed operating limits.

## 7. Skipper and crew preference model

Separate hard operating constraints from optimization preferences.

| Constraint or preference | Example (user-configurable; not default limits) |
| --- | --- |
| Sail availability / compatibility | Exclude drifter or damaged sail; require verified pole configuration |
| Handling constraints | Specific transitions only with available crew, sea room, daylight or suitable conditions |
| Reviewed sail envelopes | Sustained/apparent/gust constraints from reviewed evidence, not LLM inference |
| Passage constraints | Existing wind/wave/daylight, route, arrival, reserve and equipment limits |
| Workload preference | Minimize sail changes, tacks/gybes and foredeck work |
| Conservative preference | Prefer larger reviewed margins, earlier preparation and simpler configurations |
| Performance preference | Maximize VMG or minimize total elapsed time within hard limits |
| Comfort preference | Reduce heel, motion, weather helm, continuous discomfort |
| Energy preference | Reduce steering demand, motoring and unnecessary equipment usage |
| Night preference | Avoid optional changes at night; do not prohibit necessary safety action or ignore required changes |
| Current/locked sailplan | Stay with existing configuration if feasible or compare a locked configuration |

Preference profiles might be conservative singlehanded, balanced cruising, performance-oriented or user-defined. These are comparison modes, not assumed user choices or permissions to sail outside limits. Crew experience, fatigue/workload and capability need explicit confirmation where material. Avoid adding many UI settings prematurely. Show why a configuration was excluded or retained; do not silently relax hard limits, even when no alternative qualifies.

## 8. Joint route, time and sailplan optimization

The sailplan and route are coupled: sail selection changes speed, heading feasibility and arrival time at every subsequent weather field. A post-processing pass using a fixed route ETA can produce internally inconsistent results. Long-term optimize them together, or iterate to a verified consistent schedule.

State at a route search node: position/corridor index, absolute time, sail configuration, tack/heading, propulsion mode, resource estimates, cumulative work/exposure and relevant constraint state. Edge choices: feasible navigation leg under a selected configuration, tack/gybe, sail transition, wait or permitted propulsion alternative. Edge evaluation samples weather/current along the actual predicted track and interval, checks geometry and independent navigational evidence, computes speed/VMG, durations, workload and resource effects, and propagates uncertainty.

Candidate search:
1. Snapshot confirmed position/intent, yacht configuration, forecast versions, inventory, preferences and current sail state.
2. Enumerate only reviewed compatible configurations and possible transitions. Evaluate local conditions and valid model coverage, including gust data where present; unknown gust/envelope evidence must not imply clearance.
3. For each configuration/heading, calculate speed through water, leeway if supported, ground progress/current, time, exposure and other objective metrics.
4. Include transition time and its effects on position, drift and subsequent weather where modeled. A transition that requires sea room or particular conditions must be checked, not assumed feasible.
5. Propagate updated arrival times, evaluate subsequent segments and enforce the complete weather horizon/route constraints. Preserve route/sail schedule consistency after any replan.
6. Retain a bounded set of non-dominated alternatives; prune only when state, time, configuration, resources and future options are comparable. Report search truncation or cancellation.

For MVP, dynamic programming over a small fixed corridor and discrete configuration/time states with synthetic polars and transition costs. For joint routing, extend existing search with configuration state, bounded beam/label-setting or other validated method; do not replace the proven geometry/corridor checks. Compare with existing single-polar engine and a fixed-configuration baseline. A fixed-route optimization is a useful first slice but must re-integrate timing/weather, not reuse an inconsistent ETA. Bound runtime/memory and candidate counts, profile on Pi before expansion. No global optimum claim for a truncated search.

Hard constraints first: reject known violations; critical missing evidence yields conditional/unassessed alternatives, not selected clearance. Objectives include elapsed time/VMG, sailing fraction, comfort, heel/helm proxies where supported, workload, transitions, energy/fuel and robustness. Avoid opaque scores; expose raw trade-offs. Preserve no-departure/wait/replan as alternatives. Existing forecast-backed partial-route semantics remain; no sailplan or ETA asserted beyond valid coverage.

## 9. Sail change timing, transition cost and anticipation

Optimize the whole sequence, not the fastest configuration at each individual sample. Frequent sail changes can consume time, expose crew to unnecessary workload and reduce robustness.

Use transition penalties and constraints derived from reviewed handling estimates, minimum useful dwell/hysteresis for optional switches, future weather and alternative configuration coverage. A slightly slower current setup may be preferable if a change provides only a brief advantage before conditions reverse. Minimum dwell must never block a necessary reduction or other safety review.

Look ahead to deteriorating conditions, point-of-sail changes, darkness, arrival preparations and crew availability. Identify preparation windows, decision deadlines and alternative conditional branches. Planned transition timing is a forecast-based review window, not an instruction to reef at a fixed clock time regardless of actual wind, sea room or equipment. Reassess observed conditions, skipper intent and handling constraints before execution. Preserve state between legs; avoid unrealistic repeated hoist/douse cycles caused by forecast interpolation or oscillating thresholds.

## 10. Passage-wide sailplan output and user experience

Extend each Voyage candidate with a time/position-linked sailplan and summarized alternatives. Map segments or timeline show planned configuration, TWS/TWA, expected STW/VMG, applicable forecast coverage, review windows, workload and rationale. Keep actual/confirmed sail state visibly separate. Display changes in weather, point of sail and expected benefits; expand evidence and constraints. An uncertain or unassessed interval is a visible gap, not an implicit continuation.

Illustrative 24-hour fixture, synthetic conditions and configurations (not HR38 sail limits or actual advice):

| Stage | Simulated conditions | Hypothetical candidate configuration | Reason / decision |
| --- | --- | --- | --- |
| Departure–hour 5 | Light broad-reaching wind | Full main + drifter, if verified compatible | Compare performance benefit vs handling effort |
| Hour 5–11 | Moderate reaching wind | Full main + genoa | Transition only if reviewed conditions and crew permit |
| Hour 11–18 | Strengthening wind | R1 main + reviewed reduced genoa | Earlier review window before predicted deterioration |
| Hour 18–24 | Stronger/change of angle | R2 main + staysail if verified suitable | Compare conservative margin and fewer later changes |

Times and sequence are invented for a test fixture; not actual sailing recommendations, compatible combinations or approved envelopes. A planner must not assume these choices merely because the sails exist. Other candidate: keep full main/genoa in the initial interval and avoid drifter handling where within reviewed limits, then choose later feasible states; compare total elapsed time, workload and resource outcomes. Where no reviewed configuration qualifies, report no established sailplan.

UI proposed:
- Sail inventory in boat/Twin settings; compact voyage preference selector and optional exclusions/lock.
- Step 3 route cards include sail fraction, expected sail configurations, number of changes, preparation/handling concerns, coverage and uncertainty.
- Expandable timeline tied to route geometry; compare alternative sailplans even for same destination.
- Underway First Mate brief of upcoming review/preparation and observed-versus-planned state, not commands.
- Show which data/model revisions the result used and whether generic/estimated/sail-specific.

## 11. Dynamic replanning and robust alternatives

Before departure and underway, refresh candidate sailplans using actual position/time, confirmed current sails, forecast run, observations, equipment condition and skipper preference updates. Retain the accepted plan and explain changed intervals; never silently replace actual state or accept a new plan for the skipper. Invalidate outdated results and suppress stale advice. Avoid nuisance notifications; report material changes and necessary review.

Scenario analysis includes earlier/later weather onset, wind direction/speed changes, gust uncertainty, wave conditions, slower/faster performance, missing or damaged sail, unavailable crew, transition delay and forecast expiry. Distinguish deterministic sensitivity from true ensemble members; do not infer probability of safe operation. Evaluate whether a simpler configuration sequence remains viable across scenarios; show branches and the earliest review point. Use same snapshot and constraints for comparing alternatives. If route forecast coverage ends, show remaining sail schedule as unknown or clearly hypothetical scenario, not a precise full-passage plan.

## 12. Cross-capability integration and learning

- Yacht Digital Twin owns inventory/configuration, availability, provenance and reviewed model revisions.
- Voyage owns candidate route/time/sail schedule, evaluation and accepted plan.
- Watchkeeper retains actual skipper-confirmed SailState and its independent advisory logic; compare planned and observed state without overwriting either. No automatic steering/sail control.
- Helm-load monitor supplies evidence on sustained weather helm, heel and pilot current where verified; use it to calibrate balance/load proxies and compare alternatives, not invent precise current predictions.
- Resource Endurance ([PR #6](https://github.com/jimxer74/sailboat-os/pull/6), unmerged proposal) consumes modeled steering demand, time, motor hours, generation and uncertainty; no dependency for first MVP.
- First Mate schedules reviewed preparation opportunities and workload conflicts, shows why next change is proposed and asks for confirmation where needed.
- Weather and Risk provide forecast validity, changed conditions, constraints and capability failures. No alarm dependency on Sailplan.
- Recorder/logbook capture actual configuration changes, measured STW/SOG/heading, TWS/TWA/AWS/AWA references, weather, motion, helm, pilot draw, loading and user feedback.

Learning: align observed performance with confirmed configuration intervals; exclude transitions, motoring, unreliable sensors and incomparable conditions unless separately modeled. Distinguish speed through water from SOG; account for current, leeway and calibration. Build configuration-specific samples, fit transparent corrections/polars, hold out validation periods and report prediction error and coverage. Avoid learning an envelope from a single successful use, unsafe experience or fastest observed speed. Changes to reviewed limitations require explicit owner/qualified review; model revisions invalidate affected plans. No automatic safety-limit adjustment.

## 13. Proposed contracts and architecture

Use portable deterministic TypeScript calculation core, consistent with existing runtime proposal [PR #7](https://github.com/jimxer74/sailboat-os/pull/7); no dependency on unmerged ADRs. Keep existing browser planner behavior until authorized extraction or additive integration. Heavy search runs bounded/cancelable in browser worker or backend worker where evidence justifies. AI optionally interprets request/preferences and explains deterministic results, never sets sail envelopes or fabricates polars.

| Logical record | Essential fields |
| --- | --- |
| SailInventory / SailItem | stable id, type, attributes, supported states, availability, rig requirements, limits and provenance |
| YachtPerformanceRevision | configuration, loading, hull/rig/physics inputs, model versions, coverage, validation |
| SailConfiguration | deployed sail ids, reef/furl/arrangement, tack/propulsion, compatibility revision |
| SailTransition | from/to state, requirements, duration/workload estimates, constraints, evidence |
| PerformanceSample | environmental vectors/reference, config, speed/heading/leeway/heel/helm where supported, quality |
| SailplanIntent | current confirmed state, allowed/excluded inventory, locked states, hard constraints and preferences |
| SailplanSegment | time/geometry, config, conditions/coverage, predicted performance, assumptions, review/transition references |
| SailplanResult | snapshot/revisions, candidate route, schedule, totals, objectives, uncertainty, exclusions and alternatives |
| SailplanReview | changed observations, suggested review window, rationale, current/accepted/actual distinction |

Use versioned typed schemas and stable IDs, units, timestamps and explicit origins. Existing Signal K unit/frame conventions must be checked for each source. Preserve actual observed state as authoritative only to the degree confirmed; unknown is distinct from off/down. Plans are advisory application state, no write to marine control paths. Existing alarm engine never imports Sailplan or relies on it.

## 14. Incremental implementation and feasibility gate

Proposed sequence, not approved scope, dates or assignments:
1. **S1 — Fixed-corridor sailplan feasibility slice:** small reviewed/synthetic inventory with 3–5 compatible configurations, explicit per-configuration polars and envelopes, one synthetic forecast, initial state and change costs. Deterministic time integration and bounded sequence search; compare fixed-config, fastest-feasible and low-workload alternatives. Output a timeline, why transitions occur, consistent ETA/unknown gaps. No VPP, new hardware, mandatory LLM, service rewrite or sensor installation.
2. S2 — Versioned actual HR38 inventory and skipper preferences; validate rig compatibility/envelopes and data gaps manually.
3. S3 — Joint route/departure/configuration search; preserve geometry, safety constraints, uncertainty and existing route behavior; benchmark against legacy search.
4. S4 — Planned vs confirmed underway state, rolling update and First Mate review windows.
5. S5 — Per-configuration empirical calibration from reviewed observations and helm/comfort/resource evidence.
6. S6 — Physics/VPP-derived polar generation and calibrated corrections, when sufficient actual yacht/sail data exists.
7. S7 — Robust joint optimization with workload/daylight/resource coupling and multi-stage alternatives.

First investment gate: demonstrate that the small sequence optimizer identifies a materially useful decision not captured by a static polar (e.g. skip a short-lived light-air configuration when change costs dominate, or anticipate change before a reviewed handling window closes), preserves constraints and produces understandable evidence. Agree timebox, scope, permitted files, benchmarks, independent reviewer and stop criteria with owner before implementation. Reuse current fixtures and [simulation-led validation](simulation-and-validation.md). Do not build the complete model or large multi-agent effort before proof.

## 15. Acceptance scenarios and invariants

| Test | Expected outcome |
| --- | --- |
| Constant conditions | One compatible configuration retained when no benefit to change |
| Short favorable interval | Transition cost may make simpler plan preferable; compare baseline |
| Sustained wind/angle evolution | Multi-stage sail schedule with consistent position/time/weather |
| Reef/config-specific polar | Different performance influences ETA and downstream conditions |
| Sail unavailable or incompatible | Excluded, explicit rationale; no invented inventory |
| Unknown envelope / missing gust data where required | Conditional/unassessed, no false clearance |
| No valid configuration | No established sailplan; report limiting constraint and alternatives |
| Night/deck-work constraints | Prefer feasible earlier preparation; no suppression of safety review |
| Tack/gybe and configuration transition | Time/workload counted once, correct state progression |
| True/apparent wind and current frames | Unit/vector tests, no double-counted current; heading distinct from COG |
| Sparse polar or failed equilibrium | Explicit unknown/invalid, no unbounded extrapolation |
| Forecast expiry / partial horizon | Verified interval only, no unsupported destination ETA/sail schedule |
| Skipper preference changes | Different ranking only within hard constraints |
| Rolling state divergence | Actual state confirmed, plan revision separate, stale advice withdrawn |
| Repeatability and bounded load | Deterministic fixtures; cancellation; no monitoring impact in reviewed runtime test |
| Legacy planner / alarm regression | Existing planning mode and independent alarms preserved |
| Simulation isolation | No live notifications, equipment commands or operational state writes |

Owner walkthroughs: compare manual sail planning effort, clarity of sequence and timing, usefulness of alternative plans, sensitivity to uncertain models, workload and ability to understand why a suggestion was withheld. Measure prediction error only against appropriate observed or analytic fixtures. No numeric acceptance thresholds approved yet.

## 16. Open decisions and safety handoff

- Confirm complete actual inventory, sail dimensions/reef areas, condition, allowed combinations, rig/handling arrangements and applicable envelopes with skipper/sailmaker or qualified technical review.
- Obtain valid hull/loading/rig/stability and performance evidence before claiming yacht-specific physical predictions.
- Determine appropriate true wind frame, forecast gust and directional coverage, live sensor calibration and model uncertainty.
- Confirm preferences and constraints without imposing generic reef thresholds; define usable workload and transition cost model.
- Select first fixed-corridor fixture and verify existing engine extension points, performance budget and shared-contract review.
- Determine whether a postprocessed consistent time search suffices initially or joint route-state search is needed for measured value.

No live weather, actual sail limits, measured polars, physical modelling results, code changes or vessel trials were produced in this documentation task. All numeric/time examples are synthetic. Preserve current independent equipment, alarms, proper lookout and human authority. Never rely on SailboatOS for actual sail changes without independent seamanship, observed conditions, equipment limitations and skipper judgment. Documentation approval is not approval to implement, merge, operate or automate controls.
