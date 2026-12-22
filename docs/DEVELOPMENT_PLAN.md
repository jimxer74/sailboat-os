# SailboatOS development schedule

> **Strategic direction update (17 December 2026):** See the [canonical vision](../VISION.md) and [strategic roadmap](../ROADMAP.md) for the expanded five-pillar scope. The dated delivery baseline below remains in force: protect bench readiness through May 2027 and onboard work from June at the earliest. New epics are gated, not additional date commitments; agree capacity and ownership before implementing them.

> **Current program operating model (21 December 2026):** [AGENTS.md](../AGENTS.md) and [DELIVERY.md](../DELIVERY.md) govern routine development: one owner-selected end-to-end task, focused checks and CI, direct delivery to the existing Windows app. [SAFETY.md](../SAFETY.md) preserves technical safety, evidence and operational release requirements. The [historical AI-SDLC](governance/AI-SDLC.md) and startup plan are reference evidence, not routine workflow gates. The dated schedule and capacity assumptions below remain planning targets; cycles are not mandatory administrative gates. See the [prioritized engineering reconciliation backlog](engineering-reconciliation-backlog.md) for the next corrective slices after current integration.

Planning baseline · 13 December 2026

This is the delivery plan for the [product vision](product-concept.md) and [feature backlog](../ROADMAP.md). Dates are targets, with completion decided by the evidence described below.

## Planning assumptions

- The boat is unavailable through May 2027. Plan the first survey, wiring and installation for June 2027 at the earliest. If access starts later, move the onboard sequence by the same amount.
- Assume one owner working part time, assisted by coding tools, with roughly 8–12 owner hours per week for decisions, review, bench work and trials. This is a planning assumption to revise after the first month.
- Use two-week development cycles. Allocate about 60% of capacity to planned features, 25% to verification and documentation, and 15% to defects and uncertainty. Keep one main feature in progress.
- December–May targets are detailed. June–December depends on access and observations. Dates from 2028 onward are planning windows with lower confidence.
- Preserve the TypeScript/Node and Signal K foundation. Choose additional languages, storage or compute only for a demonstrated need. The existing laptop is sufficient to begin.
- A simulated demonstration, a bench result, a dockside result and a result underway are different evidence. Record which supports each feature.

## Intended product outcome

Voyage Intelligence compares passages using vessel performance, weather, crew preferences, arrival constraints and uncertainty. Vessel Intelligence combines current state, performance history, energy and maintenance. Watchkeeper Intelligence relates developing traffic and environmental conditions to the boat and requests skipper attention.

The first onboard release provides reliable local instruments, alarms, recording and passage support. The longer-term app adds calibrated advice, a grounded local assistant and validated watch assistance. Supervised steering and bounded autonomy remain separate research milestones in the [Watchkeeper specification](features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md), with no promised release date.

## Delivery calendar

