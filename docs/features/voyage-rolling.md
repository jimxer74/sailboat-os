# Rolling ocean weather routing

**Active execution integration:** [Voyage Lifecycle Management](voyage-lifecycle-management.md) defines the durable active passage/revision, actual fix and remaining intent for future rolling assessments. Stage results are proposals; do not silently replace the confirmed plan.

Engine handover for the voyage wizard · 14 December 2026

The [rolling planner](../../apps/web/src/voyage-rolling.ts) is an advisory engine API. See [current Voyage implementation status](voyage-implementation-status.md) for the supported MapLibre workflow and distinction between this engine foundation and the remaining continuous reassessment gap. The #85 simulated active-passage manual forecast/revision check is integrated, but not a continuous rolling monitor. The historical handover below is retained for engine semantics, not an instruction to rebuild merged UI. No service starts a timer or fetches position or weather in the background.

Use [explainStage](voyage-recommendation.md) for a skipper brief that keeps any remaining weather-unknown passage separate from the assessed track.

## What the skipper sees

1. Confirm the current fix, destination, outstanding waypoints, shore margin and crew settings. The map can show a coastline-screened preview of the entire remaining passage.
2. On explicit refresh, request directional wind and waves for the first stage. Include currents if selected. Compare stage arrival times, hours outside crew preferences, peak waves, motoring and manoeuvres. A single option is possible.
3. Draw each option from its returned positions. End the weather-backed line at the stage target. Show the remaining preview separately as **Weather unknown**. A partial result has no forecast-backed destination ETA.
4. Show the forecast retrieval time, available horizon and next review time separately. Refresh earlier when conditions change. On refresh use the actual fix and confirm how many original waypoints have been passed. Recalculate from that position even if it is off the previous track. Never substitute the projected stage endpoint.
5. On failure mark the previous result outdated. Keep the entered voyage. Explain the missing evidence, request a fresh fix or download, or offer a shorter stage. No weather or steering decisions are sent to vessel equipment.

## Integration example

```ts
import { downloadBatch } from "./ionian-forecast";
import { prepareStage, routeStage } from "./voyage-rolling";

// Unverified bench probes. Obtain actual position and time from the caller.
const voyage = {
  destination: { latitude: 17, longitude: -25 },
  via: [], clearance: 0, planningKn: 5, stageHours: 88,
};
const controls = {
  propulsion: { kind: "fixed" as const, motorKn: 5 },
  windLimit: 25, waveLimit: 2, extraMinutes: 120, currents: false,
};
const stage = await prepareStage(voyage, { position, fixMs, passed: 0 });
// Only on the skipper's explicit download action.
const batch = await downloadBatch(stage.points, fetch, Date.now, true, controls.currents, false, 5);
const result = await routeStage(stage, batch.serialized, controls);
// Later, with a newer fix and the skipper's confirmed cumulative count.
const next = await prepareStage(result.progress, { position: newPosition, fixMs: newFixMs, passed });
```

Repeat the forecast and evaluation steps for `next`. A matching, unexpired serialized cache entry can be reused. Save only the serializable progress and settings for resuming. Discard superseded asynchronous results and pass an AbortSignal in controls when cancelling an evaluation.

## Forecast uncertainty and route robustness

[Stage assessment](../../apps/web/src/voyage-uncertainty.ts) runs automatically on each successful `routeStage` calculation. It preserves the original preferred route. Results cover the evaluated stage only. Repeat the assessment after every change of fix or forecast.

### Presenting the comparison

Each option includes `uncertainty.stress` and an optional `uncertainty.ensemble`. Show the two sets separately.

