# SailboatOS — Weekly Development Review #002

**Review date:** 25 December 2026  
**Reporting period:** 18–25 December 2026  
**Latest reviewed revision:** [f9c9c577](https://github.com/jimxer74/sailboat-os/commit/f9c9c577), 23 December  
**Archive note:** Markdown rendition of the delivered weekly report, with UI graphics converted to text/tables. Findings and statuses are historical as of the review, not a fresh audit.

| Indicator | Reported result |
| --- | --- |
| Commits returned | 131 |
| PRs merged | 13 |
| Latest main CI | Passed |
| Operational readiness | Unverified |

## 1. Executive assessment

Substantial progress from isolated feasibility experiments toward an integrated, usable application. The most important outstanding task remains completing Voyage planner integration and verifying it in the actual Windows app. Developments: real-weather routing and bounded advisory gust forecasts in MapLibre; restored offline chart packs; lean governance and abandonment of separate Preview packaging; documentation/source reconciliation; Watchkeeper safety and usability findings; future hardware research (motion, cameras, engine telemetry, autopilot power resilience).

The principal risk is incomplete integration and operational verification, not a shortage of concepts. Retain one feature at a time; finish Voyage before opening another major stream.

## 2. Significant changes

### 20 December — integration of feasibility work

| PR | Reported outcome |
| --- | --- |
| [#14](https://github.com/jimxer74/sailboat-os/pull/14) | Fixture-based ICON Global gust integration merged |
| [#21](https://github.com/jimxer74/sailboat-os/pull/21) | Gust integration readiness merged, restricted |
| [#28](https://github.com/jimxer74/sailboat-os/pull/28) | Retimed weather resilience and gust exposure merged |

These establish useful deterministic calculation foundations, not unrestricted production provider readiness.

### 21 December — product integration

| PR | Delivered change |
| --- | --- |
| [#38](https://github.com/jimxer74/sailboat-os/pull/38) | MapLibre primary Voyage planner |
| [#40](https://github.com/jimxer74/sailboat-os/pull/40) | Route-specific gust replay |
| [#42](https://github.com/jimxer74/sailboat-os/pull/42) | Bounded gust provider and cache |
| [#43](https://github.com/jimxer74/sailboat-os/pull/43) | Gust advisory presentation |
| [#48](https://github.com/jimxer74/sailboat-os/pull/48) | Lean development process |
| [#51](https://github.com/jimxer74/sailboat-os/pull/51) | Weather planning in existing Windows app |
| [#52](https://github.com/jimxer74/sailboat-os/pull/52) | Custom route forecasts and manual refresh |
| [#53](https://github.com/jimxer74/sailboat-os/pull/53) | Offline chart packs restored |
| [#54](https://github.com/jimxer74/sailboat-os/pull/54) | Normal Windows service integration |
| [#56](https://github.com/jimxer74/sailboat-os/pull/56) | Coastal and incomplete forecast handling |

Existing multi-option weather routing retained; gust functionality supplements existing routing algorithms. Source: [Voyage implementation status](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/docs/features/voyage-implementation-status.md).

### 22–23 December — architecture and future capabilities

Documentation reconciliation D01–D08 completed. The following are specification or research progress only, not working onboard capabilities:

- [Watchkeeper human interface](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/docs/features/watchkeeper-human-interface.md): three-layer preventive intelligence, attention-centric timeline, audible advisories and conversational interface.
- [Vessel motion learning](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/docs/specs/vessel-motion-learning.md): synchronized recording of motion, sail configuration, environment and performance.
- [OT instrumentation](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/docs/research/ot-sensor-instrumentation.md), [157686cd](https://github.com/jimxer74/sailboat-os/commit/157686cd): fuel/water metering, engine telemetry, dedicated motion sensors.
- Camera situational awareness [4317ac3e](https://github.com/jimxer74/sailboat-os/commit/4317ac3e): staged synchronized record-first video before operational detection.
- Autopilot power resilience [62ef02e4](https://github.com/jimxer74/sailboat-os/commit/62ef02e4): dedicated supply and steering dependencies.

## 3. Functional maturity

Verified means evidence in a defined software, fixture or bench scope, not navigation certification.

| Capability | Maturity |
| --- | --- |
| Signal K data foundation | Previously bench-verified |
| Simulated instrument data | Previously bench-verified |
| Local deterministic alarms | Implemented; prior bench evidence |
| Data quality and system health | Implemented |
| Local time-series recorder | Implemented |
| Offline MapLibre charts | Implemented; integration checks reported |
| Multi-option weather routing | Implemented; final UI verification pending |
| Gust exposure | Fixture-verified |
| Real-weather desktop gust acquisition | Implemented; restricted verification |
| Retimed adverse-weather resilience | Fixture-verified |
| Active passage reassessment | In progress |
| Joint route and sailplan optimization | Experimental PR |
| Voyage hazard margin assessment | Experimental PR |
| Watchkeeper observer/advisories | Implemented prototype; corrections needed |
| Independent audible alarms | Planned expansion |
| Conversational local AI | Planned |
| Motion and comfort model | Specified |
| Yacht Digital Twin | Specified |
| Camera threat detection | Research |
| Engine telemetry | Planned |
| Autonomous steering | Not authorized |

Open experiments at review: [#20 sailplan comparison](https://github.com/jimxer74/sailboat-os/pull/20), [#23 joint optimization](https://github.com/jimxer74/sailboat-os/pull/23), [#27 hazard assessment](https://github.com/jimxer74/sailboat-os/pull/27), [#32 heavy-weather avoidance](https://github.com/jimxer74/sailboat-os/pull/32), [#33 forecast-change reassessment](https://github.com/jimxer74/sailboat-os/pull/33). Do not count as integrated functionality; integrate selectively.

## 4. P0 — Voyage regression

[PR #57](https://github.com/jimxer74/sailboat-os/pull/57) remained open. The reported defect: no saved forecast can produce a motor-based timing estimate in weather-enabled planning, creating ambiguity about weather-informed results.

Reviewed proposed changes: apps/web/src/voyage-desktop-view.ts, apps/web/src/voyage-desktop-weather.ts, apps/web/src/voyage-wizard-results-view.ts, apps/web/test/voyage-wizard-gust-view.test.ts. Proposed correction separates explicit download from saved reuse and suppresses misleading options when acquisition fails. Required flow: explicit download consent or saved reuse without network request; validate coverage, freshness, provenance; calculate alternatives only with usable forecast; otherwise explain failure and recovery.

Author reported successful Edge tests including three forecast comparisons after download and saved reuse without new requests; not independently reproduced or exact-head CI verified in review. Immediate candidate for completing [#49](https://github.com/jimxer74/sailboat-os/issues/49).

## 5. Signal K and offline architecture

PR #54 supervisor distinguishes simulation from live data; desktop weather is enabled only in Windows simulated configuration. See [supervisor](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/scripts/supervisor.mjs), [source tests](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/scripts/signalk-source.test.mjs), [architecture](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/docs/architecture.md). No new live SeaTalkng/NMEA 2000 evidence; verify sensor mapping, units, timestamps, stale data, reconnect and source identity before commissioning.

Offline expectations (not proof of full offline operation): instruments, local alarms, recorder and installed charts functional; timing-only planning available; weather planning limited to usable cached forecasts; new forecast acquisition requires internet; future local AI must not require cloud. Desktop cache matches route/layer and retrieval age under six hours; model issue time unknown. Different acquisition behavior between normal MapLibre and restricted Windows path warrants consolidation after verification.

## 6. Safety architecture

Independent deterministic safety layer (validation, CPA/TCPA, anchor watch, thresholds and alarms); advisory intelligence (weather, risk, alternatives, explanation); skipper makes decisions and executes. Independent alarms must operate without AI, internet or Voyage services. No autonomous vessel control. See [SAFETY.md](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/SAFETY.md).

Static findings from [engineering reconciliation backlog](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/docs/engineering-reconciliation-backlog.md), not independently reproduced:

| Finding | Risk |
| --- | --- |
| Acceptance tied to card identity, not exact proposal revision | Stale advice remains accepted |
| Snooze may not respond to changed circumstances | Escalation missed |
| Manual confirmations lack validity | Stale assumptions |
| “All good” status | False confidence |
| TCPA as time to act | Misleading deadline |
| Browser alarm sound | Gesture restrictions / unreliable delivery |

Correct before expanding AI recommendations. Quantum Wi-Fi-only radar remains independent of SailboatOS and Axiom link must not be intercepted or bridged. AIS is not comprehensive awareness of non-AIS traffic, debris or fishing gear. Camera/AI research does not close this gap. No new supported radar interface identified.

## 7. Weather intelligence restrictions

Primary wind/waves planning horizon five days, variable coverage; restricted Windows desktop gust advisories two days; extended gust qualification three days, limited evidence. Five-day gusts research/fixture only. Desktop gust acquisition applies to eligible corridors with 2–21 points. Ordinary production gust access gated. Retrieval time is not model issue time. Gusts must not silently affect safety classifications or ranking outside approved scope. Provider quota, attribution, privacy and caching constraints apply. See [#16](https://github.com/jimxer74/sailboat-os/issues/16), [#41](https://github.com/jimxer74/sailboat-os/issues/41), Voyage implementation status.

## 8. Test and verification assessment

Earlier Windows integration evidence: 896 passed, 8 skipped, 0 failed ([#49 comment](https://github.com/jimxer74/sailboat-os/issues/49#issuecomment-7920874675)). This count belongs to earlier integration, not necessarily latest main.

Latest recorded main CI [51290032831](https://github.com/jimxer74/sailboat-os/actions/runs/51290032831) for f9c9c577: dependency install, automated tests, TypeScript check and web build passed. No software tests were executed by the weekly reviewer.

Missing/unconfirmed tests: P0 normal Windows real-weather UI, empty/failed forecast recovery, retained alternatives; P1 offline cold start/recovery, Signal K disconnect/stale/reconnect, Watchkeeper invalidation, alarms with browser closed, independence from AI/Voyage failures; P2 synchronized high-rate motion recording; actual NMEA 2000 commissioning before onboard use.

## 9. Architecture drift and technical debt

Documentation reconciliation clarified maturity and shared responsibilities. Remaining concerns: multiple Voyage paths; provider logic divergence; shared versioned polar/sail-state contract; duplicate advisory logic across First Mate/Watchkeeper/Voyage; recorder sampling insufficient for motion learning. Existing default attitude recording 0.2 Hz (5 s), minimum interval reportedly 1 s; proposed motion recording 20–50 Hz (100–250x default). A bounded high-rate path is needed if requirements retained. See [recorder config](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/services/recorder/src/config.ts) and E10 backlog.

## 10. Ranked development priorities

| Rank | Priority | Acceptance criteria |
| --- | --- | --- |
| 1 | P0 E01 — Voyage integration (#57/#49) | Normal UI real-weather routing, meaningful multiple options, no misleading cache miss, reuse without requests, missing/expired explicit, provider/gust restrictions retained |
| 2 | P1 E02–E03 — Watchkeeper advisory validity | Material change invalidates old advice, snooze cannot suppress escalation, confirmations expire, TCPA correctly described, coverage limits visible |
| 3 | P1 E04–E05 — Deterministic alarms | Agreed thresholds/hysteresis, missing-data behavior, concurrent priority, restart recovery, audible operation without browser/AI/internet |
| 4 | P1 — Offline/Signal K recovery | Repeatable disconnected cold start, feed interruption/recovery, explicit stale state, independent alarms, no live/sim confusion |
| 5 | P2 E07 — Decision timeline | Three repeatable scenarios, evidence-linked advice, expiry/revision, skipper decision records, alarms unaffected; basic voice without full LLM |
| 6 | P2 E08–E09 — Proactive weather | Material change detection, selected passage reassessment, exposure/uncertainty explanation, alternatives without automatic route changes |
| 7 | P2 E10 — Motion data collection before season | Measured rates, aligned timestamps, calibration, gaps, retention, replay, bounded compute |

Recommendations only, not authorization for parallel work.

## 11. Roadmap

December 2026: current Voyage integration and lean process. January–April 2027: bench development, Watchkeeper fixes, alarms, offline resilience, shared intelligence and recorder. May: stabilization, regression, recovery and rollback. June earliest: onboard survey and integration, controlled validation. Dates remain planning assumptions, not guaranteed readiness. See [development schedule](https://github.com/jimxer74/sailboat-os/blob/f9c9c577/docs/DEVELOPMENT_PLAN.md).

## 12. Sources, limitations and conclusion

Original report retrieved private GitHub commits, PRs, issues, CI, selected patches and architecture documents via authenticated integration; public search did not surface private repo. Unverified: current Windows revision/running app, actual GUI acceptance, exact-head PR #57 CI, all-file audit, Pi/GPS/network readiness, real vessel data/radar, separate documents outside accessible context. Counts include documentation and merge commits, not delivered features. Review itself was read-only; archiving is a separate documentation action.

Overall: strategic direction strong, process improved, integration progressing, Voyage completion outstanding, safety needs correction, offline evidence incomplete, onboard readiness not established. Finish existing Voyage planner, then strengthen Watchkeeper and independent alarms. No immediate need for more governance infrastructure, separate deployment packages or large new feature streams.
