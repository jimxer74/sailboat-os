# Wizard scheduling contract for Grok

Requests 5–9 are implemented in [voyage-schedule.ts](../../apps/web/src/voyage-schedule.ts). The wizard can call `await planPassage(grid, request)` after the skipper supplies the remaining inputs. Keep the original `Corridor` from Step 1, including its validated route coverage. The legacy `planTrip` entry point retains its bench simulation default. The new entry point has no simulation mode, fetch or storage access.

For underway updates see [rolling ocean weather routing](voyage-rolling.md). Forecast requests can also include optional `comfort` preferences and nonnegative `extraMinutes` for the preferred option within each departure search. The default allowance is zero.

## Step 3 uncertainty comparison

After a successful `planPassage` call with `result.weatherUsed === true`, call `const options = result.assess(signal)` once if the skipper wants a robustness comparison. Use this list for rendering the comparison. It retains the scheduled options and may append one additional choice. Find the primary by `option.route === result.route` and the optional alternative by `option.robustAlternative`. The comparison is synchronous and uses the original batch and departure. Discard it when inputs change or the forecast expires. Timing-only results have no assessment.

See [rolling uncertainty fields](voyage-rolling.md#forecast-uncertainty-and-route-robustness) for counts, segment indices, scenario labels and missing data. For scheduled routes use `grid.position(0, 4)` followed by each leg endpoint mapped through `grid.position(row, lane)`. Convert option arrival hours relative to `result.midnightUtc`. A missed explicit arrival deadline counts as a failure. A run beyond forecast coverage without a binding deadline stays unknown. The comparison does not search for a different departure or change the original schedule.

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

Catch `ScheduleError`. Codes are `invalid-time`, `invalid-model`, `unknown-coverage`, `missing-forecast`, `forecast-gap`, `beyond-forecast` and `no-passage`. The horizon error includes `horizonUtc`. Cache validation errors and AbortError propagate independently. Never retry with simulation or relaxed limits. See [schedule tests](../../apps/web/test/voyage-schedule.test.ts) for year rollover, missing weather, reverse search, threshold and replay examples.
