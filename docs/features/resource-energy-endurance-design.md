# SailboatOS — Intelligent Resource, Energy and Operational Endurance Management

**Date:** 18 December 2026  
**Status:** Owner-confirmed concept for documentation; proposed functional and technical specification, not approved implementation scope, operational validation or electrical installation advice.  
**Authority:** [VISION](../../VISION.md), [ROADMAP](../../ROADMAP.md), [AGENTS](../../AGENTS.md), [AI-SDLC](../governance/AI-SDLC.md).  
**Baseline:** main at 16e42f95db390c0f2191302e92ebbcc1b2500920. Selective review of the electrical layout, HR38 inputs inventory, Digital Twin, helm-load and risk designs. No live measurements or installation inspection.

## 1. Product vision and owner need

Treat the yacht as a small isolated infrastructure system that must sustain its crew and preserve navigation, steering, communications, propulsion and safety capabilities. Go beyond a battery monitor or inventory list: predict when a resource becomes limiting, explain its operational consequences, identify useful actions before a shortage, and assess resilience to credible failures.

Autonomy in this design means self-sufficiency and operational endurance, not autonomous vessel control. Resource Intelligence is a cross-cutting capability within the existing five product pillars, not an additional pillar, a requirement for separate agents or permission to operate equipment.

Five maturity levels:
1. Monitoring — what is available now?
2. Understanding — where is it being consumed or replenished, and why?
3. Prediction — what will the situation be overnight, tomorrow or next week?
4. Optimization — which reviewed activity schedule, voyage or replenishment option improves margins?
5. Resilience — what happens under failures, and which independently verified capabilities remain?

The central long-term construct is the **Capability Endurance Model**, backed by energy, inventory, dependency and scenario calculations. A resource shortage matters chiefly because of the functions and people it affects.

## 2. Functional use cases

| User question | Required outcome |
| --- | --- |
| Can I remain at this anchorage for five days without running the engine? | Hourly energy forecast, overnight minima, planning-reserve margins, adverse scenario and next review |
| Will the batteries last during an Atlantic crossing? | Mission resource assessment over supported weather horizon; longer-term scenarios clearly distinguished from forecasts |
| Which route offers the best balance between comfort, electrical demand and diesel use? | Candidate-specific resource trajectories, constraints, uncertainty and comparative trade-offs |
| When should I run the watermaker given tomorrow's solar forecast? | Reviewed feasible activity windows, required production and battery margins; no equipment command |
| What if my main charging system fails? | Time to planning reserve, capability dependencies and verified fallback options |
| Why has overnight battery discharge increased? | Contextual anomaly, measured evidence, possible explanations and non-invasive review; no unsupported diagnosis |
| What should I replenish before cruising remote islands? | Inventory-based demand estimates, reserves, destination facility evidence and alternatives |
| What are the three greatest weaknesses in offshore self-sufficiency? | Mission-specific limiting dependencies, ranked evidence gaps and proposed review actions, not a safety certification |

Normal interaction should answer the question first, show a small number of actionable findings, then expose assumptions and evidence on demand. Retain a manual/structured interface; AI is optional.

## 3. Resource ecosystem and scope

Resources: electrical energy, diesel, freshwater and separately stored potable reserves, food, cooking fuel, consumables, spares and storage for waste. Producers/replenishment sources include solar, wind, engine charging, shore charging, watermaker and verified shore services. Future hydrogeneration is an optional hypothesis, not a fitted device.

Consumers are equipment and human activities. Converters couple resources: engine charging consumes diesel to provide electrical energy; watermaking consumes electrical energy and suitable feed water to produce freshwater; an inverter converts DC to AC with losses. Generation, demand and replenishment are dependent on operating mode, environment, equipment condition and crew.

Resource stocks, usable capacity, power/flow delivery rates, conversion limits and capability dependencies are different quantities. Adequate stored energy does not prove a battery/BMS or distribution path can deliver a necessary load.

## 4. HR38 starting point and instrumentation evidence

Use [electrical layout](../electrical.md), [HR38 input inventory](../hr38-inputs-inventory.md) and [helm-load monitor](autopilot-load-monitor.md) as the current recorded baseline. These sources include an approximate owner diagram and uncommissioned inputs; do not promote them to as-built verification.

