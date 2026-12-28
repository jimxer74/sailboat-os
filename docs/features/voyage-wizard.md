# Voyage wizard

**Forward requirement (28 December 2026):** the supported MapLibre result must feed the [saved passage library and explicit activation workflow](voyage-lifecycle-management.md). Selecting a result or reusing cached weather is not activation; preserve exact selected geometry and evidence. This does not revive the legacy SVG UI.

**Future results-map concept (28 December 2026):** [Animated Voyage Weather Visualization](animated-voyage-weather-visualization.md) studies route-clipped wind/wave animation and timed playback using existing forecasts, gradients and the supported results-map host. Retain classic arrows and numeric inspection; do not initiate implementation or change routing/provider policy from this concept.

Historical design of the three-step SVG wizard. Advisory only. Never use for navigation.

**Current support (22 December 2026):** `#voyage/maplibre` is the supported planner; `#voyage/new` and `#voyage/demo` remain accessible but deprecated. The shared wizard settings and result modules are still used by MapLibre. See [current implementation status](voyage-implementation-status.md) and [MapLibre migration](voyage-wizard-maplibre-migration.md) for current entry points, weather acquisition, gust restrictions and verification. The sections below preserve the original SVG workflow and staged implementation notes, not current runtime/provider policy.

## Concept

The new planner is a wizard: one question per step, each step easy to understand on its own. Step 1 is the passage map plus date and timing. Step 2 is **Weather and Safety** (routing options, travel mode, hard limits). Step 3 downloads weather if needed, runs `planWithAdvisories` / `compareDepartures`, and shows shared highlight cards. The step indicator has three steps. Next and Back move between them, and all state is kept in one view that is never rebuilt, so nothing is lost on Back.

The wizard only consumes the existing engine APIs (`corridor`, `nearbyPoints`, `coastline`, `coverage`, `downloadBatch`, `planWithAdvisories` / `planPassage`). It does not change routing, forecast, ranking or cache code.

## Step 1: Passage

Map first. The map fills the width of the page and most of its height on phone, tablet and desktop. Pan with a drag or one finger, zoom with the wheel, pinch, the +/- buttons or Fit.

- **Adding points.** There are no departure or arrival buttons. Press and hold on the map for 900 ms (`HOLD_MS`). A dotted ring fills around the finger or pointer, and the point is added when it is full, with a short vibration where the device has one. The first point is the departure, the last is the arrival, anything between is a waypoint. Roles are automatic (D, 1, 2, A) and update on every add or remove; the previously last point becomes a waypoint when a new one is added.
- **Cancelling.** Moving more than 10 px (`MOVE_TOLERANCE`) turns the hold into a pan. Releasing early cancels. A second finger cancels and becomes a pinch. Only the primary mouse button counts. Mouse, touch and pen all use Pointer Events. The browser context menu, text selection and image drag are suppressed on the map.
- **Reduced motion.** With `prefers-reduced-motion` the ring does not animate; it fills in four steps instead.
- **Editing.** Tap a marker for a small popover with Remove. Undo reverts the last change (add, remove, move, clear); Clear all can itself be undone. Drag-to-move is not built (see Limitations); to move a point, remove it and add it again, or use a suggested nearby point.
- **Preview.** A thin dashed line joins the points in order. It is a preview only and is not a route.
- **Create route** is enabled with two or more points. It calls `corridor(departure, arrival, waypoints)` with the engine's default shore margin and nothing else: no weather, dates, speed or limits. The drawn line is the engine's own checked preview (`grid.route`, vertices with `kind` departure, waypoint, turn or arrival), not a line inferred from the pins. The distance shown is `grid.routeNm`, the length of that preview, and the leg count is `grid.legs.length`. If the engine returns no route, or `grid.coverage.covered` is not true, nothing is drawn and the status says "Route not shown: coastline coverage is unknown, so land clearance cannot be confirmed." followed by the engine's reason. Turns the engine added around mapped land are shown as small open circles. The summary reads like "Route created · 35.3 NM · 5 legs · 3 added turns around mapped land". The result is never labelled safe.
- **Errors.** The failure is shown next to the button and announced. For the engine's typed `CorridorError` codes `too-many-waypoints`, `too-long`, `too-close`, `no-passage`, `invalid-coordinate`, `invalid-margin` and `date-line`, the wizard puts a plain sentence first and keeps the engine's own text after it (`routeErrorText` in `voyage-wizard-model.ts`). For `too-long` it adds the limit and the requested distance. A land conflict (`point-conflict`) keeps the engine's text as is, for example "Arrival touches mapped land. Choose an offshore point." The pin is never moved. For a land conflict the offending marker is outlined and up to three nearby points that pass the land check are offered as explicit buttons ("Use X · 1.2 NM at 245° · lat, lon"); nothing changes until the skipper picks one, and the route must then be created again.
- **Editing clears the route.** Any add, remove, replace, undo or clear removes the computed route and the engine message. A result that comes back after the points changed is discarded.
- **Coordinates.** Hidden by default in a collapsible "Coordinates (n)" panel. It is a read-only list in decimal degrees, 5 decimal places, with a Remove button per row. It is not an editor.

