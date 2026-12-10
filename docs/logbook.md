# Logbook (design draft)

Status: brainstorm / design draft, 2026-12-10. Not implemented.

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