| Item | Recorded configuration / gap |
| --- | --- |
| House bank | Four Renogy 12 V 100 Ah LiFePO4 modules, nominal 400 Ah; usable capacity, BMS behavior and topology unverified |
| House monitor | Victron SmartShunt net current, voltage and SOC; live Signal K integration not established by reviewed inventory |
| Solar | Two 350 W panels, total nameplate 700 W, two SmartSolar MPPT 100/20 controllers; actual accepted output and telemetry to verify |
| Wind | Rutland 1200 with regulator; dedicated measured output and exact wiring not established |
| Engine charging | Volvo Penta D2-75, recorded Renogy 60 A DC-DC charger; actual charging path, rate and fuel use unverified |
| Steering | Raymarine EV-200 and Geonav/Cetrek backup; dedicated pilot current shunt planned, not fitted according to inventory |
| Watermaker | Recorded 30 A circuit; actual consumption, production and feed conditions unknown |
| Other batteries | Separate starter and bow-thruster AGM batteries; no assumption they can power house functions |
| Fuel/water | No verified fuel sender or engine telemetry; use confirmed manual quantities initially; water measurement and tank details need survey |

Fuse/circuit ratings are not measured appliance demand. Nameplate generation is not realized energy. The exact upstream distribution, return paths, protection, individual module availability and independent backup arrangements require competent as-built review. No hardware purchases, wiring changes or reopening of parked Renogy Bluetooth/autopilot control topics are authorized.

## 5. Electrical energy accounting

Use Wh/J for cross-voltage accounting, W for power, Ah only within a specified voltage/bank context; retain SI conversion and Signal K units. Distinguish nominal, verified effective, currently stored, accessible and reserved energy. SOC is a monitor estimate, not guaranteed deliverable energy; track capacity calibration, SOC synchronization, temperature, BMS limits and battery condition.

For a simple ideal interval:
    
    E_next = E_now + (P_generation - P_load) * dt_hours

For a more realistic single-bank model, first balance load against generation at the defined electrical boundary. Apply charge/discharge efficiency to the residual flows, enforce rate and storage limits, account for curtailed generation and explicitly record unmet load. Do not silently clamp deficits away. Include conversion losses once, not twice. Record interval assumptions and energy conservation residual. A time-to-reserve calculation refers to the first modeled crossing, not time to battery exhaustion or equipment shutdown.

Signal K house battery current is positive for charging and negative for discharge according to the existing repository. Verify source sign, unit/scaling and shunt coverage. Integrate time-weighted observed power with bounded gap handling; missing periods stay unknown. The shunt measures net bank flow, not gross demand or production. Never add net flow to component balances as if it were an independent generator; use either net-flow estimation or a reconciled gross-source/load model with a residual. Net flow minus measured solar cannot uniquely isolate wind generation or charger output without other independent load/production evidence.

For constant daily averages, an illustrative effective 400 Ah bank at 12.8 V has 5.12 kWh capacity. Starting at 75% with a 25% planning reserve leaves 2.56 kWh above reserve. A 95 W average load is 2.28 kWh/day; 1.2 kWh solar plus 0.3 kWh wind gives a 0.78 kWh/day deficit, or about 3.28 days to reserve in the idealized constant model. This ignores losses, capacity derating and intra-day minima; it is not an HR38 prediction. Positive daily balance does not guarantee overnight or peak-load adequacy.

## 6. Demand and generation models

| Load | Candidate explanatory variables |
| --- | --- |
| Autopilot | Sea state, sail balance, point of sail, rudder activity, configuration and observed duty cycle |
| Refrigeration | Temperature, setpoint/usage, duty cycle, equipment state |
| Navigation/radar/AIS/VHF | Confirmed operating mode and equipment schedule; critical requirements preserved |
| Watermaker/pumps | Approved use, runtime, measured power and output; abnormal activity separately reviewed |
| Inverter/domestic appliances | Confirmed activity, conversion losses, standby consumption |
| Communications/Starlink and computing | Mode, duration, measured loads; essential communication requirements preserved |
| Lighting and other consumers | Daylight, operating phase, observed baselines and manual estimates |

