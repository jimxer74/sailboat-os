# Logbook (design draft)

Status: brainstorm / design draft, 2026-12-10. v1 is implemented; the rest of this note is not.

## v1 implemented

v1 is the Log page in the phone app. One tap on **Log now** writes an entry. The alarm engine stores it in `data/logbook/entries.jsonl` (`LOGBOOK_PATH` overrides that). It works with `npm run local` and the fake-boat replay. It does not command the boat, and alarms do not read the logbook.

In v1:

- The snapshot is whatever Signal K has at that moment: UTC and Europe/Helsinki time, position, COG, SOG, heading, depth, apparent wind, true wind, house-battery state of charge, voltage, and current, each Renogy battery current, and engine state (`propulsion.main.state`, otherwise `propulsion.0.state`). A missing or unusable value is stored as "not available". True wind is not calculated, engine state is not inferred, and a battery current is not copied from the shunt.
- Optional chips, set before the tap: sea state (calm, slight, moderate, rough, very rough), visibility (good, moderate, poor, fog), and sails (none, full, 1 reef, 2 reefs, 3 reefs). Remarks are free text. The type is routine, event (departure, arrival, anchored, engine on, engine off, reef, other), or note.
- The list is newest first. A row opens the measured values and the skipper notes. Edit appends a revision with the edit time and keeps the original snapshot and the original notes.
- **Export CSV** downloads every entry, oldest first, including the original notes and the last edit time.
- The fake boat does not publish engine state, so that field stays "not available" ashore.

Not in v1: a "log entry due" reminder, voyages and legs, distance since the last entry, PDF and GPX, photos and voice, automatic event detection, and any language-model summary.

Principle: the boat fills in everything it can measure, and the skipper adds only the human observations. It works fully offline on the Pi. Observe and advise only: the logbook never changes anything on the boat.

## Entry types

- Scheduled: a configurable interval (for example hourly on passage, 6 h at anchor). A due reminder goes via ntfy (local), with snooze.
- Event: departure, arrival, anchoring and weighing anchor, engine on/off, reefing, sail changes, watch changes, waypoints, alarms, and incidents. A quick MOB/emergency entry captures the position instantly.
- Free notes: text, a voice memo, or a photo, stamped with time and position.

## Auto-filled from Signal K

- Time (UTC and local), position, COG/SOG, heading, distance since the last entry, log total.
- True and apparent wind, depth, air and sea temperature (once the sensors are fitted; see [temperature-sensing.md](temperature-sensing.md)).
- Barometric pressure and the 3 h trend, but only if a pressure sensor is added (none on the current equipment list). This is recommended as a high-value addition.
- Battery state of charge, voltage and current, solar yield, engine state and run time, estimated fuel, autopilot mode (display only).
- Count of nearby AIS targets; alarms raised since the last entry.
- Missing data is recorded as "not available", never guessed.

## Skipper input (one-handed quick-pick chips)

- Sea state, visibility, cloud and rain, sails set and reefs, person on watch, remarks.
- A one-tap "nothing to report" entry for night watches.

## Automation (advisory)

- Engine on/off and anchor events are detected and logged automatically, tagged "auto".
- Other detected events appear as suggested entries for the skipper to confirm.
- Later, online and optional: an LLM-drafted day summary, voice-to-entry transcription, and a comparison of the forecast with observed conditions. Never required for logging.

## Structure and outputs

- Voyage, then legs, then entries. A daily summary covers distance, average speed, engine hours, energy balance, and a track map.
- Append-only: an edit keeps the original value and the edit time (an audit trail, useful for insurance or incident review).
- Export: PDF (paper-log style), CSV, GPX. Local storage first, with optional cloud backup later (no accounts or telemetry in v0).
- Future: engine hours feed a maintenance log (for example the Racor 500 filter and impeller intervals).

## Open questions

- Which fields are mandatory in every entry?
- Crew list per voyage?
- Daily printable or paper backup?
- Default intervals per mode (passage, coastal, anchor, marina)?
