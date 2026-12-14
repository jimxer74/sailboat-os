# Voyage wizard

Status: Step 1 built, prototype. Advisory only. Never use for navigation.

Route: `#voyage/new` (Home tile "Voyage planner (new)", and a link in the bench's jump bar). The bench at `#voyage/demo` is unchanged and stays as the debug and test surface.

## Concept

The new planner is a wizard: one question per step, each step easy to understand on its own. Step 1 is the passage: where does it start, where does it end. The wizard shell has a step indicator ("1 Passage" active; steps 2 to 4 are inert, dashed placeholders with no content). Later steps (weather, boat and speed, results and so on) are designed one at a time with the skipper.

The wizard only consumes the existing engine APIs (`corridor`, `nearbyPoints`, `coastline`, `coverage`). It does not touch routing, forecast, ranking or cache code.

## Step 1: Passage

Map first. The map fills the width of the page and most of its height on phone, tablet and desktop. Pan with a drag or one finger, zoom with the wheel, pinch, the +/- buttons or Fit.

- **Adding points.** There are no departure or arrival buttons. Press and hold on the map for 900 ms (`HOLD_MS`). A dotted ring fills around the finger or pointer, and the point is added when it is full, with a short vibration where the device has one. The first point is the departure, the last is the arrival, anything between is a waypoint. Roles are automatic (D, 1, 2, A) and update on every add or remove; the previously last point becomes a waypoint when a new one is added.
- **Cancelling.** Moving more than 10 px (`MOVE_TOLERANCE`) turns the hold into a pan. Releasing early cancels. A second finger cancels and becomes a pinch. Only the primary mouse button counts. Mouse, touch and pen all use Pointer Events. The browser context menu, text selection and image drag are suppressed on the map.
- **Reduced motion.** With `prefers-reduced-motion` the ring does not animate; it fills in four steps instead.
- **Editing.** Tap a marker for a small popover with Remove. Undo reverts the last change (add, remove, move, clear); Clear all can itself be undone. Drag-to-move is not built (see Limitations); to move a point, remove it and add it again, or use a suggested nearby point.
- **Preview.** A thin dashed line joins the points in order. It is a preview only and is not a route.
- **Create route** is enabled with two or more points. It calls `corridor(departure, arrival, waypoints)` with the engine's default shore margin and nothing else: no weather, dates, speed or limits. The drawn line is the engine's own geometry (the position of each turn row from `grid.position`), not a line inferred from the pins. Turns the engine added around mapped land are shown as small open circles. The summary reads like "Route created · 35.3 NM · 5 legs · 3 added turns around mapped land". The result is never labelled safe.
- **Errors.** The engine's own message is shown next to the button and announced. Examples: "Arrival touches mapped land. Choose an offshore point.", "Choose up to two intermediate waypoints." The pin is never moved. For a land conflict the offending marker is outlined and up to three nearby points that pass the land check are offered as explicit buttons ("Use X · 1.2 NM at 245° · lat, lon"); nothing changes until the skipper picks one, and the route must then be created again.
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

## Limitations

- Land check only, inside the coastline data coverage. Depths, restrictions, traffic and weather are not considered. The map's footer shows the coverage text from `coverage()`.
- At most two waypoints can be routed (engine limit). The interface lets you place more, explains the limit under the buttons, and shows the engine's refusal. Nothing is dropped silently.
- 300 NM maximum and the minimum point spacing are the engine's; their messages are shown as given.
- No drag-to-move for markers.
- The preview line and the route are straight rhumb segments in the map projection; the map is a flat pixel projection and is not a chart.

## Requests for Codex (back-end; not done here)

1. **Raise the waypoint limit.** Screen: wizard step 1, Create route. Example input: departure 38.93, 20.68; four waypoints; arrival 39.43, 20.2. Today `corridor` throws "Choose up to two intermediate waypoints." Field: `via` length. Unit: count. Missing-data behaviour: none needed; the limit is the only change. Wanted: at least 8. Until then the UI explains the limit.
2. **Direct route geometry.** Screen: wizard step 1 after Create route. The UI derives the drawn line from `grid.gates` and `grid.position(row, 4)` (lane 4 is the centre). Please return `route: { position: Point; kind: 'departure' | 'waypoint' | 'turn' | 'arrival'; }[]` and per-leg `nm` so the UI does not need to know the grid. Unit: degrees, NM. Missing-data behaviour: absent means the UI shows no route.
3. **Structured coverage.** Screen: the map footer and the Create route result. `coverage(view)` returns text only. Please return `{ covered: boolean; reason?: string }` for the route's bounding box so the UI can say "outside coastline data, the land check is not valid here". Example input: a passage near 36.0, 15.0. Unit: boolean. Missing-data behaviour: not covered means unknown, never "clear".
4. **Typed engine errors.** Screen: error line next to Create route. Only `PointConflict` is typed; the waypoint-limit, 300 NM, and "No continuous passage" errors are plain strings. Please add a `code` field (for example `too-many-waypoints`, `too-long`, `no-passage`, `too-close`) and, for `too-long`, the limit and the actual NM, so the UI can show a precise hint. The UI keeps showing the message text.
