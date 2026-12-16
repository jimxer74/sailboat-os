# Passage comfort score (step 3 route options)

Status: **implemented (v1).** Date: 2026-12-16. Deterministic HR38 scorer lives in `apps/web/src/voyage-comfort-score.ts` with editable weights in `voyage-comfort-profile-hr38.ts`. Shown on step 3 option cards and in Compare. Calibration and gusts remain open (sections 6.8 and 8).

## 1. Goal

- Give each step 3 route option a **comfort score from 1 to 5**, where **5 is the most comfortable**.
- Make the score **specific to Jani's 1980 Hallberg-Rassy 38**, including how the boat actually behaves in different combinations of wind, point of sail and sea.
- Show **coverage and confidence** next to the score. If too much input data is missing, show **"insufficient data"** instead of a number.
- **Never coerce missing data to 0.** A missing input is reported as missing, not treated as calm or comfortable.
- The score is advisory. It does not change routing, ranking by the engine, or any alarm.

## 2. Decision: deterministic scorer, LLM only as an optional explainer

The score is computed by a **deterministic algorithm**. A language model may optionally turn the deterministic breakdown into a plain-language summary or explain trade-offs between options. **An LLM never sets or changes the score.**

Reasons:

- **Reproducible:** the same inputs always give the same score.
- **Testable:** the rules can have unit tests with fixed fixtures.
- **Comparable:** all options are ranked on the same basis.
- **Works offline:** at sea without internet. The Pi 4 runs no LLM (see [local-llm-hardware.md](local-llm-hardware.md), which keeps any LLM on a separate computer).
- **Explainable:** the score can be broken down into the factors and legs that caused it, for example "3 h of steep head seas close-hauled".
- **Fits the project rules:** observe and advise only, deterministic alarms, and missing data never coerced to 0.
- **Generic LLM sailing wisdom contradicts this boat:** an LLM would tend to rate beam seas as uncomfortable and motoring as calm. Jani reports the opposite for the HR38 in several cases (section 5). A deterministic profile can encode Jani's own experience of his boat.

## 3. Available inputs

