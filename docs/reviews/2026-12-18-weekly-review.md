# SailboatOS — Weekly Development Review #001

**Review date:** 18 December 2026  
**Reporting period:** 11–18 December 2026  
**Latest reviewed revision:** [35326415](https://github.com/jimxer74/sailboat-os/commit/35326415)  
**Archive note (25 December):** Reconstructed Markdown summary of the original delivered weekly report from available conversation records; not a verbatim transcript or a fresh audit. All statuses refer to the original review date. The original report described successful GitHub access and CI checks; those historical claims have not been independently revalidated for this archive.

## Executive assessment

Strong software progress and strategic alignment; onboard readiness remained unverified. SailboatOS was a bench-stage prototype, not ready for operational reliance. Shift emphasis from new concepts to integration, reliability, and physical verification.

## Significant progress

| Area | Reported development / reference |
| --- | --- |
| Voyage Intelligence | Route alternatives, forecast uncertainty, departure windows, daylight, wave-period restrictions and rolling replanning — [9973e2db](https://github.com/jimxer74/sailboat-os/commit/9973e2dbbae99a917be35bd7aebc7e471567396a) |
| Offline mapping | MapLibre and PMTiles chart packs for Baltic, eastern Atlantic and Mediterranean — [d54e6291](https://github.com/jimxer74/sailboat-os/commit/d54e6291265c0d4e0fc4ac0f517b5090a76d41ff) |
| Signal K | Live USB GPS path, separate from simulation — [6edc126e](https://github.com/jimxer74/sailboat-os/commit/6edc126ea459430f8f28b6a78dff3085515fa580) |
| Intelligent First Mate | Design — [b2ffca57](https://github.com/jimxer74/sailboat-os/commit/b2ffca5769ea7b447ed4cbbd735de70cd26d60cb) |
| Yacht Digital Twin | Design — [f941dd5c](https://github.com/jimxer74/sailboat-os/commit/f941dd5c67e98ec72af6db6868bfba4d1b8e543a) |
| Risk, Resilience and Emergency Intelligence | Design — [35326415](https://github.com/jimxer74/sailboat-os/commit/35326415d70967451b8ca4183f8a3ccf71a8d664) |

## Functional maturity and Signal K

Implemented but not independently verified in that review: Signal K 2.38.0 foundation, simulated HR38 playback, deterministic local alarms, notifications, recorder, diagnostics/data quality, and Voyage Intelligence. Chart-pack CI evidence was reported. Live GPS integration was in progress (SAILBOAT_SOURCE=live, GPS_DEVICE, GPS_BAUD); real GPS operation remained unverified. Raspberry Pi 4 (4 GB) had been ordered but commissioning was not confirmed.

Pending hardware verification included SeaTalkng/NMEA 2000, AIS, wind/depth, Victron SmartShunt, Renogy telemetry, and read-only Raymarine autopilot status. Prefer commissioning the Pi/core before purchasing additional AI compute. First Mate, Digital Twin and Risk Intelligence were designs; local LLM and camera capability were planned, and autonomous control remained parked. Watchkeeper design maturity was reported at that time; do not treat it as an inventory of current implementation.

## Voyage Intelligence

The review highlighted a possible wave-period rule semantics problem in apps/web/src/voyage-restrictions.ts: a period criterion applying only at the maximum wave-height threshold could permit a case such as 1.99 m / 2 s under a 2 m / 4 s rule. This was an interpretation concern, not a confirmed reproduced defect. Separate hard constraints from continuous comfort/exposure evaluation. Confirm parity of planner interfaces, forecast gaps, checked tracks, and rolling-route assumptions.

Selected references: [departure windows](https://github.com/jimxer74/sailboat-os/commit/50eebab857496ac2f49b5992100268efa752b06c), [directional benchmark](https://github.com/jimxer74/sailboat-os/commit/3b9a83b53516208e6d7a4c94575e4968f8179dc4), [daylight and wave rules](https://github.com/jimxer74/sailboat-os/commit/10fcc4d32b58630201f79f43abf09a2846e76b73), [forecast gaps and tracks](https://github.com/jimxer74/sailboat-os/commit/e4ccb9dc578c82e29e1ee2ac00a4ee91bf3b2db0), [parallel MapLibre planner](https://github.com/jimxer74/sailboat-os/commit/16eb858809b4727777296518a1a6a5e30de456d5).

## Offline and safety

Proposed a 24-hour disconnected endurance test with preinstalled chart packs, forecast expiry and coverage made explicit, recovery after failure, and independent local alarms. Distinguish coastline, chart, bathymetric and forecast coverage.

Observe and advise only. Deterministic critical calculations and alarms must be independent of AI, UI, internet and optional services. Keep the Raymarine Axiom and Wi-Fi-only Quantum independent; no joining, interception or bridging of the radar link, no supported direct radar feed, and no implication that AIS alone establishes safe lookout. Human skipper retains decisions and proper lookout.

Risk and resilience: evaluate redundancy at capability/dependency level (two autopilots sharing one power source may both fail; illustrative, not verified actual wiring). Digital Twin holds evidence and dependency facts; Risk Intelligence evaluates; First Mate presents. Start with a manual risk register and vessel-specific reviewed emergency procedures accessible independently. No generative emergency improvisation.

## Roadmap and test evidence

Foundation work was current; operational foundation and anticipatory intelligence were designed/partially implemented, vessel knowledge designed, onboard observation and integrated companion future, advanced autonomy research only. Bench stabilization through May 2027 and June 2027 earliest commissioning were planning assumptions.

The original report described passing CI at [35326415](https://github.com/jimxer74/sailboat-os/commit/35326415) and [d54e6291](https://github.com/jimxer74/sailboat-os/commit/d54e6291). No independent tests were executed or individual jobs inspected in that review. No confirmed new regression was reported; absence of regressions was not established. PR/issue results were not returned in that review; direct-commit workflow was not confirmed. Risks: disconnect/recovery, simulation contamination, stale AIS, independent alarm isolation, sudden power loss, storage exhaustion, corrupt charts, forecast expiry, interface parity, and common-cause failures.

## Ranked next priorities (as recommended on 18 December)

| Rank | Priority | Acceptance criteria |
| --- | --- | --- |
| 1 | Pi and live GPS | Actual positions, no simulated contamination, degraded state on disconnect, automatic recovery |
| 2 | Offline endurance and fault injection | 24-hour run, restart, independent alarms, explicit gaps, CPU/RAM/storage/power evidence |
| 3 | Voyage contract parity | Hard limits, missing forecast coverage, no safety override |
| 4 | Minimal Digital Twin schema | Verified/reported/estimated/unknown facts, dependency and common-cause analysis, compatible schema |
| 5 | Manual coastal/offshore risk assessment | Mission profiles, verified mitigations, unknown redundancy not accepted, no automated clearance |

Original indicative effort split: 35% hardware integration, 30% reliability, 20% voyage, 10% twin/risk, 5% other. Not a current allocation or authorization.

## Sources and limitations

Historical report referenced README.md, VISION.md, ROADMAP.md, docs/DEVELOPMENT_PLAN.md, docs/bench-baseline.md, docs/features/voyage-rules-handover.md, docs/features/chart-packs.md, docs/features/risk-resilience-emergency-intelligence.md, docs/features/yacht-digital-twin-design.md, package.json, commits and Actions. The original report was read-only; this archival summary does not assert new repository or hardware evidence.
