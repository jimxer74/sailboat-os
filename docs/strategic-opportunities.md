# Strategic innovation and opportunity analysis

**Historical research/catalogue — 29 Dec alignment:** the opportunity ranking and proposed stages below are original 17 Dec product judgments, not current task priority or accepted feature requirements. Use [VISION](../VISION.md), [ROADMAP](../ROADMAP.md), [integration plan](ux/INTEGRATION-PLAN.md) and selected active specs. Preserve ambitions; no second backlog or mandatory platform-first sequence.

17 December 2026 · Expanded product vision research and backlog rationale

## Executive summary

The leading opportunity is an intelligent first mate that coordinates human attention, preparation, resources and contingency options across the entire sailing lifecycle. The Yacht Digital Twin and Operational Intelligence Engine are reusable enablers. Most benefits do not require physical vessel control. The ten opportunities below are prioritized for short-handed utility, differentiation, reuse, feasibility and frequency of use. All scores are qualitative product judgments, not empirical market statistics.

| Priority | Opportunity | Potential / complexity | Gap and proposed outcome |
| --- | --- | --- | --- |
| 1 | Intelligent First Mate | Very high / medium | Anticipate competing tasks and preparation needs before they become urgent. |
| 2 | Arrival and departure intelligence | Very high / low-medium | Plan the transition to harbour, berth or anchorage, not only passage endpoint. |
| 3 | Yacht Digital Twin | Very high / medium-high | Learn vessel-specific systems, dependencies and operating characteristics. |
| 4 | Predictive resource management | Very high / medium | Forecast energy, diesel, water, food and reserves along routes. |
| 5 | Dynamic contingency planning | Very high / medium-high | Maintain alternatives and decision deadlines as options disappear. |
| 6 | Human workload intelligence | Very high / medium | Reduce task collisions and demanding arrival periods; no medical or lookout claims. |
| 7 | Predictive anchorage management | High / medium | Anticipate exposure, swing, depth and resource changes. |
| 8 | Emergency and incapacitation assistant | High / low-medium | Verified offline vessel-specific emergency reference for inexperienced crew. |
| 9 | Technical troubleshooting | High / medium-high | Evidence-based hypotheses, trends, maintenance and manuals. |
| 10 | Shore support and family coordination | High / medium | Approved status, check-ins, float plans, marina and service coordination. |

## Baseline reviewed

