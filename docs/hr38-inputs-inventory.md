# HR38 inputs inventory

Written 14 December 2026. This lists every boat input that SailboatOS uses or plans to use, where it is expected to come from, and how sure we are. It uses only facts that are already in the repository: [hr38.json](../packages/boat-config/boats/hr38.json), [electrical.md](electrical.md), [autopilot-control.md](autopilot-control.md), [autopilot-load-monitor.md](features/autopilot-load-monitor.md), [temperature-sensing.md](temperature-sensing.md), [mob-detection.md](mob-detection.md), [architecture.md](architecture.md), [bench-baseline.md](bench-baseline.md), [ROADMAP.md](../ROADMAP.md), and the alarm engine and web sources. Nothing was checked on the boat.

## Read this first

- **No input has been seen on a live bus.** The Pi and the MacArthur HAT are not installed, so every Signal K path below has so far only been exercised by the simulated playback. The Signal K path is what the software reads. The source is what the repository expects or the owner said.
- **Two statuses per row.** *Gear* is whether the equipment exists. *Signal* is whether its data is known to reach Signal K on that path.
- **Status words.**
  - **confirmed**: the owner stated it as fact and the boat file records it as present. This is not a survey. It means the equipment is there.
  - **owner-reported-unconfirmed**: the owner believes it, and it has not been checked on the boat. The boat file marks it as such where it has a field for it.
  - **unknown**: the repository has no answer.
  - **planned**: not fitted, set up or built. It is a design or a recommendation.
  - **absent**: nothing provides it, or the design excludes it.
- **Missing is never zero.** The software shows an input that is not arriving as missing, stale or invalid. It does not fill a value in.
- **System health.** The read-only [System health page](features/data-quality-and-health.md) groups these inputs into subsystems (position, heading, wind, depth, speed through water, AIS, steering and autopilot, house electrical, starter, solar, pressure) and shows each one's state from the fitted status in the boat file and the quality of its paths.
- **OT sensor candidates (23 December 2026).** See [fuel, tank and motion instrumentation research](research/ot-sensor-instrumentation.md) for preliminary hardware options, EV-1 PGN limitations, tank/engine survey checks and recommended acquisition priorities. No sensors assumed fitted or purchased.
- **Survey window.** The HR38 is ashore in Greece. Boat checks wait for the spring 2027 survey and commissioning (see [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md)).
- **Bench kit** (README): a Raspberry Pi 4 (4 GB), a SanDisk High Endurance 64 GB microSD card and a USB GPS are ordered. The MacArthur HAT and sensors are deferred. The plan of 13 December listed the Pi as in transit. It has since arrived (owner, 15 December), together with the microSD card and the USB GPS. Setup is in [raspberry-pi-setup.md](raspberry-pi-setup.md).

## Top unknowns

1. How and whether rudder angle (`steering.rudderAngle`) reaches Signal K, and its sign. The helm-load monitor depends on it.
2. The source of autopilot state (`steering.autopilot.state`). Nothing in the repository provides it.
3. Whether the EV-1 publishes heel or attitude.
4. The autopilot drive: the Type 1 linear drive is owner-reported and unconfirmed. The overload thresholds (6 A and 10 A) rest on it.
5. The second SmartShunt on the EV-200 feed is not fitted. Its Bluetooth update rate and current sign are unverified, and the alarm needs a reading at least every 15 s.
6. Where position, heading, speed through water and depth really come from (Axiom, DST810, SeaTalk instruments, a GPS) and with which reference. No separate GPS is recorded.
7. The wind transducer make and model, and whether true wind arrives calculated.
8. Whether an AIS receiver or transponder is on the bus that the Pi will read.
9. How the bilge float switch reaches Signal K at all.
10. No fuel tank sender, and no recorded engine data on the bus.

## Navigation and instruments

