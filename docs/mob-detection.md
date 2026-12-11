# MOB detection (parked)

**Status: Parked / Research & Design Only — Not Implemented.** Nothing in this repository detects a man overboard, stops the engine, or commands the autopilot. Sailboat OS v0 is observe and advise only. Any later actuation would be an explicit, physically armed exception, and it is not built.

Jani has two lifejackets with AIS personal locator beacons. The beacon models and their 972 MMSIs are not recorded yet. **[Unverified / check on boat.]**

## Bottom line

Own-MMSI AIS MOB detection is feasible, and it is slow. Total latency is about 15–60 seconds or more: about 15 seconds of activation delay, plus a GPS cold start, plus a random first-slot offset, plus the burst spread. At 5–6 knots the boat covers about 39–185 m before the first packet arrives, and then about another 23–58 m to stop. AIS MOB is a strong independent confirmation and a backstop. It is not a fast primary trigger.

Existing generic Signal K MOB plugins are not safe as actuation triggers. `signalk-mob-notifier` and `@sailingnaturali/signalk-ais-distress` flag any `972` MMSI. They do not check `MOB ACTIVE` against `MOB TEST`, and they do not keep an own-MMSI whitelist. A custom filter is required: whitelisted own MMSIs, Message 1 navigation status 14 (`navigation.state = "ais-sart"`), and TEST ignored.

A seconds-level response needs a fast continuous-presence wearable. Exposure OLAS N2K (ACR/Exposure) is the best technical fit found. It signals an immediate disconnect on immersion, outputs NMEA 2000 PGN 127233 (MOB Notification) and PGN 129802 (AIS Safety Related Broadcast), and has a built-in engine-stop relay (2 A or less direct; a Diesel Relay Box above 2 A).

Compared, and not chosen as the primary fit:

- OLAS Guardian: relay only, about a 2 second stop.
- Fell Marine MOB+: 868 MHz (EU), about a 1 second stop, a 5 A relay, no NMEA 2000. Published range figures conflict between 25 ft and 50 ft.
- Garmin OnBoard: Garmin only. It does not fit the Axiom or the Pi.
- Raymarine LifeTag: legacy, and about 9 m of range, which is too short.
- DIY BLE with `bluetooth-mob-signalk`: no immersion logic, and false drops have not been measured.

## Sailing response (Raymarine EV-200)

Through `signalk-autopilot` (`raymarinen2k`, PGN 65379, PGN 65345, and PGN 126208) and Signal K Autopilot API v2, Signal K can switch to Wind Vane mode, set a target apparent-wind angle, and trigger AutoTack. AutoTack is PGN 65379 with `pilotMode=0xFFFF` and `subMode=4`. That command ignores port and starboard. It requires `wind` or `auto` mode, and it is rejected in `standby`.

There is no dedicated "head to wind" or "into irons" command. Irons is not a stable stop anyway. The practical sailing stop is a tack with the headsail left backed (a quick-stop, or heaving-to):

- Close-hauled: wind mode, then AutoTack.
- Beam reach: set the target apparent-wind angle near close-hauled, then AutoTack.
- Broad reach or dead downwind: head up. Avoid a gybe. Gybe Inhibit may block an AutoTack that turns away from the wind. A preventer, a poled-out jib, or a spinnaker is a high load and a gybe hazard.

Wind mode needs live wind data and an engaged pilot. Arming must warn and refuse if the pilot is in Standby or the wind is stale. See [autopilot-control.md](autopilot-control.md). The plugin caveats there still apply, including the v2.6.0 bugs and the missing Tack on that release.

## Motoring response (Volvo Penta D2-75)

The D2-75 uses an MDI (Mechanical Diesel Interface). It drives a 12 V energize-to-stop fuel solenoid. The plunger is retracted while the engine runs. On 12 V it extends about 17–18 mm and pushes the rack to no fuel. Newer MDI part numbers from 24765169 upward enforce a maximum activation time. The mechanical stop lever on the injection pump remains the manual fallback.

Volvo has an MDI replacement campaign for part numbers 22458451-P, 22594274, 23195776, and 23231607, open through November 2030. Whether Jani's engine is in that set is **[Unverified / check on boat.]**

The safe electrical interface is a normally-open isolated relay in parallel with the panel STOP wire ("close to stop"), so the MDI stays in the loop. Do not drive the solenoid from a Pi GPIO pin. Use a dedicated watchdog microcontroller, or a certified OLAS or Fell relay, so a Pi crash or reboot cannot kill the engine. The exact D2-75 variant, the MDI part number, the panel stop polarity, and the solenoid current are **[Unverified / check on boat.]**

## Motor-sailing

Sail state cannot be sensed reliably. When the system is armed and then triggered, stop the engine if it is running and run the sailing wind-mode stop as well.

Engine-running signals that may exist, each still to be confirmed on the boat:

- `propulsion.*.revolutions`, if a J1939 to NMEA 2000 gateway is fitted.
- The Renogy DC-DC charger's D+ ignition line.
- SmartShunt or alternator current.

## Safety architecture

This would be an opt-in, physically armed exception to the observe-and-advise baseline. It is not part of v0.

- A hardware key or guarded switch labelled **SOLO AUTO-STOP ARMED**. Off cuts power to the actuation relay and to the command path. It stays off in harbour, with crew aboard, and in a tight channel.
- A local state machine only: `DISARMED → ARMED → TRIGGERED → COUNTDOWN → ACTUATE → LATCHED`. No cloud, no Starlink, no language model, and no dependence on the phone UI.
- A loud local siren and a 5–10 second cockpit cancel before anything actuates. At 6 knots that delay is about 15–30 m. It is there so a test inflation or a false wearable drop does not stop the engine in traffic.
- COLREGs Rule 5 (look-out), Rule 2 (the skipper's responsibility), and Rule 8 (action to avoid collision) still apply. The insurance policy has to be read before any actuation is fitted.

## Phased approach

**Phase 1, read-only, no actuation.** An own-MMSI whitelist, navigation status 14, and `MOB TEST` ignored. A local alarm, plus a waypoint with bearing and range. Bench test with a synthetic `!AIVDM` sentence. On the boat, one allowed dock AIS and GPS test per beacon, and no more than three such tests a year.

**Phase 2, fast tier, alarm only.** OLAS N2K, or something like it, in alarm-only mode. A custom Signal K decode of PGN 127233. Measure false drops on deck and below before any relay is considered.

**Phase 3, hardware-armed actuation.** The engine-stop relay first, then the EV-200 wind-mode tack. Only after the electrical checks below, and after sea trials. Not before.

## On-boat verification

All of these are open. **[Unverified / check on boat.]**

- Exact AIS MOB beacon models, their 972 MMSIs, and whether they auto-inflate.
- Whether the AIS receiver forwards Message 14 and PGN 129802.
- The installed Signal K version, and how it maps `navigation.state`.
- Whether VHF DSC reaches NMEA 2000 as PGN 129808.
- The EV-1 device address, the Gybe Inhibit setting, behaviour near 0° apparent wind, and whether AutoTack works in Auto mode.
- The exact D2-75 variant, the MDI part number, the panel stop wiring, and the solenoid current.
- Whether engine RPM is on NMEA 2000.
- What the insurer and Traficom require before an automatic stop is fitted.
