# Roadmap

**Simulation for UI-led development (29 December 2026):** [simulation specification](docs/features/simulation-and-validation.md). Introduce importable, validated scenarios and reproducible simulated evolution alongside the first clean-slate UI slices, reusing existing playback and normal app. Optional LLM scenario authorship later; no LLM prerequisite or separate deployment. Preserve the fixed regression loop and isolation.


**29 December 2026 owner direction; proposed transition sequence on PR #86 (not yet merged):** [From UX research to the existing product](docs/ux/INTEGRATION-PLAN.md). Develop a clean-slate context-aware UI alongside the intact existing UI in the same app, with selective reuse of good components and shared capabilities. UI-led, concept/specification-supported delivery. T0 reconcile canonical vision, roadmap, backlog, agent instructions and feature/technical contracts before finalizing #86 or new dispatch; do not leave contradictory old priorities active. Preserve the A–C research and four reviews as historical evidence. Then verify the normal app and resolve actual residuals, deliver the first new contextual UI slice, extend shared passage/decision state and qualified analytical corroboration and anchor/resource outlooks. Protect independent alarms, commissioning and recorder readiness. The dated queue below predates merged WC/VL work and must be reconciled, not re-executed. No new task authorization, dates or safety boundaries.

**Voyage Lifecycle Management (28 December 2026, owner-approved design):** [canonical specification](docs/features/voyage-lifecycle-management.md). P1 cross-pillar enabler: save candidate passages, explicitly activate one persistent execution and share confirmed route intent with Watchkeeper, First Mate, Weather, Vessel and recorder. Prioritize VL-01–03 early in existing Voyage integration after the current selected slice, before active-route reassessment; VL-04–06 add progress, revisions and debrief. No new delivery dates, assignment or operational authorization.

## Current delivery sequence — 28 December 2026

**Owner-approved priority:** consolidate the newly integrated Voyage capabilities in the existing Windows application, then make the saved-plan → activation → Watchkeeper workflow work end to end. Do not start another planning experiment or duplicate work already in progress. This sequence supersedes older priority ordering below; detailed completion checks and residuals are in the [engineering backlog](docs/engineering-reconciliation-backlog.md).

| Order | Priority | Next usable outcome |
| --- | --- | --- |
| 1 | P0 | Verify latest integrated Windows application (E01 follow-up); fix material regressions. |
| 1a — next selected | P0 | [WC-01: persistent weather cache and cache-first reuse](docs/features/weather-cache-and-quota-management.md). Codex next after preserving/finishing current work; address owner-reported quota block. WC-02/03 follow based on evidence; no rate-limit bypass. |
| 2 | P1 | VL-01: saved passage library. Check for local work before taking ownership. |
| 3 | P1 | VL-02: explicit activation and persistent active execution. |
| 4 | P1 | VL-03: read-only Watchkeeper active-passage context. |
| 5 | P1 | Complete E02 validity corrections; retain E03 coverage/wording safeguards. |
| 6 | P1 | VL-04: progress, deviation and updated ETA. |
| 7 | P1 | E08/VL-05: durable comparable forecast history and active-passage reassessment, with explicit skipper-approved revisions. |
| 8 | P2 | E09: configurable, versioned vessel/sail inventory, performance and reviewed limits; do not rank routes on invented polars. |
| 9 | P1, protected pre-season | E04/E05: independent deterministic alarms and dependable local audio. Bring forward if readiness or a safety defect requires it. |
| 10 | P2 | E07: shared decision timeline and basic spoken advisories. |
| Following | P2/P3 | VL-06 debrief, proactive weather/location watch and First Mate; protect E10 recorder/motion-context readiness before 2027 sailing data collection. E06/E11 only as needed; E12 later. |

**Temporary capacity constraint (28 December, Helsinki time):** owner reports Codex unavailable until 13:00; only Claude is available before then. Finish the current slice, inspect local status/worktrees (VL-01 may already be in progress), verify the normal app and take VL-01 only if unclaimed/nonconflicting. If VL-01 is blocked by existing work, select a bounded non-overlapping E02 residual instead, subject to owner selection. Do not assume Codex is available at 13:00 without checking; do not interrupt ongoing work or bypass required independent review. This is a dated capacity note, not a standing agent assignment or permission to launch parallel work.

**Future P2 UI enhancement (28 December 2026):** [Animated Voyage Weather Visualization — AV-01–06](docs/features/animated-voyage-weather-visualization.md). Route-clipped wind particles, moving wave crests with period spacing and height coloring, combined mode and forecast/encounter playback. Concept only, after initial VL-01–03 and protected higher-priority work; no change to the current delivery sequence, provider access or implementation authorization.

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

The **Current delivery sequence — 28 December 2026** above replaces the original 22 December ordering. Existing E01–E12 requirements remain in the engineering backlog; no acceptance or scope is inferred from this reprioritization.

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

After the current integration and prioritized engineering reconciliation above, retain OPS and ARR as the first new First Mate design experiments, then RES and ALT using existing Voyage capabilities. Early Watchkeeper corrective work and the timeline/voice slice take precedence over starting unrelated new product areas, subject to owner selection. TWIN is a shared incremental foundation, not a large up-front rewrite. Emergency reference and debrief are low-cost parallel design candidates only if core delivery is protected. All ten epics are planned, except overlaps with separately documented existing prototypes.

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

The [current Voyage implementation status](docs/features/voyage-implementation-status.md) records the supported MapLibre three-step planner and retained multi-option weather routing: real sustained wind/waves, optional currents/ensemble, departure-window and comfort/exposure comparisons, with a restricted consent-based Windows playback weather path and eligible two-day gust advisories. The ordinary gust gate stays closed. Source implementation and merged PRs are not evidence of local Windows acceptance or onboard readiness; #49 remains the verification priority.

The [legacy Windows demo](docs/voyage-demo.md) and single-point trial remain reproducible historical references, not the primary product workflow. [Weather source research](docs/weather-data-sources.md) includes implemented Open-Meteo point-source foundations and proposed broader gridded sources. The implementation status document distinguishes fixture-only resilience work and open/unmerged sailplan, independent hazard and reassessment PRs. See E01/E06/E08/E09 in the engineering backlog.

Compare route alternatives by boat performance, wind, waves, currents, forecast uncertainty, crew comfort and workload, safety margins, daylight arrival, and energy. Hard constraints stay separate from soft objectives, and trade-offs are shown per component, never as one unexplained score. It is advice and does not steer. The laptop prototype already exists in source; finish its integrated Windows verification and extend incrementally with deterministic scenarios, without requiring AI hardware. It extends the weather routing agent and time-series log notes below, and runs on the boat where it can.

### Intelligent Watchkeeper

The [Intelligent Watchkeeper](docs/features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) already has an observer/advisory prototype integrated into the normal app source, including replay, manual context and sail-state inputs and local decision cards. Complete current Voyage verification first, then correct proposal validity, review timing and coverage status (E02–E03), expand independent alarms/audio (E04–E05), and evolve the existing UI into the [decision timeline and basic spoken advisories](docs/features/watchkeeper-human-interface.md) (E07). Reassess whenever traffic, wind, sail configuration or data quality changes. Forecast-driven preventive decisions and deeper intelligence require qualified shared inputs; no operational validation is implied.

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
