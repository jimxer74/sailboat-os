# Autopilot control (parked)

**Status: Parked / Research Only — Not Implemented.** Nothing in this repository reads or commands the autopilot. Sailboat OS v0 is observe and advise only: the autopilot is never commanded. Phase 2 below would need an explicit go-ahead before that rule changes.

## HR38 hardware

- Raymarine EV-200, as recorded in the boat file: an ACU-200 course computer, the actuator control unit that drives the linear drive (a Type 1, owner-reported and not confirmed), and an EV-1 sensor core, the heading reference. Both are on SeaTalk NG.
- The control head in daily use is Jani's Raymarine Axiom MFD. There is no dedicated p70s.
- Planned Sailboat OS computer: Raspberry Pi 4 (4 GB), MacArthur HAT, OpenPlotter, Signal K, and a Raymarine A06045 SeaTalk NG spur-to-DeviceNet adapter.

The MacArthur HAT CAN port (`can0`, `mcp251xfd`, 250 kbps) is bidirectional. It reads and transmits NMEA 2000 PGNs. It is **non-isolated**. That is acceptable when the Pi and SeaTalk NG share battery ground. Connect ground first, do not power the Pi from the bus, and leave the `N2K TERM` jumper open. The HAT uses screw terminals and the A06045 ends in a female DeviceNet connector, so either strip the DeviceNet end or add a bare-wire drop cable (for example Raymarine E05027).

## Protocol and Signal K

The intended path is Signal K's `signalk-autopilot` plugin, `raymarinen2k` provider. It sends Raymarine proprietary NMEA 2000 PGNs. The command group is primarily PGN 126208, aimed at the EV-1, for:

- PGN 65379, Pilot Mode.
- PGN 65360, Locked Heading.
- PGN 65345, Wind Datum.
- PGN 126720, SeaTalk keystrokes for ±1° and ±10°.

The plugin exposes Signal K Autopilot API v2 at `/signalk/v2/api/vessels/self/autopilots/{id}`:

- `GET` status.
- `PUT /state`.
- `PUT /target`.
- `PUT /target/adjust`.
- `POST /tack/{port|starboard}`.

An Emulator mode exists for home bench testing.

Pilot status streams on the ordinary Signal K WebSocket: `steering.autopilot.state`, `steering.autopilot.target.headingMagnetic`, `steering.autopilot.target.windAngleApparent`, `steering.autopilot.engaged`, and rudder angle.

## What works, and what does not

Works reliably, including with the Axiom still on the bus: Standby, Auto, and ±1° / ±10° adjustments.

Plugin version caveat. Released `signalk-autopilot` v2.6.0 (May 2026) has bugs that break an exact heading (`MODE = null`), a target wind angle (degrees versus radians), and it has no Tack. All three are fixed on `master` (October 2026). Wait for a release after v2.6.0, or build from `master`.

Not supported, and stays on the Axiom:

- Commissioning and calibration (Dockside wizard, compass lock, sea trial).
- Gybe and Dodge.
- Track, unless an MFD is providing navigation PGNs 129283 and 129284.

Keep the plugin's "Act as Raymarine p70" option **off** while the Axiom is on the bus.

## Phased approach

**Phase 1** fits observe and advise. A read-only display of mode, target heading, target wind angle, engaged state, and rudder angle. No commands.

**Phase 2** is manual remote control. It needs an explicit go-ahead to relax the v0 rule that the autopilot is never commanded. If that go-ahead is given, the limits are:

- Strictly manual, human-initiated taps. Never silent, automatic, or AI-initiated steering, and never pushing routes.
- Signal K authentication must be on. Open Wi-Fi write access is not acceptable.
- The Axiom stays the primary control head and the physical fallback. Losing Wi-Fi leaves the pilot on its last command. Only physical Standby guarantees immediate disengagement.
- Auto and Tack need an explicit arm, unlock, or confirmation, so a pocket tap cannot engage them. Every command is logged.

## Open check on the boat (spring 2027)

Verify the EV-1, ACU-200, and Axiom firmware versions. Confirm the EV-1 is detected on the live SeaTalk NG bus (PGN 126996 and its source address).
