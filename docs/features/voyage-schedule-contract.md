# Wizard scheduling contract for Grok

Requests 5–9 are implemented in [voyage-schedule.ts](../../apps/web/src/voyage-schedule.ts). The wizard can call `await planPassage(grid, request)` after the skipper supplies the remaining inputs. Keep the original `Corridor` from Step 1, including its validated route coverage. The legacy `planTrip` entry point retains its bench simulation default. The new entry point has no simulation mode, fetch or storage access.

For underway updates see [rolling ocean weather routing](voyage-rolling.md). Forecast requests can also include optional `comfort` preferences and nonnegative `extraMinutes` for the preferred option within each departure search. The default allowance is zero.

See [request 10 and shared option labels](voyage-rules-handover.md) for the minimum period at maximum wave height, daylight constraints and the common exact-time and window highlight lists.

## Step 3 uncertainty comparison

After a successful `planPassage` call with `result.weatherUsed === true`, call `const options = result.assess(signal)` once if the skipper wants a robustness comparison. Use this list for rendering the comparison. It retains the scheduled options and may append one additional choice. Find the primary by `option.route === result.route` and the optional alternative by `option.robustAlternative`. The comparison is synchronous and uses the original batch and departure. Discard it when inputs change or the forecast expires. Timing-only results have no assessment.

