# Roadmap

v0 is the bus, the boat file, local alarms, and a phone shell, including a read-only wind dial. The pieces below should land as more config, more Signal K paths, and more read-only screens. They should not grow a command path, an account, or a dependency on the internet for anything that has to work underway.

The HR38 wind instrument is still unknown. The dial is ready for `environment.wind.*` and shows a blank `--` until those paths arrive. A masthead sensor, when one is fitted, is only another publisher on Signal K.

## Energy balance

The HR38 file already names the 400 Ah LiFePO4 house bank, the SmartShunt, two Victron MPPT 100/20s, the Renogy 3000 W inverter, and the 115 A alternator. A later screen can show voltage, current, and power for each of those once `signalk-victron-ble` (and an alternator path, if one is measured) is publishing. The useful question is whether the bank is charging or discharging, and by how much, not a second copy of the shunt's state of charge.

## Fuel

About 220 L of diesel and a Racor 500 are recorded. There is no tank sender yet, so v0 does not invent a level. Fuel tracking starts when a level or a flow path exists: liters remaining, a rough burn, and a note when the Racor needs a look. Still read-only.

## Cameras

One forward-deck PoE camera is planned, RTSP and ONVIF, and not installed. The boat file already lists it as `planned`. A go2rtc relay on the Pi can expose that stream, and the PWA can list the streams from config. Video stays on the boat network. It is not an uplink feature.

## Tablet navigation

Freeboard-SK and KIP are Signal K webapps. The full Signal K image already knows how to serve them. A tablet layout in Sailboat OS should link to them, or host them beside this PWA, rather than draw its own chart. The phone PWA stays the alarm and instrument surface.

## AIS and radar targets

AIS and radar are marked absent on the HR38. The app can already list AIS targets and highlight a close approach from paths that arrive on Signal K. It computes CPA and TCPA locally and does not raise an alarm from that list. When a receiver or a radar is actually fitted, target alarms are another local rule in the alarm engine: closest point of approach, or a target inside a radius. Same notifier path as the anchor alarm. No autopilot reaction.

## Uplink, for real

The ntfy notifier and its offline queue are the seam. The next step is a Tailscale or WireGuard interface on the Pi, fed by the Starlink Mini when it has sky, and by marina Wi-Fi when it does not. The tunnel carries alerts out. It is not a path back into the bus.

## More boats

A new boat is a new JSON file that passes the schema. Shared code should not gain hull-specific branches. If a rule needs a fact that is not in the file, add the fact to the schema.

## Later / ideas (not planned yet)

Not planned yet. These are notes, not a commitment to build them.

### Time-series log

Keep a long-term record of every Signal K datapoint: wind, speeds, heading, depth, energy, and the rest. The Pi writes it first and keeps it locally, so a passage with no internet still produces a complete log.

When an uplink is up (Starlink, marina Wi-Fi, or a phone hotspot), the log can sync to long-term storage. The data stays the owner's. The file format and the place it lands should both be open, in line with no accounts and no lock-in. A different disk, a different host, or a copy the owner keeps themselves should all be possible.

From that history, later analysis could derive performance numbers and measured polars: target boat speed for a given true wind angle and true wind speed. Those polars could then feed weather routing against a wind and weather forecast. Routing is advice. It does not steer, and the onboard alarms never read the log or the forecast. They keep running on the live bus alone.

The logger should draw as little power as practical, and stay a separate module. Heavy work, such as fitting polars or running a route, belongs on another computer, not on the Pi that is keeping the watch.

### Lighting control

Interior and cockpit lights could switch to red when it gets dark, from sunset time or a light sensor, with selectable scenes such as night sailing, at anchor, and day. This would be the first thing Sailboat OS actually switches, so it would have to be a separate module that the owner turns on, outside the core.

The manual switches always work and override the module. Navigation lights and the anchor light stay manual, because those are COLREGs lights. Nothing safety-critical is ever switched.

Building it requires an explicit change to the observe-only principle, and to the boat-config rule that rejects commandable gear. Until that change is made on purpose, this stays an idea.

### Temperature sensors

Several temperatures around the boat, for example the LiFePO4 house bank, the fridge, and the engine room. DS18B20 1-Wire probes, or something similar, would run into the Pi and be published on Signal K, on paths such as `environment.inside.*` and `electrical.batteries.*.temperature`.

Each sensor would have its own warning and alarm, high and low, set in the boat config. Alerts would use the existing local alarm path and the ntfy uplink, and they would still fire with no internet. The feature only observes. It does not switch anything.

The engine-room cable should be pulled before the E1 insulation closes, so the probe can be added without opening that work again.

### Configurable app views

Phases 1 and 2 of [docs/configurable-views.md](docs/configurable-views.md) are built: the app renders a validated layout, and Manage can change pages and widgets. Compound widgets (wind, alarms, map, anchor watch) are placed as one unit. The rest of the catalog and TV auto-cycle are still ideas. The owner could add pages. Each page would start from a template, a grid or a dashboard, and then be filled with widgets: dials such as the wind dial, numeric tiles, graphs, gauges, a map, and a camera. Each widget would bind to Signal K paths.

Layouts would live in an open, versionable config file. It could be copied to another boat, kept in git, and used with no internet. The current Now, Wind, Alarms, and Anchor pages would become the default templates.

Widgets stay read-only. Alarms stay in the alarm engine. A layout does not decide when something is wrong, and it does not command the boat.

### Weather routing agent

An agent could plan a passage from a weather forecast and the boat's polars. It would start from the designer's polars, and later use measured polars from the [time-series log](#time-series-log): target boat speed for a true wind angle and true wind speed. During the passage it would watch progress. When a new forecast arrives, or the boat is slower than the plan, or the wind shifts, it would propose a route change with a short reason.

The skipper accepts or rejects each proposal. The agent never commands the autopilot or any other equipment. It runs in the cloud while the uplink is up. Offline, the last accepted plan stays on the boat. Onboard alarms never read the plan or the forecast. They keep running on the live bus alone.

## Still out of scope

Steering, autopilot, engine start, windlass, bilge pump, and seacocks. Advice can name those systems. The software does not operate them.