| Input | Signal K path | Expected source | Gear | Signal | Used by | How to confirm |
| --- | --- | --- | --- | --- | --- | --- |
| Position | `navigation.position` | Not recorded. No separate GPS in the boat file (`gps` is **unknown**). A fix may come from the Axiom. The bench kit has a USB GPS. | unknown | unknown | Anchor drag, stale-data alarm, AIS closest approach, map, logbook | List sources in Signal K at the survey and see which device sends position. Check loss-of-fix handling. |
| Speed and course over ground | `navigation.speedOverGround`, `navigation.courseOverGroundTrue` | Same as position | unknown | unknown | Wind dial, AIS, Watchkeeper, logbook | As for position. |
| Heading | `navigation.headingTrue` | Not recorded. The EV-1 is the sensor core of the autopilot, but the boat file does not say what publishes heading. | unknown | unknown | Wind dial, AIS bearing, Watchkeeper | Find the publishing device. Check the heading reference (true or magnetic). [bench-baseline.md](bench-baseline.md) lists it. |
| Speed through water | `navigation.speedThroughWater` | Airmar DST810, or the SeaTalk log. The boat file says it is not confirmed that the DST810 supplies both depth and speed. | confirmed (DST810 and a log instrument) | unknown | Wind dial, Watchkeeper | Check which device publishes it and its calibration. |
| Depth below transducer | `environment.depth.belowTransducer` | Airmar DST810, or the SeaTalk depth instrument | confirmed | unknown | Depth chip, anchor | Same, plus the transducer reference. |
| Depth below surface | `environment.depth.belowSurface` | Needs the transducer offset. Not recorded. | unknown | unknown | Display | Measure and record the transducer offset. |
| Water temperature | not mapped | The DST810 is recorded as measuring temperature. The app does not read it. | confirmed (DST810) | absent in the app | None | Decide whether to use it. |
| Barometric pressure | `environment.outside.pressure` | No source recorded. | unknown | unknown | Watchkeeper trend strip only, drawn when a reading exists | Find a source on the bus, or a sensor (not chosen yet). |

## Wind

| Input | Signal K path | Expected source | Gear | Signal | Used by | How to confirm |
| --- | --- | --- | --- | --- | --- | --- |
| Apparent wind angle and speed | `environment.wind.angleApparent`, `environment.wind.speedApparent` | SeaTalk wind instrument on a 5 A breaker. **Transducer make and model not recorded.** | confirmed | unknown | Wind dial, apparent-wind alarm, helm monitor | Read the transducer label. Confirm the angle sign and units on the bus. |
| True wind angle (water) and speed | `environment.wind.angleTrueWater`, `environment.wind.speedTrue` | Unknown. Calculated by something on the bus, or by Signal K. | unknown | unknown | Wind dial, Watchkeeper baselines | Find out whether an instrument or a plugin calculates it. |
| True wind angle (ground) | `environment.wind.angleTrueGround` | Not generated in the playback. Unknown on the boat. | unknown | unknown | Optional | Check availability independently of water-referenced wind. |

**Future survey candidate:** [Dedicated autopilot power and steering resilience](research/autopilot-power-redundancy.md). Confirm complete power/control/network/drive/return paths of both pilots, charger and alternator topology, actual consumption and common dependencies. Proposed battery, additional monitor and control head are not assumed installed.

## Autopilot and steering (read only)

| Input | Signal K path | Expected source | Gear | Signal | Used by | How to confirm |
| --- | --- | --- | --- | --- | --- | --- |
| Rudder angle | `steering.rudderAngle` (not in the boat file; read by the helm monitor module) | EV-200 rudder reference sensor. Rudder angle shows on the Axiom, so it should be on SeaTalk NG, probably PGN 127245 through the MacArthur HAT. | confirmed (rudder reference) | owner-reported-unconfirmed | Helm-load monitor (advisory) | Wheel to starboard, check the value goes positive. If not, set `rudderSign: -1`. Confirm the PGN and source. |
| Autopilot state | `steering.autopilot.state` | **Unknown.** Nothing in the repository publishes it. The parked `signalk-autopilot` plugin or a PGN mapping would. | unknown | unknown | Helm-load monitor (not assessed without it) | Decide the source. Check mode changes in Signal K. |
| Autopilot target and engaged | `steering.autopilot.target.*`, `steering.autopilot.engaged` | Same parked plugin | confirmed (EV-200) | planned (parked, SAI-38 is the control part) | Nothing yet | Phase 1 of [autopilot-control.md](autopilot-control.md). |
| Heel (roll) | `navigation.attitude` | EV-1, **unverified** whether it publishes attitude | confirmed (EV-1) | unknown | Helm monitor, optional | Look for attitude on the bus. |
| Drive type | none | Raymarine Type 1 linear drive, owner-reported | owner-reported-unconfirmed | n/a | Overload thresholds | Read the drive label. Raymarine part M81130 is the 12 V Type 1. Then set `drive.confirmation` to `confirmed`. |
| Autopilot supply current | `electrical.dcload.autopilot.current` | A second Victron SmartShunt IP65 300 A in DC energy meter mode, through `signalk-victron-ble`. **Not fitted.** | planned | planned | `autopilot-overload` alarm (off by default), helm monitor | Fit it, then see the path appear. Measure the Bluetooth update interval (the alarm needs one reading every 15 s). Check the sign. Compare with a clamp meter. The path is taken from the plugin's source comment and not seen on the running system. |
| Course computer, sensor core, firmware | none | ACU-200 and EV-1 are in the boat file. Versions are not recorded. | confirmed (models) | unknown | None | Read the versions. Confirm the EV-1 on the live bus (PGN 126996 and its source address). |
| Control head | none | Raymarine Axiom, no p70s | confirmed | n/a | Display only | None. |
| Second autopilot | none | Geonav/Cetrek on its own 30 A circuit | confirmed | absent (no data recorded) | None | Record make, model and whether it has any data output. |

