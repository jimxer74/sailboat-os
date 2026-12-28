# Animated Voyage Weather Visualization — concept and feasibility study

**28 December 2026 · Future P2 Voyage UI enhancement · Concept only.** Owner requested the study and its retention for future work, not implementation, agent dispatch, new provider access or release. Preserve current P0/P1 priorities, especially [Voyage Lifecycle Management VL-01–03](voyage-lifecycle-management.md). Follow [AGENTS.md](../../AGENTS.md), [SAFETY.md](../../SAFETY.md) and current delivery policy.

## 1. Objective

Make the selected route's expected wind and sea conditions understandable at a glance. Replace the visual clutter of static wind arrows and wave chevrons with optional animated weather layers confined to a shaded corridor surrounding the selected route. Keep the surrounding map neutral, alternative tracks visible but subdued, and route geometry, controls and essential labels readable above the weather. Retain the current static presentation as a fallback.

Inspiration: [Windy](https://www.windy.com/) for moving wind particles, directional wave visualization and time controls; [PredictWind](https://www.predictwind.com/) for weather-routing presentation and forecast/route playback. These are design references, not proposed integrations, dependencies, licenses or claims of feature parity. SailboatOS's distinctive approach is passage-specific presentation of weather encountered at the yacht's expected position and time.

## 2. Visual encoding and interaction

| Mode | Background within supported corridor | Animated foreground |
| --- | --- | --- |
| Wind | Existing sustained wind-speed gradient (kn) | Wind particles or short streamlines moving in the direction the wind blows; relative speed increases with sustained wind. |
| Waves | Existing significant wave-height gradient (m) | Repeated moving wave crests, oriented perpendicular to propagation; spacing encodes period. |
| Combined | Wave-height gradient | Wave crests plus visually distinct wind particles; wind strength via particle motion and numeric readout. |
| Classic / static | Current route coloring and map presentation | Existing static arrows/chevrons or accessible static data labels. |

Use one unambiguous background scalar at a time; don't blend wind and wave color scales into a third meaningless scale. Reuse existing continuous gradients and numeric legends, not new danger thresholds. Wind ramp: 0, 7, 12, 18, 25, 34+ kn (pale green through red). Wave ramp: 0, 0.5, 1, 1.5, 2, 2.8+ m (pale green through violet). Exact colors should be shared with the existing helpers, not independently copied.

Offer animation on/off, layer selection, opacity and low-power/reduced-motion options; provide readable numeric inspection with wind-from in degrees true, sustained wind kn, separately qualified gust maxima and interval, wave-from in degrees true, significant height Hs in m, period in s, UTC/local forecast time, source/retrieval age and quality. Preserve existing route-color modes, selection gestures, pan/zoom, comparison controls and keyboard access. Wind and wave travel arrows point toward movement (meteorological from + 180 degrees); crest motion is toward wave propagation. Do not animate forecast hourly gust maxima as precisely timed individual events.

### Wave representation

The user specifically proposed displaying tighter crest spacing for short periods and wider spacing for longer periods while using the height gradient as background. For ideal deep-water linear waves, wavelength L ≈ gT²/(2π) ≈ 1.56T² metres, where T is period in seconds. Illustrative wavelengths: 4 s ≈ 25 m, 8 s ≈ 100 m, 12 s ≈ 225 m. Actual wavelength depends on depth and current; the supplied representative period is not a full directional spectrum. At passage-map scale crests must be exaggerated using a bounded, monotonic screen-space spacing scale. Animation speed and spacing are symbolic, not a reconstruction of actual wave phases or individual wave height, breaking waves, crest positions or yacht motion. Hs is significant wave height, not maximum individual wave height. Avoid implying that tightly spaced crests alone establish unsafe conditions.

Combined mode can show different wind and dominant wave directions and help recognize head, beam or following seas relative to the planned course. True crossing-sea visualization requires separately supported directional swell/wind-wave components; one total-wave direction cannot establish it.

## 3. Two distinct time modes

1. **Encounter along passage (proposed default):** each leg or sampled section uses its own planned arrival/occupancy time and forecast evidence. This is a composite of different forecast valid times, not an instantaneous area forecast. Clearly label it as such. A virtual yacht and time slider can traverse the timed route from departure to ETA, including planned motoring and stationary manoeuvre windows where supported. Show the planned position and expected conditions at that time, not live yacht position. Preserve original option ordering and route geometry.
2. **Forecast-time playback:** all supported geographic samples represent one selected UTC valid time. Animate weather motion and allow stepping through successive hours with play/pause, scrubber and speed control. Distinguish the forecast clock from the graphical particle/crest animation clock. If a virtual yacht is displayed, synchronize it only within the selected option's planned timing; no invented track before departure or after arrival.

Changing selected route, departure, plan/revision or forecast resets/rebinds the visualization. Expiry, cancellation, back, recalculation and missing data must invalidate inappropriate frames. Where supported, historical forecasts may be viewed explicitly as historical, never as current. A future option can compare playback across alternative routes/departures or retained forecast revisions. Once the lifecycle bridge exists, add actual progress versus planned future weather as a separate observed/forecast presentation.

## 4. Static feasibility evidence

Reviewed source baseline [a7e8e81](https://github.com/jimxer74/sailboat-os/tree/a7e8e81ed4c901c155ee5fc204d1470058aa70f0). No prototype, runtime benchmark or new weather request was performed.

| Existing source | Reusable capability |
| --- | --- |
| [ionian-forecast.ts](../../apps/web/src/ionian-forecast.ts) | Hourly coordinate-bound wind speed/direction and total wave height/direction/period series, retrieved time and optional gust interval evidence. |
| [voyage-desktop-weather.ts](../../apps/web/src/voyage-desktop-weather.ts) | Existing authorized/cached forecast acquisition and source/budget controls; no new request needed for initial supported data. |
| [voyage-wizard-results.ts](../../apps/web/src/voyage-wizard-results.ts) | Timed route-derived map paint, wind and wave samples, existing continuous wind and Hs color functions. Static markers are capped near 20 samples; not sufficient alone for temporal playback. |
| [voyage-wizard-results-view.ts](../../apps/web/src/voyage-wizard-results-view.ts) | Selected result, forecast batch, route settings and calculation context. |
| [voyage-wizard-ml-view.ts](../../apps/web/src/voyage-wizard-ml-view.ts) / [voyage-wizard-options-map.ts](../../apps/web/src/voyage-wizard-options-map.ts) | Supported MapLibre wizard uses SVG for step-3 results map at the reviewed baseline. Verify actual host at implementation time. |
| [voyage-wizard-ml-options-map.ts](../../apps/web/src/voyage-wizard-ml-options-map.ts) | Alternative MapLibre results-map host; migration is not required merely to animate weather. |

Most data is already available; separate swell components are not currently requested in the reviewed standard weather path. Expected initial marginal provider cost is zero if existing downloaded data suffices. No new hardware or LLM requirement expected, but performance is unmeasured.

## 5. Data and coverage integrity

The current forecast downloads are geographically sampled series for the routing corridor, not a complete high-resolution raster. Do not treat a decorative route buffer as forecast coverage. The colored/animated area must be limited to supported samples/interpolation inside a selected-route display mask, excluding land and unsupported waters. Start with a narrow stylized route ribbon representing leg evidence if cross-track spatial coverage cannot be established. Broader spatial interpolation is optional and must be justified by the actual point geometry, model applicability, maximum distance/time gaps and coastal barriers. Do not extrapolate unsupported data, fill across land, create fictitious local weather features or imply fine-grained forecast resolution.

Use bounded interpolation with validated sample identities, coordinate geometry, UTC times, units and direction conventions. Interpolate circular directions via unit vectors (or validated wind vector components), handling ambiguous/cancelling directions explicitly; never average 359° and 1° to 180°. Avoid interpolating across missing endpoints or temporal gaps, mixed forecast runs or unsupported horizons. Calm is a known valid zero, not missing direction or speed. Mark unavailable areas transparent/hatched and label them unknown; distinguish sampled and interpolated evidence. No animation beyond available forecast validity. No coast/land leakage of the marine wave layer.

The existing wave mark can substitute route course for unknown propagation; do not carry that fallback into animation. The existing color helpers can map nonfinite input to zero; validate all required quantities before calling them. If period is missing, show height where known but suppress period-encoded crests or clearly mark period unknown; if direction is missing, do not animate propagation. Never invent gusts, periods or directions. Respect existing model limitations, provenance, provider terms and [issue #16](https://github.com/jimxer74/sailboat-os/issues/16), #21/#28/#41 restrictions. Five-day gusts remain experimental Windows playback evidence, not operational approval.

## 6. Proposed renderer architecture

Selected result + existing forecast batch/revision + timed geometry → read-only bounded visualization adapter → validated wind/wave values and masks for selected time mode → Canvas/SVG renderer → existing map and controls. Keep the visualization model independent of map host, forecast acquisition and routing engine; never feed graphical interpolation back into route scores, calculations, alarms or safety decisions.

| Candidate | Trade-off |
| --- | --- |
| Animated SVG | Smallest experiment on current results map, simple masks and patterns; many moving DOM elements may be expensive. |
| Canvas 2D overlay | Recommended first renderer candidate: efficient particle/crest drawing, gradients and clipping with existing map projection; pointer-events none where appropriate, preserve route hit targets and numeric inspection. |
| [MapLibre CanvasSource](https://maplibre.org/maplibre-gl-js/docs/API/classes/CanvasSource/) | Alternative if/when results map uses MapLibre; synchronize georeferenced canvas with map. |
| [MapLibre CustomLayerInterface](https://maplibre.org/maplibre-gl-js/docs/API/interfaces/CustomLayerInterface/) / WebGL | Higher potential throughput, more complexity and GPU/resource management; consider only after measurements justify. |
| Third-party particle renderer | Evaluate licensing, maintenance, offline assets, data contracts, bundle cost and security before adding dependency; not needed by default. |

Use existing geometry/projection and display hooks; do not create a parallel map application. Recalculate field/clip only on relevant data/time/view changes; run bounded rendering through requestAnimationFrame while visible. Use separate low-rate forecast timeline updates and frame-rate motion. Release animation, workers/listeners and buffers on navigation/unmount; pause hidden tabs, handle resize, pan/zoom, device pixel ratio and renderer failure gracefully. No network calls from animation/playback. No separate environment, service, cloud or infrastructure.

## 7. Performance, usability and acceptance

Initial design targets (not measured): 20–30 FPS on Windows with 500–1,500 particles at most, bounded wave patterns, visible corridor only, reduced/static mode for weaker devices and onboard power budget. Start with fewer particles and scale to measured device capability. Measure CPU/GPU, memory, frame time, responsiveness, energy/thermal effects and cleanup on Windows and later the selected embedded platform. Preserve independent alarm performance and route calculation responsiveness; reduce visual load before compromising these. Support prefers-reduced-motion and manual pause; color must not be the only indication, and night mode must remain legible.

Future acceptance examples:
- Offline fixture: opposite wind/wave directions, 359°/1° wrap, identical Hs with 4/8/12 s spacing, varying Hs with equal period, known calm vs missing, invalid/partial series, missing direction/period, land barriers and data gaps.
- Select different timed route options/departures; confirm exact revision binding, playback clock, distinct encounter versus forecast-time modes, correct from/toward conversion and unchanged numerical planner results/ranking.
- Missing/expired/changed forecast, timing-only route, route cancellation, switch/recalculate and no retained forecast: no stale animation or false calm. Verify zero new requests while scrubbing, playing and selecting already-calculated options.
- UI: neutral surrounding map, selected route readable, labels/legends/controls accessible, static fallback, pan/zoom and route-selection gestures intact; no implicit forecast-backed safety clearance.
- Bench: measure animation/load and cleanup, compare with current map, then exercise in the normal Windows development app. Ask owner whether animation improves interpretation enough to justify keeping it. No onboard readiness claim.

## 8. Future bounded development slices

| ID | Scope | Indicative complexity |
| --- | --- | --- |
| AV-01 | Route-clipped wind background and particles, read-only validated field, static fallback and no extra downloads. | Medium |
| AV-02 | Animated wave crests with height coloring, period spacing, propagation and numeric labels. | Medium |
| AV-03 | Combined mode with unambiguous legend and visual hierarchy. | Small–medium |
| AV-04 | Forecast time slider, play/pause and virtual yacht; distinguish encounter from common-time playback. | Medium |
| AV-05 | Compare departure alternatives and forecast revisions, reuse persistent lifecycle/history when available. | Medium |
| AV-06 | Investigate separately qualified swell/wind-wave components, encounter period, relative direction, predicted motion comfort and actual-vs-forecast context using [motion learning](../specs/vessel-motion-learning.md) and [Digital Twin](yacht-digital-twin-design.md). | Medium–large |

AV-01 is the smallest future end-to-end feasibility slice, not an authorized assignment. Reassess the map host and current shared contracts before work; proceed only after owner selection, after initial VL-01–03 and without displacing higher-priority safety, alarm/audio or pre-season data collection work. Each slice must work in the existing app; avoid speculative full-map weather raster infrastructure.

## 9. Assessment

Technical feasibility and likely user value: high, subject to the sparse forecast coverage and performance qualifications above. Initial complexity: moderate. Data available for basic wind/wave rendering: high. Additional provider requests/hardware: not expected for the initial supported corridor; not a guarantee. The study is a concept, not an implemented or tested feature. No commitments to delivery dates, live provider expansion, operational navigation, vessel control, changes to deterministic alarms, or prediction of individual physical waves.
