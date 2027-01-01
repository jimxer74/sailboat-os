# Roadmap

**Current direction — 29 December 2026, prepared in PR #86.** Owner directs UI-led development of a clean-slate next version. Preserve v0.1 as-is as a concept demonstrator and reusable codebase; no required integration, migration or parity. Reuse useful components selectively and retain independent safety functions; deterministic-first delivery, richer variable simulation, and eventual real-world learning. Discovery and bounded cognitive autonomy remain longer-term ambitions. See [VISION](VISION.md), [integration plan](docs/ux/INTEGRATION-PLAN.md), [AGENTS](AGENTS.md), [SAFETY](SAFETY.md). This sequence replaces previous task ordering upon integration; no implementation assignment, release, spending or schedule change.

## Current Plan priority — 1 January 2027 (latest owner decision)

**Latest owner authorization — 1 January 2027, 21:48: autonomous foundational milestone delivery.** Claude [#237](https://github.com/jimxer74/sailboat-os/issues/237) owns M1 (real map, automatic expandable display and routing coverage); Codex [#238](https://github.com/jimxer74/sailboat-os/issues/238) owns M2 (actual-weather experimental passage planning and combined delivery). Both may work through their complete checklists, make in-scope technical decisions, fix defects, coordinate directly, merge after required checks and integrate into the normal Windows Next app without intermediate owner testing or approval. These two parallel streams are the only active priorities; the owner tests the combined end-to-end functionality once ready. This is a temporary delivery exception to per-slice owner-feedback gates, not a change to the UI-led development principle for later exploratory features. Preserve existing Map/Compare/Simulate, v0.1, local work, single runtime and independent safety functions. No operational release, new paid usage, unattended external forecast requests, or blanket permission for new sources/access. Use already-authorized lawful access and explicit in-app consent where required; consolidate genuine new access/rights/privacy/cost/safety decisions rather than asking for each implementation step. Keep strict operational/legacy evidence gates; M2 may implement a separate bounded, transparent experimental estimate from actual forecasts with documented sampling assumptions and missingness, never mislabel unknown metadata or imply navigational clearance. Stop only for genuine blockers or exhausted included capacity; checkpoint and resume. No new feature expansion until final owner evaluation.

**Baseline at handoff:** #235 unified passage experiment and #236 second real coastal area (Cyclades) merged; `5aff71f9c10aafe3bd16de836a50e340ebaadfd4` [CI green](https://github.com/jimxer74/sailboat-os/actions/runs/53187473404). #236 loads a second pinned region; neither automatic arbitrary-area acquisition nor cross-region routing nor actual forecast timing is complete. #214/#218 remain evidence of NO-GO under the original strict gate, not a reason to block all separately qualified development estimates.

**Milestone acceptance (full task checklists in #237 and #238):**
1. **M1 — Claude:** normal Plan automatically discovers, obtains or extracts, validates and caches permitted real display and separate analytical land coverage on viewport/route demand; arbitrary destinations within explicitly supported bounds; whole ordered routes with buffered land checks across adjacent covered areas; no predefined-area selection or manual chart-pack workflow; real new area beyond existing Ionian/Cyclades boxes demonstrated and reopened offline after restart. Missing coverage remains unknown; display coverage is not routing coverage.
2. **M2 — Codex:** bounded route-driven actual wind/wave forecast acquisition/cache/consent using existing service, documented experimental evidence and sampling rules, consistent versioned timed candidates for multiple departures and available route alternatives, actual-forecast markers and existing Compare/Simulate on those same traces. Explicit yacht-model/current assumptions, unknowns, validity and provenance; no operational safety inference, no conversion of actual data to SIM. Current fresh workflow and actual evidence required for completion, not just historical or fixture replay.
3. **Combined owner-ready delivery — both:** agree small route/coverage-to-weather contract early, coordinate shared-file handoffs, work in parallel without duplicate runtimes, integrate and test on green main. Normal Windows app: choose a new real area, draw route, obtain authorized actual forecast, see alternative timings, Compare, Simulate, edit/retime, demonstrate valid offline cache/restart and failure states. Desktop/phone-size focused integration checks, existing CI and proportionate independent Grok review for shared evidence/security/safety changes. Codex consolidates final evidence and walkthrough with Claude. Owner tests once, then decides future work. No new provider permission or operational release implied.

## High-priority UI follow-up — 30 December 2026

**UI-LAYOUT-01 — [#94](https://github.com/jimxer74/sailboat-os/issues/94), configurable contextual layouts.** Owner explicitly prioritizes user-controlled component placement as a core enabler for discovering useful information combinations in real sailing. Complete the current resource UI [#91](https://github.com/jimxer74/sailboat-os/issues/91), then select this as the next preferred UI task before broad expansion into new contextual pages. Codex's independent analytical work [#92](https://github.com/jimxer74/sailboat-os/issues/92) may continue. Deliver movable components, remembered context-specific placement, responsive reflow and reset to contextual defaults, selectively reusing v0.1 layout code where useful. Keep critical attention and monitoring independent of customization. See [design philosophy](docs/ux/DESIGN-PHILOSOPHY.md#configurable-contextual-layouts-owner-direction-30-december-2026). Sizing and optional component selection are follow-ons; no general dashboard platform. Preserve protected T6 safety readiness. High priority is not an immediate dispatch or permission to interrupt active work.

**Resource presentation and telemetry follow-up (30 December 2026):** [RES-UI-02 #96](https://github.com/jimxer74/sailboat-os/issues/96) separates Energy, Freshwater and future Fuel into independent movable components, preserving shared intelligence. Energy retains its multi-day Trend and adds a Now power-flow view with source contributions, loads, signed battery power, and qualified charging-performance comparison; tap the charge value to toggle %/kWh. Coordinate component identities with #94 without delaying its high-priority layout slice; implement additional Now detail incrementally. [DATA-01 #97](https://github.com/jimxer74/sailboat-os/issues/97) is the preferred next backend reuse slice after #92: reuse qualified v0.1 Signal K source/timing/reconnect/replay and data-quality contracts, SmartShunt/Victron paths and Renogy battery bindings. Real Renogy Bluetooth publisher compatibility remains to qualify; the repository contains simulated bindings, not a live BLE implementation. Keep v0.1 UI unchanged, independent alarms protected and simulated/live evidence isolated. See [feature spec](docs/ux/scenarios/anchor-weather-energy.md#two-mode-energy-component-and-independent-resource-components). Queued, not dispatched; no live vessel access or new purchases authorized.

**Map architecture research (30 December 2026):** [Assessment and proposal](docs/features/map-architecture-proposal.md) preserves the owner direction: SailboatOS visualizes geographical intelligence, not nautical charts; retain bounded SVG scenes and investigate minimal MapLibre with automatic offline coverage rather than named manual packs. [MAP-01 #121](https://github.com/jimxer74/sailboat-os/issues/121) is dispatched to Codex for independent feasibility, source permissions, storage and Pi performance analysis. Decide subsequent MAP-02–06 slices using its evidence and owner feedback; do not activate automatic acquisition, select a production provider or delay the contextual opportunity UI (#120) for this study.

**Passage planning direction (owner approved, 30 December 2026):** [Next-generation Plan specification](docs/features/passage-planning-next.md) supersedes a preparation-only interpretation. Owner selects exactly three primary views: Stay (anchor/mooring ball/marina), Plan (planning and exploring next passage opportunities), Sail (active passage, including approach and arrival preparation). Make Plan a decision-oriented planning workspace usable before a specific departure is chosen, while physically staying. Preserve the underlying physical-state distinctions; no page selection changes physical state or passage authority. Compare alternatives and timing, show passage experience and resource implications, then optional preparation and explicit commitment. Reuse v0.1 weather-routing/performance/forecast-cache assets selectively; no legacy wizard or runtime integration. Prioritize PLAN-01 and PLAN-02 after #134/#135 and the owner's Stay UI refinement (#136); map coverage acquisition remains independently gated. Protect safety readiness and explicit physical-state reports.

**Plan comparison enhancement (owner approved, 30 December 2026):** [PLAN-03A #142](https://github.com/jimxer74/sailboat-os/issues/142) is Claude's next UI task after #137/#140. Expand Sail/Motor, Wind and Waves comparison rows for both alternatives together, with actual time-weighted hours/percentages and unknown coverage. Reuse v0.1 categories as a concept; harmonize magnitude colouring across the new app using its canonical wind/wave ramps, not copied legacy chart CSS. [Specification](docs/features/passage-planning-next.md#expandable-comparison-details-owner-approved-30-december-2026). Later add synchronized passage timeline/map inspection inside Plan. Codex #141 route search remains independent.

**Layered sailing-experience delivery:** [six-layer direction](docs/features/passage-planning-next.md#layered-sailing-experience-assessment-owner-approved-31-december-2026). Finish map route definition and timing (#171, #175, #176) first. Then [#178](https://github.com/jimxer74/sailboat-os/issues/178) is one bounded end-to-end wave-exposure comparison slice, including useful existing Compare/Inspect UI and targeted evidence checks. Owner evaluates it before deeper research/modeling. No standalone comprehensive physics programme, new engineering safety thresholds, invented motion/comfort estimates or unrelated infrastructure. Preserve existing independent safety and evidence limitations.

**Configurable independent alarms (next version):** [owner-approved alarm framework concept](docs/architecture.md#configurable-deterministic-alarms-in-the-next-version). Retain as protected core E04/E05/T6 capability, not a verbatim v0.1 port. Incrementally deliver typed configurable rules, qualified observations, independent episode lifecycle and local audible output, with a quiet cross-context UI and visible loss of protection. Separate measured alarms from forecast advice and the six-layer planning criteria. First end-to-end rule to be selected when development capacity permits; no new dispatch or operational activation.

**Unified Plan UX (latest owner agreement):** [Map / Compare / Simulate specification](docs/features/passage-planning-next.md#agreed-map-compare-and-simulate-workspace) supersedes separate Explore/Windows screens and the comparison-first default. Map is the common entry for open-ended exploration and known targets; Compare and Simulate share calculated alternatives. Prioritize a usable map-first workspace with editable origin/targets, daylight/time-dependent opportunity layer, then persistent selected-target opportunity monitoring, early tentative windows and revision history. Reuse existing comparisons, Inspect and v0.1 weather/routing/animation concepts. Reconcile the current #158–161 batch first; no additional competing assignment or external acquisition authorization. Incremental UI trials will resolve details; no comprehensive redesign gate. Preserve independent alarms, qualified evidence and no automatic passage activation.


## Codebase health and consolidation — ongoing, lower priority

**MAINT-01 — [#182: Incremental codebase consolidation and dead-code cleanup](https://github.com/jimxer74/sailboat-os/issues/182).** Keep the repository lean as the next version matures. Revisit at stable integration milestones (first candidate: after the current Plan map/timing and actual forecast integration) and in existing weekly reviews. Inventory active code, shared reusable modules, intentionally retained v0.1/reference experiments, and demonstrably obsolete paths; remove dead ends and redundant dependencies, consolidate genuine duplication, and align entry points and documentation. Verify runtime/config-driven references and supported behavior before deletion. Prefer small evidence-based cleanup PRs with affected tests/builds and normal CI, not a rewrite, LOC target, or additional governance process. Feature work should remove newly superseded code within its own scope. Preserve v0.1 as a reuse source, accepted research evidence, offline assets, test/simulation capability, independent alarms and all safety/data-quality boundaries. Lower priority than current feature delivery; no active dispatch or additional spending.

## Current delivery sequence — 29 December 2026

| Order | Next usable outcome |
| --- | --- |
| T0 — document alignment complete on #86; integration pending | Targeted reconciliation complete; see [result](docs/documentation-reconciliation-plan.md). Preserve R1 and historical evidence. Integrate documentation after checks/owner authorization, then select T2. |
| T1 — lightweight preparation within T2 | Preserve v0.1 and inspect only relevant reusable components and actual new-version blockers. No legacy completion, integration or full regression/phone verification programme. Correct HR38 discrepancy in applicable configuration when selected. |
| T2 — first practical new experience | Clean-slate contextual UI and [SIM-1](docs/features/simulation-and-validation.md) for the new version only, using normal Windows development. Owner can explore reusable validated scenarios, see concise context/intent/review and inspect evidence. No LLM prerequisite or simulator hookup to v0.1. First slice implemented in [apps/next](apps/next/README.md) (#87), for owner evaluation. |
| T3 | Next-version persisted passage/decision continuity, distinct physical context and intent, then persistent unresolved concern. Reuse VL/E07 logic selectively; no migration or synchronization with v0.1. |
| T4 | Qualified performance/sail-state and analytical corroboration, forecast revision history/assessment (E08/E09), one useful scenario comparison at a time. |
| T5 | At-anchor weather/resource outlook, preparation and First Mate contextual assistance, expanding reusable SIM scenarios and optional generated authorship. |
| T6 — protected throughout | E04/E05 independent alarms/audio, E10 recorder/context/motion readiness, bench stabilization and authorized commissioning. Bring forward as needed; not a final waterfall stage. |

[Engineering backlog](docs/engineering-reconciliation-backlog.md) records detailed residuals, not an independent competing delivery sequence. [Voyage lifecycle](docs/features/voyage-lifecycle-management.md), [weather cache](docs/features/weather-cache-and-quota-management.md) and [animated weather](docs/features/animated-voyage-weather-visualization.md) remain canonical behavioral/design references; WC-01–05, VL-01–06 and AV-01–04 are merged source, not fully owner-verified or onboard-qualified. Do not reimplement those slices. No dated agent assignment remains active; check local work and capacity before owner-selected dispatch.

## Current delivery sequence — 28 December 2026

Historical sequence superseded by the 29 December direction above. Original [queue and capacity note](https://github.com/jimxer74/sailboat-os/blob/fac7a4843874c193f915a64a539d1cb0d54a2c23/ROADMAP.md) retained at immutable main baseline. Do not execute it as current guidance.

## Canonical strategic roadmap — 17 December 2026

**Current delivery policy (21 December 2026):** [AGENTS.md](AGENTS.md) and [DELIVERY.md](DELIVERY.md) govern routine development: one owner-selected end-to-end task, focused checks and CI, direct integration into the existing Windows app. [SAFETY.md](SAFETY.md) preserves technical safety, independent review and operational release requirements. The [historical SDLC](docs/governance/AI-SDLC.md), startup plan and templates are reference evidence, not routine workflow gates.

The [simplicity and simulation-led validation approach](docs/features/simulation-and-validation.md) establishes needs-based feature filtering and realistic, repeatable bench scenarios as an enabling priority. Extend existing fake-boat and replay facilities incrementally to test practical usefulness as well as correctness; favor small reversible experiments and retain, simplify or defer based on bench and later onboard evidence. No new delivery dates or ownership; protect core readiness.

The [Watchkeeper human-interface design](docs/features/watchkeeper-human-interface.md) establishes the decision timeline and voice interaction as core design priorities for advisory Watchkeeper, with an attention-centric brief, contextual evidence and independent alarms. Consider a small integrated Windows UI/replay slice after current integration and verification; basic spoken advisories need not wait for full local LLM deployment. No change to delivery dates, implementation authorization or operational safety boundaries.

The [Proactive Weather Intelligence design](docs/features/proactive-weather-intelligence.md) is a high-value cross-cutting product priority grounded in owner cruising experience: persistent forecast history, meaningful change detection, location watch, continuous weather-window discovery, anchorage exposure and thunderstorm nowcasting research. Start with a small deterministic bench slice reusing Voyage weather contracts; investigate warnings, radar and lightning coverage early. No new delivery dates or ownership; protect core readiness and independent alarms.

The [Risk, Resilience and Emergency Intelligence design](docs/features/risk-resilience-emergency-intelligence.md) is a cross-cutting design priority: mission risk register and barriers, Twin common-cause analysis, approved independent QRH, dynamic risk accumulation, drills and learning. Start with manual risk/mitigation and procedure design; no new implementation dates or ownership; protect core readiness.

The [Yacht Digital Twin design](docs/features/yacht-digital-twin-design.md) expands TWIN into versioned inventory, observability, live shadow, capability reasoning, resource/behaviour models and scenario milestones, with a bounded 0.1 MVP and explicit First Mate integration. No delivery dates or ownership changes.

The [detailed Intelligent First Mate design](docs/features/intelligent-first-mate-design.md) expands OPS and ARR into use cases, architecture, phased MVP and acceptance scenarios; it does not change delivery dates or assign ownership.

The [new product vision](VISION.md) is the authoritative whole-project direction. The [strategic opportunity analysis](docs/strategic-opportunities.md) records the ten priority concepts, extended backlog, stakeholder/lifecycle gaps and research hypotheses. Existing backlog below is retained for technical continuity; where older prose describes three pillars or a narrower scope, the five-pillar vision supersedes it. No status is promoted by this document.

| Stage | Priority and deliverables | Gate / dependency |
| --- | --- | --- |
| 0 — Protect foundation (current) | Keep Signal K, local alarms, recorder, quality, map packs, Voyage and Watchkeeper work stable; finish bench recovery and verification | Existing schedule; no feature rewrite |
| A — Operational foundation | First Mate manual phase, contextual checklists, tasks, brief and debrief; [initial design](docs/features/operational-intelligence.md) | Owner assigns work; deterministic replay, offline and isolation tests |
| B — Anticipatory intelligence | Arrival/departure workflow, decision deadlines and alternatives, energy forecast and workload windows | Validated voyage contracts, data freshness, manual assumptions and resource estimates |
| C — Vessel knowledge | Versioned digital twin, dependency graph, equipment/manuals, maintenance and emergency reference, resource inventory | Verified facts distinguished from estimates; safety procedure review |
| D — Onboard observation | Survey, commission, record real performance, electrical and steering behaviour; compare predictions | June 2027 at earliest; existing commissioning and rollback gates |
| E — Integrated companion | Calibrated resource/anchor/workload models, troubleshooting, optional local assistant and voice, approved shore coordination | Useful real-world evidence; privacy and offline tests; measured compute needs |
| F — Experimental advanced assistance | Camera and acoustic research, expanded sensor fusion; separately scoped control research only if explicitly authorized | Independent safety review; no autonomous steering authorization |

Stages A–C may proceed as small bench-only slices alongside existing work if capacity permits. They do not replace the scheduled bench stabilization through May 2027 or assume new hardware, access, funding or dates. Keep one main feature in progress per existing schedule. Defer optional expansion ahead of core readiness. New implementation ownership is not assigned here; follow AGENTS.md.

### Prioritized engineering reconciliation — 22 December 2026

The owner requested that the source-review findings be queued for future development. See the [prioritized engineering reconciliation backlog](docs/engineering-reconciliation-backlog.md) for individual findings, source evidence and completion checks. The [separate documentation reconciliation plan](docs/documentation-reconciliation-plan.md) tracks text corrections only.

The **Current delivery sequence — 29 December 2026** above is the only current priority ordering. Existing E01–E12 residual requirements remain in the engineering backlog; no acceptance or scope is inferred from this reprioritization.

Early Watchkeeper correctness, the Voyage lifecycle bridge and subsequent timeline/voice MVP are sequenced above. This does not move the May stabilization or June commissioning baseline. The strategic epics below remain the longer-term product direction. No separate Preview, new orchestration or upfront rewrite.

The [OT sensor and instrumentation research](docs/research/ot-sensor-instrumentation.md) records preliminary HR38 hardware priorities: dedicated IMU for E10 data collection, fuel/water tank metering, read-only engine telemetry and later flow measurement. Survey and qualify before purchases; no change to current development sequence or commissioning dates.

### Strategic backlog and sequencing

| Epic | First useful slice | Later / evidence |
| --- | --- | --- |
| OPS | Confirmed phase + contextual tasks and preparation brief | Task conflicts, workload, event correlation |
| ARR | Arrival/departure checklist and ETA review | Supervised manoeuvre memory, verified proximity evidence |
| TWIN | Equipment identity and capability/dependency model | Condition-dependent performance and behaviour |
| RES | Manual energy forecast using bank/load/generation assumptions | Real consumption/generation, fuel/water/provisions |
| ALT | User-selected alternatives and explicit coverage | Dynamic decision deadlines and resource/capability-aware alternatives |
| HUMAN | Voluntary crew preferences and workload windows | Observed motion/experience proxies, structured handovers |
| ANCH | Forecast exposure review alongside existing anchor watch | Swing/depth/nearby evidence and resource outlook |
| EMERG | Verified offline vessel reference and emergency packet | Reviewed novice-crew UX and opt-in sharing |
| ENG | Manuals, maintenance and observed anomaly history | Diagnostic hypotheses, condition-based service |
| SHORE | Manual approved status/check-in packet | Opt-in integrations, delivery and privacy controls |

These epics are a catalogue of candidate outcomes, not a second ordered queue. Select UI-led vertical slices from them using the current T0–T6 sequence; reuse existing implementations and extend TWIN incrementally when needed. Preserve protected safety and data readiness; no parallel dispatch or implied commitment to every epic.

Success measures: less manual preparation, fewer missed noncritical tasks and unnecessary notices, faster information retrieval and voyage reassessment, lower resource forecast error, useful skipper feedback, preserved offline operation and independent safety equipment. Record concept/specification/prototype/bench/dockside/underway evidence separately. No release or date commitment beyond the existing [development schedule](docs/DEVELOPMENT_PLAN.md).

---

## Retained engineering backlog

The [development schedule](docs/DEVELOPMENT_PLAN.md) includes the 22 December current maturity comparison and remaining development sequence. Several original January–April prototypes already exist; the remaining work is integration, corrections and evidence, not rebuilding them. Bench and simulated work runs through May 2027; boat survey and installation start in June 2027 at the earliest. The sections below retain the feature backlog.

v0 is the bus, the boat file, local alarms, and a phone shell. The pieces below that are not already in the app should land as more config, more Signal K paths, and more read-only screens. They should not grow a command path, an account, or a dependency on the internet for anything that has to work underway.

The wind dial, its apparent-wind alarm, and the AIS overlay are in the app. The HR38 wind transducer model is still not recorded. The approximate electrical diagram has a wind circuit. The dial shows `--` until Signal K publishes `environment.wind.*`. The fake-boat log publishes a breeze so the dial can be tried ashore.

## Existing app foundation (source implementation, not operational acceptance)

In addition to the original instrument features below, the shared data-quality/system-health layer and local recorder are implemented. The supported [Voyage planner](docs/features/voyage-implementation-status.md) and [Watchkeeper observer/advisory UI](docs/features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) exist in source; their current integration and corrective work is tracked in E01–E07. The [maturity comparison](docs/DEVELOPMENT_PLAN.md#current-maturity-and-remaining-sequence--22-december-2026) distinguishes prior evidence and outstanding verification.

- Phone shell: a Home launcher, numeric header chips, Configure, and Manage only on layout pages. There is no bottom page menu. The newest active alarm is a banner under the header.
- Layout editing, phases 1 and 2 of [docs/configurable-views.md](docs/configurable-views.md): pages, rows, and widgets. Compound widgets are wind, alarms, AIS, the chart, anchor watch, and house batteries. Other readings use one generic widget: a number, a bar, or a gauge.
- Wind: a boat-up dial, a heading-rotated compass ring, an apparent-wind alarm, AIS triangles on the rim, and a detail card under the dial.
- House-bank current from the SmartShunt. Per-Renogy current paths are in the app and stay "not available" until a Bluetooth source exists.
- Logbook v1: one-tap entries, a Signal K snapshot, append-only edits, and CSV export. See [docs/logbook.md](docs/logbook.md).

## Parked

Not built. These stay parked until there is a reason to start them.

- Renogy Bluetooth battery plugin. Live per-battery current, state of charge, and cell temperature, through `bt-sensors-plugin-sk` or a dedicated plugin. The current paths already show "not available".
- Boat lights: visibility, control, and an automatic anchor light. The physical panel switches stay the fallback. This is a command path, so it needs an explicit change to observe-and-advise before any switch is written.
- Raymarine EV-200: read-only status, and optional manual remote control. See [docs/autopilot-control.md](docs/autopilot-control.md). v0 does not command the pilot.
- Man overboard: own-MMSI AIS detection, a fast wearable alarm, and a possible later engine stop and wind-mode tack. See [docs/mob-detection.md](docs/mob-detection.md). Not built. v0 does not stop the engine or command the pilot.

## Energy balance

The HR38 file already names the 400 Ah LiFePO4 house bank, the SmartShunt, two Victron MPPT 100/20s, the Renogy 3000 W inverter, and the 115 A alternator. House-bank current from the shunt is already on screen. A later screen can show voltage, current, and power for each source once `signalk-victron-ble` (and an alternator path, if one is measured) is publishing. The useful question is whether the bank is charging or discharging, and by how much, not a second copy of the shunt's state of charge. The Renogy DC-DC charger has no data port. Per-battery Renogy values wait on the parked Bluetooth plugin.

## Autopilot power redundancy — physical resilience study

[Independent autopilot power and steering resilience](docs/research/autopilot-power-redundancy.md) records the owner proposal for a separate nominal 100 Ah LiFePO4 autopilot battery, selectable house/starter-fed DC–DC charging, and alternative independent supply arrangements. AP-R01–AP-R02: high-value pre-season survey and qualified electrical design (full steering dependency paths, measured endurance, network power, charging and common-cause failures); AP-R03: separately approved installation/commissioning, June 2027 earliest vessel access; AP-R04: incremental read-only reserve monitoring, Twin/Risk capability assessment and Watchkeeper preventive advisories. Prioritize physical steering resilience over optional camera/AI hardware when allocating offshore-preparation resources. No purchase, wiring approval, new parallel software task or change to current integration, May stabilization or safety boundaries.

## Fuel

About 220 L of diesel and a Racor 500 are recorded. There is no tank sender yet, so v0 does not invent a level. Fuel tracking starts when a level or a flow path exists: liters remaining, a rough burn, and a note when the Racor needs a look. Still read-only.

## Cameras

**Record-first roadmap (23 December 2026):** [Camera equipment and synchronized video evidence](docs/research/camera-and-video-recording.md) contains the concrete camera shortlist, optics, power/storage budgets, replay/context contract and CAM01–CAM05. After current integration and higher-priority Watchkeeper work, consider CAM01–CAM02 small bench slices (one owner-selected task at a time) for PoE/RTSP camera evaluation, bounded SSD recording and viewing, event marks and export; coordinate context capture with E10. Aim to collect representative synchronized video during the 2027 sailing season if survey, safe installation, hardware and capacity permit. Jetson is not needed for capture. Preserve May stabilization and June-earliest commissioning; defer optional video work rather than displace core readiness. CAM04 offline learning/review follows collected evidence; CAM05 advanced advisory detection, night/thermal and multi-camera trials remain later, separately approved research. No purchase or implementation dispatch from this entry.

One forward-deck PoE camera is planned, RTSP and ONVIF, and not installed. The boat file already lists it as `planned`. A go2rtc relay on the Pi can expose that stream, and the PWA can list the streams from config. Video stays on the boat network. It is not an uplink feature. A camera-based floating-hazard aid on a separate Jetson is a preliminary design in [docs/vision-and-jetson-concept.md](docs/vision-and-jetson-concept.md); acquisition and recording can serve it before a Jetson is purchased, but detection and advisory integration remain separate later slices.

## Product concept (preliminary design)

The [product concept and phased roadmap](docs/product-concept.md#8-proposed-roadmap) describe the long-term direction. Voyage Intelligence is the first proposed application after v0. Vessel Intelligence brings together performance, energy and technical monitoring. Watchkeeper Intelligence uses that evidence to help the skipper recognise developing situations. Keep the TypeScript and Signal K core. Additional services must leave local alarms independent.

### Voyage Intelligence (multi-objective routing)

The [current Voyage implementation status](docs/features/voyage-implementation-status.md) records the supported MapLibre three-step planner and retained multi-option weather routing: real sustained wind/waves, optional currents/ensemble, departure-window and comfort/exposure comparisons, with a restricted consent-based Windows playback weather path and eligible two-day gust advisories. The ordinary gust gate stays closed. Source implementation and merged PRs are not evidence of local Windows acceptance or onboard readiness; #49 is accepted/closed; E01 follow-up verifies the latest integrated app under the current T0–T6 sequence.

The [legacy Windows demo](docs/voyage-demo.md) and single-point trial remain reproducible historical references, not the primary product workflow. [Weather source research](docs/weather-data-sources.md) includes implemented Open-Meteo point-source foundations and proposed broader gridded sources. The implementation status document distinguishes integrated bounded comparisons, closed original experiment PRs and remaining qualification. See E01/E06/E08/E09 in the engineering backlog.

Compare route alternatives by boat performance, wind, waves, currents, forecast uncertainty, crew comfort and workload, safety margins, daylight arrival, and energy. Hard constraints stay separate from soft objectives, and trade-offs are shown per component, never as one unexplained score. It is advice and does not steer. The laptop prototype already exists in source; finish its integrated Windows verification and extend incrementally with deterministic scenarios, without requiring AI hardware. It extends the weather routing agent and time-series log notes below, and runs on the boat where it can.

### Intelligent Watchkeeper

The [Intelligent Watchkeeper](docs/features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) already has an observer/advisory prototype integrated into the normal app source, including replay, manual context and sail-state inputs and local decision cards. Use the implemented v0.1 Watchkeeper code as candidate reuse for new-version validity, attention and decision timeline features. Qualify relevant independent alarms/audio (E04–E05) and adopt [timeline and spoken advisories](docs/features/watchkeeper-human-interface.md) (E07) when needed. No legacy retrofit prerequisite. Reassess whenever traffic, wind, sail configuration or data quality changes. Forecast-driven preventive decisions and deeper intelligence require qualified shared inputs; no operational validation is implied.

The final two research phases concern supervised adjustments and bounded autonomy. Both would require a separate change to the advisory boundary, independent safeguards and review. Neither is authorised. The human lookout and independent Axiom and Quantum equipment remain essential.

### Vessel performance and polar calibration

Actual against expected performance, from designer polars and later from measured polars built out of recorded sailing data, with leeway and current and sail configuration notes. Needs the time-series log. No HR38 polars are recorded yet.

### Maintenance and technical monitoring

Engine and electrical measurements, run time and service intervals, a maintenance log, and trend detection that does not diagnose a fault from one reading. Engine data on NMEA 2000 is unverified.

### Local AI assistant

A local, optional assistant for questions on current state, explanations of alerts and route comparisons, and summaries and handovers. It calls approved deterministic services, never fabricates values, and is never styled as an alarm. Alarms never depend on it. See [docs/local-llm-hardware.md](docs/local-llm-hardware.md).

## Vision and Jetson expansion (preliminary design)

**Concept only. Not planned for v0, and not built.** A forward camera and a switched NVIDIA Jetson Orin Nano Super could act as an advisory, daylight-first look-out aid for floating hazards that AIS does not show: fishing buoys, marker buoys, logs, rope and nets, small boats without AIS. The recommended shape is two tiers. The Raspberry Pi 4 stays the 24/7 core (Signal K, alarms, logbook, phone app), and the Jetson sits on its own switched 12 V breaker, reads Signal K over the private LAN, and publishes advisory hazard events back. That avoids a second NMEA 2000 gateway; a single-box Jetson with an Actisense NGX-1 is the documented alternative, and NGX-1 support in Signal K is unproven. It does not steer or command the pilot, and the Raymarine Axiom and the Wi-Fi-only Quantum radar stay independent. The first step is only to record forward video on passages. See [docs/vision-and-jetson-concept.md](docs/vision-and-jetson-concept.md).

## Tablet navigation

Freeboard-SK and KIP are Signal K webapps. The full Signal K image already knows how to serve them. A tablet layout in Sailboat OS should link to them, or host them beside this PWA, rather than draw its own chart. The phone PWA stays the alarm and instrument surface.

## AIS and radar targets

The boat file records an AIS unit (make, model and class not recorded) and the Raymarine Quantum radar as present. Whether the AIS unit feeds the bus that Signal K will read is not confirmed. The Quantum radar is Wi-Fi only to the Axiom and is deliberately not bridged, so radar targets will not appear in Signal K without a different, wired radar. The approximate electrical diagram lists breakers for both, and that diagram is not exact. The app can already list AIS targets, draw them on the wind dial, and highlight a close approach from paths that arrive on Signal K. It computes CPA and TCPA locally. The alarm engine has a local closest-approach rule (`ais-cpa`, set at `/api/ais-alarm`) on the same notifier path as the anchor alarm. It only works from AIS targets that arrive on Signal K. A radar target rule would need a radar on the bus, which this boat does not have. No autopilot reaction.

## Uplink, for real

The ntfy notifier and its offline queue are the seam. The next step is a Tailscale or WireGuard interface on the Pi, fed by the Starlink Mini when it has sky, and by marina Wi-Fi when it does not. The tunnel carries alerts out. It is not a path back into the bus.

## More boats

A new boat is a new JSON file that passes the schema. Shared code should not gain hull-specific branches. If a rule needs a fact that is not in the file, add the fact to the schema.

## Later / ideas (not planned yet)

Not planned yet. These are notes, not a commitment to build them.

### Time-series log

The bounded recorder from the January 2027 plan is built as a first version: the [time-series recorder](docs/features/time-series-recorder.md). It is a separate process that records selected Signal K paths (navigation, wind, pressure, rudder and autopilot state, house and autopilot electrical, solar, attitude) with a per-path interval, deadband and heartbeat, explicit quality states and gaps, and retention by age and size. It stays local. The alarms never read it. This replaces the earlier proposal to retain every datapoint. The notes below build on it and are not planned yet.

When an uplink is up (Starlink, marina Wi-Fi, or a phone hotspot), the log can sync to long-term storage. The data stays the owner's. The file format and the place it lands should both be open, in line with no accounts and no lock-in. A different disk, a different host, or a copy the owner keeps themselves should all be possible.

From that history, later analysis could derive performance numbers and measured polars: target boat speed for a given true wind angle and true wind speed. Those polars could then feed weather routing against a wind and weather forecast. Routing is advice. It does not steer, and the onboard alarms never read the log or the forecast. They keep running on the live bus alone.

The logger should draw as little power as practical, and stay a separate module. Heavy work, such as fitting polars or running a route, belongs on another computer, not on the Pi that is keeping the watch.

### Lighting control

Interior and cockpit lights could switch to red when it gets dark, from sunset time or a light sensor, with selectable scenes such as night sailing, at anchor, and day. This would be the first thing Sailboat OS actually switches, so it would have to be a separate module that the owner turns on, outside the core.

The manual switches always work and override the module. The parked note above is the current statement of this idea: visibility, control, and an automatic anchor light, with the physical panel switches kept as the fallback. Nothing safety-critical is switched without that fallback.

Building it requires an explicit change to the observe-only principle, and to the boat-config rule that rejects commandable gear. Until that change is made on purpose, this stays parked.

### Temperature sensors

Several temperatures around the boat, for example the LiFePO4 house bank, the fridge, and the engine room. DS18B20 1-Wire probes, or something similar, would run into the Pi and be published on Signal K, on paths such as `environment.inside.*` and `electrical.batteries.*.temperature`.

Each sensor would have its own warning and alarm, high and low, set in the boat config. Alerts would use the existing local alarm path and the ntfy uplink, and they would still fire with no internet. The feature only observes. It does not switch anything.

The engine-room cable should be pulled before the E1 insulation closes, so the probe can be added without opening that work again.

### Configurable app views

Phases 1 and 2 of [docs/configurable-views.md](docs/configurable-views.md) are built: the app renders a validated layout of rows, and Manage can change pages, rows, and widgets. Home, the numeric header, and Configure are in the app as well. Compound widgets (wind, alarms, AIS, map, anchor watch, house batteries) are placed as one unit. Other readings use one generic widget: a number, a bar, or a gauge. TV auto-cycle is still an idea. The owner can add pages and fill them from the catalog. Each generic widget binds to one Signal K path.

Layouts live in an open, versionable config file. It can be copied to another boat, kept in git, and used with no internet. Now, Wind, Alarms, Nav, Anchor, and Engine are the default pages. Log, Home, and Configure are part of the app and are not layout pages.

Widgets stay read-only. Alarms stay in the alarm engine. A layout does not decide when something is wrong, and it does not command the boat.

### Weather routing agent

An agent could plan a passage from a weather forecast and the boat's polars. It would start from the designer's polars, and later use measured polars from the [time-series log](#time-series-log): target boat speed for a true wind angle and true wind speed. During the passage it would watch progress. When a new forecast arrives, or the boat is slower than the plan, or the wind shifts, it would propose a route change with a short reason.

The skipper reviews each proposal. Route evaluation should run locally with cached forecasts and visible expiry. Cloud analysis is optional when connected. Offline, the last accepted plan stays on the boat. Onboard alarms continue using the live bus independently of planning.

## Still out of scope

Steering, autopilot, engine start, windlass, bilge pump, and seacocks. Advice can name those systems. The software does not operate them. The parked EV-200 note does not put pilot commands into v0. The parked MOB note does not put an engine stop or a pilot command into v0.
