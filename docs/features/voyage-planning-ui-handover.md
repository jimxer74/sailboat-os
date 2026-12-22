# Voyage planning handover for Grok Build

**Historical handover — retained evidence.** The fixed agent split and legacy demo/custom planner workflow below are superseded by [AGENTS.md](../../AGENTS.md), [MapLibre support policy](voyage-wizard-maplibre-migration.md) and [current Voyage implementation status](voyage-implementation-status.md). Do not use this handover to dispatch work or infer present provider authorization. Preserve its test evidence and useful requirements.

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

**14 Dec 2026 · Grok Build · First delivery.** No additive engine fields were needed. The UI reads `Trip`, `Route`, `options`, `preferred`, `failure.reasons`, `gates`, `stops`, the corridor's `position` and `nearbyPoints` as they are.

- Files edited: `voyage-planner-view.ts`, `voyage-view.ts`, `voyage-endpoints.ts`, `voyage-picker.ts` and `voyage.css`, plus the new `voyage-ui-workflow.test.ts` and `voyage-ui-forecast.test.ts`. No mixed test suite, shared file, engine file or `main.ts` was changed.
- Note for Codex on embedded logic: `calculate()` now collects trip numbers with `input[type="number"][name^="planner-"]`, because the ensemble, currents and tack checkboxes moved inside the form. The calculation, cache key, expiry and forecast checks are unchanged.
- Docs for Codex ([voyage-demo.md](../voyage-demo.md)): button labels changed. **New passage** is now **New custom passage**, **Swap** is **Swap A and B**, and **Show passage** is **Fit passage**. There is a new **Back to my passage** button after visiting the demo. Forecast options and the speed model now sit under **Forecast options** and **Advanced** disclosures.

## First delivery log · 14 Dec 2026

Commits: `e3f589e` (planner UI) and `1a5d4e6` (UI tests). Both are local and not pushed. The running service was not restarted. Screenshots came from a separate Vite dev server on port 5287 through headless Edge over DevTools.

### What changed

1. **Structure.** An **Active passage / Comparison experiments** jump bar sits at the top. The fixed-itinerary Preveza → Corfu experiments, saved scenarios, Windy links and track forecasts are now in a separate section with a dashed divider and the label "Separate from the active passage above". The planner's demo is a mode button, **Preveza → Corfu demo**, beside **New custom passage**. Switching to the demo stashes custom points and the shore margin, and **Back to my passage** restores them without searching.
2. **Map and summary.** An **Active passage** summary shows the passage, weather source and selected option: departure, dated ETA, duration, distance and source. Each part changes to "Points changed", "Inputs changed", "No option" or "Expired" as soon as the result goes stale. On desktop the editable map sits beside coordinate entry. The point being set gets a "● Set …" button, a "Setting B · …" live hint and a dashed ring labelled "Setting B" on the map. Paste, search, swap, two ordered waypoints, pan, zoom and **Fit passage** are unchanged. Map letters and nearby-point buttons go through one function and apply identical coordinates. Neither runs a search.
3. **Workflow.** The steps are 1 · Passage points (including shore margin), 2 · Dates, hours, speed and limits, and 3 · Weather source. Step 2 holds the departure date, departure window, arrival date and hour, speed, wind and wave limits and the arrival allowance. Step 3 has a "Now using" line, pressed states on **Use simulation** and **Use saved forecast**, the freshness and coverage status, and the privacy disclosure. The ensemble and currents sit under **Forecast options**, and the speed model, tacks and gybes, polar and crew comfort sit under **Advanced**. Both summaries list what is switched on.
4. **Results.** Cards and tracks are numbered 1…n, and each card states its map line ("Solid line, selected" or "Dashed line"). Hovering or focusing a card emphasises its own track. Clicking a track or its number selects that card. Tracks are still drawn from each leg's `endPoint` through the active corridor's `position`, and the editable map previews the selected track. When the shortlist is empty, the engine's reason stays in the status, and a **Next steps** panel offers focus-only buttons chosen from `failure.reasons`, such as "Review your wave limit", "Edit the arrival deadline" or "Go to Refresh forecast". Limits are never changed automatically. Daily progress, waypoint times, exposure, opposing current, directions, motor time, stress tests and ensemble details are unchanged.
5. **Accessibility.** There is a 3 px `:focus-visible` ring across the voyage page. Every visible control in the planner is at least 44 px tall, buttons are at least 44 px wide, and the Navily link was raised from 43 px. Option numbers have text equivalents. Live regions are the planner status, the weather state, the trip preview and the pick hint. Advisory panels use the sail colour with solid or dashed borders, never the alarm banner styles.

