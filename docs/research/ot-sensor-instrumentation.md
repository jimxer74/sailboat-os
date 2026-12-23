# OT sensor and instrumentation research — HR38

23 December 2026 · Preliminary research and recommendations, not a purchase order, approved installation design or implementation authorization. Supports the [HR38 input survey](../hr38-inputs-inventory.md), [Yacht Digital Twin](../features/yacht-digital-twin-design.md), [motion learning](../specs/vessel-motion-learning.md) and E08–E10 in the [engineering backlog](../engineering-reconciliation-backlog.md). Existing Voyage integration (#49), May stabilization, June-earliest commissioning and [safety boundaries](../../SAFETY.md) remain unchanged.

## 1. Starting point and design principles

The recorded boat profile includes a Volvo Penta D2-75, approximately 220 L nominal diesel capacity, Racor 500, Raymarine Axiom 7, SeaTalkng/NMEA 2000 and Evolution EV-200 with EV-1. No fuel sender or engine telemetry has been verified on the live bus. Freshwater tank dimensions, material, count, access and usable capacity need surveying. The Pi 4 bench kit is available according to the inventory; MacArthur HAT installation remains pending. Equipment descriptions are not verified as-built data.

Prefer marine-rated NMEA 2000 devices for slow resource and engine telemetry, using correct SeaTalkng spur adapters and an approved network interface. For high-rate motion, prefer a direct local IMU acquisition path. Preserve independent navigation, steering and alarms, and keep the Quantum Wi-Fi connection exclusively with Axiom. No vessel control, changes to autopilot source selection or radar interception. Any new source must be assessed for bus loading, electrical compatibility, isolation and impact on existing instruments.

## 2. Diesel fuel consumption

A return-type diesel fuel system requires measurement of both supply and return flow to derive consumption; confirm the actual D2-75 configuration and manufacturer limits first. Net consumption = supply minus return (for example 30 minus 26 = 4 L/h, illustrative only). Meter accuracy and thermal density differences matter because two comparatively large flows are subtracted. For illustration, independent worst-case errors of ±1% at 30 and 26 L/h give up to ±0.56 L/h net error, or ±14% of the example 4 L/h. This is not a product accuracy specification.

| Candidate | Interface / capability | Qualification needed |
| --- | --- | --- |
| [Maretron FFM100](https://www.maretron.com/products/ffm100-fuel-flow-monitor-2/) + two M1AR sensors | NMEA 2000 differential flow system, positive-displacement meters; M1AR specified range 2–100 L/h each; temperature compensation supported by system | Confirm supply/return ranges at idle and full load, permissible pressure drop, pulsation, temperature, installation and matched-meter accuracy; not automatically suitable for D2-75 |
| [Flowtrecs diesel C7 Ultra](https://www.shop.flowtrecs.com/en/home/42-7-inch-flowtrecs-c7-ultra-android-bt-diesel.html) | Differential flow system with Bluetooth hub | Confirm current availability, marine suitability, low-flow accuracy and documented data-export/API; Signal K integration not established |
| [Technoton DFM D](https://technoton-usa.com/fuel_flow_meter/) | Industrial differential flow meter family; digital variants | Verify minimum flow, return-line restrictions, diesel compatibility, exact protocol and marine suitability |
| Engine telemetry and consumption estimate | RPM plus manufacturer propeller-load consumption curve, engine hours and refuelling records | RPM does not determine load; mechanical injection/MDI should not be assumed to provide measured fuel rate. Keep estimates separate from measured flow and validate against actual consumption. |

Maretron [M1AR/M2AR installation specifications](https://www.maretron.com/support/manuals/M1AR%20M2AR%20Installation%20Instructions%201.0.html) and sensor selection guide require engine flow data. The [Volvo MDI–NMEA 2000 bridge research](https://sv-straycat.de/en/volvo-nmea2000-bridge.html) relates to future engine telemetry (#55); confirm engine serial/variant, available parameters and noninterference with MDI. Do not equate reported RPM with actual fuel burn.

Recommendation: establish tank quantity and refuelling history first; add RPM-based estimated consumption only with a documented engine curve and uncertainty. Consider differential hardware later if accuracy and operational value justify cost and complexity. A qualified marine diesel installer must approve any fuel-system modification, including materials, filtration, pressure drop, fire/leak protection, bleeding and failure modes. Never compromise fuel supply or return or rely on software for engine operation. No plumbing instructions or invasive testing authorized here.

## 3. Fuel and freshwater tank quantity

| Technology / candidate | Advantages | Constraints |
| --- | --- | --- |
| [Wema/KUS S5](https://wema.co.uk/products/fuel-sender-s5-5-bolt) resistive reed-float + [Yacht Devices YDTA-01](https://www.yachtd.com/products/tank_adapter_01.html) | Simple robust sender; adapter supports existing compatible resistive/voltage senders, NMEA 2000 or SeaTalkng connector versions, up to 12 calibration points | Check sender length, flange, resistance range, clearance, material and gauge compatibility; advanced setup may require supported PC gateway |
| KUS direct NMEA 2000 sender | Fewer conversion components | Confirm exact model, certified interface, liquid compatibility, tank depth and calibration support |
| [Maretron TLM100](https://www.maretron.com/products/tlm100-tank-level-monitor-40-depth/) | Noncontact ultrasonic measurement, direct NMEA 2000; nominal maximum depth about 1 m | Acoustic clearance, dead zone, baffles, foam, condensation and heel; verify applicable installation and fluid restrictions |
| [Maretron FPM100](https://www.maretron.com/products/fpm100-fluid-pressure-monitor/) plus suitable pressure transducer | Hydrostatic head measurement where float or ultrasound impractical | Density, temperature, reference pressure and mounting; use purpose-rated wetted materials and verify potable-water suitability |
| External capacitive sensor | Noninvasive option for compatible nonmetallic tanks | Wall thickness/material and fluid dielectric properties; metal tanks generally unsuitable for through-wall sensing |

First choice after survey: reuse any suitable installed sender or fit an appropriate Wema/KUS float and YDTA-01 per independent tank. Direct NMEA 2000 sender is an alternative if geometry, calibration and price are favourable. Do not assume one sender covers multiple interconnected tanks accurately. Survey tank material/geometry, existing inspection ports, flange patterns, depth, baffles, venting, pickup and inaccessible reserve. No tank drilling or purchase from this note. Fuel systems need qualified review and appropriate marine-rated equipment; freshwater wetted materials must be suitable for potable water.

Level is not volume on irregular tanks. Calibrate using known quantities and installation-specific geometry; store calibration revision and distinguish nominal, measured/estimated, usable and reserve quantities. Heel, trim, slosh and acceleration alter the reading: retain raw data and use stable observation windows; later fit bounded attitude correction with validated data. Do not treat unknown or stale level as empty/full. Keep estimated quantities and observed values separately.

Freshwater flow meter on a suitable consumption branch is a later option: potable-water rated pulse or documented digital output, compatible pressure/flow and low-flow response; verify plumbing and watermaker arrangements. Measure production separately where practical; never equate pump operation to measured flow. Use water balance (known fills/production minus consumption) and reconcile against reliable tank-level readings.

Potential product value: range under power, arrival reserves, daily water use, watermaker production and energy cost, abnormal resource loss indicators. Do not infer a leak from one fluctuating reading; show uncertainty and require human review.

## 4. EV-1 motion availability

Raymarine's [EV-1 product specifications](https://www.raymarine.com/en-us/our-products/boat-autopilots/autopilot-sensor/ev-1-sensor-core) identify three-axis acceleration, compass and gyro angular-rate sensors. Internal motion sensing does not establish a supported raw-data interface.

The [EV-1/EV-2 installation manual, Appendix A (pp. 73–74)](https://manualmachine.com/raymarine/acu400/22304465-installation-instructions-manual/) lists PGN 127250 vessel heading and 127245 rudder angle as supported. These do not imply that EV-1 directly measures rudder angle. PGN 127251 rate of turn and 127257 attitude are not listed in this appendix; raw acceleration/gyro streaming is not documented. Firmware and actual source-specific transmissions remain to be verified. Do not assert absolute absence of these measurements on the entire SeaTalkng network.

During the approved survey, observe network traffic using a supported read-only interface, identify device NAME/source and firmware, record available PGNs, fields, rates, units, timestamps and gaps. Distinguish EV-1, ACU, Axiom and other source devices. Do not change steering configuration or inject control/source-selection traffic. Keep existing heading source authoritative. Do not make motion-learning acquisition depend on EV-1 raw data.

## 5. Dedicated motion sensors

| Candidate | Preliminary assessment |
| --- | --- |
| [Airmar H2183](https://www.airmar.com/Product/H2183) | Marine compass/attitude and rate-of-turn source; configurable NMEA 2000 outputs up to 20 Hz for supported measurements; check actual attitude PGN configuration/rate. Raw acceleration availability not established. May duplicate EV-1 heading. |
| [Maretron SSC300](https://www.maretron.com/products/ssc300-solid-state-compass/) | Marine stabilized heading and attitude option; check current availability, outputs and rate. Raw IMU streaming not established. |
| ICM-20948 + MacArthur HAT | Preferred low-cost bench candidate. [OpenPlotter IMU-only documentation](https://openplotter.readthedocs.io/latest/pypilot/imu.html) supports ICM-20948 for heading/heel/trim. [Wegmatt HAT listing](https://shop.wegmatt.com/products/openmarine-macarthur-hat) listed an optional $12 IMU at research time. Verify exact board/revision/connector, raw access and achievable rate; HAT option does not imply a ready high-frequency Signal K stream. |
| [BNO085](https://www.adafruit.com/product/4754) | Integrated fusion, acceleration and angular-rate reports; suitable for independent bench evaluation. USB-connected carrier variants require separate qualification. |
| [WitMotion HWT905 family](https://witmotion-sensor.com/products/accelerometer-with-self-recovering-magnetic-ield-chip-inclinometer-hwt905-ttl-mpu-9250) | Enclosed industrial IMU candidate; investigate exact RS485/serial variant, ingress rating, isolation, protocol, rate, calibration and timing. Not automatically marine-certified. |

Start with one dedicated IMU near a rigid, surveyed vessel reference point, with known mounting orientation and position relative to hull axes. Pi mounting convenience must not override sensor placement quality. A second sensor near forward accommodation could later characterize location-specific motion; not essential for MVP. Measure raw specific force and gyro angular rate separately from fused orientation and gravity-corrected acceleration; record sensor temperature/calibration where available. Surge/sway/heave displacement estimates suffer integration drift and are not directly measured. Magnetic disturbances, vibration, clipping, timestamps and gravity removal need validation. Candidate sampling target 20–50 Hz for motion learning, not guaranteed effective bandwidth or adequate for every impact; assess anti-aliasing and sensor saturation. Avoid heading-source interference; OpenPlotter IMU-only mode, no motor controller or autopilot commands.

The existing recorder samples latest values at 1 s ticks with minimum configured interval 1 s and default attitude interval 5 s; cannot capture a raw IMU stream. Reuse low-rate recorder for context and add bounded high-rate acquisition only after measuring hardware/compute/storage. See [motion-learning contract](../specs/vessel-motion-learning.md). Capture synchronized sail configuration, speed/heading, wind, forecast/sea-state context, loading and origin; preserve gaps and calibration versions. Model fitting and operational activation are separate, versioned and validated decisions.

## 6. Logical OT integration

```mermaid
flowchart TD
  T[Fuel and water senders / adapters] --> N[SeaTalkng / NMEA 2000]
  E[Qualified engine telemetry / optional differential fuel meter] --> N
  V[Existing EV-1 / ACU / Axiom] --> N
  N --> G[Supported marine gateway / MacArthur HAT]
  G --> S[Signal K qualified observations]
  I[Dedicated IMU via I2C / USB / serial] --> H[Bounded high-rate capture]
  S --> R[Existing recorder / low-rate context]
  S --> A[Independent alarm engine]
  R --> C[Shared session / calibration / evidence]
  H --> C
  C --> D[Digital Twin / resource and motion models]
  D --> P[Voyage / Watchkeeper / First Mate advisory outputs]
```

Arrows are data flows only; no control. No physical installation or new alarm rule is approved. Use separate data identities and quality flags for sensor measurements, estimates and simulations. The IMU path may expose derived low-rate attitude to Signal K only with safe source-selection/forwarding configuration. No unapproved bus writes.

| Data | Candidate NMEA 2000 PGN | Illustrative Signal K path |
| --- | --- | --- |
| Fuel tank level | 127505 Fluid Level | tanks.fuel.0.currentLevel |
| Freshwater tank level | 127505 Fluid Level | tanks.freshWater.0.currentLevel |
| Engine fuel consumption rate | 127489 Engine Parameters, Dynamic | propulsion.main.fuel.rate |
| RPM | 127488 Engine Parameters, Rapid Update | propulsion.main.revolutions |
| Heading | 127250 | navigation.headingMagnetic or navigation.headingTrue as appropriate |
| Attitude | 127257 | navigation.attitude |
| Rate of turn | 127251 | navigation.rateOfTurn |
| Raw accelerometer/gyro | Direct IMU interface preferred | Dedicated motion acquisition contract, not invented standard paths |

PGNs are candidate interfaces, not proof of device output. Verify actual gateway/decoder mappings, engine/tank instances, SI units, reference frames and update rates; tank level typically ratio 0–1, volume m³, fuel rate m³/s, revolutions Hz and angles rad in Signal K. Display conversions to litres, L/h, RPM and degrees only at presentation. Preserve provider/sensor identity; avoid conflicting primary heading/attitude sources. Record fuel/water quantities and engine state additively once selected; do not modify boat schema or recorder defaults now.

## 7. Recommended sequence and indicative allowances

| Order | Candidate work | Preliminary allowance (EUR) |
| --- | --- | --- |
| 1 | Dedicated IMU bench experiment, preferably ICM-20948 with planned HAT or independent USB/serial sensor | 15–100 sensor only; HAT/power/enclosure extra |
| 2 | Diesel tank sender plus adapter, if survey permits | 150–300 |
| 3 | Freshwater sender plus adapter | 150–300 per tank |
| 4 | Read-only engine telemetry bridge | 100–300 |
| 5 | Freshwater consumption flow meter | 50–150 |
| 6 | Differential diesel fuel measurement if justified | 400–2,000+; professional systems may exceed allowance |

These are rough planning allowances carried forward from the research discussion, not verified prices, a total budget, approved purchases or a final BOM. Exclude shipping, VAT variability, fittings, cables, labour and commissioning unless quoted. Maretron is likely the expensive option; obtain actual EU quotes and engine manufacturer guidance. No dependency on these purchases for current Windows development.

Pre-season E10 priority: characterize one IMU and capture quality in a small bench slice, subject to current integration completion, owner selection and May stabilization. Survey tanks/engine/network before specifying hardware. Check available Pi/HAT version, enclosure/power, sensor driver availability, timestamp loss, achievable rate, storage, offline replay and fault isolation. During commissioning validate source-specific PGNs and units, tank calibration, measured versus estimated consumption, IMU alignment and independent equipment operation; document unresolved gaps. Do not claim onboard readiness from bench tests.

Related [camera and video evidence research](camera-and-video-recording.md) extends the optional OT sensor roadmap with record-first PoE camera options, bounded SSD storage, camera/IMU calibration and synchronized session evidence. It does not change the IMU priority, current integration or procurement authority.

## 8. Evidence limits

Product links identify candidate equipment, not purchase endorsements. Key EV-1 sensor/manual, YDTA-01, Maretron M1AR range and OpenPlotter/HAT references were rechecked on 23 December 2026; remaining candidate links and budget estimates are from the preceding research and require model-specific qualification. No live network capture, vessel inspection, test execution, fuel plumbing change or hardware order occurred. Current product delivery and safety requirements remain authoritative.