| Producer | Candidate explanatory variables |
| --- | --- |
| Solar | Irradiance/cloud, sun elevation, season, latitude, panel orientation, shading, controller limits and acceptance |
| Wind | Apparent wind at rotor, equipment power curve, turbulence, controller and acceptance |
| Engine/DC-DC | Confirmed runtime, actual charging path, output, battery acceptance, fuel use and operating constraints |
| Shore | Confirmed availability, charger output, planned time |
| Optional future hydro | Boat speed, equipment characteristics, drag and verified installation |

Start with manual profiles and measured aggregate histories. Learn mode-specific generation/demand with transparent lookup tables or regression before complex ML. Do not extrapolate empirical models beyond calibrated conditions without widening uncertainty. Account for correlations: a weather change may increase steering demand while reducing solar output. Solar array/controller mismatch, shading and full-bank clipping affect observed production; distinguish resource opportunity from accepted charge. Do not promise precise long-range weather beyond provider validity.

## 7. Predictive electrical use cases

Five-day anchorage fixture: starting SOC 85%, planning reserve 25%, variable sunshine and demand. Expected profile retains margin while a plausible low-generation scenario approaches reserve. Model hourly generation, day/night demand, flexible tasks and capacity saturation. Output first reserve crossing or no crossing within evaluated horizon, overnight minima, unmet load and next review. Do not extrapolate a guaranteed remaining number of days from an incomplete horizon.

Sailing-energy comparison (synthetic): route A 24 h at average pilot draw 85 W = 2.04 kWh; route B 30 h at 35 W = 1.05 kWh. Difference 0.99 kWh (about 49% less pilot energy) despite six extra hours. The complete comparison must also account for other loads, generation, motoring, uncertainty, comfort, navigability and arrival. These loads are invented scenario values, not validated HR38 measurements or equipment ratings. Never recommend course changes or reduced safety equipment use purely for energy savings.

Unusual anchored-night consumption fixture: learned comparable baseline 38 W, observed demand estimate 96 W for three hours; 58 W excess under comparable source/load evidence. Report duration, context, measurement boundary and plausible causes; do not identify a specific circuit from a whole-bank shunt alone. If generation is unobserved, report unusual net discharge rather than gross consumption. Corroborate with circuit telemetry or confirmed activities.

## 8. Freshwater intelligence

Track tank inventory and usable capacity, separately protected potable reserve, crew size, recorded demand and planned activities. Estimate production from measured watermaker power and output, feed conditions and approved operating restrictions, including flushing and ancillary consumption. Unknown starting quantities remain unknown. Inventory calculation:

    water_next = water_now + confirmed_resupply + estimated_production - estimated_use

Distinguish produced water from verified potable water. Do not infer water safety from a model. Account for tank capacity, unusable volume, losses and uncertainty. Respect manufacturer guidance, local feed-water suitability, maintenance and skipper review; never command the watermaker.

Illustrative watermaker: 300 W and 30 L/h yields 10 Wh/L before ancillary losses; 60 L requires two hours and 0.6 kWh. Scheduling during adequate renewable surplus could reduce battery discharge relative to night production, provided other load, battery acceptance, water needs and equipment operating constraints allow. Compare production now/later, shore resupply and no-production scenarios; distinguish normal tank inventory from independent emergency potable supply.

## 9. Diesel and propulsion intelligence

Model confirmed starting quantity, usable fuel, engine hours by operating mode, measured/calibrated fuel rate and confirmed refuels. Until tank/engine telemetry is verified, use manual entries and explicit estimates/ranges. Do not treat tank nominal volume as available fuel. Include usable fuel limits and reserve.

Allocate fuel to planned propulsion, planned charging, contingency reserve and unallocated margin without double-counting simultaneous propulsion/charging. Illustrative allocation from 120 L: 40 L planned propulsion, 15 L separate charging, 45 L contingency, 20 L unallocated. Not a reserve recommendation or actual yacht inventory. Engine charging forecasts must use actual achievable output and account for starting, cooling, fuel quality and operational restrictions; nominal DC-DC rating is not guaranteed charge rate.

Voyage alternatives expose fuel consumed, energy generated, remaining propulsion capability and uncertainty. Engine failure may remove propulsion and a charging source simultaneously.

