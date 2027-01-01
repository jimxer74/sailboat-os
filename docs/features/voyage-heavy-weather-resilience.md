# SailboatOS — Voyage hazard intelligence, gusts and heavy-weather resilience

**Date:** 19 December 2026  
**Status:** Proposed Voyage Intelligence feature requested by owner; documentation only, not implementation authorization, a vessel safety assessment, or an approved heavy-weather procedure.  
**Baseline:** main at 16e42f95db390c0f2191302e92ebbcc1b2500920. Selective source/documentation inspection and public forecast-field reference check. No live forecasts, vessel measurements, model calculations or software tests.  
**Related:** [Vision](../../VISION.md), [Roadmap](../../ROADMAP.md), [AI-SDLC](../governance/AI-SDLC.md), [rolling routing](voyage-rolling.md), [schedule](voyage-schedule-contract.md), [recommendations](voyage-recommendation.md), [comfort](../comfort-score.md), [Weather Intelligence](proactive-weather-intelligence.md), [Yacht Digital Twin](yacht-digital-twin-design.md), [Risk and Resilience](risk-resilience-emergency-intelligence.md), [simulation-led validation](simulation-and-validation.md). Complements separate unmerged [Voyage/Digital Pilot proposal #5](https://github.com/jimxer74/sailboat-os/pull/5), [Resource Endurance #6](https://github.com/jimxer74/sailboat-os/pull/6), [Runtime ADRs #7](https://github.com/jimxer74/sailboat-os/pull/7) and [Sailplan Determination #8](https://github.com/jimxer74/sailboat-os/pull/8). No dependency on their unmerged interfaces for a first experiment.

## 1. Owner requirements and objective

Identify potentially dangerous conditions throughout each candidate passage using weather, sea state, yacht capabilities, polars and physics-informed modelling. Clearly communicate potentially severe outcomes such as knockdown, broach, pitchpole or capsize. Evaluate when heavy-weather contingency strategies and equipment, including conventional drogues, series drogues or sea anchors, may need to be considered. Stress-test actual conditions substantially worse than forecast, explicitly including sustained wind +10 kn, to preserve margins and alternatives rather than rely on forecast accuracy.

The owner additionally emphasized that the existing weather model does not include gusts and that gusts are very important, not merely sustained wind. **Gusts are a first-class forecast, planning, sailplan and stress-test input. Closing this gap is an early priority.** A sustained-wind-only forecast must not be presented as a complete assessment of wind exposure.

The planner answers: what could become dangerous, where, when, why, under which scenario, and to which yacht capability? What is unknown? What changes to departure, route or sailplan could avoid exposure? When should preparations or contingency readiness be reviewed? Is an independently verified fallback available and practicable?

Prevention, conservative planning and preservation of options precede last-resort recovery. A drogue or sea anchor is not justification for selecting an otherwise unacceptable passage. No software declaration of a safe passage, prediction of a specific knockdown/capsize event, or autonomous equipment action.

## 2. Current baseline and gaps

| Existing foundation | Extension |
| --- | --- |
| [ionian-forecast.ts](../../apps/web/src/ionian-forecast.ts) requests ICON Global wind speed and direction, GWAM wave height/direction/period and optional current and ICON-EU wind ensemble; no gust request found | Add actual gust field, units, interval, model/run provenance, cache/coverage and explicit unknown state |
| [Comfort](../comfort-score.md) documents peakGustKn as a placeholder and missing forecast gusts | Populate only from valid gust evidence; separate sustained and gust extrema and constraints |
| [Rolling routing](voyage-rolling.md) documents one-at-a-time +/-5 kn wind, +/-20 degree direction, +0.5 m waves, weather 2 h earlier; optional 40 paired ICON-EU wind members, shared waves/current | +10 kn stress, gust stress, coherent compound scenarios, margin vector and contingency comparison |
| [Robustness](../../apps/web/src/voyage-robustness.ts) | Fixed-plan vulnerability and separately evaluated feasible adaptations |
| [Sea-state comfort](../../apps/web/src/voyage-comfort.ts) uses deep-water steepness, encounter frequency and wind-against-current against comfort preferences | Separate reviewed hazard indicators, constraints and evidence gaps; comfort limits are not physical safety thresholds |
| [Polar](../../apps/web/src/voyage-polar.ts) default is explicitly invented bench speed table | Configuration-specific performance and verified susceptibility evidence; no capsize prediction from speed |
| [HR38 profile](../../packages/boat-config/boats/hr38.json) and sailplan proposal | Actual loading, rig, sails, stability, steering, contingency inventory and compatibility evidence |
| Risk/Resilience and QRH concept | Exposure intervals, barrier readiness, decision deadlines and reviewed procedure links |

Current HR38 profile does not record measured hull dimensions. It records mainsail with three reefs, genoa, staysail, drifter and pole-out capability. No verified drogue/sea anchor inventory or vessel-specific loaded stability and dynamic response model was found in that profile. Do not infer their existence or applicability. Existing route leg midpoint/peak data are not complete time-series exposure evidence. No live API request or model coverage test was run.

## 3. Gust-aware weather acquisition — early priority

Open-Meteo [forecast API](https://open-meteo.com/en/docs) and [DWD ICON API](https://open-meteo.com/en/docs/dwd-api) document wind_gusts_10m as a preceding-hour maximum at 10 m. This is a concrete candidate addition to the existing downloader, not a confirmed response from the currently selected ICON Global run at marine route points. Verify actual model/region/run support, returned units, timestamps, nulls and licensing before adoption. The [ensemble API](https://open-meteo.com/en/docs/ensemble-api) lists gusts but availability for the current model/member selection remains to be tested.

Proposed end-to-end implementation:
1. Request gusts alongside sustained wind and direction from the same model/run when supported. Keep source fields distinct; if an alternative model supplies gusts, label mismatched model/run/resolution explicitly. Never silently substitute sustained wind or a guessed multiplier.
2. Validate returned units, interval semantics, model and coverage; normalize consistent units and UTC validity. Preserve nulls, invalid values, inconsistency flags and spatial/time gaps. A gust maximum below an instantaneous sustained value may reflect different sampling windows or invalid/incompatible data; review, do not blindly clamp or discard.
3. Version forecast schema/cache. Old caches without gusts remain usable only for clearly limited sustained-wind workflows; do not claim gust coverage. No silent default zero, no assumption all ensemble members have gust forecasts.
4. Sample gust maxima conservatively across the forecast intervals intersecting route exposure; avoid smoothing short maxima out via ordinary temporal interpolation. An hourly maximum has no exact intra-hour event time, duration or direction; do not treat it as continuously sustained or extrapolate an exact gust location/time. Spatial grid resolution may miss local gusts, squalls and convection.
5. Propagate separate peak sustained wind, peak gust, coverage, gust excess (where temporally comparable), gust-related findings and affected intervals to leg/route, wizard, rolling, comparison, sailplan and First Mate outputs. Optional gust limit is independent of sustained limit and owner/qualified-reviewed. Missing required gust evidence produces conditional/unassessed status, not passing.
6. Verify forecast and observed gust definitions, anemometer sampling/window, apparent/true reference, height and motion corrections; compare comparable observations and predictions only. Live peaks must not be presented as forecast verification if averaging windows differ.

Sustained wind informs performance, prolonged loading, generation and weather exposure. Gusts inform transient loading, sail envelope, heel and steering concerns. They must not be conflated. The modelled gust is not a guaranteed maximum possible wind. Capture official marine warnings, local acceleration/squall/convective uncertainty and source resolution separately. No inferred gust direction or duration without evidence.

Illustrative physics: aerodynamic dynamic pressure q = 0.5*rho*V_apparent^2. At equal density, apparent wind speeds of 25 and 35 kn have a pressure ratio (35/25)^2 = 1.96. This illustrates why gusts matter; it does not calculate actual sail/rig load, heel or knockdown threshold. Coefficients, area, orientation, vessel response and duration also matter. Forecast true wind is not automatically apparent wind.

## 4. Hazard taxonomy and physical mechanisms

Maintain individually identifiable hazards and plausible outcomes, not a universal danger score.

| Hazard / possible outcome | Contributing factors to investigate; not validated thresholds |
| --- | --- |
| Excessive heel / wind-induced knockdown | Apparent sustained/gust wind, sail configuration, restoring moment, loading and crew capability |
| Wave-induced knockdown / capsize | Breaking-wave exposure, relative direction, loaded stability, roll response, watertight integrity |
| Broach / directional control loss | Following/quartering sea, surf acceleration, yaw/rudder authority, sail balance, steering and fatigue |
| Bow burying / pitchpole | Following/steep seas, surfing, bow buoyancy, pitch dynamics, loading and speed; not predictable from polar alone |
| Severe rolling / possible resonant response | Encounter period/direction, natural roll response, damping and stability variation; verified dynamic model needed |
| Slamming, green water and structural/rig damage | Short steep or breaking seas, relative direction, motion, speed and equipment condition |
| Steering failure / overload | Sea and sail balance, rudder/drive load, steering power, electrical endurance and independent fallbacks |
| Crew injury or inability to handle sails | Motion, exposure duration, crew availability, deck workload and darkness |
| Dangerous coastal sea state / grounding | Wind opposing current, shoaling, bars, breaking seas, lee shore, drift, tidal/depth/access and local warnings |
| Sudden severe weather / reduced visibility | Gust fronts, squalls, convection, official warnings, local terrain and resolution gaps |

Separate environmental hazard, exposure, susceptibility and resilience. Represent linked causal pathways (e.g. stronger wind and gusts -> excessive sail/helm demand -> steering overload and energy consumption -> fewer viable alternatives). Avoid double-counting or invented numerical probabilities. High consequence can coexist with unassessed likelihood. Absence of detected indicators cannot establish immunity.

## 5. Yacht-specific susceptibility and model fidelity

Collect verified hull geometry, displacement/loading, center of gravity, keel/rudder/rig/opening condition and watertight integrity. Obtain qualified stability evidence where available: GZ curves for applicable loading, righting moments, AVS, downflooding angle, roll inertia/damping and dynamic characteristics. Design category, STIX, AVS or sistership data alone cannot establish dynamic capsize resistance. No invented curves or assumed applicability.

Use sail inventory, reviewed wind envelopes (including gust/apparent reference), configuration-specific polars, leeway, balance, heel/helm proxies, steering and propulsion capability, equipment defects, resources and actual crew ability. Observed STW/SOG, heading, wind frames, motion, pilot current and rudder data need calibration/provenance.

Model progression: (1) deterministic exposure screening with reviewed limits and unknowns; (2) calibrated empirical response and configuration-specific polars; (3) quasi-steady VPP and heeling/restoring balance where data supports it; (4) qualified vessel-specific seakeeping/dynamic analysis including pitch/roll/yaw interaction, nonlinear and breaking-wave limitations, where decision value justifies it. Independent naval-architecture review before safety-significant quantitative use.

A VPP typically estimates steady sailing performance, not extreme dynamic response or structural strength. No event probability, knockdown threshold, required device load/size or safe operating boundary from generic dimensions, speed polars or steady heel alone. No calibration by deliberate hazardous sailing.

## 6. Sea-state and exposure modelling

Use forecast samples at actual predicted time/position, including Hs significant wave height, component wind sea/swell heights, period types/directions where available, currents, tide/depth, coastline and local/official warnings. Preserve run times, coverage, resolution, source and uncertainty. Hs is not the maximum individual wave; [NWS wave guidance](https://www.weather.gov/key/marine_sigwave) explains that individual waves can exceed Hs. Do not cap extreme waves by a fixed multiplier or predict a particular crest encounter. One mean direction does not characterize crossing seas.

Physics-inspired screening can reuse deep-water wavelength L = g*T^2/(2*pi), steepness Hs/L and relative encounter frequency. Use consistent period type, wave-from/propagation conventions, heading and vessel velocity. With current use consistent water-relative/intrinsic or ground-relative/Doppler-corrected frames, no double-counted flow. Heading differs from COG. Deep-water approximations are not validated for shoaling, bars, strong spatial currents or breaking waves. No universal threshold for broach, capsize or tactic selection. Add separate indicators for unfavorable relative wave direction, opposing flow, steepness, crossed seas and local hazards; unknown model resolution and bathymetry remain unknown.

## 7. Forecast-error scenario library

Preserve baseline and existing stress tests; add explicit owner-configurable/versioned stress cases. Distinguish sensitivity assumptions, forecast ensembles and observed reality.

| Scenario | Example test parameter (illustrative, not operating limits) |
| --- | --- |
| Existing bias | Wind +/-5 kn |
| Severe underforecast | Sustained wind +10 kn |
| Gust underforecast | Forecast gust +10 kn, as a separate editable stress |
| Combined wind/gust | Sustained +10 and gust +10 kn, preserving original difference where comparable |
| Extra gustiness | Sustained +10, gust +15 kn; alternative scenario assumption, not prediction |
| Wind shift | Existing +/-20 degrees; other reviewed direction changes |
| Earlier deterioration | Existing 2 h earlier; further timing cases |
| Larger seas | Existing +0.5 m Hs; configurable stronger increase and altered period/direction |
| Combined severe weather | Stronger wind/gusts, worse seas, earlier onset and slower vessel progress |
| Capability degradation | Sail unavailable, steering or charging failure, reduced speed, unavailable crew |
| Loss of alternatives | Earlier adverse arrival/access, refuge unavailable, lee-shore/drift exposure |

Example baseline 20 kn sustained, 30 kn gust; severe scenario 30/40 kn; additional gustiness scenario 30/45 kn. All invented test inputs, not thresholds. Do not add sustained and gust perturbations twice: define absolute perturbed fields or explicit gust-excess transform, preserve physically interpretable conditions and expose assumptions. Missing gust remains unknown; optional explicitly synthetic stress envelope may be tested without promoting it to forecast data. Changes to wind do not magically generate a physically consistent wave forecast: label independent perturbations, coherent combined scenarios and limits. Model time/space shifts and exposure windows explicitly. Use actual ensemble gust/wave members only when supported and appropriately paired; existing wind ensemble retains shared waves/current and is not full joint distribution. No likelihood for arbitrary stress, no probability of safe passage from member counts.

## 8. Robust planning and safety margin vector

For each candidate evaluate:
- Baseline plan with original sail schedule and consistent time/position; then replay the same plan under stresses (recompute progress, drift/timing, weather encountered and constraints).
- Separately compare bounded feasible alternatives with reviewed adaptive decision rules, alternate departure, route or sail configuration. Do not assume foreknowledge of future scenario or instantaneous maneuvers; require actual decision window, sea room, equipment and crew.
- Recalculate current, speed, arrival, duration, workload, steering demand, reserve and forecast horizon where models support them; do not simply add wind speed to a finished route table.

Define margins by reviewed constraint and units, not one composite safety number: sustained wind, gust/apparent wind, wave/sea-state indicators, sail envelope, maneuver/handling window, resource reserve, steering capability, time/sea room to a verified alternative, forecast coverage and uncertainty. For reviewed scalar upper bound L and comparable scenario exposure x, margin = L - x; negative means exceeded, missing/invalid means unknown. A positive margin against one limit does not establish safety.

For high-consequence hazards where no validated limit exists, communicate susceptibility/coverage gaps and review requirement. Compare robust alternatives that preserve margin across required scenario set; prefer lower exposure, fewer severe constraints and more viable options before speed/comfort. Never silently relax safety constraints or accept a marginal plan merely because contingency equipment is listed. If no evaluated plan meets required criteria, show no established option; delay, change route/destination or independent review are alternatives, not guarantees. Preserve existing route geometry/navigability checks, arrival/stay constraints and partial-horizon behavior. No ETA or sailplan beyond supported horizon except explicitly hypothetical scenario.

## 9. Heavy-weather contingency intelligence

Catalogue reviewed vessel-specific alternatives rather than universal instructions. Potential strategies include delay/avoidance, diversion to suitable refuge, reduction or change of sail, revised heading/speed strategy, heaving-to, running off under controlled conditions, conventional drogue, series drogue and sea anchor. Suitability differs by yacht, device, sea state, sea room, steering, attachment system, crew and actual conditions. A conventional speed-limiting drogue, stern-deployed series drogue and typically bow-oriented sea anchor have different purposes and behavior; do not treat them as interchangeable. Exact orientation/handling must follow independently reviewed vessel-specific guidance for the actual equipment. No universal wind-speed deployment trigger.

The Twin maintains each device/strategy as a capability with inventory/condition, approved applicability, evidence, compatible rig/attachment and structural/load assessment, reviewed deployment/recovery procedure, crew/training, independent prerequisites, expected drift/performance range (only if verified), limitations and failure consequences. Unknown carrying status, load path, suitability or training means not a verified available barrier. No generic sizing or load formula as equipment advice.

For each scenario evaluate the feasibility of the planned normal sail/steering configuration, then review alternatives and remaining barriers. Consider drift and sea room over time, lee shore/depth/traffic, forecast duration, recovery and arrival options, steering and power, crew workload/conditions and uncertainty. Use verified performance/drift models only; otherwise mark contingency trajectory unknown. The system should identify a need for contingency *review and readiness* before forecast conditions might make normal strategies untenable, and show when a reviewed procedure's applicability criteria are projected to become relevant. Do not issue a definitive deployment instruction from wind/gust/wave numbers or a speed polar. No device use claimed to prevent pitchpole or capsize.

If a procedure is approved and evidence matches its reviewed criteria, show the relevant QRH reference and preparation/review window, remaining unknowns, alternatives and prompt skipper confirmation. Actual deployment/recovery stays with skipper based on real conditions, manufacturer guidance and competent seamanship. No generated step-by-step emergency procedures, automatic equipment action or distress messages. Preserve independent paper/offline QRH and emergency equipment; software must never delay urgent action or communication.

## 10. Explicit communications and passage output

Provide a separate prominently visible **Passage hazards and adverse-weather assessment** on each option and overall decision brief. Do not hide severe hazards in comfort score or a generic color.

Each finding: consequence/mechanism, severity, baseline or named stress scenario, affected interval/map geometry, expected sustained/gust and sea state with units, reviewed limit/margin where valid, susceptibility evidence, uncertainty, mitigation/alternative, contingency readiness, review-by time/range and provenance. Status: known reviewed constraint exceeded; potential hazard indicators present; assessed within specified limits; unassessed/insufficient evidence; not applicable with rationale. No green safe status or fabricated risk probabilities. Unassessed high-consequence concern remains prominent.

Synthetic UI fixture: baseline sustained 20 kn, gust 30 kn, Hs 2 m. +10 kn case sustained 30/gust 40; combined worse-wave case Hs 3 m and earlier deterioration. Display "Adverse scenario: stronger gusts and steep following/quartering seas may increase loss-of-control/broach exposure. Yacht dynamic stability and contingency readiness not verified. No established safety margin for this interval. Review alternative departure/route and reviewed heavy-weather options." This is illustrative wording, not actual HR38 assessment or real forecast; no physical threshold is asserted. Show separate baseline/stress and affected timing, rather than describing the synthetic scenario as certain weather.

First Mate brief should prioritize severe concerns and actionable review: avoid exposure where feasible; verify essential capability and equipment; compare options; identify preparation deadline before options narrow. Underway use actual observed weather, current confirmed sails, yacht capability and fix; invalidate stale predictions and alert on material divergence with deduplication/hysteresis. No guaranteed last safe moment.

## 11. Integration and logical contracts

Deterministic hazard screening and scenario engine consuming versioned snapshots, optional LLM only for explanation. Reuse existing weather, voyage uncertainty and comfort calculations where applicable without merging comfort and hazard semantics. Twin owns susceptibility and capability evidence, Voyage owns route/scenario result, Sailplan owns proposed configurations, Risk owns reviewed barriers/QRH, Resource computes reserves, First Mate handles review/task presentation. Preserve independent alarm rules and local operation; no new dependencies in alarm engine. Bound scenario search/worker workload.

Proposed records: GustField (model/run/interval/units/coverage and values); WeatherStress (named perturbations, time/space and provenance); VesselHazardProfile (loading/stability/model evidence and gaps); ReviewedConstraint (quantity, reference frame, limit/applicability and review); HazardFinding (outcome, status, interval, evidence, margin, uncertainty); ContingencyCapability (device/strategy, verified prerequisites and QRH revision); ScenarioAssessment (snapshot, fixed plan replay, alternatives, constraints and coverage); ReviewTrigger (reason, interval and required confirmation). All typed/versioned and explicitly distinguish forecast, measured, inferred and synthetic. No direct writes to Signal K vessel command paths.

## 12. Incremental feasibility and acceptance

Prioritize the gust gap before speculative high-fidelity dynamic physics. Suggested small independent slices, not approved implementation scope:
- H1: Verify actual ICON gust availability and interval semantics with small approved API test; mocked fixture for gust field and schema/cache validation, missing values, old caches, unit conversion, separate peak gust and coverage in route/UI. Preserve existing forecasts and behavior; no assumed network access or forced migration.
- H2: Add +10 kn sustained, independent gust stress and combined scenarios to existing replay. Explicit per-scenario margins and unknowns, consistent progress/time; one bounded fixture where baseline meets reviewed test constraints but adverse scenario fails.
- H3: Deterministic potential hazard indicators and prominent hazard display; synthetic reviewed limits only, wave/heading/current and gust evidence, severe-outcome uncertainty; compare alternative departure and route.
- H4: Verified vessel-specific contingency inventory and QRH readiness links, scenario feasibility/review windows with missing barriers explicit. No automated deployment.
- H5: Configuration-aware sailplan and resource/steering integration after validated contracts.
- H6: Qualified yacht physics, empirical calibration, dynamic/seakeeping research and validation only if evidence and utility justify it.

Acceptance examples:
| Test | Invariant |
| --- | --- |
| Sustained 20, gust 35 kn, synthetic reviewed gust bound 30 kn | Gust constraint separately exceeded despite sustained constraint met; no real HR38 limits implied |
| Gust missing or old cache | Unknown gust exposure; never substituted sustained/zero; incomplete safety assessment explicit |
| Hourly gust maximum | Validity interval respected, no exact event time, peak not smoothed away |
| +10 wind and +10 gust | Each field perturbed once, consistent units/frame, scenario named and baseline unchanged |
| Combined earlier/worse wind, waves, reduced speed | Recalculate time/location and exposure; no unsupported extension beyond forecast |
| Unknown dynamic stability | No invented knockdown/capsize probability or safety classification |
| Following/quartering sea / steep opposed current fixture | Potential mechanism explained separately from comfort; model limits visible |
| Device absent/unverified | No credit as independent available mitigation, no deployment advice |
| Verified strategy criteria fixture | Reviewed procedure reference and conditional readiness review, not autonomous action |
| No robust candidate | No established option, explain blocker and alternatives; no safety relaxation |
| Offline, cancellation, replay | Deterministic, bounded, no live notifications/commands, independent alarms unaffected |

First proposed experiment: one small gust ingestion/display vertical slice with mocked data and controlled API feasibility verification, then one +10 kn/gust scenario comparison. Owner and reviewer agree scope, timebox, acceptance evidence and stop conditions before implementation. No new hardware, mandatory LLM, VPP or multi-agent program required.

## 13. Open evidence and safety handoff

Verify actual gust field/model support, temporal/spatial semantics, coverage and forecast/observation comparability. Obtain actual hull/loading/stability, sails and reviewed operating limits; confirm heavy-weather equipment inventory, condition, load paths, qualified procedures and training; do not infer them from HR38 model name. Review regional weather warnings, sea-state components, local coastal information, scenario policy and constraint definitions. Obtain independent marine/seamanship and naval-architecture review appropriate to consequence. Do not build unsupported precise risk metrics. No operational claims from synthetic fixtures or software tests.

The owner requested documentation, including explicit gust coverage and severe-weather forecast-error margins. This is a proposed feature design, not an instruction to sail in adverse weather, deploy equipment, change safety constraints or implement the feature. Preserve independent navigation, proper lookout and human authority.
