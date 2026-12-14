# Configurable views

**Phases 1 and 2 are built.** The app renders pages from a layout file. Page and widget management lives in Manage, opened from the grid icon in the header. A normal page does not show add, remove, or settings controls. The catalog has two kinds of widget: compound widgets, and one generic widget that shows a number, a bar, or a gauge. The map is a read-only chart for awareness, with an offline pack when one is installed. Night mode is the header toggle.

The Manage icon opens editing directly. On 9 Dec 2026 Jani decided against a sailing lock and against a confirmation before Manage. Deleting a page still asks. Deleting a row that holds widgets also asks. Leaving Manage, including with Done, returns to the page that was open when Manage started. A page is an ordered list of rows. Each row has its own column count, from 1 to 6, and an ordered list of widgets. Manage shows a small control on each row for the column count, moving the row, and deleting it, plus Add row at the bottom. A new row starts at 2 columns. Empty cells are add slots only while Manage is open. Outside Manage they are not drawn. Widgets move left and right inside a row, and up or down into the neighbouring row. If a row has more widgets than columns, the extras wrap onto another line of that same row. A phone, under 640px, shows at most 2 columns of a row. From 640px to 1199px a row shows at most 3. A wider window shows the row's own count. One column stays one column.

A compound widget is one catalog entry. Wind, Alarms, AIS targets, Anchor watch, and Map are compound. Their internals are fixed: Manage does not show per-field bindings or an internal layout for them. The map draws the boat, track, AIS, and anchor circle, plus an offline chart pack when one is installed. It does not set the anchor and it is marked not for navigation. Every other reading is the generic widget. Its settings are a Signal K path, an optional label, a unit when that path's unit can convert, a format (integer, decimal, or percentage), and a style (number, bar, or gauge). Bar and gauge need a minimum below a maximum. Optional warn and alarm numbers only colour the display. They do not create alarms. A ratio path shown as a percentage is multiplied by 100. Anything else with the percentage format is shown as-is with a percent sign. A missing or 15-second-stale value shows `--`. The layout file is schema version 5. Older files still open. A version 1 file gains headers, and the old active-alarm and alarm-history widgets become one Alarms compound widget. A version 1 or 2 file that stored a layout per device opens as one layout. Single and stack become rows of one column, split becomes one row of two, and a grid is split into rows of N widgets. A dashboard puts each top widget in its own 1-column row, then chunks the grid into rows of N. Old simple tiles become generic widgets with the same path and label.

The Alarms page stays in the nav on every screen until it is deleted in Manage. There is no device picker and no per-device layout. Every page uses one layout and shows at every width. Inside the Alarms widget, Recent folds open and closed. The header shows a chevron and the count. That open or closed choice is remembered per device in `localStorage`. It is a view preference, not a layout edit. Active alarms stay visible and are never collapsed.

There is no template picker and no page-wide column count. Night mode is the header toggle. The AIS targets widget lists every Signal K vessel except our own and computes CPA and TCPA on the boat. It highlights a target inside the boat file's AIS distance and time thresholds, and it does not raise an alarm. A target with no update for 3 minutes is grey, and one silent for 10 minutes is dropped. The sort is remembered on this device only. The add-widget list offers the compound widgets and Generic (number / bar / gauge), plus a few presets that are just generic widgets filled in: House SoC, Depth, SOG, and Battery voltage.

Every widget has an optional `header`. When it is empty, the screen uses `title`, then the catalog label.

The app header is not a layout widget, and it is the same width as the page content. It shows house state of charge, the active-alarm count, position, and wind speed, next to Night and Manage. The alarm count is plain text in that same style. It turns red while any alarm is active, uses the ordinary text color when none are, and opens the Alarms page when tapped. Manage cannot edit it. A missing value, or one older than 15 seconds, shows `--`. Wind speed is labeled TWS when published true wind or the dial's computed true wind is fresh, and AWS otherwise. No wind angle or course is shown there.

