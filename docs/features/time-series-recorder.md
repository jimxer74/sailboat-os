# Time-series recorder

**29 December 2026 alignment:** Preserve existing recorder API and observed data path. Richer [simulation](simulation-and-validation.md) uses separate scenario/session provenance, known clock semantics and repeatable input histories; never commingle with actual yacht observations. E10 extends decision-time evidence, intent/configuration and actual outcomes incrementally for real-world learning. Cache alone is not a forecast archive. No new recorder store or high-rate path without measured need. See current ROADMAP.

Status: built on the Windows bench, December 2026. This is the January 2027 plan item "bounded local recorder" and the ROADMAP [time-series log](../../ROADMAP.md#time-series-log). It observes and records. It never steers, never sends anything to the boat, and the alarms never read it.

## Current scope and motion-learning boundary — 22 December 2026

The current recorder is a low-rate, selected-path telemetry history, not a raw IMU stream or synchronized training-data recorder. At reviewed main [d1850d4](https://github.com/jimxer74/sailboat-os/tree/d1850d48bee21edd697fead28b819ac274415a8e), [config.ts](../../services/recorder/src/config.ts) enforces `intervalS >= 1`; [recorder.ts](../../services/recorder/src/recorder.ts) runs a one-second sampling tick, and [signalk.ts](../../services/recorder/src/signalk.ts) retains the latest reading per path. Faster source updates may be replaced before sampling. The default `navigation.attitude` object is recorded on a five-second interval with a 0.5° deadband and 60-second heartbeat (nominal maximum regular sampling 0.2 Hz, not a fixed-rate stream; quality/source transitions may be recorded sooner). Actual EV-1 attitude availability is unverified. Reducing the interval alone would not capture every IMU sample.

Default history includes navigation, wind, pressure, steering and electrical values where sources exist. It does not establish synchronized raw three-axis acceleration/gyro, wave/swell measurements, actual sail/reef transitions, vessel loading, or archived forecast runs. The current Watchkeeper sail-state input is local in-memory view state, not persistent history. The Windows planner's matching forecast cache is not a forecast history. Session metadata includes boat ID, simulated flag and recorder config hash, but this is not a complete vessel/calibration/model revision archive. Existing samples have UTC millisecond timestamps plus source observation and receipt times; they do not establish high-rate monotonic sample timing or physical sensor synchronization.

The [vessel-motion learning specification](../specs/vessel-motion-learning.md) defines the target data capture, including a candidate 20–50 Hz IMU stream, and the [Digital Twin design](yacht-digital-twin-design.md) defines shared vessel/sail state and model provenance. E10 in the [engineering backlog](../engineering-reconciliation-backlog.md) is a pre-season data-readiness priority. Reuse this recorder and its public read/export contracts for low-rate context. If justified by measured hardware and workload, add a bounded event/chunk-based high-rate capture path rather than silently changing the existing sampling policy. Keep separate origin, clocks, quality, calibration and session references; share those references with actual sail-state events and forecast snapshots (E08/E09). Preserve independent alarms, existing APIs, retention and recovery behavior. No particular sensor, storage engine, purchase or schema migration is approved by this note.

Source and schema inspected; no new tests or local runtime measurements performed.

## What it does

The recorder is a separate process, `services/recorder`. It subscribes to selected Signal K paths, keeps a sample when a value has moved enough or a heartbeat is due, and writes the samples to a local SQLite file in batches. It records explicit gaps when data stops, goes stale or is invalid. It never writes a missing value as 0. History can be read over HTTP, exported as JSONL or CSV, and replayed through the existing playback feed.

| Item | Where |
| --- | --- |
| Service | `services/recorder` (`@sailboat/recorder`), port 8790, listens on 127.0.0.1 only |
| Database | `data/history/recorder.sqlite` (`RECORDER_DB`) |
| Config | `data/recorder.json` (`RECORDER_CONFIG_FILE`). Absent means the defaults below. |
| Read API | `/api/history`, `/api/history/export`, `/api/recorder/status`, `/api/recorder/config`, proxied by the web server on 8080 |
| CLI | `npm run recorder -- status | export | replay-log | import` |
| UI | Configure page, **Recorder health** card, read only |

## Decisions

1. **Separate supervised process.** The supervisor starts `recorder` beside `alarm`, with its own log and restart backoff. A crash, a full disk or a corrupt database stays in the recorder. The alarm engine has no import, environment variable, port or file in common with it. A test checks this.
2. **On and off.** `SAILBOAT_RECORDER=off` leaves the process out of the stack entirely. While it runs, `enabled: false` in the config (or a PUT to `/api/recorder/config`) closes the Signal K connection and stops writing. History stays readable.
3. **SQLite through `node:sqlite`.** It is built into Node 24, so there is no native module to compile on the Pi. It gives atomic transactions, a write-ahead log and an integrity check. Node prints an experimental warning for it on start. Node 22.13 or later also has it. The file is an open format: any SQLite tool can read it, and the `samples_v` view shows readable rows.
4. **Store on change, with a heartbeat.** For the existing low-rate monitoring paths, recording every value every second costs about ten times the disk for little additional information. This rationale does not apply to high-rate motion or impact capture, which needs separate measurement and sampling design. Each path has an interval, a deadband and a heartbeat instead. Quality changes are always stored at once.
5. **Values in SI as Signal K delivers them.** Radians, metres per second, kelvin, pascals, volts, amperes, ratios 0 to 1. No conversion on the way in. The UI converts for display.
6. **Path names come from the code and the boat file.** The house, starter and autopilot current paths are read from `hr38.json` through `@sailboat/boat-config`. No equipment is assumed that the boat file does not list. Paths that nothing publishes yet are recorded as missing and carry a note.
7. **It replaces the bench recorder for new data.** See [Relation to the bench history](#relation-to-the-bench-history).

## Configuration

The file is validated with zod when it is read and on every PUT. An invalid file is not used: the recorder starts on the defaults and reports the reason in the status and the health card. A valid PUT is saved with write-to-temporary-then-rename.

| Field | Meaning | Default |
| --- | --- | --- |
| `enabled` | Record or pause | `true` |
| `flushS` | Seconds between batched writes, 1 to 60 | 5 |
| `durability` | `normal` (SQLite synchronous NORMAL) or `full` | `normal` |
| `retention.maxAgeDays` | Delete samples older than this, 1 to 3650 | 60 |
| `retention.maxSizeMB` | Delete the oldest hours until the file is under this, 1 to 65536 | 1024 |
| `estimatedSources` | Source labels (prefix match) whose values count as estimated | `["derived-data"]` |
| `clockToleranceS` | An observation time further than this in the future is invalid | 5 |
| `paths[]` | 1 to 200 unique rules, below | see defaults |

A path rule has `path` (dot separated, `*` matches one segment), `kind` (`number`, `position`, `text`, `object`), `group`, `intervalS` (1 to 3600), `deadband` (same unit as the value, metres for a position), `heartbeatS` (at least the interval), `staleAfterS` and an optional `note`.

### Defaults for the HR38

Intervals are seconds. Deadbands are in the stored SI unit.

| Path | Interval | Deadband | Heartbeat | Stale after | Note |
| --- | --- | --- | --- | --- | --- |
| navigation.position | 5 | 2 m | 60 | 15 | |
| navigation.courseOverGroundTrue, headingTrue | 5 | 1° (0.01745 rad) | 60 | 20 | |
| navigation.speedOverGround, speedThroughWater | 5 | 0.05 m/s | 60 | 20 | |
| environment.depth.belowTransducer, belowSurface | 5 | 0.1 m | 60 | 20 | |
| environment.wind.angleApparent, angleTrueWater, angleTrueGround | 5 | 2° | 60 | 20 | |
| environment.wind.speedApparent, speedTrue | 5 | 0.25 m/s | 60 | 20 | |
| environment.wind.directionTrue | 5 | 2° | 60 | 20 | Signal K specification path. Nothing on the bench publishes it yet. |
| environment.outside.pressure | 60 | 10 Pa | 600 | 600 | |
| steering.rudderAngle | 2 | 0.5° | 60 | 20 | EV-200 rudder reference. Not yet seen on a live bus. |
| steering.autopilot.state | 1 | change | 600 | 120 | No source publishes this yet. |
| electrical.batteries.house.capacity.stateOfCharge | 30 | 0.005 | 300 | 20 | |
| electrical.batteries.house.voltage | 10 | 0.02 V | 300 | 20 | From the boat file |
| electrical.batteries.house.current | 10 | 0.2 A | 300 | 20 | From the boat file |
| electrical.batteries.starter.voltage | 30 | 0.02 V | 300 | 20 | From the boat file |
| electrical.dcload.autopilot.current | 5 | 0.1 A | 60 | 20 | Planned second SmartShunt on the EV-200 feed. Not fitted. |
| electrical.solar.*.panelPower | 30 | 5 W | 300 | 120 | MPPT ids are set when signalk-victron-ble is configured |
| navigation.attitude | 5 | 0.5° on any field | 60 | 20 | Heel is the roll field. Whether the EV-1 publishes attitude is unverified. |

Since 14 December the stale limits and plausibility ranges come from the shared [data-quality rules](data-quality-and-health.md). That changed the electrical paths from 120 s to 20 s and the autopilot current from 30 s to 20 s, to match the alarm engine's stream limit.

A wildcard rule records each concrete path that appears, for example one per MPPT. It records nothing, and reports nothing missing, until one appears.

## Sampling, quality and gaps

The sampler is a pure state machine, stepped once a second with the latest reading of every path. Each reading carries its value, its observation time (the Signal K timestamp), its receive time and its `$source`.

| Quality | When |
| --- | --- |
| valid | A usable value |
| estimated | A usable value from a source listed in `estimatedSources`, such as derived-data |
| stale | No update for `staleAfterS`, measured on receive time. The value is not repeated. |
| missing | The path has never arrived, or Signal K dropped it |
| invalid | Wrong type, not finite, a position out of range, or an observation time beyond the clock tolerance |

A sample is stored when:

- the quality changes, at once, or
- the source changes, or
- a new update has arrived, the interval has passed since the last stored sample, and the value moved beyond the deadband, or
- the heartbeat is due and a new update has arrived since the last stored sample.

Stale, missing and invalid rows hold no value. A stale, missing or invalid stretch also opens a per-path gap that closes when good data returns. A lost Signal K connection opens one global gap (`signalk-disconnected`). Time when the recorder itself was not running is a global `recorder-offline` gap, added at the next start. Readers therefore never have to guess whether silence means "unchanged" or "unknown": unchanged is a valid row followed by nothing within the heartbeat, unknown is a gap.

## Storage schema

Schema version 1, format name `sailboat-os-recorder`, kept in the `meta` table. A newer schema version is refused rather than modified.

| Table | Columns |
| --- | --- |
| `paths`, `sources` | Integer id and the text, so each sample stores small integers |
| `sessions` | id, started, heartbeat, ended, clean, boat id, simulated, config hash |
| `samples` | path id, time, quality code, numeric value, text value (JSON for positions and objects), observation and receive time as offsets from the sample time, source id, session. Primary key (path, time), WITHOUT ROWID |
| `gaps` | id, path id (NULL for all paths), start, end (NULL while open), reason, session |
| `samples_v` | View with path names, quality names and absolute times |

Times are Unix milliseconds UTC.

## Writes, power loss and recovery

- WAL journal. One transaction per flush holds the batch of samples, the gap changes and the session heartbeat, so the database never holds half a batch, and the heartbeat always equals the last time recorded.
- `synchronous=NORMAL` by default. After a power cut the last few seconds of committed batches can be lost, but the file stays consistent. `durability: "full"` syncs every commit at the cost of more writes to the SD card.
- At start the recorder runs `PRAGMA quick_check`. A file that fails is renamed to `recorder.sqlite.corrupt-<time>`, never deleted, and a new file is started. The status says so.
- Sessions that did not end cleanly are closed at their last heartbeat, their open gaps closed there too, and a `recorder-offline` gap is added from that heartbeat to the new start.
- If a write fails (disk full, locked file), the recorder keeps the batch in memory, sets its state to `error` and retries on the next flush. The buffer is capped at 50,000 rows. Beyond that the oldest are dropped and counted. The process does not exit.
- The kill test (`services/recorder/test/crash.test.ts`) starts a writer in a child process, kills it with SIGKILL in the middle of writing, then reopens the file. It checks that the integrity check passes, every batch is whole, the heartbeat matches the last sample and the recovery marks the unclean stop.

## Retention

Pruning runs at start and then hourly. It deletes samples and closed gaps older than `maxAgeDays`. If the file is still above `maxSizeMB`, it deletes the oldest hour of data at a time until it fits. Then it runs `incremental_vacuum` (the file is created with `auto_vacuum=INCREMENTAL`) and a WAL checkpoint, so the file actually shrinks. Sessions with no remaining samples are removed.

## Storage estimate

A stored row takes about 35 bytes on disk (measured in `store.test.ts` over 20,000 rows, including indexes).

| Case | Rows per day | Disk per day |
| --- | --- | --- |
| Ceiling, every numeric path changing at every interval, 2 MPPTs | about 333,000 | about 12 MB |
| Moored, everything steady, heartbeats only | about 25,000 | about 1 MB |
| Simulated bench, measured | see [bench measurement](#bench-measurement) | |

At the ceiling, 60 days is about 0.7 GB, inside the 1 GB default cap. CPU use is one Map pass per second and one transaction every 5 seconds.

## Read API

All through the web server on 8080, or the recorder on 8790.

- `GET /api/recorder/status`: enabled, state (`starting`, `recording`, `disabled`, `error`), Signal K connection, last write, rows per hour, dropped rows, disk use and free space, retention, recovery result, every path with its latest quality and age, recent gaps.
- `GET /api/recorder/config`, `PUT /api/recorder/config`: the whole config. A PUT that fails validation returns 400 with the zod issues and changes nothing.
- `GET /api/history?path=&from=&to=&resolution=&limit=`: `path` is required. `from` and `to` are milliseconds or ISO 8601, default the last hour. Without `resolution` the raw rows come back (up to `limit`, default 5000, at most 50,000, with `truncated`). With `resolution` in seconds the range is cut into buckets (at most 5000) with count, quality counts, min, max and mean over valid and estimated numbers, and the last value. An empty bucket has nulls, not zeros. Gaps in the range come back with either form.
- `GET /api/history/export?format=jsonl|csv&paths=a,b.*&from=&to=`: streamed export.

## Export, import and replay

- **JSONL**: a meta line (format, schema version, range), then the sessions, then samples and gaps in time order. `npm run recorder -- import file.jsonl --db other.sqlite` loads it into another database, and a test checks that export, import and export again give the same records.
- **CSV**: one row per sample or gap with `record,path,t_ms,time_utc,quality,value,observed_ms,received_ms,source,session,gap_end_ms,gap_reason`. A row without a value has an empty cell.
- **Replay**: `npm run recorder -- replay-log --out data/history/replay.log` writes a multiplexed Signal K log for `scripts/playback-serve.mjs`. Start the stack with `PLAYBACK_LOG=data/history/replay.log` to play it into Signal K, so the alarm engine, the Watchkeeper and the web app see recorded data as if live. Valid values are repeated every second, nothing is sent while a path was stale, missing or in a gap, replay stops at the end of the recorded session, and every update's `$source` is `replay.<original source>`. A test runs every helm-load bench scenario through the sampler and the database and back into `replayHelmLoad`, and gets the same assessments as the live run.

## Relation to the bench history

The earlier bench recorder (`npm run history`, [history.md](../history.md), `data/history/bench.sqlite`) stored one snapshot frame of all readings per second, capped at 86,400 frames, and lived beside the alarm engine code. It had no per-path rules, no stale or invalid states and no gap records. It stays in the repo so old sessions can still be listed, exported and replayed against the alarm rules, but it is superseded and gets no new features. The two databases are separate files.

## Failure behaviour

| Failure | What happens |
| --- | --- |
| Recorder crashes | The supervisor restarts it with backoff. The alarms are unaffected. The downtime becomes a `recorder-offline` gap. |
| Signal K down | A global `signalk-disconnected` gap, reconnect every 2 seconds |
| A sensor stops | Its path turns stale, then a per-path gap. Never a 0. |
| Disk full or write error | State `error`, batch kept in memory up to 50,000 rows, retried every flush |
| Power cut | At most the last flush interval lost with `normal` durability. File consistent. Recovery at the next start. |
| Corrupt database | Moved aside, new file, reported in status and the health card |
| Invalid config file | Defaults used, warning shown |
| Recorder off or not running | `/api/history` and `/api/recorder` answer 502 from the web server. The health card says "Recorder not running. Alarms are not affected." Everything else works. |

## Bench measurement

Windows PC, Node 24.12.0, simulated HR38 playback, default config, 14 December 2026 from 11:18 Helsinki time (EET), first 4 minutes:

- 15 of the 22 default paths had data. The rest (pressure, rudder angle, autopilot state, autopilot current, attitude, true wind direction, ground-referenced true wind angle) were correctly recorded as missing, and the wildcard solar path had no match.
- About 7,900 stored rows per hour, so about 190,000 rows and about 6.6 MB per day. The simulator changes every value all the time, so this is close to the ceiling for the paths it publishes. 60 days of it is about 400 MB.
- The recorder process used 1.6 s of CPU in its first 4 minutes, startup included, and about 26 MB of memory.
- At startup Signal K took about 10 seconds to come up. That shows as a `signalk-disconnected` gap followed by short `missing` gaps, as intended.

Pi figures are still to be measured.

## Open decisions

For Jani:

1. **Retention**: 60 days and 1 GB are placeholders. A season log would need much longer, or export to another disk.
2. **On by default**: the recorder is on. `SAILBOAT_RECORDER=off` or `enabled: false` turns it off.
3. **Rates and deadbands**: chosen for passage review and helm-load analysis, not for racing analysis. Faster wind sampling would be needed for measured polars.
4. **Solar MPPT ids**: unknown until signalk-victron-ble is configured on the boat. The Rutland wind generator controller has no Signal K path in the boat file and is not recorded.
5. **Estimated sources**: only `derived-data` today. Other calculated sources should be added once they are known.
6. **Sync off the boat**: the ROADMAP's sync to long-term storage when an uplink is up is not built. The JSONL export is the intended format for it.
7. **Durability**: `normal` to spare the Pi's SD card, or `full` for no loss on power cuts. To be decided after the Pi's storage is chosen.

## Known limitations

- Measured only on Windows with the simulated boat. Pi CPU, SD card write volume and endurance are not measured.
- The Docker compose and nginx setup do not run or route the recorder yet. Only the supervisor stack (`npm run local`, `npm run service:start`) does.
- `node:sqlite` is experimental in Node 24 and prints a warning in `logs/recorder.log`.
- Staleness is measured on receive time, so a sender with a wrong clock is only caught when it is more than `clockToleranceS` in the future.
- Values arriving faster than once a second are reduced to the latest each second. Short events between ticks are not seen.
- No downsampled tables. Long ranges at fine resolution read every raw row.
- No authentication on the API, the same as the rest of the bench stack. It is meant for the boat LAN only.