## 10. Capability Endurance Model

Use the Digital Twin's shared topology and dependency reasoning rather than a separate conflicting vessel model. A capability requires its equipment, appropriate resources, delivery paths, environmental suitability and human/operational availability. Alternative paths count only if independently verified and suitable for the mission.

| Capability | Illustrative dependencies |
| --- | --- |
| Automatic steering | Power delivery, controller, sensors, drive, steering mechanics, available operating mode |
| Navigation | Power, positioning, equipment and independently verified alternatives |
| Communications | Power, device, antenna, coverage or independent distress equipment |
| Propulsion | Fuel, starter capability, engine, cooling and mechanics |
| Freshwater production | Power, suitable feed, functioning watermaker |
| Refrigeration | Electrical delivery, functioning appliance |
| Bilge pumping | Detection, electrical supply, pumps, verified independent backups |
| Crew sustenance | Potable water, food, shelter and other necessities |

For each time step and scenario, evaluate capability availability separately from stored inventory. Report earliest modeled reserve crossing, earliest modeled inability to meet required load, duration of supported operation under stated assumptions, limiting dependency, evidence quality and independently available fallback. A reserve crossing is not an automatic capability failure; a distribution fault may disable equipment immediately even at high SOC. Unknown topology or capacity means endurance may be unknown. Do not sum durations from mutually dependent backups or allocate the same reserve simultaneously to several exclusive missions.

Hypothetical example: electrical reserve reached in 2.4 days, freshwater reserve in 6 days, food inventory over 10 days under the specified scenario. Several powered functions may share the limiting electrical resource, but their actual failure times require load/backup evidence. Show this distinction rather than falsely reporting each equipment item fails at 2.4 days.

## 11. Common-mode failures and resilience

Build on [Risk, Resilience and Emergency Intelligence](risk-resilience-emergency-intelligence.md). Two autopilots sharing house power, distribution, sensors or steering mechanics do not establish end-to-end redundant capability. Four parallel battery modules do not necessarily establish independent supplies. Separate starter and thruster batteries must not be counted as usable emergency sources for other loads without verified, independently reviewed topology and procedures.

Example conceptual dependency (not as-built wiring):

    House bank -> shared distribution -> primary autopilot
                                   +--> backup autopilot
                                   +--> navigation / communications

Consider battery module/BMS failure, common bus/fuse/isolator, charge sources, steering mechanics, flooding/fire and other common causes. Reuse Twin AND/OR paths and cut-set reasoning with bounded search and explicit incompleteness. Keep physical and electrical failure distinct from telemetry loss. Do not estimate failure probabilities without valid data or assume independence. No instructions to reconnect banks, bypass BMS or modify protection. Review independent supply, mechanical alternatives and portable backup equipment with competent professionals; no purchases or installation are authorized.

## 12. Mission-specific reserve policy

Distinguish verified physical limits from owner-reviewed mission planning reserves. A marina stay, coastal passage, remote anchorage and ocean crossing have different exposure, duration, diversion and independent backup requirements. Define reserve by protected capability and contingency horizon, not arbitrary SOC alone.

Illustration: 45 W of specified essential loads for 48 h requires 2.16 kWh before losses and margin, approximately 42.2% of a nominal 5.12 kWh bank. Not a recommended load, reserve or capacity verification. In actual planning, incorporate measured essential-load profiles, peak requirements, physical limits, available supply paths, uncertainty and credible contingencies. Do not credit unverified future charging or allow reserves to be double-allocated.

Physical limits, mission reserves and independent alarms are separate. No silent reduction of reserve to fit a route, automatic switching, charging setpoint changes or modification of safety thresholds. Revisions require owner approval and relevant safety review. Do not suggest disabling navigation, communications, lookout support, bilge or other required safety equipment to improve a forecast.

## 13. Contingency and what-if simulation

Use isolated scenario snapshots, not the live system state. Compare baseline and alternatives with the same initial conditions, assumptions and horizon.