Layouts are saved by the alarm engine on the boat (`LAYOUT_DIR`, under the data directory) and cached in the phone's `localStorage` when the server cannot be reached. An invalid file falls back to the built-in pages. Alarms do not read the layout.

The spec below is still the design. Where this note and the later sections disagree, the note is what the code does today.

The spec defines **6 layout templates**, the **night modifier**, and **61 widgets**.

A layout is data. It chooses which read-only widgets appear, where they sit, and which Signal K paths they show. It does not decide alarms, and it does not command the boat.

## Concepts and data model

Four objects make a screen.

**Page.** One entry in the nav. It has an id, a name, an icon, and an order. A page names one template and fills that template's slots. The same layout is used at every width. Columns are a maximum and the window reduces them.

**Template.** A layout skeleton. It names slots and says how those slots reflow. Templates do not contain live values. Built-in templates ship with the app. A user template is a saved copy of a page's skeleton, slot spans, and widget settings, stored in the layout file so another page can start from it.

**Widget.** A visual or data block. A simple widget has a type from the catalog, settings, and one or more bindings. A compound widget is one catalog entry with no bindings field. A widget instance lives in a slot.

**Binding.** How a widget reads the boat. It names one or more Signal K paths, a display unit, an optional transform, a staleness threshold, and a source preference. Transforms are `avg`, `min`, `max`, `sum`, and `difference` over a time window, or a derived value such as VMG. Source preference is an ordered list of Signal K `$source` labels. The first source that is still fresh wins. If none is fresh, the binding is stale.

```typescript
const deviceClassSchema = z.enum(["phone", "tablet", "laptop", "tv"]);

const bindingSchema = z.object({
  paths: z.array(z.string().min(1)).min(1),
  unit: z.enum(["kn", "m/s", "m", "ft", "deg", "V", "A", "W", "percent", "C", "hPa"]).optional(),
  transform: z
    .object({
      op: z.enum(["avg", "min", "max", "sum", "difference", "derived"]),
      windowS: z.number().positive().optional(),
      derived: z.enum(["vmg"]).optional(),
    })
    .optional(),
  staleAfterS: z.number().positive().default(15),
  sourcePreference: z.array(z.string().min(1)).optional(),
});
```

