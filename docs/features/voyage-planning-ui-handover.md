# Voyage planning handover for Grok Build

Jani approved this split on 14 December 2026. Start from the planner in commit `3d712a4` or later. Check [AGENTS.md](../../AGENTS.md) and local Git status before editing. Codex is working on narrow passages and route quality in parallel. Keep commits local and limited to your files.

## First delivery

Make the custom voyage planner usable on a phone, tablet and desktop. A skipper should be able to pick two arbitrary points, understand the assumptions, compare alternatives and recover from a failed search without losing their work.

1. Begin in [voyage-view.ts](../../apps/web/src/voyage-view.ts) and follow `plannerView` in [voyage-planner-view.ts](../../apps/web/src/voyage-planner-view.ts). Keep the Preveza–Corfu demo available separately from custom trip entry. Keep the existing comparison experiments accessible and clearly separate from the active passage.
2. Prioritise the editable map and a compact summary of the active passage. Make the active point obvious. Keep paste, coordinate entry, search, swap, up to two ordered waypoints, pan, zoom and fit. Preserve explicit selection of nearby alternatives. Changing inputs must clear stale tracks, estimates and suggestions.
3. Group UTC dates, hours, speed, shore margin and weather limits in the main workflow. Keep advanced sailing, current, comfort, manoeuvre, stress and ensemble controls discoverable. Show progress, source, freshness, gaps and next actions near the relevant control. Changing mode or retrying should preserve intentional edits.
4. Link each route card to its actual map geometry. Show departure, dated ETA, duration, distance and the cost of each trade-off. Keep daily progress, waypoint times, exposure, opposing current, wind and wave direction, motor hours and detailed replays available. An empty shortlist needs the engine’s reason and an actionable recovery path.
5. Check at 390 × 844, 768 × 1024 and desktop widths. Map and cards must remain visible without overlap or sideways scrolling. Preserve keyboard access, visible focus, labels, touch targets, text equivalents for colour and live status updates.

## Interface boundaries

| Area | Grok consumes | Codex maintains |
|---|---|---|
| Endpoint picker | `endpointView(doc, invalidate, apply)`, `picker`, `projection` | `corridor(start, end, via, clearance)`, `PointConflict.index`, `nearbyPoints`, coverage and coastline |
| Search | Form inputs and rendering of `planTrip` results | `Trip`, `Route`, `options`, `preferred`, `failure`, gates, stops, geometry, ranking and limits |
| Dates and weather | Explicit mode switches, status, controls and saved forecast selection | `deadlineHour`, `dailyProgress`, sampling positions, validation, expiry, cache keys, model fields and units |
| Results | Cards, leg detail, selected map, warnings and feedback | Exposure, polars, tacks, gybes, currents, comfort, replay, ensemble and comparison logic |

Use engine types directly. Points are decimal latitude and longitude. Resolve each leg’s end through the active corridor’s `position` including fractional manoeuvre points. User waypoints are `stops`. Automatic turns also appear in `gates`. Do not infer geometry from a straight line or hard-code the row count. The current bench accepts 300 NM of combined direct distance and up to five UTC dates. Deadlines are hours from departure-date midnight. Waypoints have no layover.

A missing forecast is unknown. Never fetch implicitly, substitute simulation after failure, loosen limits, relocate a pin silently or label a route safe. Preserve the local six-hour forecast cache checks, offline simulation, model attributions, privacy disclosure and prototype warning. No chartplotter, steering, destination database or Watchkeeper integration is part of this task. Keep the Navily link.

## Acceptance checks

- At 5 kn compare the demo alternatives, select a different track and verify the ETA and details follow the selection.
- Paste 38.93, 20.68 and 39.65, 19.88. The rejected arrival stays unchanged until a point is chosen. Confirm the marker and buttons apply the same point. Replan explicitly.
- Try 39.20, 20.10 to 39.20, 20.22 in both directions. Check added turns and a positive shore margin. Add, reorder by swapping, and remove waypoints.
- Try 37.30, 15.40 to 37.30, 20.40 at 5 kn. Verify overnight dates and daily totals. Test a tight deadline and a 0.1 m demo wave limit. No stale card or track should survive a failed recalculation.
- Exercise saved, expired, missing and failed forecast states with mocked requests. Use the existing linkedom tests as examples. Keep new UI tests in `apps/web/test/voyage-ui-*.test.ts`. Preserve the existing assertions in mixed suites.
- Run `npm.cmd run typecheck`, `npm.cmd run build` and `npm.cmd test`. Record viewport checks, tests, limitations and commit IDs. Do not restart the running service. See the [bench workflow](../voyage-demo.md) for additional cases.

## Coordination log

For a missing value, record the affected screen, example input, requested field, unit and expected missing-data behaviour here. Send the request to Codex through Jani. Keep the existing interface working until the additive field lands. Record any files being edited in common before changing mixed tests.

No outstanding requests at handover.
