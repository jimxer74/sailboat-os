# Data quality and system health

Added 14 December 2026. This page describes the shared data-quality layer (`packages/data-quality`) and the system-health layer built on it: `GET /api/data-quality` in the alarm engine, `GET /api/system-health` in the web server, and the read-only **System health** page. Together they cover the January plan item "consistent units, source and observation times, stale/missing/invalid states, subsystem health" ([DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)).

Everything here observes only. It raises no alarms, sends no notifications and changes no alarm decisions.

## Data-quality model

Every reading can be put in an **envelope**:

| Field | Meaning |
| --- | --- |
| `path` | Signal K path |
| `value` | The value in its SI unit (radians, m/s, metres, pascals, kelvin, volts, amps, watts, ratio). Missing and stale readings have `value: null`, never 0. Invalid readings keep the raw value so it can be inspected. |
| `observedAt` | When the source says the value was measured, ms since epoch, or null |
| `receivedAt` | When SailboatOS received it, ms since epoch, or null |
| `source` | The Signal K `$source`, or null |
| `quality` | `valid`, `estimated`, `stale`, `missing` or `invalid` |
| `reason` | A code: `ok`, `estimated-source`, `no-reading`, `no-value`, `too-old`, `wrong-type`, `not-finite`, `out-of-range`, `future-timestamp` |
| `ageMs` | Age of the reading at classification time |

`valid` and `estimated` count as usable (`isUsable`). SI units are used inside the system; conversion to degrees, knots and so on happens only for display.

### Classification order

1. **missing**: no reading has arrived, or the reading carries no value (null).
2. **stale**: the age is longer than the path's `staleAfterMs`.
3. **invalid**: the value is the wrong kind, not finite or outside the plausible range, or the observation time is more than the clock tolerance (5 s by default) in the future.
4. **estimated**: the source matches an estimated-source prefix on a dot boundary (`derived-data` by default).
5. **valid** otherwise.

Age is measured from receipt by default (`ageFrom: "received"`), which matches how the alarm engine and the recorder measure live stream freshness. With `ageFrom: "observed"` the observation time is used. Each falls back to the other when its timestamp is missing.

### Per-path rules

The rule table gives each path a kind, an SI unit, a plausible range, a stale limit and an expected update interval. The stale limits come from the boat file (`alarms.stale.gpsMaxAgeS` 15 s and `streamMaxAgeS` 20 s on the HR38), so they are the same limits the alarm engine already used. Ranges are physical plausibility limits, not alarm thresholds. `*` matches exactly one path segment, and an exact rule wins over a wildcard.

| Path | Kind | SI unit | Plausible range | Stale after |
| --- | --- | --- | --- | --- |
| navigation.position | position | degrees | latitude −90..90, longitude −180..180 | 15 s (gpsMaxAgeS) |
| navigation.courseOverGroundTrue | number | rad | −π..2π | 20 s |
| navigation.headingTrue, headingMagnetic | number | rad | −π..2π | 20 s |
| navigation.speedOverGround | number | m/s | 0..30 | 20 s |
| navigation.speedThroughWater | number | m/s | 0..25 | 20 s |
| navigation.attitude | object | rad per field | −π..π | 20 s |
| environment.depth.belowTransducer, belowSurface | number | m | 0..11000 | 20 s |
| environment.depth.belowKeel | number | m | −5..11000 | 20 s |
| environment.wind.angleApparent, angleTrueWater, angleTrueGround | number | rad | −π..π | 20 s |
| environment.wind.speedApparent, speedTrue | number | m/s | 0..75 | 20 s |
| environment.wind.directionTrue | number | rad | −π..2π | 20 s |
| environment.outside.pressure | number | Pa | 87000..108500 | 600 s |
| environment.outside.temperature | number | K | 223..343 | 600 s |
| environment.water.temperature | number | K | 271..313 | 600 s |
| steering.rudderAngle | number | rad | −π/2..π/2 | 20 s |
| steering.autopilot.state | text | text | none | 120 s |
| electrical.batteries.*.voltage | number | V | 0..70 | 20 s |
| electrical.batteries.*.current | number | A | −2000..2000 | 20 s |
| electrical.batteries.*.capacity.stateOfCharge | number | ratio | 0..1 | 20 s |
| electrical.dcload.autopilot.current | number | A | −5..100 | 20 s |
| electrical.solar.*.panelPower | number | W | 0..5000 | 120 s |
| sensors.bilge.float | text | text | none | 20 s |

Directions accept −π..2π because some sources publish signed headings; the display normalises them to 0..360°. A path the table does not know gets the fallback rule: any finite value (number, text or object), the stream stale limit.

The package is pure: it imports nothing beyond node built-ins and its own files, and a test checks this. The alarm engine and the recorder can therefore share it without gaining a dependency on each other.

## System health

### Subsystems