### Viewport checks (headless Edge, DevTools metrics)

| Viewport | Page scroll width | Controls under 44 px | Map and cards overlap | Keyboard focus |
|---|---|---|---|---|
| 390 × 844 (demo, failure, recovery) | 390 = viewport | 0 | No (stacked) | 3 px solid ring, `:focus-visible` |
| 768 × 1024 (demo, island detour) | 768 = viewport | 0 | No (side by side) | Same |
| 1440 × 900 (demo, island detour) | 1425 = viewport (scrollbar) | 0 | No (side by side, sticky map) | Same |

### Acceptance checks

| Check | Result |
|---|---|
| Demo alternatives at 5 kn, select another track | Pass. The ETA in the summary and the trip preview, the solid line, the numbered label, `aria-pressed` and the passage table follow the selection. Selecting from the map also works (`voyage-ui-workflow`). |
| Paste 38.93, 20.68 → 39.65, 19.88 | Pass. The arrival stays 39.65, 19.88 with `aria-invalid` until a point is chosen. The X marker tap and the X button give identical coordinates. Nothing is searched until **Plan these points** is pressed. |
| 39.20, 20.10 ↔ 39.20, 20.22 | Pass. The wider detour around mapped land works in both directions with a 0.1 NM shore margin. Two waypoints are added, reordered by swapping and removed, then the passage is replanned. |
| 37.30, 15.40 → 37.30, 20.40 at 5 kn | Pass. The arrival is dated two days later, with three or more daily rows. A same-day deadline and a 0.1 m wave limit each leave no card or track, on the results map or the editable map. Recovery buttons appear and the limit stays at 0.1. |
| Saved, expired, missing and failed forecasts | Pass, with mocked requests: no download without a click, the saved forecast is offered after reload but not applied, a failed refresh never falls back to simulation, the expired forecast is blocked, and a coverage gap shows the date and refresh controls (`voyage-ui-forecast`). |
| Typecheck, build, tests | `npm.cmd run typecheck` passes and `npm.cmd run build` passes. `npm.cmd test`: 658 tests, 650 pass, 0 fail, 8 skipped (already skipped before this change). The new UI tests: 8 of 8 pass. The existing voyage suites: 90 of 90 pass, with no assertion edits. |

### Limitations

- The results map is still a static north-up SVG. Pan and zoom are on the editable map, which previews only the selected track.
- Clicking a track is a mouse and touch shortcut. The keyboard path is each card's **Show on map** button.
- The test for the X marker tap stubs the browser's pointer geometry (`getScreenCTM` and `DOMPoint`) in linkedom. On a real screen, the tap tolerance is 10 SVG units, as before.
- Forecast-mode screenshots were not taken, because that would need a live Open-Meteo download. Those states are covered by the mocked tests.
- The fixed-speed island detour at the default window returns one option, so the cross-option comparison was exercised on the demo passage.

## Second delivery log · 14 Dec 2026

Items approved by Jani: all alternatives on one interactive map, and a side-by-side comparison table. Commits `6db5d90` (map and table), `f9bdb7f` (tests) and the commit recording this log. They are local and not pushed. The running service was not restarted. Screenshots came from a separate Vite dev server on port 5288 through headless Edge over DevTools. No additive engine field was needed, so there are no new requests for Codex.

### What changed

