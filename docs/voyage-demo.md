# Preveza to Corfu on the Windows bench

**Historical v0.1 demo:** the walkthrough below describes the original retired demo and SVG wizard. Both old routes now redirect to MapLibre (#81); these instructions are not current UI instructions. Preserve as reference only; the new version uses its own [scenario simulation](features/simulation-and-validation.md).

## Plan a passage

This walkthrough covers the bench at `#voyage/demo`. The [new wizard](features/voyage-wizard.md) uses `#voyage/new`. See the [engine contract](features/voyage-corridor-contract.md) for the waypoint and geometry APIs.

The opening **Plan Preveza → Corfu** screen starts offline with simulated weather. For real model forecasts, choose a UTC departure date (tomorrow by default) and select **Refresh and use forecast**. This immediately runs the search. **Use simulation** switches back to simulated weather for the active passage. Only the original demo uses artificial exclusion zones. Never use these routes for navigation.

### Continuous multi-day passages

Try a simulated crossing from 37.30, 15.40 to 37.30, 20.40 at 5 kn. This is roughly 239 NM across the Ionian Sea. At a 06:00 departure the direct crossing takes just under 48 hours and crosses two UTC midnights. Set **Arrival deadline** two dates after departure and **Arrive by** to 23. Choose **Find route options**.

- The planner suggests a deadline date using the latest departure, distance along the corridor and entered speed. It keeps an explicitly edited deadline. Review it after changing trips, departure dates or propulsion.
- The departure window stays within one UTC date. The deadline can fall on that date or the next four. Forecasts start today UTC, so later departures have fewer usable hours. The last available wind and wave pair is an upper bound. Missing local data, currents or ensemble members can further limit coverage. The planner never repeats a real forecast to fill a gap.
- The selected passage shows daily hours underway and approximate miles. A turn consumes time without adding distance. A leg crossing midnight contributes distance to each date at the leg’s average speed. Times marked +1 or +2 count UTC days from departure. Crew exposure, motor hours and weather checks continue across midnight without rest or reset. The simulated afternoon sea repeats daily.
- Plan continuous passages only. Waypoints have no waiting time. The calculation does not schedule watches, rest or overnight stops.

### Start with your own endpoints

1. Choose **New custom passage** to clear the demo. Tap the map to set A and then B, enter decimal degrees or paste a latitude, longitude pair into either field. Negative values mean south or west. **Add waypoint** inserts up to two mandatory points before B. Choose a target button to move an existing point. Drag to pan, zoom with +/− or the wheel, and use **Fit passage** to frame the entered points.
2. Select **Plan these points**. The map recentres on the passage, checks each point against mapped land and the selected shore margin and runs the search with simulated weather. For an offshore bench example, try A at 38.93, 20.68 and B at 39.20, 20.20 toward Paxos. **Swap A and B** reverses the endpoints and waypoint order. **Preveza → Corfu demo** restores the original grid. Choose **Back to my passage** in this view to restore your custom points and shore margin, then select **Plan these points** again.
3. Set your passage constraints below and run **Find route options**. Check the arrival deadline for longer trips. At 5 kn a 100 NM trip takes at least 20 hours in still water.
4. Choose **Refresh and use forecast** to download weather for this passage. The most recent custom forecast is cached separately from the demo. After reopening, reapply the same points and choose **Use saved forecast**. Changing endpoints clears the old results and requires a matching forecast grid. The separate comparison examples below the planner always use Preveza and Corfu.

Search covers the two offshore demo points and three Corfu reference locations. Search is local. Selecting a result fills its approximate coordinates and zooms to that location. A named location may fall on mapped land. Choose a water point for the bench exercise. The planner does not identify a berth or a surveyed approach.

For a custom passage, set **Shore margin (NM)** between 0 and 2, then select **Plan these points**. The default of 0 excludes land contact only. A positive value also excludes endpoints, waypoints and entire segments within that distance of mapped land. Try 0.25 NM on the island crossing below. This is a test value, not a recommended clearance. The fixed demo resets this control to zero.

Try the default A and B with waypoint 1 at 39.15, 20.33 and waypoint 2 at 39.40, 20.12. All alternatives must pass both points in order. The selected route shows estimated UTC passing times under the map. Waypoints have no layover. The optimizer carries elapsed time, motor time and crew exposure through each turn. The weather request includes all mandatory points, so edits can invalidate an earlier forecast.

The local projection requires at least 0.1 NM between successive points and a combined direct distance of at most 300 NM, between 80° S and 80° N, excluding corridors that cross the date line. Forecast availability varies geographically. The [eastern Atlantic engine extension](features/voyage-corridor-contract.md#ocean-integration-for-grok) supports great-circle passages up to 1,000 NM and ten UTC dates. The existing date controls and forecast downloads still use five dates.

The planner normally uses 12–28 steps and 21–45 forecast points. Corridors longer than 180 NM or with more than 14 sections can use up to 60 steps and 93 points. The longer corridors cap lateral spacing at 5 NM per lane. Each turn gets a forecast station. The planner allocates extra stations to long sections, targeting about 10 NM between stations within that budget. A returned weather cell must still be within 12 NM of the evaluation point.

For a bench test, paste 39.20, 20.10 and 39.20, 20.22. The direct line intersects an island. Check the wider detour in both directions. The selected route appears on the editable map. **Compare route options** jumps to the detailed results.

1. Open **Advanced** to choose a speed model, tacks and gybes or crew comfort. Set the departure window, arrival deadline and wind/wave limits.
2. Select **Find route options**. The search generates paths and evaluates departures against time-varying weather.
3. Compare the shortlist and use **Show on map** to highlight an option. The north-up map shows coarse land polygons and hatched synthetic exclusions. Depth data is unavailable.
4. Change the trip request and search again. Previous results clear as soon as the inputs change.

The simulated 06:00–12:00 window at 5 kn produces three options. Forecast results vary and can be empty. The crew can specify how much later they would accept arriving for less wave exposure. The planner highlights the least exposed candidate within that allowance after applying the hard limits. The default 120 minutes is an example. Set it to zero to prioritise earliest arrival, or 360 to explore a longer wait. If the crew preference matches an existing option, the planner highlights that option once.

Open **Weather through the passage** for each segment's estimated times and highest sampled wind and waves. The amber map layer shows waves at the selected departure in forecast mode and 14:00 UTC in simulation. The leg table uses expected traversal times in both modes.

### Destination reference

**Check destinations on Navily** opens [Navily](https://www.navily.com/) in a separate tab. The planner does not send coordinates to Navily. The earlier Corfu stay comparison is parked outside the planning flow.

### Compare wind ensemble forecasts

1. Open **Forecast options** and enable **Compare 40 wind ensemble members** before selecting **Refresh and use forecast**. Optionally include currents in the same refresh. This adds one request for DWD ICON-EU EPS 10 m wind speed and direction via the [Open-Meteo Ensemble API](https://open-meteo.com/en/docs/ensemble-api). It uses the same passage points and five UTC dates as the baseline.
2. Try **Sail with motor fallback** and enable **Prioritise crew comfort**. Expand **Wind ensemble** on any route card. Fixed speed can give identical arrival times because wind alone does not change the entered speed.
3. Change a deadline or weather limit and search again. This reuses the saved data. After reloading, enable the ensemble switch and choose **Use saved forecast**. A refresh with the switch off replaces the saved download with one without ensemble members. Simulation never displays ensemble results.

The baseline search still uses ICON Global wind. For each shortlisted path the planner repeats the same departure and waypoints using each of the 40 ICON-EU wind members. It keeps wind speed and direction paired by member ID across locations and hours. Each replay uses the same GWAM wave field and optional surface current field, sampled at the time reached under that member. Changes in wind can alter the boat's speed, ETA, motor time and exposure to waves along the path.

**Reading a card.** The bar follows the counts for met limits, failed and unknown, in that order. The percentage uses all 40 members. Unknown means the replay encountered a gap before completing or finding a failure. Failures are grouped by the first constraint that stopped the replay. A route can meet all hard limits and still spend time outside crew preferences.

Arrival, peak wind and optional motor and comfort summaries cover only members that finished within the hard limits. Each range shows the minimum and maximum, with the median when values differ. For example, if 19 members finish and 21 miss the deadline, the arrival range covers those 19 completions. It cannot describe the late arrivals. With crew comparison enabled, the card also counts how many completed members stayed within preferences throughout.

**Prioritise wind ensemble reliability** is optional. Enable it to compare every distinct candidate generated by the primary search that arrives within your allowance, including paths omitted from the original shortlist. The planner holds the cutoff fixed at the earliest primary arrival plus your allowance. It does not generate new paths for individual members.

1. Prefer the route with the most members completing within all hard limits. Failed and unknown runs earn no credit.
2. With crew comfort enabled, break ties by counting completions that stayed within preferences throughout.
3. Then prefer more completions by the fixed cutoff. This is separate from the hard arrival deadline. If the primary choice ties for first, keep it. Otherwise resolve remaining ties by the primary comfort or exposure ordering.

The winning route appears first and is selected on the map. Compare it with **Primary forecast choice** or turn ranking off to restore the original shortlist without another download. If no eligible route has a confirmed completion, the map shows the primary choice with a warning and no ensemble recommendation.

The members describe one wind ensemble. These shares do not establish the probability of a safe passage. The planner does not sample independent wave or current ensembles or estimate model bias. The separate **Weather tests** below remain hypothetical sensitivity checks and do not influence ranking.

### Test each route against weather changes

Open **Weather tests** on a route card. The planner repeats that departure and path using the same downloaded or simulated data. It evaluates each hypothetical change independently and makes no additional network requests.

| Test | Change to the original inputs |
|---|---|
| Stronger or lighter wind | Add 5 kn or subtract 5 kn, with a floor of zero |
| Higher waves | Add 0.5 m to significant wave height |
| Weather 2 h earlier | At each passage time sample wind and waves two hours further into the forecast. Currents stay on their original clock. |
| Wind shifts | Rotate the wind bearing by +20° or −20° when directional weather is available |

These six scenarios are examples for sensitivity testing. Fixed-speed simulation without directional weather uses the first four. The results are neither independent model forecasts nor estimates of probability. They leave the original ranking and selected route intact.

The replay preserves all waypoints, including intermediate sailing turns. Each segment starts when the previous one finishes in that test. The planner recalculates speeds, turn allowances, motor use, current effects and crew exposure. The original motor fallback policy still applies and both parts of a sailing detour must remain sailable.

- **Met limits** means the path completed within the arrival deadline and sampled wind and wave limits using the selected speed model. Check the revised arrival, peak wind and waves, motor time where applicable and longest stretch outside the crew preferences.
- **Failed** identifies the first affected segment and its starting time. The reason can be a hard limit, a missed deadline or a path the speed model cannot maintain.
- **Unknown** means coverage ended or a required reading was missing before the replay could determine the outcome.

The crew arrival allowance and comfort preferences guide the original comparison. They are separate from the hard limits. When crew comparison is enabled, each card calls out the longest continuous stretch outside preferences among completed tests, when nonzero. A longer stretch can warrant review even when the wind, waves and arrival remain within limits.

### Compare crew comfort

Select **Prioritise crew comfort** to compare the crew choice with the lowest wave exposure available within the same arrival allowance. For an offline example choose **Sail only** and **Morning lull**. To compare real weather, enable **Include ocean currents** before refreshing. Change the example preferences and choose **Find route options** to rerun the search locally.

The crew can change each of these example values. They are experimental preferences and have no status as safety limits.

| Preference | Initial value | How an interval counts |
|---|---:|---|
| Minimum wave height | 0.5 m | Applies to both wave criteria below |
| Wave steepness | 3% | Estimated height divided by wavelength meets or exceeds this percentage |
| Encounter period | 4 s | Estimated time between successive crests is this short or shorter |
| Opposing current | 0.5 kn | The component opposing the wind reaches this value during a flagged encounter, regardless of wave height |

Any matching criterion counts the interval once. Adjacent intervals remain continuous across leg boundaries. Each card shows the longest stretch, its UTC window and the total time outside preferences. Expand **Weather through the passage** for the contributing conditions, peak estimated steepness and shortest encounter period on each leg. Disabled currents leave the opposing-flow criterion unchecked.

The search adds a crew preference objective alongside the existing searches. It still enforces the weather limits, deadline and arrival allowance. It minimises the longest continuous stretch, then total time outside preferences, then weighted wave exposure and finally arrival time. The wave-only comparison uses the same candidate pool, which may contain additional paths found by the crew search. Turning the option off restores the default search.

For each travel interval, the model uses its starting conditions and actual estimated duration. It treats manoeuvre allowances as stationary intervals. This can miss changes within an interval. Fixed-speed simulation adds an illustrative wave direction of 260°, a five-second period and simulated wind bearings when crew comparison is enabled. The forecast mode uses the downloaded directions and periods.

The [US Naval Academy ship dynamics notes](https://www.usna.edu/NAOE/_files/documents/Courses/EN455/EN455_Course_Notes_Chapter_4_revisedAY21.pdf#page=16) describe the encounter-frequency relationship. The bench model approximates deep-water wavelength as `9.81 × period² / (2π)` in metres. It estimates encounter frequency in Hz as `abs(1 / period + speed toward wave source / wavelength)`, using heading and boat speed through water in m/s. It treats significant wave height and a single period and direction as representative. Shallow-water effects, multiple wave systems, vessel response and individual susceptibility are unmodelled. These values cannot predict seasickness or establish safe passage.

### Compare speed models

Start with **Fixed speed** at 5 kn. Switch to **Sail only** and **Sail with motor fallback** to repeat the search on the same weather. Switching speed models does not download anything. The offline sailing example supplies synthetic wind and wave directions and period. The offline fixed-speed example uses only wind speed and wave height. Use one saved directional forecast to hold all weather inputs constant across models.

Open **Example sailing polar** to see the invented bench table. No designer or measured HR38 polar is available. The planner interpolates boat speed through water between adjacent true wind speeds and angles, treating both sides symmetrically. Heading follows the leg course unless ocean currents are enabled. Leeway is omitted.

Try a 06:00 departure in the offline sailing example. A simulated 3 kn lull near the start lasts until 07:00. **Sail only** must wait for a later departure. **Sail with motor fallback** can start on the motor and switch to sailing as the wind returns.

| Model | Speed and feasibility |
|---|---|
| Fixed speed | The entered speed applies throughout. Sailing feasibility is unchecked. |
| Sail only | Wind below 4 kn or a true wind angle below 45° at any sample excludes that leg. |
| Sail with motor fallback | The same conditions at the start of a quarter-leg trigger motoring for that interval at the entered motor speed. Slow sailing otherwise continues, even when motoring would be faster. |

Both sailing models exclude winds above 25 kn, the upper edge of the table. All models reject missing forecast coverage and enforce the crew's limits and arrival deadline. A failed sail-only search applies to this grid and these assumptions. It cannot rule out other routes or tacking strategies.

Each sailing leg has four equal-distance intervals. Each interval's starting wind determines its speed, elapsed time and the next forecast sample time. The end sample also checks the constraints. The cards show average speed and estimated sailing and motoring time. **Weather through the passage** shows mid-leg true wind angle, average speed and motor time for each leg. **Less motoring** appears when that search adds a distinct option. The default choice prioritises wave exposure within the arrival allowance.

### Compare tacking and gybing

1. Select **Use simulation**, **Sail only** and **Upwind · 340°**. Keep the default time window and leave **Explore tacks and gybes** off. The example polar blocks direct progress.
2. Enable **Explore tacks and gybes**. The map traces each sailing segment. **T** marks a tack and **G** a gybe. Open **Weather through the passage** for the UTC time and allowance for each turn.
3. Switch to **Downwind · 140°**. Compare distance, arrival, wave exposure and the number of gybes. Both examples hold the wind at 14 kn and use simulated waves. **Morning lull** restores the original example.
4. Choose **Refresh and use forecast** or **Use saved forecast** to try the same search with forecast wind and waves. The simulation presets only apply in simulation. With motor fallback, the search can compare direct motoring with sailing a longer path.

The switch defaults off for comparison. When enabled in either sailing mode, the planner can add one intermediate turn within each grid leg. It also checks for changes of side at grid junctions under sail. A turn across the incoming wind counts as a tack and a turn across the downwind axis counts as a gybe. Both courses use the same local wind for this check. Motor transitions do not count.

The bench model assumes 3 minutes per tack and 2 per gybe with no forward progress. It adds exposure during the allowance using conditions at the turn, then resamples at the delayed time. The ETA includes those minutes. The sailing and motoring durations on the card exclude them. The search compares total manoeuvre count separately from changes of grid direction. **Fewer manoeuvres** appears when that objective adds a distinct option.

For candidate geometry, the planner rounds the starting wind direction to the nearest 5°. For a direct angle up to 45° it tries courses 50° either side of the wind. From 155° it tries courses 32° either side of downwind. Both orders are considered. The search retains the original grid exclusions and land checks, and screens both new segments against the coastline and hatched cells. The example polar and weather limits apply to each segment using unrounded forecasts. Both parts of a detour must be sailable.

These are illustrative search settings. The planner omits turn radius, leeway, drift during turns, sail handling and sea room. It can miss alternatives outside the grid or requiring more than one intermediate turn per leg. Never use this bench geometry for navigation.

### Compare ocean currents

1. Open **Forecast options** and enable **Include ocean currents** before **Refresh and use forecast**. This adds a third request for surface current velocity in knots and direction at the same 21–93 locations. The default remains off. The offline simulation uses a reversing current of up to 0.8 kn toward 320° or 140°.
2. Compare the route cards and expand **Weather through the passage**. Each segment shows the mid-leg current, corrected heading and average speeds through water and over ground. Route averages include the time spent turning. The current bearing points **toward** the direction of flow. Wind and wave bearings describe where they come from.
3. Toggle currents off and on to repeat the search without downloading again. The best departure and path may change. **Use saved forecast** restores currents when the last successful refresh included them. Refreshing with the switch off replaces that download with wind and waves only.

Currents use the [Open-Meteo Marine API](https://open-meteo.com/en/docs/marine-weather-api) default model selection. The provider credits Météo-France SMOC currents and tides generated using E.U. Copernicus Marine Service Information. The planner selects the nearest returned cell independently for currents, interpolates the east and north components between hourly samples and rejects missing coverage. A reported speed of zero needs no bearing.

For each interval, the planner offsets cross-track flow with part of the boat's speed through water. The remaining forward speed plus the along-track current determines ground speed and the next forecast sample time. Fixed-speed legs use two intervals and polar legs use four. In sailing modes the planner repeats the polar lookup with the corrected heading until the change is below 0.01° or ten iterations have run. It excludes intervals with no converged solution, insufficient cross-track speed or no forward progress. The entered speed applies through water in fixed and motor modes.

This bench approximation retains the atmospheric wind forecast for the polar, uses the ground track for the wave and headwind comparison and ignores current drift during manoeuvre allowances. It cannot resolve local harbour flow, narrow channels or coastal hazards.

### Wind against current

With **Include ocean currents** enabled, the planner checks every sampled point with directional wind. This includes all forecast speed modes and both simulated sailing modes. In fixed-speed simulation, enable crew comparison for simulated wind direction. Try **Sail only** and **Downwind · 140°** in simulation to see the effect of the reversing current.

Wind blowing against a tide or strong current can increase wave height and sea disturbance, as described in the [National Weather Service sea state guide](https://www.weather.gov/media/marine/SeaState.pdf). Wind **from** north and current **toward** north illustrate direct opposition. The planner flags nonzero flows at least 135° apart, equivalent to a difference of at most 45° between the reported bearings. This is an experimental direction filter. Even weak flows can qualify.

Amber outlines identify segments with at least one match. Each card reports the number of affected segments and the strongest opposing current component, calculated by projecting the current against the wind flow. **Weather through the passage** shows that sample's UTC time, wind, current, wave height and period for each affected segment. Adjacent segments can share an endpoint. Counts do not measure exposure duration or severity.

The flag prompts review and leaves forecast wave heights unchanged. Only the optional crew comparison uses the opposing component as a preference. Coarse model cells and discrete sampling can miss local effects.

### Forecast coverage and offline use

Each manual refresh requests 21–93 points across the active grid in two calls to [Open-Meteo](https://open-meteo.com/en/docs) for DWD ICON Global 10 m wind speed and direction and [GWAM significant wave height, mean direction and period](https://open-meteo.com/en/docs/marine-weather-api). This includes both endpoints rounded to four decimal places. The planner requests five UTC dates starting today. Actual hourly coverage depends on the returned data. Departures in the past are skipped.

Each sample uses the nearest returned cell independently for wind and waves. The bench cutoff is 12 NM. Adjacent requested points can share a model cell. The planner interpolates linearly between surrounding UTC hours, using the shorter arc for bearings. Halfway between 350° and 10° is north. Exactly opposite directions leave the intervening times ambiguous. Missing fields, ambiguous samples and nonpositive periods exclude the affected leg. The planner cannot resolve local shelter or extend forecasts beyond the available hours. These derived estimates use DWD data via Open-Meteo under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

**Use saved forecast** reuses the last validated planner download in this browser for up to six hours from retrieval. This age limit says nothing about when the weather model ran. If browser storage is unavailable, the download lasts only in the open view. A failed refresh clears results and leaves the previous download available for explicit selection. The single-point and synthetic-track experiments below use separate downloads.

### Offline land screening

The original Preveza–Corfu demo uses [Natural Earth land at 1:10 million](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-land/) under its [public domain terms](https://www.naturalearthdata.com/about/terms-of-use/). The [source file](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_land.geojson) had SHA-256 `1ac90796408bc6ad6911d69448485d3c4dbf2190370080368a09976e1c9f7416`. The bundled extract retains exterior rings clipped to 19.65–20.95° E and 38.82–39.74° N, rounded to five decimal places. It is specific to this search area.

Custom trips load a separate offline world extract of the same source. Rebuild it with `node scripts/voyage-coast.mjs data/ne_10m_land.geojson`. The generator checks the source hash, retains exterior rings, rounds to four decimal places and encodes coordinate differences. The planner clips these rings to the passage area. Inland lakes are unsupported.

Custom passages use the [regional index](../apps/web/src/voyage-coast-index.ts) to load intersecting coastline chunks.

| Region | Longitude | Latitude | Land rings | Chunks |
|---|---|---|---:|---:|
| Mediterranean | 6° W–37° E | 29–47° N | 26,455 | 222 |
| Baltic | 9–31° E | 53–66.5° N | 195,980 | 20 |
| Eastern Atlantic | 27.5–5° W | 14–44° N | 3,895 | 1 |

The Mediterranean includes the existing Ionian pack plus 221 tiles. The generator groups new rings by the southwest corner of their source polygon's bounding box on a two-degree grid. Each chunk indexes the actual bounds of its complete rings, including overhang into neighbouring cells. Only intersecting chunks are imported for the search window. The offline installation precaches the full set. Overlapping Mediterranean and eastern Atlantic packs can jointly cover a route across Gibraltar. The loader removes duplicate rings and clips to the view instead of cutting them at the join.

Natural Earth fills areas outside these rectangles. Sources can disagree near joins. Coverage stays unknown at the outer boundary and outside detailed regions. An empty sea area within a loaded region counts as covered. Missing required chunks stop calculation. The web build precaches about 50 MiB including all regions. Wide Baltic views can require substantial memory when decoded. The local passage limit is 300 NM outside the eastern Atlantic extension.

The [Ionian extract](../apps/web/src/voyage-ionian-land.ts) and [regional chunks](../apps/web/src/voyage-coasts) form a modified database © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep the credit, license and access to the modified database with any redistribution. The [generator](../scripts/voyage-ionian.mjs) uses the split WGS84 [OSM land polygons](https://osmdata.openstreetmap.de/data/land-polygons.html) from 13 December 2026 at 15:00 UTC. Run `node scripts/voyage-ionian.mjs data/land-polygons-split-4326-20261214.zip` with that snapshot and a ZIP-capable tar. The generator verifies SHA-256 `59d3c0484ce5d5efae805d4b79a50076634e7858f77e351d2cec0c6ee1a63d52`. The upstream download changes over time. The bundled database retains exterior land rings from polygons whose bounds intersect the coverage area, rounded to five decimal places and delta encoded. The planner clips them locally and works without the source archive.

Land checks include segment crossings, boundary contact and enclosure. The optional margin uses minimum segment distance in the passage's local projection. The same margin applies during wider detour search, shortcut checks and sailing manoeuvres. No automatic reduction occurs if the search fails. The planner does not check depth, reefs, drying areas, traffic rules, piers or local hazards. Neither base layer is a navigation chart.

When the initial grid cannot connect the points, A* searches up to two areas. The grid tightens near departure and arrival to as little as 1/64 of the offshore spacing. A missing path or one longer than 135% of the direct distance triggers a finer search. If both attempts still miss a short path, a third search adds half and quarter steps beside blocked edges, retaining larger steps across open water. Each attempt is bounded at 32,000 expanded nodes. Up to 30 sections fit the forecast request, including automatic turns and mandatory waypoints. Shortcuts and the final chain must pass land and margin checks. The search can still miss a passage.

**Lefkada channel bench check** — Use 38.86, 20.74 and 38.67, 20.82 with 5 kn fixed speed. The zero-margin test now finds a mapped passage of about 14.7 NM in either direction. A 0.05 NM margin rules out the short path in this test and leads to a detour of about 41.5 NM. Both margins are test inputs. Neither the coastline nor these checks establish that the channel is accessible. The engine has no data on channel depth, bridge opening times or local passage rules.

**Benchmark impact** — On 14 December 2026 the 24 baseline runs returned 16 shortlists and eight endpoint rejections. The totals stayed the same but two fixtures changed in both directions. The former `land-rejection` point at 39.649° N, 19.853° E now falls in mapped water. The zero-margin test from 38.93° N, 20.68° E returned 58.88 NM outbound and 58.81 NM in reverse. The `gouvia-othonoi` point at 39.65° N, 19.88° E now falls on mapped land. These results describe the dataset only. Reproduce with `node --import tsx docs/features/grok-routing-benchmarks/baseline.mjs`.

The [reviewed regression suite](features/ionian-routing-benchmark-results.md) keeps the historical 12 cases and adds four offshore controls. Run `node --import tsx --test apps/web/test/ionian-routing-benchmarks.test.ts` to check all 32 directions. All classifications are mandatory.

### When the planner cannot find a route

- **Point on land or inside the shore margin.** The map zooms to the rejected departure, waypoint or arrival. Its marker has a warning ring and both coordinate fields are highlighted. Up to three nearby points appear as X, Y and Z. Check the coordinates before tapping a marker or **Use** button. Only that point changes. Choose **Plan these points** again to check the whole route.
- **No nearby alternative.** The picker samples 15° bearings at distances from 0.1 to 4 NM. A point can pass this check and still be unreachable or unsuitable. Depths, local hazards and access remain unverified. Pick a different position manually if necessary.
- **No connected corridor.** Check the indicated section in the order you entered the points. An offshore waypoint can guide the search around a headland. A bounded search can miss narrow openings.
- **No option after the route search.** The message reports the furthest search step reached across departures and the next required waypoint or arrival. The step is a grid interval, not a time or distance estimate. The planner reports constraints that stopped attempts there, including weather limits, unavailable forecast data, deadline, sailing performance and currents. If geometry alone stops progress it reports mapped land, margin or demo exclusions. Other paths may have failed earlier for different reasons. The planner leaves your limits unchanged.

To try point correction offline, enter 38.93, 20.68 and 39.65, 19.88. For a weather rejection, use the fixed demo with a 0.1 m wave limit.

### Deferred planning work

- **Planned stops** need explicit arrival and departure windows, layover weather and a model for crew rest.

### What the prototype calculates

The search advances through 12–60 geographic bands, each with nine lateral positions. Synthetic blocked cells and corner-crossing checks constrain the original demo. Each edge has three weather samples at fixed speed and five using the polar.

For each hourly departure, four base search priorities retain up to eight labels at each node. Sailing, motor fallback and manoeuvre exploration add searches for lower headwind exposure, engine time and manoeuvre count respectively. This bounded search produces candidates without guaranteeing a global optimum. Dominance filtering compares arrival time, passage duration, wave exposure, grid-direction changes and the additional objectives in use. The shortlist shows each route and departure combination only once. Explanations use these computed values and contain no language-model output.

### Reading the directional comparison

Open **Weather through the passage** after a forecast refresh. Each leg shows its approximate true course, where the wind and waves come from at mid-leg, and wave period in seconds. The table labels waves within 45° of the bow as head seas, from 45° to under 135° as beam seas and the remainder as following seas. The count on each card describes midpoints, so it cannot tell you exactly how long the boat would spend in head seas.

At fixed speed the planner averages three samples per leg and multiplies by leg duration in hours. With a polar it averages the two endpoint values of each quarter-leg and weights them by that interval's duration. At each sample the forward component is the cosine of the angle between the incoming direction and course, clipped at zero.

- **Headwind exposure** in kn·h uses wind speed times its forward component. Two hours with 5 kn directly ahead count as 10 kn·h. Tailwinds add zero. `route.headwind` reports the whole passage. Search, option labels and the headwind delta compare `route.sailingHeadwind`, which counts only time under sail, including sailing manoeuvres. A fully powered track cannot win “Less headwind”. Fixed-speed motor legs count their full elapsed time as engine hours. Mixed legs use the propulsion selected at the start of each interval. Currents, waves, wind against current, crew preferences and hard limits still apply while motoring.
- **Wave exposure** in m²h starts with squared significant wave height. In forecast mode the multiplier is `1 + 0.5 × forward wave component + 0.5 × max(0, 1 − period / 6)`. For equal heights, 3 s waves directly ahead get a weight of 1.75, while following waves of 6 s or longer get 1. The crew arrival allowance selects the lowest weighted exposure within that time window. Hard limits still use unweighted wind speed and wave height.

The six-second reference and both coefficients are experimental preferences. They do not predict comfort, roll, seasickness or vessel motion. A lower score cannot establish safety in beam or following seas. Grid changes and manoeuvre counts are uncalibrated workload indicators. Vessel calibration, stopovers and joint wind, wave and current uncertainty remain to be implemented.

Simulation uses an undated example day. The separate saved-scenario comparison below always uses its own synthetic weather.

Run `npm run local` and open [Voyage demo](http://localhost:8080/#voyage/demo) from Home. The comparison runs in the browser. The header continues to show instrument and alarm status independently. Changing a demo limit has no effect on alarms, boat settings or stored layouts.

## Compare saved scenarios

Save the default departure, change it to 07:00 and save again. Below the results, each entry shows the four assumptions, both arrivals and time over either limit. Use **Load** to restore inputs, **Remove** to discard one entry and **Reset inputs** to return to the 06:00 baseline. Reloading also restores the baseline.

Up to six distinct input sets are stored per browser and site for the current demo edition. The standalone file and the PWA have separate storage. If reading storage fails, scenarios last only in the open tab. A failed write leaves existing entries unchanged. The weather source panel shows the edition and the exact values behind the comparison. Change the edition whenever the example weather or itinerary changes to keep previous results separate.

## What to try

1. Leave at 06:00 UTC at the owner's assumed 5 kn with limits of 20 kn wind and 1.5 m waves. Mainland arrives at 18:00. Its simulated weather exceeds both limits from 09:00 to 13:00. Islands stays within both until its 20:36 arrival.
2. Move departure to 07:00. Mainland arrives before weather coverage ends. Islands arrives at 21:36, with 36 minutes of unknown conditions.
3. Choose 15:00 and 4 kn. Both arrivals fall on the following day, shown as 06:00+1 and 09:15+1.

## Compare a revised forecast

Open **Compare a revised forecast** to hold the itinerary, departure, speed and limits constant while swapping the weather. The original run stays on the main timeline and in saved summaries. Loading a saved scenario also recalculates the revised run. Both runs are synthetic and have no issue date. The comparison measures sensitivity to a change in conditions, without assigning probabilities.

At 06:00 and 5 kn with the default limits, the original Mainland run exceeds both limits for four hours. The revised run exceeds only wind for two hours. Islands goes from zero to five hours over the wave limit. At 07:00, the final 36 minutes of Islands are unknown. Its revised exposure is at least five hours and the total change is unknown. The app never subtracts incomplete totals.

## Check Windy.com separately

Open **Wind**, **Gusts** or **Waves** below the forecast comparison. Each [Windy map link](https://community.windy.com/topic/77/windy-com-url-parameters) opens the Ionian region at a fixed centre and zoom. Pick the date, time and model in Windy. The demo uses an undated synthetic day, so the two timelines are independent. The links require internet. Local calculations and saved scenarios work without it.

The links contain no vessel position, identifiers or saved inputs. SailboatOS does not read a Windy account, download tiles or import forecasts. [Windy Premium and API access are separate products](https://community.windy.com/topic/43626/windy-package-per-year-detail). The [Point Forecast testing tier](https://api.windy.com/point-forecast/pricing) changes data for development and cannot supply real forecast values for the comparison.

## Real forecast at the Ionian test point

Open **Real forecast · Ionian test point** and select **Refresh from Open-Meteo** while online. The browser requests wind and waves for 39.27° N, 20.33° E. This fixed regional example has no relationship to the boat's current location. No login, live position or saved scenario is sent. The two requests run only on a manual refresh.

The panel shows the next twelve whole UTC hours. Times in the table use month-day and hour-minute. DWD ICON Global provides wind at 10 m in knots and DWD GWAM provides significant wave height in metres. The nearest model cells can differ. The panel displays both returned locations, matches times exactly and labels missing values. The forecast applies to one point only. It never feeds the passage comparison, alarm engine or Windy links.

To check offline behaviour, refresh once, disconnect, then reopen the panel in the same browser and site. For an offline page reload use the standalone demo or a previously cached PWA. The last validated pair is stored locally. Failed requests leave that pair intact. A storage failure limits the new download to the current tab.

The six-hour expiry is a bench policy measured from retrieval. The API responses do not establish when the models ran. The display suppresses readings after expiry, when the device clock precedes retrieval or when no matching hours remain. A refresh can retrieve the same model run. Do not use this experiment for navigation.

Data credit goes to [Deutscher Wetterdienst](https://www.dwd.de/) through [Open-Meteo weather](https://open-meteo.com/en/docs) and [marine forecasts](https://open-meteo.com/en/docs/marine-weather-api). The display aligns and rounds the data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [free API terms](https://open-meteo.com/en/terms) restrict use to non-commercial purposes and impose rate limits. Revisit these terms before distribution or scheduled downloads.

## Real forecasts along synthetic tracks

The **Real forecasts · Synthetic tracks** panel samples two example lines named East and West. Each has five stations at equal fractions of its calculated length. They share endpoints, giving eight unique forecast locations. These are arbitrary test coordinates with no chart or navigability checks. Their approximate lengths are 53.7 NM and 66.5 NM, independent of the itinerary distances above.

Refresh downloads a batch for each model. Changing departure, speed or limits recalculates the display from the cache without another request. Departure is the first occurrence of the chosen UTC time at or after the download timestamp. Each station's ETA uses accumulated distance and fixed speed. The nearest whole forecast hour supplies the value, with half-hour ties rounded forward. The table shows both times and marks the following day with +1.

Counts describe sampled stations only. Conditions between stations remain unknown. The panel does not infer a total duration above limits. Missing hours remain missing and the same six-hour cache expiry applies. The batch and single-point caches use separate keys. A response with missing or duplicate location IDs fails validation and preserves the previous cache.

**Sample coverage** reports how many stations have both wind and wave values at their selected forecast hours. A missing wind value prevents reporting a highest sampled wind, while complete wave coverage can still produce a highest sampled wave height. These maxima describe the sampled stations only.

Open **Inspect forecast locations** to see all eight requested coordinates and the grid locations returned by the wind and wave models. East uses stations 1–2–3–4–5 and West uses 1–6–7–8–5. Shared model cells do not supply independent observations.

### Departure windows

After a track forecast download, **Compare departure windows** evaluates all ten selectable departures from 06:00 through 15:00 for both tracks. It uses the current speed and limits and the same cached weather. Each time is resolved to its first occurrence at or after download, so some rows can fall on the following day. The table sorts by actual departure timestamp and displays explicit UTC dates.

Each row shows arrival, highest sampled wind and waves, stations over either limit and stations with complete data. A dot marks the time currently selected in the controls. Changing speed or limits recalculates every row without contacting the provider. On narrow screens the table scrolls horizontally.

If any station lacks a variable, its maximum is unknown. An incomplete row reports confirmed over-limit stations as a lower bound, or Unknown if none are confirmed. The table does not rank incomplete passages as better or calculate exposure duration between sparse samples. All rows disappear when the cache expires.

Distances use a local latitude/longitude approximation suitable for these short Ionian test segments. It is not a general routing model. The next geometry milestone requires chart-aware candidates or reviewed tracks before applying this to a real passage.

## Example data

Mandraki is the assumed Corfu endpoint. Approximate leg lengths come from [Istion Yachting's Preveza sample itinerary, page 2](https://media.istion.com/bases/preveza/is_bb-7d-ionian_preveza-base-2.pdf#page=2). For timing comparisons, assume continuous travel at constant speed over ground with no stopovers.

- Mainland totals 60 NM via Parga (27 NM), Syvota (12 NM) and Mandraki (21 NM).
- Islands reverses the sample's return legs for 73 NM via Antipaxos (40 NM), Paxos (6 NM) and Mandraki (27 NM).

Weather is invented for testing. Each row applies to its entire corridor during the indicated period, including the start and excluding the end. Conditions beyond 21:00 UTC remain unknown.

### Original simulation

| UTC | Mainland, 60 NM | Islands, 73 NM |
| --- | --- | --- |
| 06:00–09:00 | 14 kn / 0.9 m | 10 kn / 0.5 m |
| 09:00–13:00 | 23 kn / 1.8 m | 17 kn / 1.0 m |
| 13:00–21:00 | 16 kn / 1.1 m | 12 kn / 0.7 m |

### Revised simulation

| UTC | Mainland, 60 NM | Islands, 73 NM |
| --- | --- | --- |
| 06:00–09:00 | 14 kn / 0.9 m | 10 kn / 0.5 m |
| 09:00–11:00 | 22 kn / 1.4 m | 17 kn / 1.0 m |
| 11:00–16:00 | 18 kn / 1.2 m | 19 kn / 1.7 m |
| 16:00–21:00 | 16 kn / 1.1 m | 12 kn / 0.7 m |

### Verification

Run `node --import tsx --test apps/web/test/voyage.test.ts`. A minute-by-minute reference checks exposure and missing coverage across 10 departures, 3 speeds, 3 wind limits, 4 wave limits, 2 itineraries and 2 simulations.

The [evaluator](../apps/web/src/voyage.ts) intersects the time underway with each forecast period. Time strictly above either limit counts once. Where data is incomplete, confirmed exceedances give a lower bound. A missing measurement prevents reporting a peak for that variable.

The named legs provide distance benchmarks only. There is no navigable track, chart clearance check, real forecast, current model, measured HR38 speed or recommendation to sail.
