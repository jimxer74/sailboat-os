# Architecture

**29 December 2026 presentation direction:** The next context-aware version is clean-slate; leave v0.1 as-is and reuse selected code/contracts where useful. No required legacy integration or shared state. Richer [scenario simulation](features/simulation-and-validation.md) targets the new version only; existing fake-boat/Signal K code is a candidate for reuse, not a mandatory transport. Scenario generation is optional and isolated from deterministic execution. See [current direction](../VISION.md), [technical responsibility map](../ARCHITECTURE.md) and ROADMAP. Onboard topology remains proposed; no authority or wiring changes.

Sailboat OS sits beside a Signal K server. Signal K is the data bus. The alarm engine and the phone app are clients of that bus. They do not replace OpenPlotter, and they do not drive the boat.

## Current foundation and target architecture

The existing Windows prototype includes Signal K playback, shared data quality, recorder, local alarm service, MapLibre Voyage planner and browser Watchkeeper advisory. See the [shared intelligence responsibility map](../ARCHITECTURE.md#shared-intelligence-architecture--22-december-2026) for planned incremental cross-pillar contracts, and the [development plan](DEVELOPMENT_PLAN.md) for evidence maturity. The boat deployment below is a target configuration, not an installed or validated system. Physical wiring, source availability and hardware choices require survey/commissioning; the Wi-Fi-only Quantum remains independent. No new hardware or service topology is implied.

## On the boat

The onboard computer is a Raspberry Pi 4 running OpenPlotter and Signal K. A MacArthur HAT joins the Pi to the Raymarine SeaTalk NG backbone, which is NMEA 2000. Victron devices (the SmartShunt and the two MPPT 100/20s) arrive over Bluetooth through `signalk-victron-ble`. The Airmar DST810 reaches Signal K through the backbone, via the Axiom or a converter already on the bus. That wiring is the boat's job. This repository does not talk to the HAT directly.

```mermaid
flowchart LR
  subgraph bus [Boat network]
    backbone[SeaTalk NG]
    hat[MacArthur HAT]
    ble[Victron BLE]
    sk[Signal K]
    alarms[Alarm engine]
    backbone --> hat --> sk
    ble --> sk
    sk --> alarms
  end
  phone[Phone or tablet PWA]
  sk --> phone
  alarms --> phone
  alarms --> uplink[ntfy over a tunnel]
```

Phones and tablets join the boat's Wi-Fi and open the PWA. The page is same-origin with two upstreams:

- `/signalk` is the Signal K HTTP and WebSocket API. Instruments read position, depth, house state of charge, and starter voltage from here.
- `/api` is the small Sailboat OS API. It serves alarm state, acknowledgement, and the anchor watch.

The PWA is installed on the phone and its shell is cached. On the boat it needs the Pi, not the internet. Charts, account servers, and language models are not on this path.

Pages are rendered from a layout file. The built-in Now, Wind, Alarms, Anchor, Nav, and Engine pages are that file's default. A saved layout is left as the skipper arranged it. Manage, opened from the header, can rearrange read-only widgets. Wind, Alarms, Map, and Anchor watch are compound widgets with no editable bindings. The design, including widgets that are not built yet, is in [configurable-views.md](configurable-views.md). Layouts do not raise alarms and do not command the boat.

## Alarms stay on board

Rules run in the alarm engine, next to Signal K. A rule is a pure function of the latest values, how old they are, and the anchor watch. The engine subscribes to Signal K and re-evaluates as time passes, so a quiet bus still becomes a stale-data alarm.

Original v0 rule descriptions, with later rule IDs added below. The current [alarm engine inventory](../services/alarm-engine/src/engine.ts) is authoritative for implementation; these rules depend on configuration and qualified inputs, not verified installation.

| Rule | Raises when |
| --- | --- |
| Anchor drag | A watch is set and the fix is outside the watch circle. |
| Stale GPS | Other data is arriving, but the configured position is missing, outside valid coordinate ranges or older than the configured age. |
| Stale data | Nothing has arrived on the stream within the configured age. |
| Boat data lost | Navigation and electrical updates have been absent longer than the configured interval. If neither has arrived, timing begins at the first stream update. |
| House battery | State of charge is under the warning or alarm ratio. Values from 0 to 1 and from 0 to 100 are both accepted. |
| Starter voltage | Voltage is under the warning or alarm threshold. |
| Bilge float | The configured switch path is on. |
| Apparent wind angle (`awa-range`) | Valid apparent wind angle remains outside its configured range for the configured delay. |
| Wind speed (`aws-high`, `tws-high`) | Measured apparent or true wind stays at or above a limit set by the skipper. Off until a limit is set. Missing, stale or invalid wind holds a raised alarm and raises no wind speed alarm. |
| Wind data lost (`aws-lost`, `tws-lost`) | A wind speed alarm is on, but usable wind has been absent, or has kept dropping out, for the configured stream age. |
| AIS closest approach (`ais-cpa`) | Qualified AIS and own-boat observations meet configured CPA/TCPA threat criteria. |
| Autopilot overload (`autopilot-overload`) | Configured overload monitoring reports a qualifying condition; actual vessel source availability remains unverified. |

Rapid wind increase, wind shift, excessive motion/heel and shallow-depth alarms remain E04 engineering backlog candidates, not an exhaustive independent alarm implementation. [E04/E05](engineering-reconciliation-backlog.md) track essential additional rules and reliable independent audible delivery.

The anchor circle is centered on the drop point, which is the fix at the moment the watch is set. Its radius is the horizontal reach of the rode at the current depth, `sqrt(rode² − depth²)` when the rode is longer than the depth, otherwise the rode itself when depth is unknown. The boat file adds a swing tolerance on top of that, for GPS wander, catenary, and the fact that the drop point is the boat and not the anchor. A stale fix does not raise drag. The stale-GPS rule covers that case.

The alarm service opens its WebSocket and requests the initial HTTP snapshot concurrently. A snapshot only fills missing paths. Its observation time must be parseable, no later than the service clock, and within the configured GPS age for position or stream age for other values. Time spent in transit counts toward expiry. The HTTP response never advances the stream clock.

Live stream updates use local receipt time for playback compatibility. A delta entry without a value field is ignored. An explicit null can invalidate a previously valid GPS fix. Feed activity and GPS validity are separate indicators. The dashboard and alarm service both prefer live readings. Shared per-path quality and freshness rules supersede the original single dashboard startup age limit; see [data quality and system health](features/data-quality-and-health.md).

Acknowledgement silences the current episode. If the condition clears and returns, or if a warning becomes an alarm, it notifies again.

### Sensor timing and diagnostics

`GET /api/sensors` returns the latest metadata for each configured Signal K path alongside the boat ID, simulation flag, connection state and report generation time. It omits measurement values. The [bench command](bench-baseline.md#sensor-diagnostics) prints the same information. The service keeps one current reading per path in memory. A new update replaces the previous source and timing information, including when either is unknown.

`GET /api/data-quality` on the alarm engine classifies every reading as valid, estimated, stale, missing or invalid and rolls the readings up into subsystems. The web server's `GET /api/system-health` adds the process rows (the alarm engine, recorder, notifier and supervisor). Both only read; see [data quality and system health](features/data-quality-and-health.md).

- Source selection checks `$source`, a string `source`, then `source.label`. The label may identify a gateway shared by several instruments.
- `observedAt` is the timestamp supplied by Signal K. `receivedAt` is local arrival time. Both use Unix milliseconds. The simulator can rewrite observation times during playback.
- The alarm service requires a dated ISO timestamp with a time zone for snapshot data. On the stream it records missing, invalid and future timestamps separately. Stream freshness still uses receipt time. A large positive `clockDifferenceMs` may reflect replay, transmission delay or different clocks.
- `freshness` describes age. `valueStatus` checks basic format, GPS bounds, state of charge and recognised switch representations. Numeric validity alone cannot establish calibration or physical plausibility. Diagnostics have no effect on alarm thresholds.

## Notifiers

Raising and clearing an alarm calls a notifier. Two ship in v0:

- **Local.** An in-process inbox and a Server-Sent Events stream. The PWA uses this. It does not leave the boat.
- **ntfy.** An HTTP POST in the [ntfy](https://ntfy.sh) shape, for a phone that is off the boat. The boat file can enable it. The URL comes from `NTFY_URL`, so the endpoint is not baked into the boat. If the POST fails, the notification is appended to a queue on disk and retried in order. Starlink, marina Wi-Fi, or a phone hotspot are only this outward path. A Tailscale or WireGuard tunnel is how that POST should reach a receiver later. The alarm still exists if the tunnel is down.

Nothing in the notifier path is allowed to publish a command back onto Signal K. The existing browser sound is gesture-gated convenience output, not proof of dependable independent audible delivery. The [audio and voice design](features/audio-and-voice-assistant.md) separates the target independent local alarm output from shared advisory speech and conversational AI. Operational notification recipients remain disconnected during desktop testing.

## What the system will not do

`safety.role` is `observe-and-advise`, and `commandedSystems` must be an empty list. The schema rejects a boat file that tries to add one. There is no client in this repository that puts a value to steering, the autopilot, the engine, the windlass, the bilge pump, or a seacock. The anchor watch records a position. Acknowledge marks an alarm. Neither of those is a boat command. The Johnson pump stays manual. The float switch is an input.

## Boat files

The core does not mention the Hallberg-Rassy. `packages/boat-config` validates a versioned JSON file. Paths, thresholds, and the equipment list live there. A second boat is a second file. The HR38 file is `packages/boat-config/boats/hr38.json`. GPS, wind, AIS, radar, and the autopilot are marked unknown or absent there, matching what was actually recorded.

## Home, with no boat

`npm run local` runs the same shapes on a laptop with Node alone. `docker compose up --build` does the same thing in containers:

```mermaid
flowchart LR
  log["hr38.log playback"]
  sk[Signal K server]
  alarms[Alarm engine]
  stub[ntfy stub]
  web[PWA]
  log --> sk
  sk --> alarms
  sk --> web
  alarms --> web
  alarms --> stub
```

`npm run local` does not use Signal K's `--data` file player. That player reads the log once and then stops, so a few minutes in the fix goes stale. A small feeder rewrites each line's timestamp to the current wall clock and sends the log to Signal K over TCP, then starts again at the top with no gap. The log mixes NMEA 0183 sentences (position, depth, water temperature) with Signal K deltas for the house bank, the starter, the bilge float, and the simulated AIS targets. Docker compose still starts the upstream image with `--data`. `docker-compose.sample.yml` switches the server to Signal K's bundled `plaka.log` when you want that sample instead.

The log is a 160 second loop of a simulated anchorage. It is not the boat's position ashore in Greece. The alarm engine arms a watch on the log's drop point so the drag phase is visible without tapping the screen. Clear the watch in the app if you want to set a different drop.

The ntfy stub stores posts in memory. `POST /control` with `{"online": false}` makes it answer 503 so the queue can be watched. `GET /inbox` shows what was delivered.
