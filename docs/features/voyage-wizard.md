# Voyage wizard

Status: Steps 1 and 2 built, prototype. Advisory only. Never use for navigation.

Route: `#voyage/new` (Home tile "Voyage planner (new)", and a link in the bench's jump bar). The bench at `#voyage/demo` is unchanged and stays as the debug and test surface.

## Concept

The new planner is a wizard: one question per step, each step easy to understand on its own. Step 1 is the passage: where does it start, where does it end. The wizard shell has a step indicator with two steps: "1 Passage" and "2 Date & weather". Next and Back move between them, and all state is kept in one view that is never rebuilt, so nothing is lost on Back. Step 2's Next is a disabled placeholder: the next step (time window, then results) is designed with the skipper when it is its turn.

The wizard only consumes the existing engine APIs (`corridor`, `nearbyPoints`, `coastline`, `coverage`). It does not touch routing, forecast, ranking or cache code.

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
- `apps/web/src/voyage-wizard-map.ts`: the map and the long-press, pan, pinch and keyboard handling. Injectable timers, vibration, reduced-motion and land loading so tests are deterministic.
- `apps/web/src/voyage-wizard-view.ts`: the wizard shell and panel.
- `apps/web/src/voyage-wizard.css`.
- Tests: `apps/web/test/voyage-wizard-{model,gesture,view}.test.ts`.
- Additive edits to shared files: `home.ts` (route id), `main.ts` (paint branch, special-page flag, Home tile), `manage-panel.ts` (no Manage button here), `voyage-view.ts` (one link in the bench jump bar).

## Step 2: Date and weather

Step 1's **Next** is enabled only after a route was created. Editing the passage on step 1 removes the route, so Next is disabled again until the route is recreated. The settings are kept through that. Step 2 only collects settings. It does not download a forecast, run weather routing or call `planTrip`.

### Date

- **Depart at** or **Arrive by**: a segmented control and one `datetime-local` input. It is never both, and there is no time window (that is a later step). Switching the control keeps the entered time and changes what it means.
- **Zone.** The input is wall-clock time in a zone that is always stated: the device's zone by default (for example Europe/Helsinki), or UTC. A line below the input always shows the UTC equivalent ("Entered in Europe/Helsinki (UTC+02:00) · that is 2026-12-14 17:00 UTC. The engine works in UTC."). Changing the zone keeps the same instant and converts the time shown. The stored value is the local string plus the IANA zone, and the instant is derived from them. A local time skipped by a daylight-saving change is rejected, not guessed.
- **Default.** Depart at the next full hour after now, in the device zone, labelled "Suggested". An untouched suggestion moves forward when the step is shown again, so it is never in the past. A time the user typed is never changed.
- **Rounding.** The engine works in whole UTC hours. A departure is rounded up and an arrival is rounded down, and the change is listed in `adjustments` and shown, never silent.
- **Validation.** A time that has already passed is an error. With weather routing on, a time beyond the 4-day forecast horizon (`WEATHER_HORIZON_DAYS`) is an error.

### Weather

- **Use weather routing**, off by default. When on: Wind ensemble, Ocean currents, Include tacks and gybes (all unchecked at first). When off they are hidden but their values are kept; the mapping then lists them as `ignored`.
- A note says that nothing is downloaded in this step.

### How you travel

- **Motoring** (default), **Sailing**, **Sailing with motoring fallback**. Motoring is the default because it is the engine's own default (`propulsion "fixed"`), so nothing is invented and no threshold is needed at start.
- **Minimum sailing speed (kn)** appears only for the fallback mode. It is required, with no default, and must be 0.5 to 10 kn (10 kn is the engine's top fixed speed). Sailing only never uses the engine and motoring only never sails, so neither has a speed at which to switch, and the field is hidden for them. The value is kept when hidden. The HR38's motoring speed is not asked here and is not assumed.
- Include tacks and gybes has no effect when motoring; the mapping lists it as ignored.

### Engine support

Controls the engine cannot honour are still shown, with a visible "Needs engine support (requested)" or "Partly supported" note. They are never dropped silently. The same table is in the page under "What the engine supports today" and in `engineSupport`.

| Option | Status | Engine name |
| --- | --- | --- |
| Departure time | partial | `Trip.earliest`/`latest`: whole UTC hours 0 to 23 of one UTC date |
| Arrival time | partial | `Trip.arriveBy` (hours after 00:00 UTC of the departure date, under 120, `deadlineHour`). A deadline, not planning backwards |
| Weather routing on/off | missing | no switch in `planTrip`; without a forecast it falls back to bench simulation, which the wizard never uses |
| Wind ensemble | supported | `downloadBatch(..., includeEnsemble)`, `ensembleFields()`, `rankEnsemble()` |
| Ocean currents | supported | `downloadBatch(..., includeCurrents)`, `currentField()` passed as `planTrip(currents)` |
| Tacks and gybes | supported | `planTrip(..., allowTurns)` |
| Motoring only | supported | propulsion `"fixed"` with `Trip.speed` (2 to 10 kn) |
| Sailing only | partial | propulsion `"sail"`, bench polar (example data, not HR38) |
| Sailing with motoring fallback | partial | propulsion `"fallback"`: motors only where the example polar gives zero speed |
| Minimum sailing speed | missing | no threshold parameter; stored, not passed |

### Mapping to the engine

`toEngineOptions(settings, {now, departure?})` in `voyage-wizard-settings.ts` is a pure function. It returns errors, or options shaped for the engine's existing types: `date` (UTC midnight), `trip` (a `Partial<Trip>` with `earliest`, `latest` or `arriveBy`), `propulsion`, `allowTurns`, and `forecast` (`needed`, `directional`, `includeCurrents`, `includeEnsemble`, `days`), plus `minSailingKn`, `adjustments`, `ignored` and `gaps`. Arrive-by needs the departure date, so it takes `departure` from a later step and reports a gap until then. It does not fetch anything. A test checks that the result compiles against `Trip` and `Propulsion` and that `planTrip` accepts it on bench weather. Requests to Codex for the missing and partial rows are in `docs/features/voyage-wizard-codex-requests.md`.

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

- Step 2 time is limited by the engine to whole UTC hours, one date and, for arrival, a deadline. The minimum sailing speed is collected but not yet used by the engine. The sailing polar is an example, not HR38 data.

- Coverage check (engine, `routeCoverage`): inside the detailed area, a route whose search area contains no coastline polygons is reported as coverage unknown, so the wizard refuses it. This hits open-water passages, for example 38.55, 20.3 to 38.75, 20.25. It is reported to Codex; see `voyage-wizard-codex-requests.md`.

## Step 3 integration notes (from Codex, 2026-12-14; step 3 not started)

Step 3 is not designed yet. Jani defines it. When it is built:

- Use `planPassage(grid, request)` from `apps/web/src/voyage-schedule.ts`. Do not use the old `planTrip` options.
- The new API supports:
  - exact UTC minutes
  - planning backwards from an arrival time
  - explicit weather modes
- Remove the provisional whole-hour rounding in step 2 (departure rounded up, arrival rounded down) and its UI notes when integrating. Switch `toEngineOptions()` in `voyage-wizard-settings.ts` to build a `planPassage` request.
- Contracts:
  - [Scheduling contract](voyage-schedule-contract.md)
  - [Corridor contract](voyage-corridor-contract.md)
- Step 2's "Needs engine support (requested)" and "Partly supported" labels should then be rechecked against the new API and removed where they no longer apply.
- Engine code stays Codex's. Any gaps found go into `voyage-wizard-codex-requests.md`.