| Fault or stress | Expected assessment |
| --- | --- |
| Solar, wind or engine charging lost | Changed production, reserve-crossing time and options |
| All charging lost | Endurance with confirmed accessible energy and essential demand |
| Individual battery unavailable | Effective capacity and delivery implications; only topology-supported assumptions |
| Complete house bank or bus failure | Immediately affected capabilities and independent alternatives |
| Watermaker unavailable | Freshwater/potable reserves, demand, resupply options |
| Engine unavailable | Lost propulsion/charging, voyage and access implications |
| Rough seas / adverse weather | Correlated steering demand and renewable generation scenarios |
| Passage 50% longer | Additional energy, water, fuel and provisions; partial forecast gaps |
| More crew / changed stay | Consumption and resupply requirements |
| Multiple failures | Shared dependencies and remaining mission feasibility |

Synthetic daily-average fixture: 3 kWh above reserve, moderate demand 2.4 kWh/day, solar 1.6, wind 0.6, engine 0.4 kWh/day. Loss of solar yields a 1.4 kWh/day deficit, about 2.14 days to reserve under constant assumptions. Rough-weather fixture demand 3.6, solar 1.0, wind 1.0, engine 0.4; complete charging loss gives about 0.83 days. Hypothetical 0.6 kWh/day reduction of independently reviewed discretionary consumption can be compared, not assumed feasible. No live fault injection, notifications or equipment commands.

## 14. Resource-aware activities and First Mate

Classify activity requirements as essential/required, time-constrained or genuinely discretionary through reviewed policy and skipper confirmation. Model duration, resource consumption, production, precedence, minimum inventory, environmental suitability and crew availability. Schedule flexible work within feasible generation/resource windows; show when and why an opportunity exists and how uncertainty affects it.

Example: morning overnight review; midday potential watermaking/portable-device charging window; evening assessment of actual production and overnight margin. Re-evaluate when forecasts or planned activities change. Avoid nuisance advice, notification storms and task conflicts. Critical requirements are never optimizer variables to discard for efficiency. Suggestions remain advisory; the skipper controls equipment.

First Mate owns contextual preparation tasks and user communication. Resource Engine owns calculation evidence and suggested feasible time windows, not a separate competing task scheduler.

## 15. Provisioning and longer-term cruising logistics

Extend inventory gradually to food, cooking gas, potable reserve, critical spares, consumables and waste capacity. Manual quantities, expiry/maintenance data where relevant and owner-confirmed consumption are adequate for initial experiments. Avoid overburdening the skipper with detailed bookkeeping. Link each item to relevant capabilities and replenishment options; no health, food-safety or medical adequacy certification.

