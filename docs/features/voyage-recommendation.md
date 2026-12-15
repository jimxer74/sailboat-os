# Passage recommendation and explanation

Engine handover for Grok · 14 December 2026

[The recommendation module](../../apps/web/src/voyage-recommendation.ts) produces a skipper brief from the existing forecast calculations. It has no network access, model calls, persistence or steering output. The wizard needs to render the result. The brief is advisory and does not establish navigability.

## Example from the offline bench

Four departure times were sampled across New Year at 5 kn with a 65-minute arrival allowance. The forecast fixture starts with 1.8 m waves and drops to 0.4 m. All times are UTC. These are synthetic inputs.

**Crew choice** — Depart 1 January at 00:00 for a 3.8 NM passage. Estimated arrival is 00:45. The chosen track stays inside the supplied crew comfort preferences throughout the sampled passage.

| Other option | Departure | Arrival difference | Time underway difference | Longest discomfort stretch difference |
|---|---|---|---|---|
| Crew choice at the first feasible departure | 31 December 23:00 | 52 min earlier | 8 min longer | 29 min longer |
| Earliest arrival and shortest time underway | 31 December 23:00 | 60 min earlier | Same | 30 min longer |

The two earlier tracks differ despite their identical departure. Both meet limits in five of six stress tests. The later route meets limits in all six. This describes the specified scenarios only. The same fixture with no arrival flexibility keeps the earliest arrival and shows the gentler option outside the allowance.

## Step 3 integration

```ts
import { compareDepartures } from "./voyage-window";
import { explainWindow, explainStage } from "./voyage-recommendation";

// Use a parsed batch matching the step 1 corridor.
const comparison = await compareDepartures(grid, windowRequest);
const brief = explainWindow(comparison, "crew");
// Reuse the comparison if the skipper switches priority.
const robustnessBrief = explainWindow(comparison, "robust");
// For an underway refresh use an actual routeStage result.
const stageBrief = explainStage(stageResult, "crew");
```

For a single forecast departure, supply the same exact UTC instant as both window endpoints. Keep the existing timing-only workflow for weather-off requests. These functions consume the original in-memory results. Store inputs instead of serializing and rehydrating a comparison. The optional third parameter is the current clock in epoch milliseconds for reproducible offline testing.

- **Recommended** — Show `headline`, `why`, `checks`, `warnings`, `replan` and `caveat`. Use `pick.positions` for the map. This includes sailing turns. Each route contains the original timing, peak conditions, comfort and propulsion results. Use the UTC fields for localized rendering. Leg times use hours from the option's `midnightUtc`. For partial stages, show `remainder.preview` separately as weather unknown. The ETA applies to the stage endpoint only.
- **Unavailable** — Show `explanation` and `sampling.slots` for refusal reasons and gaps. No route is selected. An unsuccessful sampled window leaves open the possibility of a feasible departure between samples.
- **Refresh** — Discard previous picks and refresh the calculation. The clock must be at or after retrieval and before review time. An elapsed departure minute also requires recalculation. Invalidate the result on any input change. Preserve upstream validation and cancellation errors.

## Choosing and comparing routes

The default `crew` priority keeps the optimizer's choice inside the arrival allowance. With crew limits, shorter continuous discomfort comes first, then total time outside preferences, wave exposure and arrival. Without them, the engine compares exposure and arrival. The `robust` priority selects a qualifying alternative under the [uncertainty rules](voyage-rolling.md#how-an-alternative-qualifies) or explains why the original choice remains.

Window alternatives group roles only when they identify the same option. Display `withinAllowance` even for an option with an attractive arrival or comfort metric. Each alternative's `delta` measures **alternative minus pick**. Positive arrival minutes mean later arrival. Positive underway minutes mean longer at sea. The underlying [window comparison](voyage-schedule-contract.md#comparing-departure-windows) uses the first feasible crew option as its baseline. Keep these two comparisons separate.

Show how many sampled departures produced routes. Keep stress results separate from optional wind members. Leg numbers in warnings are one-based. Each issue refers to a scenario replay and its leg start time. Wind opposing current is flagged where the current model records a positive opposing component. Missing currents, example polars and forecast gaps are explicitly identified.

The review time is bounded by the current forecast expiry and arrival, or by the earlier review time from the rolling planner. A later departure can need a new download before leaving. Review earlier if conditions approach the configured limits, the track or speed changes or the crew needs change. No reminders are scheduled by the engine.

Run `node --import tsx --test apps/web/test/voyage-departures.test.ts apps/web/test/voyage-rolling.test.ts` at the repository root.
