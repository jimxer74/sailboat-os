# SailboatOS — safety boundaries

Development is not operational navigation. Preserve existing technical safety requirements; do not confuse less paperwork with less safety.

- Observe and advise only. No vessel control, route push, autonomous distress or remote control. Autopilot, MOB auto-stop, Renogy BLE and lighting remain parked unless separately approved. Keep operational vessel connections/notification recipients disconnected from desktop trials.
- Deterministic local alarms independent of UI, internet, cloud, AI, voyage and watchkeeper services. Advice distinct from alarms. AI may explain verified outputs, not own critical calculations or improvise emergency sequences.
- Proper lookout and independent navigation equipment mandatory. Axiom 7 and Wi-Fi-only Quantum independent; never bridge/intercept radar. EV-200 controlled from Axiom only.
- Local-first; external weather optional. Distinguish forecast, observed, simulated, missing, stale, invalid and estimated. No missing-to-zero or all-clear inference. Preserve provenance, coverage, expiry and fail-closed behavior. Separate simulated/live data and notifications. Use actual runtime/configuration boundaries for operational isolation, not a warning label; no separate desktop installation required.
- Qualified authorized providers only, within entitlement, attribution/licensing, privacy, caching, rate/size/time limits. #16/#21/#28/#41 conditions remain. Live gust activation requires separate authorization. Negative/fault/offline/restart and bounded-work tests where relevant.
- Independent focused review of safety boundaries, alarms, security, material data-integrity/shared safety contracts and vessel integration. Cross-family review where practical; never self-approve required review. Maintain relevant hazard evidence; no blanket reclassification of existing safety issues.
- Owner authorizes residual risk, dockside/underway trials and operational release separately. Evidence maturity and historical technical safety/release requirements remain, including independent qualified review where required, G4/G5 and May stabilization/freeze/rollback conditions. CI or desktop UI testing is not maritime certification.

References only when relevant: [hazards](docs/governance/hazard-register.md), [historical safety/release requirements](docs/governance/AI-SDLC.md), [release and rollback](docs/release-and-rollback.md). Stricter issue-specific safety constraints win.