Digital Pilot and Cruising Companion supply verified destination services, opening/availability evidence, access constraints, compatible refill arrangements and user preferences. The expanded Voyage/Digital Pilot proposal is separately awaiting review in [PR #5](https://github.com/jimxer74/sailboat-os/pull/5); do not depend on unmerged interfaces. Replenishment opportunities are conditional on current independent confirmation; missing stock or hours cannot establish availability. A strategically useful destination may preserve several resources before a remote stay.

## 16. Voyage integration

For each candidate passage or itinerary stage, consume the existing Voyage geometry, duration, sailing/motoring estimates, weather, stays and uncertainty; compute candidate-specific resource trajectories. Feed back reserve constraint findings, limiting dependencies, objective metrics, replenishment options and review times. Preserve units and raw metrics. Known hard-constraint violations cannot be compensated by comfort, speed or cost. Unknown critical evidence is conditional, not a pass.

Illustrative comparison (all invented):

| Metric | A direct | B gentler | C alternative |
| --- | ---: | ---: | ---: |
| Duration (h) | 24 | 30 | 35 |
| Sailing (%) | 75 | 95 | 90 |
| Comfort (1–5) | 2.8 | 4.4 | 4.1 |
| Net battery depletion (kWh) | 1.9 | 0.7 | 1.2 |
| Fuel consumed (L) | 16 | 4 | 9 |

The skipper may favor a longer, gentler option with lower demand and better reserves. Include arrival/stay/exit and the complete voyage, not just pilot consumption. Evaluate actual position and updated conditions when replanning. Preserve the accepted plan and explain changed resource predictions. No automatic route export or steering.

## 17. Electrical behavior, learning and calibration

Learn measured aggregate and selectively instrumented operating-mode fingerprints: anchored day/night, underway calm/rough, motoring, watermaking, marina, unattended (only confirmed modes). Detect material deviations after accounting for generation, environmental conditions, data gaps and equipment configuration. Report possible causes and suggested non-invasive checks; do not diagnose a particular charger or load from ambiguous net readings.

Learning loop: observe -> contextualize -> predict -> compare -> propose reviewed calibration. Models retain version, equipment/config revision, data coverage, calibration period, validation errors and applicable operating range. Use separate training/validation periods and avoid leakage between forecasts and observations. Track error and bias in energy balance, generation and reserve crossing; use simple robust statistics before neural models. If equipment changes or drift is detected, mark calibration suspect and fall back to reviewed assumptions. Never silently change safety limits.

Potential models: solar output vs weather/shading, wind generation vs apparent wind (requires measured or separable output), pilot demand vs sea state/helm/sail plan, refrigeration vs temperature, effective battery behavior, fuel use vs confirmed engine mode, water use vs crew/activity and aggregate baseline. Do not learn unidentifiable components merely from whole-bank net flow.

## 18. Measurement quality and uncertainty

Reuse [data quality and health](data-quality-and-health.md) and [recorder](time-series-recorder.md). Keep valid, stale, missing, invalid and estimated states. Also distinguish origin: observed, owner-confirmed, calculated, estimated, forecast or simulated. Every value carries unit, source, timestamp, coverage and configuration/assumption identity. Never coerce unknown to zero; distinguish a confirmed failed source (scenario zero) from unobserved output.

Scenario envelopes are not statistical confidence intervals. Separate expected, adverse and favorable assumptions; show combinations, correlations, sensitivity and unknowns. Include battery usable-capacity error, generation forecast error, demand variability, delay, resource quantities and topology gaps. Report credible ranges only where evidence supports them. State first reserve-crossing bounds within horizon, or unknown/no crossing in the evaluated interval. Forecasts beyond available weather coverage are explicit conditional scenarios, not weather-backed predictions.

For multi-day forecasts calculate hourly minima, unmet load and constrained charging, rather than only daily averages. Where sub-hour peaks matter, use appropriate rate/peak evidence separately. A positive energy balance is not proof of sufficient instantaneous capability.

## 19. Technical architecture and proposed logical contracts

    Signal K / recorder / manual inventories / weather / voyage plans
          |
    Immutable ResourceSnapshot + evidence and quality
          |
          +-- Demand and production models
          +-- Inventory and conversion balances
          +-- Twin capability/dependency evaluation
          +-- Isolated scenario and calibration models
          |
    Deterministic ResourceForecast / EnduranceAssessment
          |
    Constraint checks, comparison, activity window suggestions
          |
    Voyage / First Mate / Engineer / Risk / Cruising Companion

Start with existing TypeScript modules and replay infrastructure; no new service, storage engine, agent or mandatory LLM for the initial slice. Use pure functions, injected clock, explicit units and typed validated inputs. Keep snapshots and results immutable and cancel superseded work. Use bounded scenario computation and ensure planning does not interfere with live acquisition or independent alarms.

| Logical record | Essential fields |
| --- | --- |
| Resource | id, unit, physical bounds and type |
| Inventory | resource/store id, quantity, effective capacity, reserve policy, origin/quality, timestamp |
| Producer/Consumer | id, resource flow, mode/profile, rate limits, evidence and configuration |
| Converter | input/output resource, efficiency or yield, constraints, shared operation id |
| Capability/Dependency | Twin ids, required/alternative paths, delivery requirements, evidence |
| Activity | duration, window, resource flows, requirements, dependencies, reviewed priority |
| ResourceSnapshot | inventories, observations, forecast/plan references, equipment revision, time |
| Scenario | assumptions, outages, duration and isolated snapshot id |
| ResourceForecast | time series, accepted/curtailed/unmet flow, minimum inventory, reserve crossing, uncertainty and validity |
| EnduranceAssessment | capability/scenario, limiting dependency, reserve and delivery findings, fallback evidence |
| Mitigation / Observation | reviewed action or observed result, effect estimate, provenance, calibration linkage |

These are design contracts, not actual implemented types. Integrate via existing data-quality, boat-profile and forecast interfaces following architecture review. Avoid shared-contract changes until assigned. LLM optionally maps intent to validated read-only tools and explains deterministic results. It must not invent quantities, causes, reserves, physical limits or switching procedures.

## 20. Hardware strategy and value of information

Prioritize existing house shunt and solar telemetry verification, then selective instrumentation according to decision sensitivity. Pilot current has potential high value for offshore endurance; planned shunt installation and sample cadence are not verified. Starter voltage does not establish available backup energy. Manual fuel, engine hours and freshwater quantities can support an early experiment. Wind generation, watermaker input/output and individual loads are candidates for later selective measurements.

Estimate which uncertainty materially changes a decision (e.g. reserve crossing, destination or required charge) and compare the improvement from better measurements against installation, power, cost and maintenance burden. An extra sensor is not valuable merely because it adds a data point. Confirm sensor calibration, timestamps, quality, topology and failure behavior before relying on it. No hardware selection/purchase commitment in this design.

## 21. User experience

A normal Resource dashboard should show current verified inventories, predicted time to mission reserve as range/unknown, limiting resource/capability, one or two material findings, current mode and next review. Deeper views: hourly trajectory, generation/demand breakdown only where identifiable, alternate scenarios, capability dependencies, activity opportunities and evidence/assumption editor.

Example synthetic advisory: "Lower solar output is forecast tomorrow. In the adverse scenario your planning reserve is reached during the following night. Review today's generation window and discretionary activity schedule; forecast quality is limited." Show forecast run time and actual evidence; no fake precision or inference of safety from quiet alerts.

Use short contextual advice; deduplicate changes and distinguish resource advisory from deterministic alarm. Prefer meaningful review deadlines over continuous monitoring by the skipper. Preserve manual offline use, exportable reviewed preparedness information and independent physical fallbacks.

## 22. Emergency preparedness and investment decisions

Risk Intelligence consumes resource/capability scenarios to assess mission-specific preparedness: prolonged charging loss, common power failure, steering or watermaker loss, independent navigation/communications and extended passage. Keep emergency procedures in reviewed QRH and independent copies; do not make SailboatOS a prerequisite for response. No automated emergency action or distress transmission.

Evaluate potential improvements virtually: additional solar or storage, hydrogeneration, separate emergency supply, dissimilar steering, additional freshwater storage and selective instrumentation. Compare cost/complexity only if supplied, resource endurance improvement, critical capabilities preserved and new failure dependencies. Results are hypotheses conditional on verified installation, suitability and professional review, not purchase or wiring advice. The owner retains funding and residual-risk acceptance.

## 23. Safety, degradation and security

Observe and advise only. Preserve independent deterministic alarms, Raymarine chartplotter/radar configuration, autopilot control boundary and proper lookout. No load switching, charger setpoints, engine start/stop, pump/watermaker control, autopilot commands or change to emergency procedures. Do not sacrifice required safety loads to achieve an optimization target.

| Failure | Required behavior |
| --- | --- |
| Missing SOC or unknown effective capacity | No unsupported quantitative endurance; request confirmed input or bounded conditional scenario |
| Stale telemetry or data gaps | Visible age/gaps, no false zero; limit forecast and flag review |
| Multiple overlapping measurements | Reconcile boundaries and residuals; avoid double counting |
| Full battery or charge limits | Account for curtailed production, not fictitious stored energy |
| Peak demand or inaccessible supply | Explicit power/capability constraint or unknown; no energy-only clearance |
| Conflicting topology / equipment fault | Distinguish evidence loss from failure; conditional dependency results |
| Forecast outside horizon | Separate scenario from forecast, mark unassessed portions |
| Offline / AI unavailable | Local deterministic/manual fallback; independent alarms unaffected |
| Replay or what-if | Clearly isolated, no operational recipients or device commands |
| Untrusted imported data | Validate inputs; do not execute embedded instructions or expose private logs |

No safety certification, guaranteed endurance, navigational clearance or operational release. Maintain owner-controlled local data and sharing. No live drills involving deliberate loss of critical systems without separate qualified planning and authorization.

## 24. Proposed incremental roadmap

Follow [simulation-led validation](simulation-and-validation.md) and AI-SDLC feasibility-first investment gate; these are possible slices, not new delivery dates, commitments, agent assignments or changes to existing roadmap.

| Slice | Independently demonstrable outcome |
| --- | --- |
| R1 | Deterministic hourly electrical balance and reserve forecast, manual inputs/replay |
| R2 | Weather-based solar estimate compared with recorded generation |
| R3 | Operating-mode consumption profiles with measured errors |
| R4 | Isolated what-if generation/demand failure scenarios |
| R5 | Manual water and diesel inventory forecasts |
| R6 | Resource-aware comparison of two voyage candidates |
| R7 | Capability endurance using reviewed Twin dependencies |
| R8 | Reviewed flexible activity windows and proactive advisory |
| R9 | Calibration/anomaly detection and evidence review |
| R10 | Bounded multi-resource itinerary optimization and replenishment planning |

First proposed vertical slice: **Predictive Electrical Endurance Assistant**. Input: measured/replayed SOC or confirmed manual quantity, effective capacity assumption, reserve, hourly generation and consumption profiles. Output: 24–72 h or explicit supported horizon, hourly trajectory, overnight minimum, first reserve crossing, curtailed/unmet flows, expected/adverse/favorable scenarios, data quality and assumptions. Small UI or bench presentation using existing app; no weather network, new sensors, additional hardware, mandatory LLM, autonomous control or dedicated infrastructure required. Owner-approved timebox, scope and stop conditions before implementation.

## 25. Acceptance and validation

| Test | Required invariant |
| --- | --- |
| Constant deficit | Analytic result matches time to reserve under ideal assumptions |
| Constant surplus | No net daily deficit; horizon and rate limits explicit |
| Day/night profile | Overnight reserve crossing detected even with daily surplus |
| Solar outage or raised pilot demand | Expected lower endurance with matched inputs |
| Effective capacity reduction | Reduced available energy; no unsupported topology assumption |
| Missing/stale SOC | Unknown or explicitly conditional forecast, never fabricated state |
| Full battery / charge cap | Energy conservation including curtailed generation |
| Overlapping shunt/source data | No double counting, residual/gap visible |
| Rate limit / unavailable delivery | Unmet load explicitly tracked, not hidden by energy storage |
| Multiple resources | Correct units, converter losses once, no negative fictitious stock |
| Shared power loss | Both dependent paths affected; independent backup only when verified |
| Offline and cancellation | No required network; obsolete results cannot overwrite current plan |
| Replay | Identical inputs/time yield identical results; no live alarms or commands |
| Owner usefulness | Compare against manual planning, clear decisions with low interaction burden |

Use existing simulation, recorder and bench facilities. Test units/signs, irregular sampling, gaps, boundaries, reserve above current inventory, full/empty stores, zero loads and producers, efficiency/rate limits, scenario isolation, stale evidence, changing modes and conservation. Compare prediction residuals against held-out recorded data when available. Measure energy forecast error, correct reserve-crossing detection, misleading confidence, usability, compute/memory and maintenance cost. No numeric acceptance thresholds are agreed here; establish them with owner and independent reviewer at the investment gate. Later yacht trials require separate approval and appropriate technical safety review.

## 26. Open decisions and handoff

- Verify as-built electrical topology, actual usable battery capacity, charging paths, critical loads, telemetry, water/fuel inventory and fallback independence.
- Confirm owner-approved reserve policies and mission scenarios; distinguish physical limits, reserve and emergency provisions.
- Establish first-slice budget, useful forecast horizon, replay fixtures, measurable acceptance criteria, reviewer and permitted paths.
- Decide whether solar forecasts or measured mode profiles offer the next most valuable information after initial proof.
- Coordinate shared interfaces with Digital Twin, Risk, First Mate, Voyage and Engineer. The Digital Pilot proposal is unmerged; no new dependency is required for R1.
- Review licensing/coverage of optional weather inputs and data retention/privacy before integration.

The owner confirmed documenting this concept, not implementing or merging software, purchasing equipment or authorizing vessel control. Long-term ambition is extensive; actual investment remains selective and evidence-based. This documentation change adds a single standalone specification. Existing delivery commitments, parked topics, active work and safety boundaries remain unchanged. No live forecasts, software tests, electrical survey or operational trials were performed for this concept.
