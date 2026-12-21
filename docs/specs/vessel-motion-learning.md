# Self-learning vessel motion and comfort model

Status: Future capability specification — owner-requested 2026-12-21. Documentation only; not authorization to start implementation or interrupt current UI integration.

## Objective
Extend the Signal K-based signal layer and historical data recorder to capture synchronized vessel motion, sail configuration and environmental conditions. Learn a vessel-specific, physics-based digital twin from actual sailing history, enabling forecast-driven predictions of motion comfort and potentially hazardous conditions for alternative routes, headings, speeds and sail plans.

## Data requirements
- Record three-axis accelerometer and gyroscope measurements, roll, pitch, yaw, angular rates and estimated heave/surge/sway where observable. Preserve raw sensor readings and calibrated derived measurements separately; distinguish specific force from gravity-corrected acceleration. Record sensor mounting position, orientation, calibration and units.
- Record actual sail plan (sails set, reefing, headsail type, pole configuration, trim where available), configuration changes, propulsion mode, heading, course, speed through water and over ground, rudder/autopilot state where available, and vessel loading/ballast estimates.
- Record apparent and true wind speed/direction, gusts, pressure, weather, wave height, period and direction, swell and wind-sea components, currents and water depth where available. Distinguish onboard measurements, external estimates and forecasts. Save forecast issue time, valid time, provider and uncertainty.
- Support optional crew comfort observations, seasickness reports and timestamped slamming/exceptional-motion observations; absence of a report is not evidence of comfort.
- Use UTC timestamps, monotonic timing for high-rate samples, source identifiers, quality flags, missing-data markers and common coordinate conventions. Preserve sufficient sampling bandwidth to capture motion and impacts (initial engineering target 20–50 Hz for IMU, subject to sensor validation); other signals retain their native rates. Align data in analysis without inventing observations.
- Store locally, offline, using bounded retention and compressed/chunked high-rate recordings. Keep representative raw episodes and exceptional-motion events for replay and model validation. Avoid blocking live navigation or critical alarms. Record configuration provenance and sensor outages.

## Physics-based learning
Use a hybrid model: a physically constrained vessel-response model (mass/inertia, restoring forces, damping, wave encounter frequency, heading/speed effects and sail-dependent heel/response) plus learned parameter estimates and bounded residual corrections from historical data. Start with a low-order model and increase complexity only with evidence. Estimate response amplitude/statistics from measured motion and environmental excitation; do not assume full hydrodynamic parameters are identifiable from onboard observations alone. Explicitly represent uncertainties in wave estimates, loading and sensor measurements.

Automatically accumulate training data and periodically fit candidate model versions locally or during permitted offline processing. Separate training and validation by voyage/time to avoid leakage. Compare with simple baselines and prior model versions, evaluate calibration and generalization across sea states, headings and sail configurations, retain versioned datasets/parameters/metrics, and allow rollback. Candidate models must pass defined validation before use; no unchecked online adaptation of safety-critical limits. Flag unfamiliar or poorly observed conditions and widen uncertainty or abstain.

## Forecast-driven outputs and integration
For each candidate route segment, combine forecast wind/waves/current, expected boat speed, heading, sail plan and loading with the learned response model. Predict distributions/ranges rather than exact future wave-by-wave motion. Outputs include roll/pitch amplitudes and rates, vertical/lateral acceleration, motion exposure duration, comfort and fatigue/seasickness proxies, and indicators of possible excessive heel, slamming or extreme motion where supported by validated evidence. Include model version, confidence, data coverage and assumptions.

Integrate with Yacht Digital Twin, Voyage Planning, sailing-performance/polar and sail-plan optimization, adverse-weather resilience, and Intelligent First Mate. Compare alternatives for ETA, comfort and hazard exposure; e.g., slowing, changing heading, reefing, delaying departure or selecting a longer route to reduce forecast motion. Recompute as forecasts or vessel conditions change. Explain trade-offs in the UI and allow user-configurable comfort preferences separate from safety limits.

## Safety and limitations
Decision support only; not a certified stability/seakeeping model or guarantee of safe conditions. Rare hazards such as breaking waves, knockdown and capsize cannot be reliably inferred solely from routine historical voyages. Retain independent deterministic safety rules and conservative operating limits; learned predictions must not suppress alarms or authorize autonomous maneuvers. Missing forecast/sensor data or out-of-domain conditions must be explicit, not treated as safe. No deliberate hazardous sea trials for training.

## Incremental future delivery
1. Add synchronized motion and context recording with replay and basic motion metrics; validate sensor alignment, calibration, timing, storage and offline operation.
2. Fit a simple vessel-specific response model on representative historical voyages; test held-out forecast-to-motion predictions against baseline and publish uncertainty.
3. Expose forecast comfort/exposure comparison for alternative routes in the existing Windows app UI; verify useful behavior on replay and real sailing data.
4. Extend physical model and hazard indicators only when sufficient evidence supports them.

Acceptance for future implementation: replayable synchronized recordings with provenance; reproducible model training and version rollback; held-out validation against a baseline with documented coverage and error; forecast-based comparison visible in the existing app; conservative behavior for missing/unfamiliar conditions; no regression to existing navigation or alarm paths.

Exact sensor hardware, schema paths, retention budget, model formulation and numerical acceptance thresholds remain to be decided during the relevant implementation slice.