Checked against origin/main at \`2e9d1b2\` (2026-12-15). File paths are relative to the repository root.

### Route option: \`Route\` in \`apps/web/src/voyage-planner.ts\`

- **Route totals:** \`departure\` and \`arrival\` (hours from UTC midnight), \`miles\`, \`motorHours\`, \`manoeuvres\`, \`turns\`, \`dose\` (wave exposure), \`headwind\`, \`sailingHeadwind\`, \`peakWind\`, \`peakWave\`, \`path\`, and \`stretch\` (total and longest time outside the crew comfort preferences).
- **Each leg:** \`start\`, \`end\`, \`wave\` and \`wind\` (the maximum along the leg), \`course\`, \`heading\`, \`finalHeading\`, \`waterSpeed\`, \`speed\` (over ground), \`motorHours\`, \`propulsion\` (\`fixed\`, \`sail\` or \`fallback\`), \`endsUnderSail\`, \`manoeuvre\` (tack or gybe), \`endPoint\`, and optionally \`current\` (speed and toward-direction) and \`opposition\` (wind against current).
- **\`midpoint\`:** the forecast at the leg midpoint: wind speed, wave height, \`windFrom\`, \`waveFrom\` and \`period\`.
- **\`leg.comfort\`:** steepness, encounter frequency, reasons and hours outside comfort. It is only filled when the engine is given comfort preferences.

### Comfort model: \`apps/web/src/voyage-comfort.ts\`

- \`seaState()\` computes deep-water wavelength (\`9.81 × period² / 2π\`), steepness (\`100 × wave / wavelength\`), and encounter frequency, which accounts for heading relative to the wave direction. It also flags wind against current.
- \`exampleComfort = { height: 0.5, steepness: 3, seconds: 4, opposing: 0.5 }\` is labelled "Illustrative crew preferences, not vessel limits".
- \`accumulate()\` tracks total and longest continuous flagged stretches. The score can reuse it for the worst continuous stretch.

### Schedule output: \`planPassage\` in \`apps/web/src/voyage-schedule.ts\`

- **With weather:** \`departureUtc\`, \`arrivalUtc\`, \`marginMinutes\`, \`miles\`, \`route\`, \`plan.options\` (label and route), \`plan.preferred\`, \`midnightUtc\`, \`horizonUtc\`, \`polarSource\` (\`example\` or \`provided\`), plus \`highlights()\` and \`assess()\`.
- **With weather off:** departure, arrival, miles, and legs of nm and hours only. There is no wind or wave data, so a comfort score cannot be computed and the result is "insufficient data".
- \`highlights()\` in \`apps/web/src/voyage-options.ts\` labels options such as Recommended, More robust, Earliest arrival, Fastest underway, Gentlest, Less motoring, Easiest, Less headwind and Alternative weather window.
- \`apps/web/src/voyage-advisory.ts\` returns \`exceeded\` options or an \`estimate\` when limits block a route or the forecast is incomplete. Advisory options carry less data and must be scored with lower confidence or not at all.

### Step 3 cards: \`ResultCard\` in \`apps/web/src/voyage-wizard-results.ts\`

- Card fields: \`id\`, \`label\`, \`leaveUtc\`, \`arriveUtc\`, \`miles\`, \`hours\`, \`peakWind\` and \`peakWave\` with their directions, \`motorHours\`, \`positions\` and \`mapPaint\`.
- \`mix\` (\`PassageMix\`): hours close-hauled (TWA < 60°), beam (60–120°), downwind (≥ 120°) and motoring.
- \`waves\` (\`WaveMix\`): hours in head (< 45°), beam (45–90°), quartering (90–135°) and following (≥ 135°) seas, plus the peak wave and the shortest period at that peak.
- \`winds\` (\`WindMix\`): hours in light (< 10 kn), moderate (10–20), strong (20–30) and gale (≥ 30) bands, plus peak wind and \`peakGustKn\`.
- \`currents\` (\`CurrentMix\`): hours in head, tail and cross current, maximum current and maximum opposing flow.
- The compare table (\`apps/web/src/voyage-wizard-compare.ts\`) shows these same measures.
- Note: the local working tree has uncommitted step 3 changes that add a **Wave height** mix (\`WaveHeightMix\`: hours in bands < 0.5, 0.5–1, 1–1.5, 1.5–2 and ≥ 2 m, plus \`maxSteepnessPct\`). These were not committed at the time of writing.

### Forecast: \`apps/web/src/ionian-forecast.ts\`

- Hourly wind speed and direction (ICON Global), wave height, direction and period (GWAM), optionally current speed and direction, and optionally the ICON-EU wind ensemble (40 members). Downloads cover 2, 3 or 5 days.
- \`forecastField\` in \`apps/web/src/voyage-weather.ts\` interpolates to each sample. A sample is null if any directional field is missing.

### Daylight: \`apps/web/src/voyage-restrictions.ts\`

- \`daylight(point, ms)\` and \`daylightLeg(a, b, start, end)\` use a NOAA solar model. A new module can call them on each leg to count night hours, without engine changes.

### Step 2 limits: \`apps/web/src/voyage-wizard-settings.ts\`

- Maximum wind (default 25 kn), maximum waves (default 2 m), minimum wave period (default 4 s, applied at the maximum wave height), no night sailing, and no night arrival.
- Step 3 currently uses the prototype motoring speed \`PROTOTYPE_SPEED_KN = 5\`. Jani confirmed 5 kn as the HR38 motoring speed (section 4).

### Missing inputs

- **Gusts:** not downloaded. \`peakGustKn\` is only a placeholder, and the code comment says "Gusts are not on the current route contract".
- **Night hours:** not stored per option, but computable with \`daylightLeg\`.
- **Per-sample detail:** the route keeps one midpoint sample per leg plus leg maxima, not every sample the engine evaluated.
- **Crew comfort preferences:** the wizard does not pass them to the engine, so \`stretch\` and \`leg.comfort\` stay empty on step 3.
- **Separate swell:** only combined wave height is available.
- **Ensemble:** downloaded but not used on step 3.

## 4. HR38 boat data

Source: [sailboatdata.com/sailboat/hallberg-rassy-38](https://sailboatdata.com/sailboat/hallberg-rassy-38/), checked 2026-12-16. Jani pointed to this page as the source for his boat's data.

| Item | Value |
| --- | --- |
| LOA | 11.57 m |
| LWL | 9.50 m |
| Beam | 3.48 m |
| Displacement | 8,500 kg |
| Ballast | 3,700 kg iron (43.53% ballast/displacement) |
| Draft | 1.75 m |
| Sail area (reported) | 60.5 m² |
| Brewer comfort ratio | 34.03 |
| Capsize screening formula | 1.72 |
| Hull speed | 7.48 kn |
| Rig | Masthead sloop |
| Hull | Fin keel with rudder on skeg |

Jani's own figures (2026-12-16):

- **Reef thresholds (rough):** R1 above about 18 kn, R2 above about 25 kn, R3 above about 30 kn.
- **Motoring speed:** 5 kn.

Sail inventory, from \`packages/boat-config/boats/hr38.json\` and Jani: mainsail with 3 reefs (R1, R2, R3), genoa, staysail, drifter, mainsheet traveller, and headsails can be poled out.

The boat file itself notes that hull dimensions are not recorded in it.

## 5. Jani's experience of HR38 motion (Jani, 2026-12-16)

Comfort depends on boat-specific and subjective factors. Jani's observations:

1. **Reaching in strong wind with quartering seas:** "in HR38 and in strong beam to broad reach winds and relatively heavy quartering seas, the boat actually feels quite comfortable as wind pressure keeps the boat steady".
2. **Close-hauled into head seas:** "pounding in even modest headwinds and head seas with close hauled can feel really tiring".
3. **Motoring in swell with no wind:** "motoring in a swell, with no wind at all can sometimes be the most tedious and hard as wind does not provide any support for sails and sails need to come down, especially HR38 is really bad without any sails and tends to roll a lot".
4. **Motorsailing in light winds:** "motorsailing in light winds when there is enough wind is very comfortable usually if the wind pressure keeps the sails in shape and provide support".
5. **Close-hauled in moderate conditions:** "close hauled in modes wind and wave conditions can be also ne very comfortable it really depends on the wave height and steepness, that plays a big role in comfort factor".

Conclusion: single factors cannot be scored on their own. The same sea direction can be comfortable or tiring depending on whether the sails support the boat, and close-hauled is not uncomfortable by itself. The combination of sea, wind support and heading decides comfort.

## 6. Model design

### 6.1 Sea first: base severity per leg

- Start from **wave height and steepness**. Steepness comes from height and period using the deep-water wavelength, as in \`seaState()\`.
- Scale wave height **relative to the LWL of 9.50 m**, so height is judged against this hull.
- Apply the **encounter effect from heading**: head seas shorten the encounter period and feel steeper, and following seas lengthen it (\`seaState()\` already models this).
- Wave height and steepness set how bad a leg can get. Wind support and heading then modify it.

### 6.2 Wind support reduces severity

Classify each leg by propulsion and wind support:

| Support state | How it is detected | Effect |
| --- | --- | --- |
| Sailing, sails full | Leg under sail (\`propulsion\`, \`motorHours\` < leg duration) with enough wind | Reduces severity, most on beam to broad reach |
| Motorsailing, sails full | Motor and sails set, with enough wind to keep the sails in shape | Reduces severity, usually comfortable in light winds |
| No support: bare motoring | Motoring with sails down, wind under about 6 kn | No reduction; in a swell this is the worst case (highest penalty) |
| Motoring on flat water | Motoring with little or no sea | Low penalty |

- **Motorsailing threshold:** roughly **8–10 kn apparent wind forward of the beam** is enough to keep the sails in shape. This is an adjustable profile value, not a measured HR38 figure.
- **No-support threshold:** wind under about **6 kn**. Also an adjustable profile value.
- **Apparent wind** is not stored on route legs. It would be estimated from true wind, true wind angle and boat speed through water (\`waterSpeed\`). Whether the profile uses apparent or true wind is an open item.

### 6.3 Heading adjusts modestly

- Heading shifts the severity a little, mainly through the encounter effect and roll from beam and quartering seas.
- **Close-hauled itself is not penalised.** The penalty comes from the sea it meets: wave height and especially steepness, made worse by head seas.

### 6.4 Wind bands tied to the reef points

| True wind | Reef state | Treatment |
| --- | --- | --- |
| ≤ 18 kn | Full sail | Normal |
| 18–25 kn | R1 | Normal, reefed sailing is fine |
| 25–30 kn | R2 | Penalty rises because of R2 work |
| > 30 kn | R3 | Penalty rises further because of R3 work |

The rising penalty reflects the work and exposure of deeper reefing, not motion itself.

### 6.5 Secondary factors

- Wind against current (\`leg.opposition\`).
- Night hours, computed with \`daylightLeg\` from leg positions and times (\`midnightUtc\` + leg \`start\`/\`end\`).
- Tacks and gybes (\`manoeuvres\`, \`leg.manoeuvre\`).
- Motoring hours (mild).
- Passage length and fatigue (total underway hours).
- Gusts: **currently unavailable, marked missing**, never counted as 0.

### 6.6 HR38 comfort profile: editable configuration

The boat-specific and subjective part lives in a plain, editable configuration file: an interaction table keyed by **wind support × sea direction × steepness**, plus the thresholds above. Jani owns and can edit these values.

Example rows from Jani's observations (relative penalties, to be set during implementation):

| Wind support | Sea | Penalty |
| --- | --- | --- |
| Beam to broad reach, about 15–25 kn, sails full | Relatively heavy quartering seas | Low: wind pressure keeps the boat steady |
| Close-hauled | Even modest head seas, steep | High, rising with steepness |
| Close-hauled | Moderate height, long period (for example about 1 m at 7 s) | Low, close to a comfortable reach |
| Motorsailing, sails full | Light to moderate | Low |
| Bare motoring, wind under about 6 kn | Swell | Highest |
| Motoring | Flat water | Low |

### 6.7 Aggregation, mapping and coverage

- Compute a penalty per leg from the steps above.
- Aggregate as a **duration-weighted mean blended with the worst continuous stretch**, reusing \`accumulate()\` from \`voyage-comfort.ts\`, so one bad stretch still lowers the score.
- Map the result to **1–5** with fixed thresholds.
- Report the **coverage share**: the fraction of leg-hours for which each required input was present. If coverage is too low, show **"insufficient data"** instead of a score. Missing values stay unknown.

### 6.8 Calibration loop

- After a passage, Jani rates it from 1 to 5.
- SailboatOS stores the rating together with the conditions actually logged on that passage.
- Over time, the ratings tune the profile weights in a **fixed, deterministic and testable** way, so the profile becomes this boat's own comfort model.

## 7. Placement and ownership

- Scoring module: \`apps/web/src/voyage-comfort-score.ts\` (tests in \`apps/web/test/voyage-comfort-score.test.ts\`).
- Editable HR38 profile: \`apps/web/src/voyage-comfort-profile-hr38.ts\`.
- Presentation: step 3 details card (\`wz-comfort\`) and Compare **Comfort** section (score + coverage).
- The module **consumes** Codex outputs (\`Route\`, \`ResultCard\` data, \`midnightUtc\`, corridor positions, settings) and reusable exported helpers (\`accumulate\`, \`daylight\`, \`relativeAngle\`). It does not edit Codex-owned files. Steepness uses the same deep-water H/L formula as \`seaState()\`, computed locally so Codex files stay untouched.
- Night hours sample the optional lon/lat \`positions\` track (route \`endPoint\` is a grid row/lane, not geographic).
- **Codex-owned, do not modify:** \`voyage-corridor.ts\`, \`voyage-schedule.ts\`, \`voyage-detour.ts\`, \`ionian-forecast.ts\`, \`forecast-view.ts\`, and the corridor, \`planTrip\`, \`planPassage\`, routing and forecast logic. AGENTS.md also gives Codex the other engine \`voyage-*.ts\` files, including \`voyage-planner.ts\`, \`voyage-comfort.ts\` and \`voyage-polar.ts\`.

## 8. Gaps and open items

- **Real HR38 polar:** the polar in \`apps/web/src/voyage-polar.ts\` is labelled "Invented bench values in knots. No HR38 performance data." Step 3 reports \`polarSource: "example"\`.
- **Heel:** there is no heel or stability model, so heel can only be a rough proxy or left out.
- **Gusts:** not in the forecast or route data. Adding them needs a Codex change.
- **Separate swell:** only combined wave height and period are available.
- **Resolution:** per-leg data (midpoint plus leg maxima) rather than every evaluated sample.
- **Comfort preferences:** the wizard does not pass them to the engine, so \`stretch\` and \`leg.comfort\` are empty on step 3. The scorer can compute its own stretches from leg data instead.
- **Ensemble:** downloaded but not used on step 3; it could later feed the confidence figure.
- **Apparent vs true wind** for the motorsailing support threshold, and the final threshold values.
- **Hull dimensions** are not in \`packages/boat-config/boats/hr38.json\`; the scorer would need the LWL from the profile.

### Paste-ready request for Codex: gusts

> Request for Codex: add wind gusts to the voyage forecast and route data so the step 3 comfort score can use them. Today \`ionian-forecast.ts\` downloads hourly wind speed and direction, but no gusts, and route legs carry no gust field. Please add, as additive optional fields only: (1) hourly \`wind_gusts_10m\` (kn) to the forecast download and parsed \`Forecast\`, keeping null gusts as null and never as 0; (2) an optional gust value on the route leg or its \`midpoint\`, for example the maximum gust along the leg. Existing behaviour and contracts must stay unchanged when gusts are absent. \`passageWinds()\` in \`voyage-wizard-results.ts\` already reads an optional \`midpoint.gust\` if present.
