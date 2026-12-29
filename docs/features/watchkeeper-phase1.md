# Watchkeeper phase 1: evidence and replay

**Historical phase record — 29 Dec alignment:** retain the implemented technical/evidence contract and earlier test records. Later Watchkeeper validity, timeline, reported-action and simulated passage integration are in main; use the [current feature status](INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) and [roadmap](../../ROADMAP.md) for present maturity/order. Earlier phase gates, UI controls and delivery instructions below describe their original slice, not current assignments. No safety authorization changed.

**Design · 13 December 2026 · Replay is implemented in `apps/web/src/watchkeeper-evidence.ts`. No screen and no alarm change.**

**Status:** implemented and passing. Phase 2 builds on this record in [watchkeeper-phase2.md](watchkeeper-phase2.md).

This is the Phase 1 slice of the [Intelligent Watchkeeper specification](INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md). Voyage work stays in the voyage files. This design does not add a command path, a notice, or a language-model explanation. Phases 2 through 5 stay closed.

Phase 1 is finished when one pure replay of a time-stamped fixture produces the same inputs and the same gaps on every run, and a simulated record stays distinguishable from an observed one.

## What a record is

A fixture is an ordered list of instants. Each instant is evaluated on its own. Phase 1 does not compare one instant with the next. Trends, withdrawn advice, and skipper notices belong to later phases.

An instant carries three observations, the limits used to judge them, and an origin.

| Field | Unit | Meaning |
| --- | --- | --- |
| `schema` | `1` | This document. |
| `origin` | `simulated` or `observed` | Required on the fixture and copied onto the replay. |
| `id` | string | Stable name of the fixture. |
| `nowMs` | Unix milliseconds | The clock the replay uses for ages. |
| `aisLimits` | the `AisLimits` object | Copied into the fixture. Replay uses this copy. |
| `ownFixMaxAgeMs` | milliseconds | How old an own-ship fix may be and still count. The current `evaluateAis` default is 15 000. |
| `own` | see below | Own ship at this instant. |
| `wind` | see below | True wind at this instant, or absent. |
| `contacts` | see below | AIS contacts, including ones that will be dropped for age. |

`aisLimits` at the time of this design, from `DEFAULT_AIS_LIMITS` in `apps/web/src/ais.ts`:

| Limit | Value |
| --- | --- |
| `cpaWarnNm` | 1 |
| `cpaAlarmNm` | 0.5 |
| `tcpaWarnS` | 1200 |
| `tcpaAlarmS` | 600 |
| `staleAfterS` | 180 |
| `dropAfterS` | 600 |

Own ship:

| Field | Unit |
| --- | --- |
| `latitude`, `longitude` | degrees, or null |
| `cogRad` | radians, 0 at north, clockwise, or null |
| `sogMps` | metres per second, or null |
| `headingRad` | radians, same convention, or null |
| `observedAtMs` | Unix milliseconds, or null |

Wind, when the object is present:

| Field | Unit |
| --- | --- |
| `speedTrueMps` | metres per second, or null |
| `angleTrueWaterRad` | radians, boat-relative true wind, or null |
| `observedAtMs` | Unix milliseconds, or null |

Each contact:

| Field | Unit |
| --- | --- |
| `id` | Signal K context, `vessels.urn:mrn:imo:mmsi:<mmsi>` |
| `name`, `mmsi` | string or null |
| `latitude`, `longitude` | degrees, or null |
| `cogRad`, `sogMps` | same units as own ship, or null |
| `observedAtMs` | Unix milliseconds |

Angles and speeds stay in Signal K units. The record does not convert them to degrees or knots. A missing number is null. Replay does not substitute 0.

Heading is stored because a later phase needs it for relative bearing. `evaluateAis` does not read heading. Phase 1 does not label a contact as port or starboard.

## What replay returns

`replay(fixture)` is a pure function. It calls `evaluateAis` and does not reimplement CPA or TCPA. The same fixture yields the same output, including key order in the gap list.

For each instant the output contains:

- `origin`, `id`, and `nowMs`, copied from the fixture.
- `tracks`, the `AisTrack[]` from `evaluateAis` for contacts that have not been dropped.
- `gaps`, the quality list below.

Derived track fields (`rangeM`, `bearingRad`, `cpaM`, `tcpaS`, `stale`, `converging`, `approach`) are calculations. They are part of the replay so two runs can be compared exactly. They are not observations.

## Gaps

A gap is `{ code, subject }`. `subject` is `own`, `wind`, or the contact `id`. Codes follow this order, and contacts follow fixture order:

| Code | When it is raised |
| --- | --- |
| `own-fix-missing` | Latitude, longitude, or `observedAtMs` is null. |
| `own-fix-stale` | The fix is present and `nowMs - observedAtMs` is greater than `ownFixMaxAgeMs`. |
| `own-motion-missing` | The fix is fresh enough, and COG or SOG is null. |
| `heading-missing` | `headingRad` is null. |
| `wind-missing` | The wind object is absent, or speed, angle, or its observation time is null. |
| `contact-dropped` | Contact age is at least `dropAfterS`. The contact is omitted from `tracks`, matching `evaluateAis`. |
| `contact-stale` | Contact age is at least `staleAfterS` and under `dropAfterS`. The track remains, with `stale: true` and `approach: "none"`. |
| `contact-position-missing` | The contact is kept, and latitude or longitude is null. |
| `contact-motion-missing` | The contact is kept, the position is present, and COG or SOG is null. Range and bearing may still be present. |

Age for a contact is `(nowMs - observedAtMs) / 1000`, the same quantity `evaluateAis` uses. A contact that is dropped is not also marked stale, position-missing, or motion-missing. One contact contributes at most one contact gap.

`approach` on a stale track stays `"none"`, which is already what `evaluateAis` does. Phase 1 does not turn that word into an alarm. The alarm engine is not called.

## Two fixtures

Both are `origin: "simulated"`. An observed record uses the same shape with `origin: "observed"` and is not invented from the playback log.

### Anchorage slice

The home playback is a 160 second anchorage, from `sampleAt` and the five `AIS_SEEDS` in `services/fake-boat/src/scenario.ts`. It is open water west of Preveza. It is not an offshore encounter and it is not the boat's position ashore. Every second of `sampleAt` currently has a GPS fix, so this slice is the identity check, not the gap check.

The fixture holds two instants, `t = 0` and `t = 10`, with `nowMs = LOG_EPOCH_MS + t * 1000`.

Own ship and wind are taken from `sampleAt(t)`:

- position, `cogRad`, `sogMps`, `headingRad`
- wind from `twsMps` and `twaRad` (`environment.wind.speedTrue` and `environment.wind.angleTrueWater`)
- `observedAtMs` equal to `nowMs`, because the log stamps that second once

Contacts are the five seeds at that second. `aisTargetsAt` is private today. The implementation step exports a read-only `contactsAt(tSec)` from the fake-boat scenario that returns id, name, mmsi, position, COG, and SOG. That export does not change `deploy/signalk/hr38.log` or the alarm timeline. The five identities are Aegean Star, Blue Heron, Olympic, Katerina, and the unnamed MMSI 244123456.

### Gap slice

A hand-written instant, so the gap list does not depend on the anchorage having a failure. One own ship, one wind object, and three contacts:

| Piece | Setup | Expected gap |
| --- | --- | --- |
| Own ship | Fix time 20 seconds before `nowMs` | `own-fix-stale` |
| Heading | `headingRad` null | `heading-missing` |
| Wind | object absent | `wind-missing` |
| Contact A | `observedAtMs` 700 seconds before `nowMs` | `contact-dropped`, absent from `tracks` |
| Contact B | `observedAtMs` 200 seconds before `nowMs`, position and motion present | `contact-stale`, still in `tracks` |
| Contact C | fresh time, latitude null | `contact-position-missing` |

A second hand-written instant covers the remaining codes: a fresh fix with null SOG (`own-motion-missing`), and a fresh positioned contact with null COG (`contact-motion-missing`). `own-fix-missing` is a third instant whose latitude is null.

## Replay checks

These are the Phase 1 tests. They import `evaluateAis` and do not start the server, the browser, or the alarm engine.

1. `replay(anchorage)` deep-equals a second `replay(anchorage)`.
2. The anchorage output lists five tracks at each instant and no contact gap. Wind and heading are present, so those gaps are absent.
3. The gap slice lists the codes in the table above, in that order, and Contact A is absent from `tracks`.
4. Contact B has `stale: true` and `approach: "none"`.
5. A copy of the anchorage instant with `origin: "observed"` does not deep-equal the simulated replay. The numbers may match. The origin differs.
6. A fixture that omits `origin`, uses any other origin string, or has `schema` other than `1` throws before evaluation.
7. The replay object has no key whose name is a command, an acknowledgement, or an alarm threshold.

## Files

| Path | Role |
| --- | --- |
| `apps/web/src/watchkeeper-evidence.ts` | Types, gap list, and `replay`. |
| `apps/web/test/watchkeeper-evidence.test.ts` | The checks above. |
| `services/fake-boat/src/scenario.ts` | Export `contactsAt` only. |

`apps/web/src/ais.ts` stays unchanged. Voyage files stay unchanged: `voyage.ts`, `voyage-view.ts`, `voyage-scenarios.ts`, `voyage.css`, `ionian-forecast.ts`, `forecast-view.ts`, `track-sampling.ts`, and their tests.

## Held for later phases

Phase 2 owns trends across instants, an independent CPA reference, expiry when a feed stops, and a check that stopping the observer leaves the alarm engine running. Phase 3 owns the illustrative attention text, a second contact that conflicts with the first, and withdrawal of a suggestion. Sail plan, heel, radar, visibility, lee shores, and pilot status are not fields in schema 1. Continuous recording and retention rules wait until a later phase is actually going to store a stream. The v0 logbook remains a snapshot log.