`staleAfterS` defaults to the shared 20 second stream limit (15 seconds for the position), see [data quality](features/data-quality-and-health.md#one-rulebook). Bindings saved earlier keep their own value. A missing value and a stale value look the same: `--`, grey, never a substitute 0.

Device classes use these widths. TV is also chosen when the client says it is a TV, even if the width is smaller.

| Class | Width | Assumed orientation |
| --- | --- | --- |
| phone | under 640 px | portrait |
| tablet | 640–1023 px | either |
| laptop | 1024–1599 px | landscape |
| tv | 1600 px and up, or device class `tv` | 16:9 landscape |

## Templates

Slots are named. A widget's minimum size is in grid cells (`1x1`, `2x1`, `2x2`, `full`). At a breakpoint, a span that is wider than the column count wraps to the next row. It is not clipped.

### single

One slot, `main`, always `full`. Every device class fills the content area with that one widget. Use it when one instrument is the whole job: the wind dial, a chart, a camera, or a map.

### grid

Slots are `cell` entries. The page sets `columns` to 2, 3, or 4. Each cell has `colSpan` and `rowSpan`.

| Class | Columns | Reflow |
| --- | --- | --- |
| phone | 1, or 2 if the page sets `phoneColumns: 2` | spans wider than the phone columns wrap |
| tablet | 2 | a `colSpan` above 2 wraps |
| laptop | the page's 2, 3, or 4 | a `colSpan` above that count wraps |
| tv | not this template | use `tv` |

Use it for a cluster of tiles and small gauges.

### split

Slots are `main` and `side`. `side` is an ordered list of widgets.

| Class | Reflow |
| --- | --- |
| phone | `side` moves below `main`. Both are full width. |
| tablet | landscape, or width at least 800 px: about 60/40. Narrower portrait: stacked, side below main. |
| laptop | about 2/3 and 1/3 |
| tv | not this template |

Use it for a large picture plus the numbers that explain it, such as the anchor circle beside distance and rode.

### stack

One slot, `list`, an ordered column. Phone is the natural use. Tablet and laptop keep a single centered column with a max width, unless that device's override picks another template. TV does not use stack. Use it for alarms, checklists, and sensor lists.

### dashboard

Slots are `hero` (one or two widgets, full width of the hero row) and `tiles` (a grid).

| Class | Reflow |
| --- | --- |
| phone | hero widgets stack. Tiles use 2 columns. |
| tablet | two hero widgets sit side by side. Tiles use 3 columns. |
| laptop | hero row, then 4 tile columns |
| tv | not this template |

Use it for the home screen: one or two large readings, then a field of tiles.

### tv

A 16:9 grid with large type. No hover, no small hit targets, and no gesture is required. Slots are `cell` entries on a fixed 4 by 2 grid. Pages in the TV nav auto-cycle. The default dwell is 20 seconds. A key press pauses the cycle. Phone, tablet, and laptop do not select this template. They use the page's other template or a device override. Use it for a saloon display that nobody is holding.

### night

A modifier, not a skeleton. It can sit on any template.

| Value | What changes |
| --- | --- |
| `off` | day palette |
| `red` | the red night palette already used by the Wind page Night control |
| `dim` | the day palette at lower luminance |
| `follow` | match the app Night control |

A widget may override the page. Gauges keep their port and starboard colors readable. Color bands stay visible, but they are paint only.

### User templates

Edit mode can save the current page as a user template: template id, spans, widget types, settings, and bindings. Live values are not saved. A new page can start from a built-in template or from a user template. User templates live in the layout file under `userTemplates`, so they travel with an export.

### Built-in pages

These four are the default pages. They are ordinary pages expressed with the templates above, so a later edit can restyle them without a special case in the renderer.

| Page | Template | Widgets |
| --- | --- | --- |
| Now | dashboard | hero: position (`multiValue`). Tiles: depth (`number`), house battery (`socBattery`), starter voltage (`number`). |
| Wind | single | `windDial` in `main`. This widget already exists. |
| Alarms | stack | one compound `alarms` widget. |
| Anchor | split | `main`: `anchorWatch`. `side`: depth, distance, and rode as `number` tiles. |

## Widget catalog

**Standard stale and missing behavior.** If a required binding is absent or older than `staleAfterS`, the widget shows `--` in grey. It does not show 0. The last graphic is not kept, unless the row below says otherwise. A widget with an empty binding shows "Not bound" in edit mode and `--` in use.

Minimum size is the smallest slot that still meets the type. A template may place it larger.

### Data tiles

| Widget | Purpose | Typical paths | Required settings | Optional settings | Min size | Stale / missing |
| --- | --- | --- | --- | --- | --- | --- |
| `number` | One value, large | any numeric path | one binding | decimals, color bands | 1x1 | standard |
| `multiValue` | Several related numbers, such as lat and lon | two or more paths | two bindings | labels per binding | 2x1 | each value goes `--` on its own |
| `minMaxAvg` | Windowed min, max, and average | one numeric path | binding with `min`, `max`, or `avg` | window, which of the three to show | 2x1 | standard. An empty window is `--`, not 0 |
| `delta` | Change over a window | one numeric path | binding `difference` | window | 1x1 | standard. A positive and a negative change are both shown |
| `stopwatch` | Elapsed time since the user started it on this phone | none | none | label | 1x1 | local timer. No Signal K. Survives a reload in the layout's local state |
| `countdown` | Time remaining until a clock time the user set | none | target time | label | 1x1 | local timer. Shows `--` if no target is set |
| `clock` | Clock, boat local or UTC | none | `local` or `utc` | 12 or 24 hour | 1x1 | uses the phone clock. Shows `--` only if the clock is unavailable |
| `statusLight` | A colored lamp for a named state | one path | map of values to colors | labels | 1x1 | grey lamp and `--`. No color is invented |
| `switchState` | Display of a boolean or on/off contact | one path, such as `sensors.bilge.float` | on values | labels for on and off | 1x1 | standard. This is display only. It does not toggle the contact |

### Gauges

| Widget | Purpose | Typical paths | Required settings | Optional settings | Min size | Stale / missing |
| --- | --- | --- | --- | --- | --- | --- |
| `roundDial` | A round scale and needle for any number | any numeric path | min, max | color bands, decimals | 2x2 | needle hidden, `--` in the center |
| `linearBar` | A horizontal or vertical bar | any numeric path | min, max | color bands | 2x1 | empty bar, `--` |
| `tankLevel` | Fill fraction for a tank | a tank percent or level path | capacity from the boat file or a setting | color bands | 1x2 | empty outline, `--` |
| `socBattery` | House state of charge | `electrical.batteries.*.capacity.stateOfCharge` | battery path | warn and alarm tints, copied as paint from config | 2x1 | empty bar, `--`. Accepts 0–1 and 0–100, matching the app today |
| `analogNeedle` | A center-zero needle, port and starboard | a signed angle or a signed number | full-scale | center label | 2x2 | needle hidden, `--` |
| `rpm` | Engine speed | `propulsion.*.revolutions` | max RPM | color bands | 2x1 | standard |
| `rudderAngle` | Rudder angle, display only | `steering.rudderAngle` | full-scale | center mark | 2x1 | standard. No command is sent to the rudder |
| `attitude` | Heel and pitch | `navigation.attitude` | none | scale | 2x2 | horizon frozen blank, `--` |

### Navigation

| Widget | Purpose | Typical paths | Required settings | Optional settings | Min size | Stale / missing |
| --- | --- | --- | --- | --- | --- | --- |
| `windDial` | The existing boat-up wind compass | `environment.wind.angleApparent`, `speedApparent`, `angleTrueWater` or `angleTrueGround`, `speedTrue`, heading, COG, SOG, STW, depth | none beyond bindings | which true-wind path wins | full on `single`, else 2x2 | each readout `--`. Computed true wind is labeled, as today |
| `compass` | Heading rose | `navigation.headingTrue` or `headingMagnetic` | none | true or magnetic label | 2x2 | rose not rotated, `--` |
| `cogSog` | Course and speed over ground | `navigation.courseOverGroundTrue`, `speedOverGround` | none | speed unit | 2x1 | each half `--` on its own |
| `xteWaypoint` | Cross-track error and the next waypoint | `navigation.courseRhumbline.crossTrackError`, waypoint name and distance | none | unit | 2x1 | standard |
| `laylinesVmg` | Laylines and velocity made good | SOG or STW, true wind angle, true wind direction | derived binding `vmg` | upwind angle | 2x2 | standard. VMG is blank if wind or speed is stale |
| `polarTarget` | Target boat speed from a polar | TWA, TWS, and a polar table in the layout or boat file | polar reference | show delta from target | 2x1 | `--` if the polar has no cell, or wind is stale |
| `miniMap` | Own position and track | `navigation.position` | none | track length | 2x2 | last chart stays, position marker removed, labeled stale |
| `anchorWatch` | Drop point, swing radius, distance | position, depth, and the anchor watch from `/api` | none | none | 2x2 | circle hidden when GPS is stale. The watch state still comes from the alarm engine |
| `aisTargets` | Nearby AIS targets | `vessels.*` from AIS | none | range limit | 2x2 | empty list and "AIS stale". Does not invent targets |
| `cpaTcpa` | Closest point of approach and time | AIS target paths | none | highlight under a distance | 2x1 | standard per target. A missing CPA is `--` for that target |
| `tideCurrent` | Tide height and current | `environment.tide.height`, `environment.current` | none | station name | 2x1 | standard |

### Charts

| Widget | Purpose | Typical paths | Required settings | Optional settings | Min size | Stale / missing |
| --- | --- | --- | --- | --- | --- | --- |
| `trend` | A line over 1 h, 6 h, 24 h, or 7 d | one numeric path | window | color bands | 2x2 | gap in the line where samples are missing. The latest label is `--` when stale |
| `sparkline` | A small trend with no axes | one numeric path | window | none | 2x1 | blank sparkline, `--` |
| `energyBar` | Daily energy in and out | `electrical.*.energy` or integrated power | in path and out path | day boundary | 2x2 | a missing day is an empty bar, not 0 |
| `windHistogram` | How often wind speed or angle fell in each bin | TWS or TWA history | bins | window | 2x2 | empty chart when there is no history |
| `polarPlot` | Boat speed against TWA | STW or SOG, TWA | none | overlay a target polar | 2x2 | hides the live point when either input is stale |
| `windRose` | Distribution of true wind direction | true wind direction history | none | window | 2x2 | empty rose when there is no history |

History for charts comes from samples the page has seen, and later from the time-series log if that idea is built. Until then, a chart shows only what this client has stored. It does not pretend to have 7 days of data.

### Energy

| Widget | Purpose | Typical paths | Required settings | Optional settings | Min size | Stale / missing |
| --- | --- | --- | --- | --- | --- | --- |
| `energyBalance` | Power in and out: solar, alternator, loads | `electrical.solar.*.panelPower`, alternator power, `electrical.batteries.*.power` or current | which sources to sum | window | 2x2 | each source `--`. The total is `--` if every source is stale |
| `batteryBank` | Voltage, current, and state of charge for one bank | `electrical.batteries.<id>.*` | bank id | name | 2x1 | each field `--` on its own |
| `mppt` | One solar controller | `electrical.solar.<id>.*` | controller id | name | 2x1 | standard |
| `inverter` | Inverter state, display only | `electrical.inverters.*.mode`, voltage, power | inverter id | none | 2x1 | standard. Mode text is `--` when missing. It does not start or stop the inverter |
| `fuelRange` | Fuel remaining and a rough range | tank level, SOG | tank capacity from the boat file | burn rate | 2x1 | `--` when level or speed is stale. Range is omitted rather than shown as 0 |

### Systems

| Widget | Purpose | Typical paths | Required settings | Optional settings | Min size | Stale / missing |
| --- | --- | --- | --- | --- | --- | --- |
| `bilge` | Float state and how often it has cycled | `sensors.bilge.float` | none | cycle counter path | 2x1 | standard. Cycles show `--` if that path is absent |
| `temperatures` | A list of temperature probes | `environment.inside.*`, `electrical.batteries.*.temperature` | none | which paths to include | 2x2 | each row `--` on its own. This does not raise alarms |
| `engineHours` | Hours on the engine | `propulsion.*.runTime` | engine id | none | 1x1 | standard |
| `maintenance` | A due date or an hours threshold the user typed | none, or engine hours | items in the widget settings | none | 2x2 | a blank list if nothing is entered. Display only |
| `piHealth` | CPU temperature, disk, uptime of the Pi | host paths the Pi publisher exposes | none | which of the three | 2x1 | each figure `--` |
| `uplink` | Whether the outward path is up | Sailboat OS API, not a boat command | none | none | 1x1 | shows "offline" when the uplink is down. That is a real state, not a stale zero |

### Environment

| Widget | Purpose | Typical paths | Required settings | Optional settings | Min size | Stale / missing |
| --- | --- | --- | --- | --- | --- | --- |
| `barometer` | Pressure and the change over 3 hours | `environment.outside.pressure` | none | trend window, default 3 h | 2x1 | pressure `--`. Trend `--` until the window has two samples |
| `airWaterTemp` | Air and water temperature | `environment.outside.temperature`, `environment.water.temperature` | none | unit C or F as display | 2x1 | each temperature `--` on its own |
| `humidity` | Relative humidity | `environment.outside.relativeHumidity` | none | none | 1x1 | standard |
| `sunMoon` | Sunrise, sunset, moon phase | position, the phone clock | none | none | 2x1 | `--` when position is stale. The calculation is local |
| `forecast` | A short weather summary | none on the boat bus | none | none | 2x2 | cloud only. Offline, the tile says "forecast unavailable" and keeps the last summary labeled with its age |

### Media and info

| Widget | Purpose | Typical paths | Required settings | Optional settings | Min size | Stale / missing |
| --- | --- | --- | --- | --- | --- | --- |
| `cameraLive` | A deck camera, if one is configured | a stream URL from the boat file, not a Signal K number | camera id | none | 2x2 | a still frame labeled stale, or "no camera" |
| `cameraSnapshot` | The last still from a camera | the same camera id | camera id | refresh | 2x1 | the still stays, with the time it was taken. A missing still is an empty frame |
| `activeAlarms` | Alarms the engine currently holds | `/api` alarm state | none | none | 2x2 | if the alarm API is unreachable, "alarms unavailable". It does not invent an empty "all clear" |
| `alarmHistory` | Recent raises and clears | `/api` notification inbox | none | how many rows | 2x2 | empty list only when the API said the inbox is empty |
| `checklist` | Notes and ticks kept on this layout | none | items | none | 2x2 | local to the layout file. Not a Signal K value |
| `markdown` | A block of text | none | the text | none | 2x1 | blank if the text is empty |
| `logbook` | A short entry the user typed | none | none | timestamp | 2x2 | local text. It does not write to the bus |
| `pageLink` | Opens another page or a detail view | none | target page id | label | 1x1 | a disabled label if the target page is missing. It never sends a command |

### AI and cloud

These three are advice. They run only when the uplink is up. Offline, each tile stays in the layout and says that it needs a connection. They are labeled "Advice" so they are not read as instruments.

| Widget | Purpose | Typical paths | Required settings | Optional settings | Min size | Stale / missing |
| --- | --- | --- | --- | --- | --- | --- |
| `dailySummary` | A short written recap of the day | none. Uses synced history when that exists | none | none | 2x2 | offline: "summary unavailable". Never blocks the page |
| `askTheBoat` | A question box for advice about the boat's recent data | none | none | none | 2x2 | offline: the box is visible and disabled |
| `routingSuggestion` | A suggested route from a forecast and, later, polars | none | none | none | full | offline: "routing unavailable". It does not draw a course the autopilot could follow, because nothing here commands the pilot |

## Common widget settings

Every widget accepts these settings. They are presentation and navigation, not boat commands.

| Setting | Behavior |
| --- | --- |
| Title | Label above the widget. Defaults to the widget type. |
| Size | Span inside the template, at least the catalog minimum. |
| Units | Override the binding unit. Defaults follow the boat file (`kn`, `m`, `deg` on the HR38). |
| Decimals | How many digits to show. |
| Color bands | Paint thresholds on a gauge or a number. Visual only. The alarm engine keeps the real warning and alarm. A red band does not raise an alarm and does not send ntfy. |
| Night behavior | `follow`, `red`, `dim`, or `off`, overriding the page modifier. |
| Tap | Open another page or a detail view of the same widget. The detail view is still read-only. A tap never writes Signal K, never acknowledges an alarm by itself, and never switches a load. Acknowledgement stays on the alarm list widget, which calls the existing alarm API. |

## Editing

Manage is a separate view, opened from the header icon. On 9 Dec 2026 Jani decided against a sailing lock and against an extra confirmation before editing. Deleting a page still asks. There is no lock control and no lock setting in the layout.

The add-widget control opens the catalog with search by name and by group. The owner drags a widget into a slot, or picks a slot when drag is awkward on a phone. Resize changes the span, and the template refuses a span below the widget's minimum. The binding picker lists paths the boat has actually sent, read from the Signal K tree, not every path in the specification. A path can still be typed when the sensor is not powered. Live preview uses the current Signal K stream behind the editor. Save writes the layout file. Undo reverts the last edit in the session, and rollback restores an older saved file.

There is no phone, tablet, laptop, or TV preview. Manage edits rows, not templates. The generic widget's settings dialog picks a path from the live feed or from typed text. It never writes to Signal K.

## Layout file

The file is JSON. `layoutSchemaVersion` is its own number, not the boat file's `schemaVersion`. This sketch matches the repo's Zod style. It is not code in the repo yet.

```typescript
const simpleWidgetSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  kind: z.literal("simple"),
  type: z.string().min(1),
  header: z.string().optional(),
  title: z.string().optional(),
  bindings: z.array(bindingSchema).default([]),
  settings: z.record(z.unknown()).default({}),
  night: z.enum(["follow", "off", "red", "dim"]).default("follow"),
});

const compoundWidgetSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  kind: z.literal("compound"),
  type: z.enum(["windDial", "alarms", "anchorWatch", "miniMap"]),
  header: z.string().optional(),
  title: z.string().optional(),
  settings: z.record(z.unknown()).default({}),
  night: z.enum(["follow", "off", "red", "dim"]).default("follow"),
});

const widgetSchema = z.discriminatedUnion("kind", [simpleWidgetSchema, compoundWidgetSchema]);

const pageSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  icon: z.string().min(1),
  order: z.number().int(),
  nav: z.object({
    phone: z.boolean(),
    tablet: z.boolean(),
    laptop: z.boolean(),
    tv: z.boolean(),
  }),
  template: z.enum(["single", "grid", "split", "stack", "dashboard", "tv"]),
  night: z.enum(["follow", "off", "red", "dim"]).default("follow"),
  slots: z.record(z.array(widgetSchema)),
  deviceOverride: z
    .record(
      deviceClassSchema,
      z.object({
        template: z.enum(["single", "grid", "split", "stack", "dashboard", "tv"]).optional(),
        slots: z.record(z.array(widgetSchema)).optional(),
      }),
    )
    .optional(),
});

const layoutSchema = z.object({
  layoutSchemaVersion: z.literal(3),
  pages: z.array(pageSchema).min(1),
  userTemplates: z.array(z.object({ id: z.string(), name: z.string(), page: pageSchema })).default([]),
});
```

A short example of the built-in pages, plus one extra grid page. Units and staleness use the defaults above where they are omitted.

```json
{
  "layoutSchemaVersion": 3,
  "pages": [
    {
      "id": "now",
      "name": "Now",
      "icon": "boat",
      "order": 0,
      "nav": { "phone": true, "tablet": true, "laptop": true, "tv": true },
      "template": "dashboard",
      "slots": {
        "hero": [
          {
            "id": "position",
            "kind": "simple",
            "type": "multiValue",
            "title": "Position",
            "bindings": [
              { "paths": ["navigation.position"], "unit": "deg" }
            ]
          }
        ],
        "tiles": [
          {
            "id": "depth",
            "kind": "simple",
            "type": "number",
            "title": "Depth",
            "bindings": [
              { "paths": ["environment.depth.belowTransducer"], "unit": "m", "staleAfterS": 15 }
            ]
          },
          {
            "id": "soc",
            "kind": "simple",
            "type": "socBattery",
            "bindings": [
              { "paths": ["electrical.batteries.house.capacity.stateOfCharge"], "unit": "percent" }
            ]
          }
        ]
      }
    },
    {
      "id": "wind",
      "name": "Wind",
      "icon": "wind",
      "order": 1,
      "nav": { "phone": true, "tablet": true, "laptop": true, "tv": true },
      "template": "single",
      "slots": {
        "main": [
          { "id": "wind-dial", "kind": "compound", "type": "windDial", "header": "Wind" }
        ]
      }
    },
    {
      "id": "alarms",
      "name": "Alarms",
      "icon": "alarm",
      "order": 2,
      "nav": { "phone": true, "tablet": true, "laptop": true, "tv": false },
      "template": "stack",
      "slots": {
        "list": [
          { "id": "alarms", "kind": "compound", "type": "alarms", "header": "Alarms" }
        ]
      }
    },
    {
      "id": "anchor",
      "name": "Anchor",
      "icon": "anchor",
      "order": 3,
      "nav": { "phone": true, "tablet": true, "laptop": true, "tv": true },
      "template": "split",
      "slots": {
        "main": [
          { "id": "watch", "kind": "compound", "type": "anchorWatch", "header": "Anchor watch" }
        ],
        "side": [
          {
            "id": "distance",
            "kind": "simple",
            "type": "number",
            "title": "Distance",
            "bindings": [{ "paths": ["navigation.position"], "unit": "m" }]
          }
        ]
      }
    }
  ],
  "userTemplates": []
}
```

A compound widget (`windDial`, `alarms`, `anchorWatch`, `miniMap`) has no `bindings` field. It keeps the paths built into that widget. A simple widget, such as a `number` tile, names its path.

### Storage

The current file lives on the Pi, next to the boat config, with a history directory of earlier copies. Saving writes a new history file, then replaces current. Rollback copies a chosen history file back to current and writes another history entry, so a rollback itself can be undone. The phone keeps the last good file in its offline cache. The shell still opens with that cache when the Pi is unreachable. Edits made while the Pi is unreachable stay on the phone, marked unsynced, and upload when the boat Wi-Fi returns. The layout file is not fetched from the internet.

### Sharing

Export downloads the JSON. Import reads a file, validates it, and shows a summary before it replaces the current layout. Import matches user templates and pages by id. The owner can replace all pages or bring in selected pages. A shared file contains no secrets and no account.

### Migrations

Each published file has `layoutSchemaVersion`. The app keeps an ordered list of migrators from one integer to the next. Opening a file runs every step until the version matches the app. A file newer than the app is not rewritten. The app falls back to the built-in pages and says the file is from a newer version. A migrator that fails does the same, and leaves the file on disk unchanged.

### Validation

The file is parsed with the layout schema. An unknown widget `type` becomes a placeholder that shows the type name and the raw settings in edit mode, and `--` in use. The rest of the page still renders. If the file is not JSON, or the schema rejects it, the app loads the built-in Now, Wind, Alarms, and Anchor pages and shows that the layout file was not used.

## Safety

Widgets only read. No widget writes to Signal K. No widget starts a pump, a light, an inverter, or the engine. Tap opens a page or a detail view. Color bands are paint. The alarm engine is the only place that raises alarms, and it does not load the layout file. Configurable views have no cloud dependency. The three advice widgets are optional tiles that degrade offline. The rest of the app does not wait for them.

## Phased implementation

1. **Layout file and renderer.** Parse the file, fall back safely, and render the built-in Now, Wind, Alarms, and Anchor pages through templates and widgets. The wind dial and the anchor watch are the first real widgets. The others on those pages can be `number`, `multiValue`, `socBattery`, `activeAlarms`, and `alarmHistory`.
2. **Edit mode.** Catalog, search, drag, resize, slot picking, binding picker, save, and undo. The sailing lock was dropped on 9 Dec 2026. The device picker was dropped in favour of one responsive layout per page.
3. **Extended catalog.** The remaining widgets, in the groups above, as paths exist on the boat.
4. **TV mode and user templates.** The 16:9 cycle, and saving a page as a template other pages can start from.