## Electrical

| Input | Signal K path | Expected source | Gear | Signal | Used by | How to confirm |
| --- | --- | --- | --- | --- | --- | --- |
| House state of charge | `electrical.batteries.house.capacity.stateOfCharge` | Victron SmartShunt, through `signalk-victron-ble` (Bluetooth) | confirmed | planned (plugin not set up) | House battery alarm, header | Pair the shunt, check the path and scaling. |
| House voltage and current | `electrical.batteries.house.voltage`, `electrical.batteries.house.current` | SmartShunt. Signal K sign: positive is charging. | confirmed | planned | House batteries widget, logbook | Check the sign with a known load. |
| Starter voltage | `electrical.batteries.starter.voltage` | SmartShunt auxiliary input. The SmartShunt measures the house bank and the starter battery separately ([electrical.md](electrical.md)). | confirmed | planned | Starter battery alarm | Check the auxiliary input wiring and the path. |
| Per-battery current, four Renogy | `electrical.batteries.renogy1.current` to `renogy4.current` | Renogy Bluetooth through a plugin (`bt-sensors-plugin-sk` Renogy class). **Parked (SAI-18).** | confirmed | planned (parked) | Shows "not available" | Not before SAI-18. The Wi-Fi interference caveat on the Pi is in [temperature-sensing.md](temperature-sensing.md). |
| Renogy cell temperatures | `electrical.batteries.{id}.cellN.temperature` | Same parked plugin | confirmed | planned (parked) | None | Test against the real batteries in spring. |
| Solar, two MPPT 100/20 | none mapped | Victron, readable by Bluetooth instant readout | confirmed | planned | Energy balance screen (planned) | Pair both, record the paths. |
| Rutland 1200 wind generator | none | Own regulator or MPPT, **which one is not recorded**. Probably no data. | confirmed | absent | None | Identify the regulator. Contribution would be inferred from shunt current minus solar. |
| Renogy DC-DC charger | none | Renogy 12 V 60 A, set to 30 A. No Bluetooth, no data port. | confirmed | absent | None | None. |
| Alternator (115 A, Volvo Penta D2-75) | none | No sensor. The diagram does not show the charge path. | confirmed | absent | None | Decide whether to measure it. |
| Bow-thruster battery | `electrical.batteries.bowThruster.voltage` (simulated in the playback only) | No monitor recorded. Capacity not recorded. | confirmed | absent | No alarm | Decide whether to monitor. |
| Inverter | `electrical.inverters.main.dc.temperature` (simulated in the playback only) | Renogy 3000 W. No data source recorded. | confirmed | absent | None | Check whether it reports anything. |
| Bilge float | `sensors.bilge.float` | The float switch is an automatic contact. **How it reaches Signal K is not recorded.** | confirmed | unknown | Bilge alarm | Find or fit the input that publishes the contact. Test with water. |
| Bilge pump running | none | Electrical.md recommends sensing it, read only. | confirmed (pumps) | planned | None | Decide the sensing. Whether the second pump is a bilge pump or a shower sump is unverified. |

## Propulsion, tanks, environment