| Window | Main work | Deliverable and completion evidence |
| --- | --- | --- |
| 14–31 Dec 2026 | Establish the baseline | Reproducible installation and playback, recorded current test results, one canonical Git checkout, release and rollback instructions, inventory of known and unknown HR38 inputs. Confirm the available bench kit. |
| Jan 2027 | Reliable data and history | Consistent units, source and observation times, stale/missing/invalid states, subsystem health and a bounded local recorder. Replay recorded fixtures and demonstrate storage retention, export and recovery. |
| Feb 2027 | Voyage Intelligence prototype | Vessel profile, configurable limits, forecast fixture, candidate routes and deterministic evaluation. Compare at least two routes with distance, ETA, exposure, constraint violations and explicit missing assumptions. |
| Mar 2027 | Passage planning workflow | Select a forecast source after reviewing data access and caching terms. Add import/cache/expiry, departure comparison, saved scenarios and a route comparison UI. Demonstrate planning with an expired forecast and with no internet. |
| Apr 2027 | Bench release integration | Run the core on the Pi if available. Add energy history and manual maintenance records, combine instrument and voyage screens, and exercise an advisory Watchkeeper observer using replay. Defer advanced advice if core reliability needs the time. |
| May 2027 | Installation readiness and contingency | Freeze new features by mid-month. Complete a bench soak, fault/restart exercises, backup restoration, installation inventory and staged commissioning procedure. Resolve defects and prepare a recoverable release image. No boat-dependent acceptance is claimed. |
| Jun 2027, earliest | Survey and dockside installation | Inspect the real network, power and equipment first. Confirm interfaces and revise the installation design and purchases. Install the minimum core, verify actual Signal K paths and document every connection. |
| Jul–Aug 2027 | Supervised observation underway | Record representative passages, compare readings with independent instruments, tune alert behaviour with recorded evidence, and compare planned versus observed passage performance. Keep a defect and data-gap log. |
| Sep–Oct 2027 | First onboard release | Resolve findings, prove recovery and offline use on the actual installation, and publish supported equipment, known limits and rollback instructions. Target the first usable onboard release only when these checks pass. |
| Nov–Dec 2027 | Review the first season | Analyse recorded passages, improve vessel performance estimates, energy trends and maintenance workflows. Decide the next season’s sensors and camera trial from measured gaps. |
| Jan–Jun 2028 | Vessel and voyage refinement | Calibrate performance where data supports it. Improve crew preferences, motion proxies, forecast sensitivity, energy estimates and route monitoring. Add a grounded assistant prototype behind a replaceable service interface. |
| Jul–Dec 2028 | Advisory Watchkeeper and camera trials | Evaluate combined traffic/wind assessments underway with a human watch. Trial daylight video capture and detection if equipment and dataset quality permit. Publish measured limitations by condition. |
| 2029 onward | Integrated yacht intelligence | Mature the three pillars, onboard assistant, historical learning, configuration for additional boats and operational support. Consider supervised control research only after a separate evidence review. |

These windows do not promise completion of every idea. The first release is intentionally bounded, and later features advance as observations justify them.

## First twelve weeks

### Cycle 1 progress · 13 December 2026

