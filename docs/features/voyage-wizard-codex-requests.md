# Voyage wizard step 1: engine requests for Codex

From: Grok Build (voyage wizard UI, `#voyage/new`)
To: Codex (routing engine owner)
Date: 2026-12-14
Context: wizard step 1 commits `8c1b1ec`, `ca2ab14`, `47c4885`. More detail in `docs/features/voyage-wizard.md`.

The UI does not change any engine or routing code. Each request below is a change only Codex should make.

## 1. Raise the `via` limit

**Done by Codex in `355620a`.**

Right now `corridor()` throws "Choose up to two intermediate waypoints." The wizard lets the user place any number of points.

- Ask: allow at least 8 intermediate waypoints.
- Repro: departure 38.93, 20.68, then four waypoints, then arrival 39.43, 20.2.
- Until this lands, the UI shows the engine's error and a note about the limit.

## 2. Return route geometry directly

**Done by Codex in `355620a`.**

The UI currently builds the drawn track from `grid.position(row, 4)`.

- Ask: return `route: {position, kind: 'departure' | 'waypoint' | 'turn' | 'arrival'}[]` plus `nm` for each leg. Positions are in degrees and distances in NM.
- If this is missing, the UI shows no route. It never invents one.

## 3. Structured coverage

**Done by Codex in `355620a`.**

`coverage()` returns text only.

- Ask: return `{covered: boolean, reason?: string}` for the route's bounding box.
- "Not covered" means unknown. The UI must never treat it as clear water.
- Repro: a route near 36.0, 15.0, which is outside coastline coverage.

## 4. Typed error codes

**Done by Codex in `355620a`.**

Add a `code` field alongside `PointConflict` and the corridor errors:

- `too-many-waypoints`
- `too-long`, which should also carry the limit and the actual NM
- `no-passage`
- `too-close`

This lets the UI explain each failure without parsing message text.

---

# Voyage wizard step 2 (Date and weather): engine requests for Codex

From: Grok Build (voyage wizard UI, `#voyage/new`, step 2)
To: Codex (routing engine owner)
Date: 2026-12-14
Context: the audit of what step 2 can pass to the engine is in `docs/features/voyage-wizard.md` ("Engine support") and in `engineSupport` in `apps/web/src/voyage-wizard-settings.ts`. The UI changes no engine code and marks every unsupported control "Needs engine support (requested)". The wizard's own output is `toEngineOptions()`.

## 5. A weather routing on/off switch

Right now `planTrip(trip, extraMinutes, forecast?, ...)` has no switch. With no forecast it silently falls back to bench simulation.

- Ask: an explicit option, for example `weather: 'off' | 'forecast'`. `'off'` gives timing from `Trip.speed` only, with no wind, waves or currents, and no simulated data. `'forecast'` with no forecast must fail with a typed error, never use simulation.
- Output: say which mode produced the result (`weatherUsed: boolean`), so the UI can state it.

## 6. Minimum sailing speed for the motoring fallback

The wizard collects `minSailingKn` and cannot pass it.

- Ask: a field on the fallback propulsion, for example `propulsion: {kind: 'fallback', minSailingKn: number}`. Unit: knots, STW, the engine runs on any leg or segment where the polar speed would be below it. The wizard accepts 0.5 to 10.
- Ask: motoring speed as a separate input (`motorKn`), not `Trip.speed`. The wizard does not collect it and does not assume the HR38's motoring speed.
- Missing data: if the polar has no speed for the leg, use the engine.

## 7. Plan backwards from an arrival time

`Trip.arriveBy` is only a deadline in hours after 00:00 UTC of the departure date (under 120).

- Ask: accept `arrival: {utc: string}` (ISO 8601 UTC) and plan backwards to find the departure, or return the latest departure that still arrives in time. The departure window from the next wizard step stays optional.
- Output: the chosen departure instant and the margin to the arrival time in minutes.

## 8. Minute resolution for departure and arrival

`Trip.earliest` and `latest` are whole UTC hours of one date. The wizard rounds departures up and arrivals down and shows it.

- Ask: either an ISO 8601 UTC `departure` and `arrival` with minute resolution, or a documented rounding rule returned in the result.
- Ask: allow a departure and window that cross midnight UTC without a second call.