- **Stress tests** replay the same track and departure with wind speed ±5 kn, wind direction ±20°, waves 0.5 m higher and weather arriving two hours earlier, one change at a time. Currents retain their original forecast. These are sensitivity tests with no assigned likelihood.
- **Wind ensemble** uses 40 paired speed and direction members when the downloaded batch includes them. Wave and current forecasts remain shared. For explicit ensemble downloads change the sixth argument of the example's `downloadBatch` call to true. The current provider uses ICON-EU. Do not assume it covers offshore Atlantic points. Display an absent ensemble as unavailable and offer a separate baseline request if the ensemble download fails.
- Show `met`, `failed` and `unknown` together with `total`. Example wording is “38 of 40 wind runs met limits, one exceeded the wind limit and one lacked data.” These counts cannot establish a probability of safe passage.
- `arrivalUtc` gives low, median and high times among completed runs only. It is absent when none finished. `wind` and `motor` give analogous peak wind and motor-hour ranges. `withinAllowance` counts arrivals by the original earliest arrival plus crew flexibility. With comfort enabled, `withinPreferences` counts completed runs with zero time outside crew preferences and `longest` summarizes the longest continuous discomfort.
- `completed` gives each successful run's details. `issues` records the first affected leg per unsuccessful run. Highlight the line from `positions[segment - 1]` to `positions[segment]`. The time is the leg start in that replay. A gap or a slower run reaching the end of forecast coverage is unknown. A known violation is failed. Labels identify stress scenarios or zero-based member IDs.
- `robustAlternative` marks a separate option for review. Keep `preferred` visible. When no alternative is marked, show the results without implying that the baseline is robust.

### How an alternative qualifies

The search replays candidates inside the original arrival allowance, including candidates previously excluded from the displayed shortlist. When the primary stress runs hit wind or wave limits, one additional search reserves 5 kn or 0.5 m of headroom respectively where limits permit. Its candidates must still meet the original arrival cutoff. Replays use the original crew limits, propulsion, route geometry and forecast timing, recalculating sailing progress on each leg.

An alternative needs at least one completed run per available set. Its confirmed counts for completion, arrival within allowance and, when selected, comfort must match or exceed the incumbent's counts even if all the incumbent's unknowns succeeded. At least one count must improve strictly. A gain in one set cannot offset a loss in the other. Ties retain the incumbent. This conservative comparison is bounded by the candidates explored. It makes no automatic route change.

Run `node --import tsx --test apps/web/test/voyage-uncertainty.test.ts apps/web/test/voyage-rolling.test.ts` for the offline acceptance checks.

## Contracts and limitations

- The fix timestamp uses UTC milliseconds. A new fix must be strictly newer. The first implementation rejects future fixes and fixes at least an hour old at evaluation. This is a bench input limit. Display the actual fix age and quality. Pass only valid fixes.
- `passed` counts original waypoints confirmed in order. It never decreases. A stage ending at a waypoint leaves the waypoint pending until confirmation. `clearance` is in NM.
- The stage budget is the smaller of 460 NM and planning speed (2–10 kn) multiplied by requested stage hours (positive, up to 96). This keeps station spacing manageable within 93 points. The end may snap to a preview vertex within 0.11 NM. A stage is rebuilt and checked independently. Time under sail and actual forecast coverage can be shorter or longer than the sizing estimate.
- Five-date batches are validated against the exact station request. The six-hour cache lifetime still applies. Review by the earliest of expiry, last usable forecast hour or first option arrival. The horizon is an upper bound. Each chosen leg must have usable weather samples. `coverageGap` flags gaps encountered during search, including on discarded alternatives. No extrapolation is applied. If the stage exceeds available coverage, reduce the budget and prepare another request using the latest fix.
- `status: "complete"` means forecast-backed planning to the destination. It says nothing about actual arrival. `stageArrivalUtc` at the top level describes the preferred option. Each option has its own ETA. Route leg hours are relative to `midnightUtc`. Optional `comfort` uses the existing crew model. `extraMinutes` permits a later preferred arrival in exchange for lower exposure. Hard wind and wave limits apply throughout.
- The existing regional and eastern Atlantic limits still apply to the full remaining preview. The search can maintain an offset across automatic great-circle samples. User waypoints and required coastal detours remain mandatory. The search is bounded by the nine lanes, available samples and coastline. It cannot certify depth, navigability or forecast reliability.

Run `node --import tsx --test apps/web/test/voyage-rolling.test.ts` for offline tests with synthetic provider responses. The Canaries–Cape Verde scenario includes an off-track second fix, a blocked centreline, a softer comfort trade-off, stale and mismatched data and an incomplete horizon. The test advances time between snapshots. It does not simulate a continuous onboard watch.