| Subsystem | Equipment (from hr38.json) | Required paths | Optional paths |
| --- | --- | --- | --- |
| Position | GPS, not recorded in the boat file (`gps` unknown, expected) | navigation.position | COG, SOG |
| Heading | EV-1 sensor core | navigation.headingTrue or headingMagnetic | navigation.attitude |
| Wind | Wind instrument | environment.wind.angleApparent, speedApparent | TWA water and ground, TWS, directionTrue |
| Depth | Airmar DST810 | configured depth path | depth below surface |
| Speed through water | Airmar DST810 | navigation.speedThroughWater | |
| AIS | AIS receiver | fresh AIS targets | |
| Steering and autopilot | Raymarine EV-200 | steering.rudderAngle | steering.autopilot.state. Autopilot current is marked not fitted, because the current sensor is planned. |
| House electrical | Victron SmartShunt | house voltage, current, state of charge | |
| Starter battery | Optima BlueTop | starter voltage | |
| Solar | 2× Victron MPPT 100/20 | electrical.solar.*.panelPower | |
| Environment (pressure) | Barometer, not recorded in the boat file | environment.outside.pressure | |

States are `ok`, `degraded`, `down`, `not-fitted` and `unknown`. The rollup:

- **not-fitted**: the boat file says planned or absent, and no usable data arrives. If data does arrive, the subsystem is judged on that data.
- **unknown**: Signal K is disconnected, or the equipment is "unknown" in the boat file, no data arrives and the subsystem is not marked expected.
- **down**: no required path is usable.
- **degraded**: some but not all required paths are unusable, an optional path is stale or invalid, or the only usable data is estimated.
- **ok** otherwise. Optional paths that were never published are named in the reason.

AIS is special: `ok` with at least one target heard within 3 minutes, `degraded` when only stale targets remain, and `unknown` with none. Silence is not "clear water".

Fitted states come from hr38.json. This work did not change the boat file.

### Processes

Process rows: supervisor, Signal K, data feed, alarm engine, notifier (ntfy, with its offline queue depth), recorder, playback feed, and web server. A child that is not running is `down`; a restart within the last 10 minutes marks it `degraded`. A recorder or playback feed switched off is `off`, not down. The playback row says when the data is simulated.

Overall state:

- **down** if Signal K is disconnected, the alarm engine is down, or position is down.
- **degraded** if any process is down or degraded, or any subsystem is down, degraded or unknown.
- **ok** otherwise. Not-fitted and off do not count against it, and neither does an unknown supervisor.

### API

- `GET /api/data-quality` (alarm engine, port 8787): every known reading as an envelope, plus the subsystem rollup, `signalkConnected` and `simulated`. Notification paths and Signal K provider counters are left out of the path list. It only reads the alarm engine's readings; no alarm rule changed.
- `GET /api/system-health` (web server, port 8080): the overall state, subsystems, process rows, the per-path envelopes and the simulated/playback flags. The web server combines the alarm engine's `/api/health` and `/api/data-quality`, the recorder's `/api/recorder/status` (1.5 s timeout) and `data/supervisor-status.json`. The alarm engine never calls the recorder, so alarms stay independent of it. If a part does not answer, its rows become unknown or down and the rest is still reported.

### Page

**Home → System health** (`#system-health`), also linked from Configure. It is read only and refreshes every 5 s, with a Refresh button. It shows:

- a top line with the overall state, a headline and the reasons, and an amber **SIMULATED** label when the data comes from playback or the simulator;
- one row per subsystem: state pill, reason, last update age, source and equipment;
- one row per process: state, detail, pid and restarts;
- a collapsed **Per-path details** drawer with each path's quality, reason and age.

Not fitted is a dashed grey pill, down a solid red one, degraded amber, unknown an outlined pill. Times are shown in the device's time zone.

## Audit: how quality was decided before

| Place | Before | Now |
| --- | --- | --- |
| Alarm engine | Position stale after 15 s, other paths 20 s; age from receipt for stream deltas and from observation for snapshots; diagnostics separate freshness from value status | Unchanged. The new endpoint reads the same readings and classifies them with the shared rules, which use the same limits. |
| Recorder | Electrical stale after 120 s, autopilot current 30 s, pressure 600 s, autopilot state 120 s; no plausibility ranges | Stale limits come from the shared table: electrical 120 → 20 s, autopilot current 30 → 20 s, others unchanged. Shared plausibility ranges are enforced. |
| Web app | 15 s stale almost everywhere (header, widgets, map, batteries, wind, Watchkeeper fix and wind); pressure 10 min; AIS 3 min | Unchanged. |
| helm-load `classifyNumber` | Missing, then invalid before stale, any negative age invalid | Unchanged. |

## Not migrated, and why

- **Web display staleness**: the web app treats readings older than 15 s as stale, while the shared stream limit is 20 s. Moving it would change what the screens show, so it is left for a decision.
- **helm-load `classifyNumber`**: it checks invalid before stale and has no clock tolerance, and its tests rely on that order.
- **Alarm engine `sensors.ts` and alarm rules**: left alone so alarm behaviour stays identical; the existing alarm tests pass unchanged.
- **AIS age state in `ais.ts`**: left alone; the health rollup uses the same 3-minute limit.
- **Watchkeeper pressure 10 min**: matches the shared 600 s, but the code was not moved.

## Open decisions and limitations

- Should the web app use 20 s for stream readings, or should the shared limit become 15 s?
- Recorder history changes: electrical readings between 20 and 120 s old are now stale, so recorder gaps for those paths open earlier than before 14 December.
- Steering and solar show **down** on the bench because the playback log does not publish rudder angle or solar panel power. That is honest for the simulator, not a finding about the boat.
- Pressure is **unknown** because the boat file does not record a barometer.
- The heading, wind, depth and STW sources are only known from the simulator. See the [inputs inventory](../hr38-inputs-inventory.md).
- No input has been seen on a live bus yet.