| Input | Signal K path | Expected source | Gear | Signal | Used by | How to confirm |
| --- | --- | --- | --- | --- | --- | --- |
| Engine data | `propulsion.*` (mentioned, not mapped) | Volvo Penta D2-75. "Engine data on NMEA 2000 is unverified." A J1939 gateway may exist. | confirmed | unknown | None | Look for any engine PGNs. |
| Engine running | none | Possibly the DC-DC charger's D+ line, or RPM if present. Not confirmed. | confirmed | unknown | None | Decide the signal. |
| Fuel level | `tanks.fuel.*` (simulated in the playback only) | **No tank sender.** About 220 L, approximate. | confirmed (tank) | absent | None. The app does not invent a level. | Fit a sender if wanted. |
| Engine room, house battery, fridge, cabin temperatures | `environment.inside.engineRoom.temperature`, `electrical.batteries.house.temperature` and others | Planned: RuuviTag over Bluetooth, DS18B20 1-Wire. Nothing bought. | n/a | planned | None yet | Winter bench test in [temperature-sensing.md](temperature-sensing.md). |

## AIS, radar, safety

| Input | Signal K path | Expected source | Gear | Signal | Used by | How to confirm |
| --- | --- | --- | --- | --- | --- | --- |
| AIS targets | `vessels.*` (position, speed, course, name, MMSI) | An AIS unit is recorded (3 A breaker). **Make, model and class are not recorded.** Whether it feeds the bus that the Pi will read is unknown. | confirmed | unknown | Wind dial, AIS alarm, Watchkeeper | Check the unit and whether targets appear in Signal K. An empty list is shown as missing, never as clear water. |
| Radar | none | Raymarine Quantum, Wi-Fi to the Axiom only. **Deliberately not bridged.** | confirmed | absent (by design) | None | None. It stays independent. |
| AIS MOB beacons | `navigation.state` (ais-sart), `vessels.*` | Two lifejackets with AIS beacons. **Models and 972 MMSIs not recorded.** Parked. | confirmed | planned (parked) | None | Read the MMSIs off the beacons. See [mob-detection.md](mob-detection.md). |
| VHF | none | Present. Make and model not recorded. | confirmed | absent | None | None. |

## Platform, links and planned gear

| Item | Status | Notes |
| --- | --- | --- |
| Raspberry Pi 4, microSD, USB GPS | planned (kit has arrived, 15 December; not yet running on the Pi) | Bench kit. See [raspberry-pi-setup.md](raspberry-pi-setup.md). |
| MacArthur HAT and SeaTalk NG link | planned | Deferred. The HAT's CAN port is not isolated: connect ground first. A Raymarine A06045 adapter and a drop cable are noted in [autopilot-control.md](autopilot-control.md). |
| Starlink Mini uplink | confirmed (gear), n/a (signal) | Carries alerts outward only. |
| Forward-deck PoE camera | planned | Not installed. |
| Sail plan | confirmed (sails), skipper-entered | Mainsail with R1, R2 and R3, genoa, staysail, drifter, traveller, pole-out. There is no sensor. The Watchkeeper sail state is typed in by the skipper. |
| Ground tackle | confirmed | 50 m chain, 40 m rope. Rode out is chosen at each anchor drop. |

## Where the documents disagreed

These contradictions were found in this inventory and fixed on 14 December 2026. Only the wording was changed, to match facts already in the repository.

- README said the boat file marks the autopilot absent. It now matches the boat file: EV-200 present, with the ACU-200, EV-1, rudder reference and the owner-reported Type 1 drive.
- [ROADMAP.md](../ROADMAP.md) said the boat file marks AIS and radar absent, and that no alarm is raised from AIS targets. It now says both are recorded as present, keeps that the Quantum radar is Wi-Fi only to the Axiom and is not bridged, and names the existing `ais-cpa` rule.
- [autopilot-control.md](autopilot-control.md) called the EV-1 the course computer and the ACU-200 the drive unit. It now matches the boat file: the ACU-200 is the course computer that drives the linear drive, and the EV-1 is the sensor core and heading reference.
- The SmartShunt is now described the same way in the README, [electrical.md](electrical.md), [temperature-sensing.md](temperature-sensing.md) and this file: it measures the house bank and the starter battery separately, with the starter on its auxiliary input. The boat file's house-bank note mentions only the bank current. That is incomplete rather than contradictory, and the boat file was not edited.
- The README now says the Pi is in transit, as [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) and [bench-baseline.md](bench-baseline.md) do.