The project root is the Git checkout tracking `origin/main`. The current bench uses Windows and Node 24.12.0. Follow the [quickstart](../README.md#quickstart) for local playback. The [architecture](architecture.md) describes the existing services.

The first data quality change covers dashboard startup. A delayed HTTP response must preserve the observation time and leave any live reading in place. The [dropout checks](dropout-tests.md) describe how to reproduce this. Continuous stream readings still use local receipt time. Source identity, clock differences, invalid values and per-sensor expiry policies need further work before the recorder.

The [bench baseline](bench-baseline.md) maps the HR38 inputs and describes recovery. Only Windows is available as of 13 December. The Pi is in transit. Continue software work on Windows until the hardware is available. Confirm vessel sources during commissioning.

### Cycle 2 progress · 13 December 2026

The alarm service retains source identity when available and separates observation and receipt times for snapshots and stream updates. Tests cover delayed HTTP responses, invalid GPS fixes, wind-only startup, replay and clock differences. The [bench report](bench-baseline.md#sensor-diagnostics) showed 14 of 15 inputs during simulated playback. Live expiry still uses receipt time. Next, define the recorder format, sampling limits and retention budget using this evidence.

### Cycle 3 progress · 13 December 2026

The [Windows recorder](history.md) captures selected simulated readings in a separate process. A 45-sample trial produced matching database and export replays. Tests cover retention, reopening, disconnected samples and oversized input. Pi storage endurance and full backup restoration remain open.

The [time-series recorder](features/time-series-recorder.md) supersedes that bench recorder and delivers the cycle 3 prototype early, on 14 December. It runs as its own supervised process with per-path interval, deadband and heartbeat, valid, estimated, stale, missing and invalid states, explicit gaps, retention by age and size, JSONL and CSV export, a read API and replay through the playback feed. A kill test covers power loss. Pi storage endurance and backup restoration are still open.

### Data quality and system health · 14 December 2026

The [data-quality and system-health layer](features/data-quality-and-health.md) delivers the rest of the January data item early. A pure shared package, `packages/data-quality`, defines the valid, estimated, stale, missing and invalid states, an envelope with SI value, observation and receipt times and source, per-path rules, and the subsystem rollup. The recorder now uses the shared rules. The alarm engine exposes `GET /api/data-quality` without changing any alarm behaviour, and the web server exposes `GET /api/system-health` with subsystem and process health. A read-only **System health** page is on Home and linked from Configure. All consumers, including the web screens (20 s for streams, 15 s for positions) and helm-load, now take their limits from the one shared rulebook.

The [Voyage demo](voyage-demo.md) brings forward part of cycles 5 and 6 for early owner review. It compares two Preveza to Corfu itineraries at the owner's assumed 5 kn, shows synthetic weather inputs and gaps, and saves scenarios locally. Vessel inputs, real forecast provenance and the wider scenario matrix remain open. The earlier recovery and Pi checks still apply.

An independent [Open-Meteo bench panel](voyage-demo.md#real-forecast-at-the-ionian-test-point) now shows real forecasts at one fixed point. Windows checks covered manual download and offline display. This leaves route-wide coverage, issue times and onboard validation open.

### Planned cycles

| Cycle | Dates | Reviewable result |
| --- | --- | --- |
| 1 | 14–27 Dec 2026 | Baseline architecture, run instructions, current checks and prioritized issues. |
| 2 | 28 Dec–10 Jan | Data quality design and a reproducible stale/missing-input demonstration. Allow holiday capacity. |
| 3 | 11–24 Jan | Recorder and replay prototype with source timestamps, retention and export. |
| 4 | 25 Jan–7 Feb | Data pipeline review, recovery evidence and route/forecast/vessel input contracts. |
| 5 | 8–21 Feb | Deterministic two-route evaluation with fixture data and transparent speed assumptions. |
| 6 | 22 Feb–7 Mar | Route comparison screen, saved example scenarios and prototype review. |

At the end of each cycle, demonstrate the result, record unfinished work and choose the next smallest deliverable. At month end, revise the forecast using actual owner time and unresolved defects. The March planning review decides how much of April’s optional work fits.

## Bench environment through May

The laptop hosts development, repeatable scenarios, route analysis and the existing fake boat. A Pi can host Signal K, alarms, the PWA and recording when the bench kit is available. Use a phone or tablet on the local network to exercise installation, readability, reconnects and offline behaviour.

Keep a catalogue of deterministic scenarios covering normal sailing, stale or malformed readings, a disconnected bus, wind shifts, close and diverging AIS tracks, low simulated battery values, unavailable forecasts and storage failures. Label every simulated source. Bench GPS can exercise a receiver connection, but cannot validate the boat network.

Use selected paths and sampling rates with configurable retention. Measure write volume and storage use before choosing the final history backend. Keep the existing JSONL logbook working. Set up export and restore before accumulating substantial data.

The May review targets a seven-day bench run with no unexplained process exits or unbounded storage growth, repeatable restart/reconnect results, visible recording gaps and a successful backup restoration. These are proposed project acceptance targets. They establish bench readiness only.

## Boat access and commissioning

Sequence the work by access days rather than assuming continuous availability.

1. **First 2–3 access days** — Inventory actual equipment, labels, wiring routes and network topology. Confirm the power and data interfaces, mounting, environmental constraints and independent equipment operation. Update the boat profile from observations.
2. **Next 3–5 access days** — Complete the installation design and appropriate installation review, then fit the minimum compute, network and verified data connections. Record the as-built installation and a rollback procedure.
3. **Next 2–3 access days** — Dockside commissioning. Validate source identity, units, timestamps, disconnects, boot/recovery, storage, Wi-Fi coverage and notification delivery. Track unsupported paths explicitly.
4. **Following suitable outings** — Start with short supervised passages and expand the observations. Gather varied conditions when available. Resolve defects between outings and preserve the original recordings.

These are effort allowances, excluding delivery delays, weather and remediation. A June visit alone may not complete commissioning. If the planned access or suitable passages do not happen, move the first onboard release date.

## Release scope and dependencies

| Capability | First onboard release | Later development and dependency |
| --- | --- | --- |
| Dashboard and local alarms | Existing configurable views, qualified values, health and tested notification behaviour | Accessibility, additional layouts and supported boat profiles |
| History and logbook | Bounded recording, replay, snapshots, export and backup | Performance calibration and maintenance trends require real history |
| Voyage Intelligence | Compare supplied candidates, cached forecasts and explicit assumptions | Improved route generation, current/tide effects and uncertainty analysis depend on chosen data and validated models |
| Energy | Actual available bank measurements and history | Generation/load balance, autonomy and per-battery values need verified sources |
| Maintenance and fuel | Manual records, equipment inventory and user-entered service history | Automatic runtime and fuel estimation wait for supported measurements |
| Crew and comfort | Optional preferences and workload assumptions visible in comparisons | Motion and fatigue proxies require defensible models and relevant observations |
| Watchkeeper | Experimental replay observer, with actual feed coverage shown | Combined advisory recommendations require traffic, vessel and sailing evidence plus reviewed scenarios |
| Camera hazards | Optional recording only if installation is ready | Daylight detection depends on camera trials and labelled representative footage |
| AI assistant | Optional desktop prototype outside release-critical work | Onboard runtime follows measured memory, power and latency requirements |
| MOB and equipment control | Existing research remains outside this release | Read-only beacon work requires actual identities and approved test arrangements. Control needs a separate scope decision |
| Multiple boats | Preserve configurable profiles | Validate a second boat before claiming broad compatibility |

The main dependency chain is reliable observations → recording and replay → route and vessel models → observed passage comparisons → calibrated advice → integrated watch assistance. Assistant explanations and camera research can proceed separately once their inputs exist.

## Decisions and purchasing

- **December–January** — Confirm weekly capacity, available Pi/GPS kit and canonical checkout. Choose retention targets and the first passage example.
- **February–March** — Establish what polar data can be obtained, which forecast source is usable and what missing-data behaviour the prototype needs.
- **April–May** — Prepare an equipment inventory and provisional installation list. Bench purchases should answer a specific test need. Boat-specific connectors, wiring and interfaces remain provisional until the survey.
- **After the June survey** — Finalise installation purchases using verified equipment and routes.
- **After the first season** — Decide whether camera, extra sensors, storage or Jetson compute are justified by recorded gaps and measured workloads.

No hardware budget has been supplied. Costing and availability checks belong at each purchase decision. This plan does not assume all proposed equipment will be purchased.

## Schedule protection

If capacity falls below the assumed range, keep the December–March core sequence and move optional April work. Protect May’s stabilization period by dropping AI, camera and advanced Watchkeeper scope first. If boat data differs from the simulator, prioritize adapters and data quality before new advice.

If boat access slips, continue replay, scenario coverage, planning UI and documentation on the bench. Do not mark wiring, calibration or onboard acceptance complete. If an initial passage reveals gaps, collect further evidence before claiming broader operation.

Track each milestone with an owner, target date, dependency, acceptance evidence and remaining limitations. The owner makes product and hardware decisions and leads onboard observations. Coding tools assist with implementation, fixtures, analysis and documentation. Installation specialists participate where the actual work requires their expertise.

## Long-term completion

The full advisory vision is reached when the three pillars work together with traceable inputs, useful offline behaviour, a measured vessel model, evidence from repeated onboard use and clear handling of uncertainty. A local assistant can then explain supported results and retrieve records.

Autonomous watch assistance has no credible fixed completion date at this stage. Its research can progress from simulation to separately approved supervised studies once the relevant dependencies and evidence exist. The product roadmap remains useful even if that research never leads to a deployed control feature.