1. **All alternatives on the editable map.** `voyage-picker.ts` now draws every shortlisted option as its own polyline. Each uses the same corridor `position` points as before, the start plus every leg's `endPoint`. The selected option is solid and the others are dashed. Each option has a numbered label placed along its own track. Labels are `role="button"` with `tabindex="0"`, `aria-pressed` and an accessible name such as "Option 2, ETA 2026-12-15 22:54 UTC, Lower wave exposure, selected". Enter and Space select. A tap or click within a 27-unit touch area selects the nearest label, or the nearest track within 8 units. Assistive-technology activation (a click without pointer detail) also works. After a selection the redraw puts focus back on the same label, and the focus shows a dashed ring. **Fit passage** now fits the entered points and every alternative. Hover and keyboard focus on a map label, a card or a table row highlight the same option in all three.
2. **Comparison table.** Under the search, a semantic table with a caption has one row per option. The columns are Leave, Arrive (dated), Underway, Distance, Motor, Peak wind, Peak waves, Exposure and Wind against current. Rows and their name buttons select the option, and the map, cards, Active passage summary and trip preview follow. Selection is announced through the existing live trip preview. The best value in each column gets a **best** text label as well as bold and a border, only when the options differ, and ties are all marked. Leave has no best value. A note states that the table compares one metric at a time and does not rank or approve a route.
3. **Missing metrics.** A value the model does not provide is shown as "—" with a note under the table, never 0. Motor time appears only for the sail-with-motor-fallback model. Fixed speed and sail only show "—". Wind against current appears only when currents are included and the data has wind direction. It then reads "None detected" or "N of M legs · up to X kn". Without currents it is "—" with the steps to switch them on.
4. **Phone layout.** The table scrolls sideways inside its own focusable region (`role="region"`, `tabindex="0"`) while the first column stays in place. The page never scrolls sideways.
5. **The results map.** The older static results map stays. It still carries the wave-height cells, hatched exclusions, tack and gybe markers, opposing-current stretches, waypoint times and the passage tables, which the editable map doesn't draw. Its tracks and numbers are unchanged, so every existing assertion holds.

### Files edited

`voyage-picker.ts`, `voyage-endpoints.ts` (one line exposing `tracks`), `voyage-planner-view.ts`, `voyage.css`, the new `voyage-ui-compare.test.ts`, and one wording assertion in my own `voyage-ui-workflow.test.ts` ("labelled" became "numbered"). No engine, mixed or shared file was touched.

### Viewport checks (headless Edge, real key, mouse and touch input)

| Viewport | Page scroll width | Controls under 44 px | Map label touch area | Table | Keyboard on map | Fit passage |
|---|---|---|---|---|---|---|
| 390 × 844 | 390 = viewport | 0 | 44 px | scrolls inside its box (356 of 948 px) | Enter and Space select, focus ring stays on the label | all 3 labels inside the map |
| 768 × 1024 | 768 = viewport | 0 | 67 px | scrolls inside its box (734 of 974 px) | Same | Same |
| 1440 × 900 | 1425 = viewport (scrollbar) | 0 | 78 px | fits without scrolling | Same | Same |

At every size a real tap or click on the option 3 label selected option 3 and left the arrival latitude unchanged, a real click on a table row selected that option, and Tab left the last label for the place search. Changing the speed removed all tracks, labels and rows. A 0.1 m wave limit then left no track, label or row, with no sideways scroll at 390 px.

### Tests

New `voyage-ui-compare.test.ts`: 8 tests, all passing. They cover all tracks drawn, numbered and with the same vertex count as the results map; keyboard (Enter, Space), tap and assistive-technology selection; rows synced with the selection; shared hover and focus highlighting; best markers and ties; "—" with a reason for missing metrics (never 0), including forecast currents; and stale clearing on input change, failed recalculation and point edits. The demo at 5 kn is the main case. `npm.cmd run typecheck` and `npm.cmd run build` pass. `npm.cmd test`: 667 tests, 659 pass, 0 fail, 8 skipped (as before).

### Limitations

- A tap near any alternative's line or label selects that option instead of placing a point, while results are showing. Editing a point or any input clears the tracks, so this only applies to a finished search.
- Where several options share nearly the same path, the dashed lines sit close to the solid one. The numbered labels are spaced along the route to stay separable.
- The static results map is still not pannable. Use the editable map for panning and zooming.
- The comparison covers only the metrics the engine returns. There is no headwind column, because it isn't available for the fixed-speed model.