Repository snapshot [d54e629](https://github.com/jimxer74/sailboat-os/tree/d54e6291265c0d4e0fc4ac0f517b5090a76d41ff). Existing code and documents indicate Signal K, PWA instruments, local alarms, anchor watch, quality/health, recorder/replay, logbook, map packs, voyage planner, comfort and robustness models, rolling ocean routing engine, helm-load and watchkeeper replay/advisory prototypes. The HR38 installation remains unvalidated at sea; the Pi bench kit and later MacArthur HAT integration are separate milestones. Camera detection, local AI, full predictive maintenance and control are not deployed. Source review was selective; tests were not run as part of this strategic review. Use actual code and verification evidence over stale status summaries.

## Market landscape and research hypotheses

Existing products illustrate overlap; links are reference starting points, not a comprehensive or newly verified feature audit. Verify capabilities, availability, licensing and APIs before integration.

| Product / reference | Relevant area | Differentiation hypothesis |
| --- | --- | --- |
| [PredictWind](https://www.predictwind.com/) | Routing, departure, polars, monitoring | Link real crew workload, technical capability and resources to routing. |
| [Navily](https://www.navily.com/) | Anchorages, marina and community data | Match arrival workflow and yacht-specific constraints. |
| [SEA.AI](https://www.sea.ai/) | Optical hazard detection | Connect observations to operational context; no clear-water claim. |
| [Raymarine](https://www.raymarine.com/) DockSense | Assisted docking | Affordable retrofit preparation and verified advisory support. |
| [Siren Marine](https://sirenmarine.com/) | Remote vessel monitoring | Explain operational consequences, not only measurements. |
| [Vessel Vanguard](https://vesselvanguard.com/) | Maintenance and inventory | Connect live evidence and voyage choices to technical records. |
| [YachtWave](https://www.yachtwave.com/) | Yacht management and checklists | Local vessel-specific troubleshooting and context. |
| [OpenSail](https://opensail.app/) | Routing/anchorage analysis | Connect exposure to vessel state and workload. |

Safety and human factors research starting points: [USCG recreational boating statistics](https://uscgboating.org/statistics/accident_statistics.php), [IMO collision regulations](https://www.imo.org/en/about/conventions/pages/colreg.aspx). Recreational incident statistics are not offshore-yacht-specific; no causal or market-uniqueness claim is made. Validate the workload hypothesis with users, not only literature. Review data rights and avoid scraping restricted community data.

## Detailed feature directions

### 1. First Mate
Maintain current phase, intended voyage, upcoming decisions, weather changes, unfinished tasks, durations, dependencies, crew availability, equipment limitations and evidence freshness. Example: upcoming headland, increasing wind and dusk create a conflict with meal and arrival preparation. Present a short prioritized brief, time windows and rationale. Tasks are dismissible and reviewable; no AI override of alarms. Start with deterministic rules and manual confirmation; see [detailed design](features/operational-intelligence.md).

### 2. Arrival, departure and manoeuvre intelligence
Context-dependent readiness checklist; confirm draft/access/berth, daylight, observed wind, shore-side contacts, fenders/lines, alternatives, and post-arrival log/shore power. Use configurable relative preparation times, not hardcoded universal timing. Learn turning, speed reduction, prop walk, drift, bow thruster limits, response and low-speed steering from supervised open-water recordings. GPS may be inadequate at docking scale; no automated close-quarters guidance or commands. Test with simulator and skipper walkthroughs before field trials.

### 3. Digital twin
Extend boat profile with verified component identity, system topology, operational capabilities, constraints, manuals, parts, locations, maintenance, observed baseline, condition-dependent models and uncertainty. Version and record provenance. For example, rising pilot load, decreasing speed and increasing heel may suggest a sail-balance review, not a diagnosis. Keep physical limits and learned models distinct. Dependency graph exposes consequences of lost steering, charging, watermaker, communications, etc., and verified fallbacks.

### 4. Resource autonomy
Forecast net electrical balance with SmartShunt, available source measurements, observed loads, weather-based solar/wind generation and variable autopilot demand. Start with manual estimates and ranges; missing fuel/tank/charger readings must not be invented. Extend to freshwater, watermaker, fuel, food, cooking fuel, waste and spares. Compare routes by expected resource reserves and uncertainty; a longer sheltered route may require less steering power. Show assumptions, reserve breaches, alternatives and actual versus forecast. Nominal 400 Ah bank is recorded for HR38, not guaranteed usable capacity.

### 5. Contingency intelligence
Maintain user-selected, chart-verified alternatives and compare ETA windows, exposure, daylight, draft/access, crew demands and available services. Show when an option becomes less viable and the last useful review time, not a guaranteed safe deadline. Reassess upon delays, weather changes, equipment failures or resource deficit. Route coverage, chart quality and forecasts constrain advice; never equate land screening with navigational clearance.

### 6. Human workload
Optional crew preferences, experience, recent tasks, user-reported rest and comfort, motion proxies, exposure and planned demands. Anticipate high-demand periods, shift noncritical preparation where appropriate, support crew handovers, meals and routine wellbeing reminders. Do not infer clinical fatigue, certify fitness or suggest sleep without a proper lookout. Keep sensitive data optional/local; no intrusive monitoring.

### 7. Anchorage
Keep existing independent anchor alarm. Add forecast wind shift, potential swing/exposure, tide/depth, neighbouring observations, swell, solar/resource and exit alternatives. Trend changes relative to verified drop point and GPS limitations. No claim that an anchor is holding based solely on model, no suppression of existing drag alarm. Start with manually supplied anchorage geometry and data.

### 8. Emergency support
Offline, large-text emergency reference for skipper incapacitation, MOB, water ingress, fire, engine/steering failure and communications. Verified vessel-specific equipment locations, procedures and manuals, current or last verified position with timestamp, identification, crew count, alarms, recent track, and opt-in emergency contacts/medical information. Skipper/qualified review of procedures; export or share only via approved channel. No invented emergency instructions, automated distress, engine stop or substitute for VHF/DSC, EPIRB, PLB, AIS MOB and established procedures. Cache key reference on phone; retain independent physical copies.

### 9. Engineer
Technical library of manuals, diagrams, photos, parts, locations and service records; source-cited troubleshooting with unknowns and non-invasive checks. Identify abnormal bilge pump cycles, electrical fingerprints, temperature, engine/steering trends and experimental acoustic anomalies. HR38 DC-DC charger has no telemetry; observed house discharge cannot diagnose a charger fault. Maintenance schedules, fuel/runtime estimates and fault models depend on verified inputs. Learn baseline from labelled observations, not one-off anomalies.

### 10. Cruising and shore
Owner-approved status packets with timestamp, ETA range, revised plan, agreed check-in and last received report; never infer safety from old or absent messages. Opt-in trusted contacts, offline queue, explicit receipt/expiry semantics, minimal shared data, revocation and no automatic emergency escalation claims. Marina arrival, repair request and joining-crew logistics; provisioning, paperwork, remote-working windows and ownership records. External services must not become core dependencies.

## Whole lifecycle and stakeholders

| Phase | Current opportunity |
| --- | --- |
| Seasonal preparation | Inventory, certificates, maintenance, spares, commissioning |
| Voyage preparation | Departure windows, alternatives, resource and crew limits |
| Departure | Readiness, unresolved defects, task sequence |
| Underway | Traffic/weather/sailing, tasks, technical capability and trends |
| Arrival | Harbour/anchorage preparation, communications, manoeuvre memory |
| Living aboard | Autonomy, comfort, waste, provisioning and shore logistics |
| Maintenance | Diagnosis, procurement, technical history |
| Post-voyage | Debrief actual versus plan and update models after review |

Stakeholder concerns: solo skipper (attention and endurance); couple (coordination and confidence); novice crew (briefings); family (uncertainty); liveaboard (resources); remote worker (connectivity and schedule); owner (cost/value); technician (fault evidence); marina (arrival requirements); instructor (replay); insurer (owner-controlled records); buyer (transferable history); rescue personnel (verified emergency facts); environment (sensitive habitats and emissions). Do not build commercial data-sharing by default.

## Extended opportunity backlog

| ID | Idea | Complexity |
| --- | --- | --- |
| X01 | Contextual departure/arrival/safety checklists | Low |
| X02 | Automatic passage debrief and forecast-vs-actual comparison | Low-medium |
| X03 | Equipment and spare location assistant | Low |
| X04 | Voice information retrieval, low-distraction UX | Medium |
| X05 | Draft logbook narration with approval | Low |
| X06 | Crew briefing and handover generator | Low |
| X07 | Advisory reefing/sail balance review | Medium |
| X08 | Sail configuration recognition | High |
| X09 | Forecast error learning with provenance | Medium |
| X10 | Local recurring wind-effect modelling | High |
| X11 | Marina suitability assessment | Medium |
| X12 | Hull fouling/performance trend | Medium |
| X13 | Provisioning and consumables forecast | Low-medium |
| X14 | International cruising paperwork and document expiry | Medium |
| X15 | Remote-work-aware voyage planning | Medium |
| X16 | Environmental impact and anchoring constraints | Medium |
| X17 | Replay-based sailing coaching | Medium |
| X18 | Ownership cost tracking | Low |
| X19 | Transferable digital yacht passport | Low-medium |
| X20 | Cooperative, time-stamped hazard reports (opt-in) | High |
| X21 | Sensor plausibility and cross-source disagreement | Medium |
| X22 | Automatic unusual-event replay and export | Medium |

## Transfer from adjacent industries

Aviation crew resource management, alternate airports, decision points and flight data monitoring inspire task coordination and diversion/debrief. Automotive range estimation and driver-assistance UX inspire resource prediction and low-distraction interfaces. Industrial digital twins, condition-based maintenance and enterprise configuration management inspire dependencies and graceful degradation. Space mission planning inspires offshore resource budgeting; healthcare structured handover inspires crew briefs; logistics dynamic scheduling inspires shore coordination; software observability inspires event replay. These are analogies, not imported safety certifications.

## Validation and discovery

Interview solo skippers, couples, novice crew and technicians; ask for recent concrete task conflicts, missed preparation, difficult arrivals, resource surprises and technical failures. Map frequency, consequences, existing workarounds, willingness to adopt and data availability. Prototype workflows before sensors. Compare task time and missed noncritical steps, nuisance advisories, decision reassessment time, prediction error, offline operation and alarm independence. Track qualitative value/complexity, revise priorities after evidence. No claim of global novelty or validated safety impact.