See [rolling uncertainty fields](voyage-rolling.md#forecast-uncertainty-and-route-robustness) for counts, segment indices, scenario labels and missing data. For scheduled routes use `grid.position(0, 4)` followed by each leg endpoint mapped through `grid.position(row, lane)`. Convert option arrival hours relative to `result.midnightUtc`. A missed explicit arrival deadline counts as a failure. A run beyond forecast coverage without a binding deadline stays unknown. The comparison does not search for a different departure or change the original schedule.

## Step 3 weather advisories · 15 December 2026

Use [planWithAdvisories](../../apps/web/src/voyage-advisory.ts) in the interactive wizard. The [card helpers](../../apps/web/src/voyage-advisory-view.ts) render warning text and expandable time and distance intervals. The existing strict scheduler remains the basis of crew recommendations, replays and rolling stage evaluation.

1. Try normal weather routing with the requested vessel, limits, shore margin and timing. Exact departures remain exact. The interactive time search samples up to nine times for a window or reverse search, including both feasible bounds. It can miss intermediate openings. The separate strict scheduler still searches by the minute.
2. When limits block the search, retry without rejecting wind and wave exceedances. Keep land, current and sailing constraints. Results with `advisory: "exceeded"` contain forecast-based tracks, actual peaks and affected legs against the original limits. Present these for review without a selected route or a robustness score based on loosened limits.
3. When a complete forecast solution is unavailable, `advisory: "estimate"` retains the full checked preview including turns and waypoints. Timing uses the requested fixed speed or a reference speed for sailing and fallback modes (5 kn by default). This estimate excludes currents and sailing performance. Show missed deadlines. Sample the forecast along that track using segment endpoints and midpoints at intervals of at most 5 NM or one hour per segment. Expose available wind and wave peaks independently. Missing values remain null. Weather checks resume after gaps.
4. Unknown coastline, invalid inputs and cancellation still stop the calculation. Never invent a straight track across land. The user's departure settings and earlier wizard validation remain separate.

In either advisory, use `positions` for the relevant track and `segments` for warnings. Distances are NM along the track. `missingNm` counts the length of segments with at least one unavailable required sample. The interval boundaries are approximate. They do not predict the exact onset of a condition.

For the wizard only, pass true as the eighth argument of `downloadBatch` for independent recovery of validated columns from incomplete responses. A missing or malformed source cannot become a zero reading. The partial recovery path returns an empty serialized string. Never persist it as a valid forecast cache. Existing strict download and cache readers retain their original validation.

When no departure sample qualifies, `compareDepartures` can include a separate `preview` at the earliest requested time. It stays outside the options eligible for a recommendation. The briefing omits expired previews.

Run `node --import tsx --test apps/web/test/voyage-advisory.test.ts` for excess wind and waves, missing observations, subsequent recovery, missed arrival, abort, data expiry and an eastern Atlantic crossing extending beyond the forecast.

## Skipper recommendation

Use the [integrated recommendation](voyage-recommendation.md) to explain a departure comparison or rolling stage. It returns the selected geometry, timing, alternatives relative to the selected route, forecast checks and review triggers.

## Comparing departure windows

Use [compareDepartures](../../apps/web/src/voyage-window.ts) when the crew asks whether waiting would help. The existing `planPassage` searches for a single feasible minute. This separate engine API compares multiple departures using one matching forecast batch. It performs no downloads. The wizard still needs to connect the comparison controls.

```ts
import { compareDepartures } from "./voyage-window";

const result = await compareDepartures(grid, {
  weather: "forecast", batch, propulsion, windLimit, waveLimit, comfort,
  window: { earliest: { utc: firstUtc }, latest: { utc: lastUtc } },
  extraMinutes: 120, stepMinutes: 60, signal,
});
```

Use an inclusive future window of up to five days. Keep both UTC endpoints at whole minutes. Do not send an exact departure as well. Optional `arrival` is a hard deadline inside forecast coverage. Currents, turns, polar and crew settings follow the forecast scheduling contract. The default step divides the span into twelve intervals rounded up to whole minutes, giving at most thirteen regular samples. Daylight rules can add probes for otherwise missed daylight intervals within the 49-sample budget. An explicit positive whole-minute step may produce at most 49 samples including both endpoints. For a 24-hour window an hourly step gives 25 samples. For smaller gaps between samples, run another comparison on a narrower window. The engine can miss short weather openings between samples.

- Show the actual `stepMinutes` and sampled times. Describe the picks as best among those evaluated. The engine yields between departures, supports `onProgress(done, total)` and accepts an abort signal. Changing inputs invalidates the comparison. Show `retrievedUtc` and `horizonUtc` separately. Discard results at `expiresUtc`.
- Render `slots` even for `status: "unavailable"`. Each sample is available, no-passage, forecast-gap, beyond-forecast or deadline. Optional `reasons` describe the furthest search step. A gap or a missing horizon leaves conditions unknown. No sample establishes that every intermediate time is infeasible.
- With `status: "compared"`, `baseline` is the scheduler's preferred option at the first successful sample. Show its actual departure. Waiting is measured from the window start. Display `polarSource` for sailing options and `marginMinutes` when a hard deadline applies. Signed `delta` fields compare each option against that baseline. Negative arrival minutes mean earlier arrival. Negative underway minutes mean less time at sea. Show exposure and the longest continuous period outside crew preferences separately.
- `earliest` minimizes absolute UTC arrival. `fastest` minimizes time underway. `gentlest` minimizes the longest discomfort period, then total discomfort, wave exposure and arrival time. With no comfort settings, exposure and arrival determine that choice. Several labels may point to the same option.
- `preferred` applies that comfort ordering inside one shared cutoff, the earliest arrival plus `extraMinutes` (default zero), limited by the deadline and forecast horizon. A later departure uses up some of the allowance. Display `withinAllowance` for all alternatives, including the unrestricted fastest and gentlest options.
- `robustAlternative` is optional and follows the [conservative scenario comparison](voyage-rolling.md#how-an-alternative-qualifies) across eligible routes. Each replay's arrival is checked against the same absolute cutoff across midnight. Keep stress and ensemble evidence separate. `options` includes the actual routes, departure and arrival timestamps, departure-date midnight for leg times and per-route evidence.

Run `node --import tsx --test apps/web/test/voyage-departures.test.ts` for synthetic forecast cases spanning overnight and multi-day windows, speed, comfort, uncertainty, gaps, cancellation and timing limits.

## Time selection

Use the original UTC instant derived from the wizard’s zone. Send whole minutes in ISO format ending in Z. Do not apply the old whole-hour adjustments. The engine rejects nonzero seconds and past departures. A window is inclusive and spans at most five days.

| Input | Meaning |
|---|---|
| `departure: { utc }` | Evaluate exactly that minute. An optional arrival adds a hard deadline. |
| `arrival: { utc }` | Search backwards for the latest feasible departure minute. Default earliest departure is the next whole minute at or after now. |
| `window: { earliest: { utc }, latest: { utc } }` | Search forward for the first feasible minute, or backwards for the latest with an arrival deadline. Can cross UTC midnight. Omit an exact departure when giving a window. |

Results include `departureUtc`, `arrivalUtc`, `miles`, `weatherUsed` and `marginMinutes` (fractional remaining minutes when an arrival was requested). Rounding a calculated departure down to the previous minute keeps the arrival within the deadline. The search is bounded by the existing routing algorithm. It cannot prove a passage impossible. Use an AbortController and pass `signal` when the user can edit inputs mid-search. Cancellation takes effect between minute evaluations. Long infeasible windows can be expensive. Invalidate results on any change and preserve the existing cache expiry behaviour.

## Timing without weather

```ts
const timed = await planPassage(grid, {
  weather: "off", speed: enteredSpeedKn, arrival: { utc: arrivalUtc },
});
```

This returns distance and hours for each checked preview leg at the supplied constant speed (2–10 kn). Show an estimate only. No wind, waves, currents, sail prediction, motor split or comfort score is produced. Do not infer the boat’s motoring speed.

## Forecast routing

```ts
const result = await planPassage(grid, {
  weather: "forecast", batch, departure: { utc: departureUtc },
  propulsion: { kind: "fallback", motorKn, minSailingKn, polar: boatPolar },
  windLimit, waveLimit, currents: includeCurrents, allowTurns, signal,
});
```

Supply the validated forecast array for `samplingPoints(grid.position)` from the existing download or cache path. Continue to verify coordinates and source identity when parsing. Use the same batch for the optional current field. The latest usable hour across the downloaded cells is an upper bound. Individual legs can lose coverage sooner. Use `forecastHorizon(batch, currents)` for that upper bound in Unix milliseconds. Replace the wizard’s provisional four-day check once the batch is available.

- Fixed propulsion takes `{ kind: "fixed", motorKn }`. Sail takes `{ kind: "sail", polar? }`. Fallback requires both motor speed (2–10 kn) and a minimum sailing speed through water (0.5–10 kn).
- Fallback motors below the threshold or outside the polar. Equality permits sailing. Missing forecast data remains unknown. Actual sailing turns must remain under sail.
- Supply a `PolarTable` from [voyage-polar.ts](../../apps/web/src/voyage-polar.ts) with increasing true wind speeds in knots and increasing true wind angles in degrees, one nonnegative boat speed per wind column. The engine interpolates within the table. No verified HR38 polar is bundled. Display `polarSource` as example or provided where applicable. A provided table has no implied calibration status.
- A successful forecast result includes the selected `route`, the full `plan` for that departure, `midnightUtc` for relative leg times and `horizonUtc`. Use the selected route’s actual legs for display. The call prioritises earliest arrival at the selected departure. Optional ensemble comparison remains a separate operation using that departure’s midnight.

## Failure handling

Catch `ScheduleError`. Codes are `invalid-time`, `invalid-model`, `unknown-coverage`, `missing-forecast`, `forecast-gap`, `beyond-forecast` and `no-passage`. The horizon error includes `horizonUtc`. Cache validation errors and AbortError propagate independently. Keep strict ranking separate from review-only tracks. Never fill gaps using simulated weather. See [schedule tests](../../apps/web/test/voyage-schedule.test.ts) for year rollover, missing weather, reverse search, threshold and replay examples.