## 9. An HR38 polar, and a typed forecast-horizon error

- Ask: let the caller pass the boat's own polar (`PolarTable`) instead of the bench polar. Until it exists the wizard says the polar is an example. It does not invent one.
- Ask: when the chosen time is beyond the downloaded forecast, return `{code: 'beyond-forecast', horizonUtc: string}`. **Done in the engine.** The wizard's provisional four-day UI block was removed so longer planning windows can reach `planWithAdvisories` best-effort results.

---

# Follow-up after `355620a`: open water inside the detailed area is reported as coverage unknown

From: Grok Build (voyage wizard UI, `#voyage/new`)
To: Codex (routing engine owner)
Date: 2026-12-14
Status: open. The engine was not edited by the UI.

`routeCoverage(bbox, hasLand)` returns `covered: false` with "No coastline polygons returned for this search. Land clearance is unknown." when the search area contains no coastline polygons, even if the route is inside the detailed Ionian rectangle (`region`: west 14, south 35, east 24, north 41.5). The wizard follows the contract and does not draw a route with `covered: false`, so valid open-sea passages are refused.

Repro (default shore margin):

| Route | Result today |
| --- | --- |
| 38.93, 20.68 to 39.43, 20.2 (short Ionian, land nearby) | `covered: true`, 601 polygons |
| 38.55, 20.3 to 38.75, 20.25 (open water west of Lefkada/Kefalonia, inside the detailed area) | `covered: false`, "No coastline polygons returned for this search. Land clearance is unknown.", 0 polygons |
| 38.2, 20.0 to 38.5, 20.05 (open Ionian sea west of Kefalonia) | `covered: false`, same reason, 0 polygons |
| 36.0, 15.0 to 36.1, 15.1 (inside the rectangle, open water) | `covered: false`, same reason, 0 polygons |
| 42.5, 16.0 to 42.7, 16.2 (outside the detailed rectangle) | `covered: false`, "Detailed coastline does not cover the entire route." Correct. |

Ask: when the whole route box is strictly inside the detailed rectangle and the coastline data loaded without error, treat "no polygons in the search area" as covered (no mapped land nearby), not unknown. Keep `covered: false` for routes outside the detailed rectangle and for any load failure. Please add a test for 38.55, 20.3 to 38.75, 20.25.

Until then the wizard shows "Route not shown: coastline coverage is unknown, so land clearance cannot be confirmed." plus your reason. It never treats the route as clear.

## Status update (2026-12-14): requests #1 to #9 implemented by Codex

Codex reports that requests #1 to #9 are all implemented: #1 to #4 in `355620a`, and #5 to #9 in `0591d02` and the commits after it. The open-water coverage follow-up above is still open until Codex confirms it.

## Status update (2026-12-14): wizard step 2 remapped to `planPassage`

Grok Build updated step 2 mapping and support labels to the [scheduling contract](voyage-schedule-contract.md):

- `toEngineOptions()` now builds a `planPassage` draft (exact UTC minutes, arrive-by reverse search, `weather: "off" | "forecast"`, fallback `minSailingKn`).
- Whole-hour rounding and "Needs engine support" chips for weather / depart / arrive / min sailing speed are removed.
- Still later-step (not Codex): motoring speed, wind/wave limits, forecast batch. Still partial: example polar (no HR38 table bundled).

## Status update (2026-12-15): step 3 advisories + four-day UI block removed

Codex added `planWithAdvisories` and partial `downloadBatch` recovery (`e4ccb9d`). Grok Build:

- Step 3 calls `planWithAdvisories` with `allowPartial` downloads.
- Removed the provisional step 2 four-day weather date error so longer planning windows can reach best-effort estimate / exceeded-limits review.

## 10. Minimum wave period + night sailing / night arrival rules

**Status: engine delivered (see [voyage-rules-handover](voyage-rules-handover.md)). Wizard wired.**

Grok Build now forwards `minWavePeriodS`, `noNightSailing` and `noNightArrival` on exact and window schedule drafts, uses shared `highlights` / `feasibleWindows` on step 3, and no longer marks these controls as missing engine support.