### Accessibility

- Keyboard: focus the map, then arrow keys move a crosshair (Shift for bigger steps; at the edge the map pans), Enter or Space adds a point, + and - zoom. Markers are focusable buttons (Enter or Space opens Remove, Delete removes).
- Visible focus rings, touch targets of at least 44 px, live-region announcements ("Departure added", "Waypoint 1 added", "Arrival added", "Route created, 23.4 NM", the engine's error text).
- The "Planning prototype · Advisory only · Never use for navigation. Land check only. Depths and restrictions are unavailable." line is always visible, matching the bench.

### Files

- `apps/web/src/voyage-wizard-model.ts`: roles, the point list with undo, route geometry and summary.
- `apps/web/src/voyage-wizard-map.ts`: the map and the long-press, pan, pinch and keyboard handling. Injectable timers, vibration, reduced-motion and land loading so tests are deterministic. This is a **custom SVG map** (coast polygons + markers), not the Map page’s MapLibre/PMTiles chart. Pan commits reuse the coastline DOM with a residual translate and only rebuild land after a debounced reload. **Controlled MapLibre migration** (parallel route, freeze this SVG map, shared theme with the realtime Map page): [voyage-wizard-maplibre-migration.md](voyage-wizard-maplibre-migration.md).
- `apps/web/src/voyage-wizard-view.ts`: the wizard shell and panel.
- `apps/web/src/voyage-wizard.css`.
- Tests: `apps/web/test/voyage-wizard-{model,gesture,view}.test.ts`.
- Additive edits to shared files: `home.ts` (route id), `main.ts` (paint branch, special-page flag, Home tile), `manage-panel.ts` (no Manage button here), `voyage-view.ts` (one link in the bench jump bar).

## Step 1 (continued): Date and timing

After the map, step 1 collects **when**. Next needs a created route and a valid time.

- **Exact time** or **Leave anytime**. Exact keeps **Depart at** or **Arrive by** with one `datetime-local`. Leave anytime shows earliest and latest leave times (inclusive window).
- Engine window limit: **at most 5 days**, at most 49 sampled departures (`compareDepartures`). The wizard uses hourly samples for windows up to two days, otherwise the engine default (~12 intervals).
- Leave anytime turns **weather routing on** (required on step 2). Switching weather off while in window mode returns to Exact time.
- **Zone**, default next full hour, UTC display, and validation are unchanged from the earlier step 2 date UI.

## Step 2: Weather and Safety

Step 1's **Next** opens weather, travel mode and hard safety limits. Step 2 does not download a forecast or run the planner.

### Weather

- **Use weather routing**, on by default. When on: Wind ensemble, Ocean currents, Include tacks and gybes (all checked by default). When off they are hidden but their values are kept; the mapping then lists them as `ignored`.
- A note says that nothing is downloaded in this step.

### How you travel

- **Motoring**, **Sailing**, **Sailing with motoring fallback** (default). Motoring speed itself is collected in a later step and is never invented here.
- **Minimum sailing speed (kn)** appears only for the fallback mode. Default **3 kn**, required, and must be 0.5 to 10 kn. It is passed as `minSailingKn` on the `planPassage` draft. Sailing only and motoring only hide the field; the value is kept when hidden.
- Include tacks and gybes has no effect when motoring; the mapping lists it as ignored.

### Hard safety limits

- **Maximum wind (kn)** and **Maximum waves (m)** — hard crew limits, defaults 25 kn and 2 m. Applied when weather routing is on (`windLimit` / `waveLimit`).
- **Minimum wave period (s)** — default 4. Passed as `minWavePeriodS`; applied at maximum wave height (see [voyage-rules-handover](voyage-rules-handover.md)).
- **No night sailing** / **No night arrival** — passed as `noNightSailing` / `noNightArrival`. Daylight uses the NOAA solar model; advisory only.

### Engine support

Audited against `planPassage` / `ScheduleRequest` ([scheduling contract](voyage-schedule-contract.md)). Remaining partial rows keep a "Partly supported" chip. Nothing is dropped silently. The same table is under "What the engine supports today" and in `engineSupport`.

| Option | Status | Engine name |
| --- | --- | --- |
| Departure time | supported | `planPassage` `departure: { utc }` — exact UTC minutes |
| Leave anytime (window) | supported | `compareDepartures` window up to five days, sampled departures |
| Arrival time | supported | `planPassage` `arrival: { utc }` — searches backwards for the latest feasible departure |
| Weather routing on/off | supported | `weather: "off" \| "forecast"` (no simulation fallback) |
| Wind ensemble | supported | `downloadBatch(..., includeEnsemble)`, `ensembleFields()`, `rankEnsemble()` (separate from `planPassage`) |
| Ocean currents | supported | `planPassage` `currents` with a matching forecast batch |
| Tacks and gybes | supported | `planPassage` `allowTurns` |
| Motoring only | supported | weather `"off"` `speed`, or `{ kind: "fixed", motorKn }` (2–10 kn; speed from a later step) |
| Sailing only | partial | `{ kind: "sail", polar? }` — example polar unless a boat polar is supplied |
| Sailing with motoring fallback | partial | `{ kind: "fallback", motorKn, minSailingKn, polar? }` — threshold supported; polar still example; `motorKn` from a later step |
| Minimum sailing speed | supported | `minSailingKn` on fallback (0.5–10 kn STW) |
| Maximum wind | supported | `windLimit` (kn) |
| Maximum waves | supported | `waveLimit` (m) |
| Minimum wave period | supported | `minWavePeriodS` — at maximum wave height |
| No night sailing | supported | `noNightSailing` — daylight for whole underway passage |
| No night arrival | supported | `noNightArrival` — daylight at destination ETA |

### Mapping to the engine

`toEngineOptions(settings, {now, motorKn?, windLimit?, waveLimit?})` in `voyage-wizard-settings.ts` is a pure function. It returns errors, or a `planPassage` draft: `request` (`weather`, `departure` or `arrival`, optional `propulsion` / `currents` / `allowTurns` / `speed`), `forecast` download flags, `needed` (later-step inputs such as `speed`, `motorKn`, `windLimit`, `waveLimit`, `batch`), plus `adjustments`, `ignored` and `gaps`. It does not fetch or call `planPassage`. `toScheduleRequest(options, extras)` completes the draft into a `ScheduleRequest` when every later-step value is present. Do not use the legacy `planTrip` options for the wizard.

### Step 2 files

- `apps/web/src/voyage-wizard-settings.ts`: settings, zone conversion, validation, support table, mapping.
- `apps/web/src/voyage-wizard-settings-view.ts`: the step 2 panel.
- `apps/web/src/voyage-wizard-view.ts`: step switching (additive), `voyage-wizard.css`.
- Tests: `apps/web/test/voyage-wizard-settings.test.ts` (model and mapping) and `voyage-wizard-step2.test.ts` (view and step flow).

## Limitations

- Land check only, inside the coastline data coverage. Depths, restrictions, traffic and weather are not considered. The map's footer shows the coverage text from `coverage()`.
- At most eight waypoints can be routed (`maxWaypoints` in the engine, since Codex commit `355620a`). The interface lets you place more, explains the limit under the buttons, and shows the engine's refusal. Nothing is dropped silently.
- 300 NM maximum and the minimum point spacing are the engine's; their messages are shown as given.
- No drag-to-move for markers.
- The preview line and the route are straight rhumb segments in the map projection; the map is a flat pixel projection and is not a chart.

## Requests for Codex (back-end; not done here)

1. **Raise the waypoint limit.** Screen: wizard step 1, Create route. Example input: departure 38.93, 20.68; four waypoints; arrival 39.43, 20.2. Today `corridor` throws "Choose up to two intermediate waypoints." Field: `via` length. Unit: count. Missing-data behaviour: none needed; the limit is the only change. Wanted: at least 8. Until then the UI explains the limit.
2. **Direct route geometry.** Screen: wizard step 1 after Create route. The UI derives the drawn line from `grid.gates` and `grid.position(row, 4)` (lane 4 is the centre). Please return `route: { position: Point; kind: 'departure' | 'waypoint' | 'turn' | 'arrival'; }[]` and per-leg `nm` so the UI does not need to know the grid. Unit: degrees, NM. Missing-data behaviour: absent means the UI shows no route.
3. **Structured coverage.** Screen: the map footer and the Create route result. `coverage(view)` returns text only. Please return `{ covered: boolean; reason?: string }` for the route's bounding box so the UI can say "outside coastline data, the land check is not valid here". Example input: a passage near 36.0, 15.0. Unit: boolean. Missing-data behaviour: not covered means unknown, never "clear".
4. **Typed engine errors.** Screen: error line next to Create route. Only `PointConflict` is typed; the waypoint-limit, 300 NM, and "No continuous passage" errors are plain strings. Please add a `code` field (for example `too-many-waypoints`, `too-long`, `no-passage`, `too-close`) and, for `too-long`, the limit and the actual NM, so the UI can show a precise hint. The UI keeps showing the message text.

- Step 2 maps onto `planPassage`. Motoring speed, wind/wave limits and the forecast batch are later-step inputs (`needed` on the draft). The sailing polar is still an example unless a boat polar is supplied.

- Coverage check (engine, `routeCoverage`): open water inside a detailed region can be `covered: true` with zero polygons (Codex, after the earlier open-water follow-up). Outside a detailed region, or on load failure, coverage stays unknown. The wizard still refuses any route with `covered: false`.

## Step 3: Route options (first pass, updated 2026-12-15)

Step 2's **Next** is enabled when the settings validate. It opens step 3, which keeps the step 1 corridor and:

1. Completes the schedule draft with a **prototype motoring speed** of 5 kn and the skipper's **maximum wind / maximum waves** from step 2 (defaults 25 kn / 2 m). Peaks are still shown on each option for review.
2. If weather routing is on: downloads a forecast for `samplingPoints(grid.position)` via `downloadBatch(..., allowPartial: true)` so incomplete provider columns can still feed advisories. Never falls back to simulation; never caches a partial download.
3. Timing path:
   - **Leave anytime** → `compareDepartures(grid, request)` over the window (hourly samples up to two days, else engine default). Cards for Preferred / Earliest / Fastest / Gentlest (duplicates merged).
   - **Exact time** → `planWithAdvisories(grid, request)`: strict search first; if limits block, `advisory: "exceeded"`; if no complete forecast solution, `advisory: "estimate"`. Leaving the step cancels the search.
4. Shows a full options map plus one details card for the map selection:
   - Weather off → one timing estimate with the corridor track on the map.
   - Leave anytime → sampled window winners with a note that not every minute was tried. If none work, step 3 shows a diagnostic: how many samples failed by class (limits / forecast gap / beyond forecast / deadline), aggregated engine constraint codes (e.g. waves over 2 m), and a few example leave times.
   - While weather downloads or routes calculate, step 3 shows a progress bar with **Weather data** / **Route calculation** phases (weather phase omitted when routing is off). Status text names the current work.
   - Exact weather success → map tracks from `highlights` / `plan.options` `positions`; preferred starts selected. Details show leave/arrive, miles, an HR38 **Comfort** score (1–5 or “insufficient data”, with coverage and top drivers; advisory only — see [comfort-score](../comfort-score.md)), **Point of sail**, **Wave direction** (period in the centre is at the peak wave height, not the route-wide minimum), **Wave height** (bands 0–0.5 green, 0.5–1 yellow, 1–1.5 orange, 1.5–2 red, 2+ dark violet; max steepness in the donut centre), **Wind**, and **Current** (when currents were modelled: head / tail / cross donut with max current and max wind-against-current in the centre). Legend shares use percentages. Colours: close/head red, beam/tail green, downwind blue, motor gray, cross/quartering blue, following seas green, beam seas yellow; wind strong orange, gale red. Each chart has a **Show on map** control that colour-codes the selected track by that chart’s categories; Point of sail also marks tacks (T) and gybes (G). The Wind chart has a separate **Wind arrows** toggle (independent of colour mode): fixed-size arrows beside the track on the **windward** side so the wind blows toward the route (tip = blow direction; colour is a fine strength ramp from very light green through green, yellow and orange to red). Tapping an arrow shows speed and gusts beside it (gusts show “—” until forecast gusts ship). The Wave height chart has a separate **Wave arrows** toggle: open double-chevron arrows (distinct from filled wind triangles) coloured by the same green→yellow→orange→red→violet height ramp; tip = wave travel direction; tap shows metres and period. Current map mode draws wind-against-current legs thicker in the warning colour.
   - **Compare options** (enabled when two or more cards exist) opens a full comparison table: columns are options, rows are the same measures as the details card (passage totals, Comfort score (number only), Point of sail / Wave direction / Wave height / Wind / Current subfactors, plus peak/max/steepness rows). Horizontal bars use the chart colour scheme and scale to each option’s own share for mix rows. Column headers select the option for the map and details card. The header row and Measure column stay sticky while scrolling.
   - Step 1 and step 3 maps include **Full** screen (Fullscreen API with a CSS fallback) so the chart can fill a phone screen. In fullscreen, step 3 shows a bottom toolbar with the same colour modes (Point of sail, Wave dir, Wave height, Wind, Current) plus Wind arrows and Wave arrows.
   - Advisories → map tracks from advisory `positions`; details show warnings and affected segments.
   - Selection is from the map only (numbered tracks). The details card follows that choice.
5. Ensemble comparison (`result.assess()`) remains a later extension.

### Step 3 files

- `apps/web/src/voyage-wizard-results.ts`: defaults, error text, option cards and track helpers.
- `apps/web/src/voyage-wizard-results-view.ts`: download, plan, status, list and options map host.
- `apps/web/src/voyage-wizard-options-map.ts`: read-only multi-option map (selected solid, others dashed).
- `apps/web/src/voyage-comfort-score.ts` + `voyage-comfort-profile-hr38.ts`: deterministic HR38 comfort score for cards and Compare.
- `apps/web/src/voyage-wizard-view.ts`: third step in the shell; keeps the corridor from step 1.
- Tests: `apps/web/test/voyage-wizard-results.test.ts`, `voyage-wizard-step3.test.ts`, `voyage-comfort-score.test.ts`.

### Later extensions

- Collect motoring speed and optional wind/wave limits from the skipper instead of the open prototype defaults.
- Ensemble comparison and `result.assess()` when the skipper asks.
- Contracts: [Scheduling contract](voyage-schedule-contract.md) (includes weather advisories), [Corridor contract](voyage-corridor-contract.md).