# PLAN-02 · Fictional path comparison

Run from the repository root with dependencies installed.

```sh
node --import tsx --test apps/next/test/passage-planning.test.ts
node --import tsx --input-type=module -e "import {example} from './apps/next/src/passage-planning/example.ts'; import {comparePaths} from './apps/next/src/passage-planning/index.ts'; console.table(comparePaths(example()).samples.map(s => ({path:s.pathId,wait:s.waitingH,...s.estimate,limits:s.limits.join(', '),unknown:s.unknown.join(', ')})))"
```

At 06:00 UTC the direct 6 NM path uses one conditional motor hour and encounters a 23 kn gust above the 20 kn criterion. The 10 NM alternative takes two sailing hours. Waiting three hours changes the direct passage to 72 minutes under sail. These are discrete estimates. There is no recommendation, continuous departure window or navigational ETA.

## Integration

- Supply one explicitly simulated forecast vintage per call. Its route revision identifies the entire fictional graph. Increment that revision for any change of edges, coordinates, eligibility or paths. Update the model, forecast and criteria revisions independently. Never backfill from an older run. Expiry applies at assessment time. Encounter intervals define future coverage.
- Each directed edge has uniform conditions in each half-open interval. Coordinates are local east/north metres. Directions are clockwise from north, wind and waves from source, current toward destination. Current is an explicit constant scenario assumption. All times are Unix milliseconds. Departures and interval boundaries use whole minutes. Round up each completed edge to a minute, potentially adding less than one minute per edge. Each change of conditions recomputes speed and propulsion.
- Use path ID and departure with the returned revisions. Within a sample, segment ID and start time identify a step. Keep limits, unknowns, failures and unassessed items visible together. A partial trace ends at the first unsolved step. No totals are inferred. Missing gust or period can leave timing calculable with incomplete exposure. A motor step means modeled direct sailing speed was zero and fallback was explicitly enabled. Engine operability and fuel are separate questions.
- Each timed step goes through WINDOW-01 with its own heading, speed and forecast. For a complete estimate, pass sample departure, estimated arrival and engineH as the motoring floor to the existing viewReserves function with matching plan and resource evidence. Keep its independent engine-use and validity requirements. Never pass a missing estimate as zero hours.

## Reuse and bounds

Adapted apps/web/src/voyage-polar.ts interpolation and apps/web/src/voyage-current.ts groundTrack/progress. Both wind tails are unsupported. Below the first declared angle is a modeled no-go. The v0.1 interpolation vector is covered by the test. Adapted apps/web/src/voyage-planner.ts evaluateLeg time progression to split at forecast boundaries. Legacy planTrip, voyage-corridor and voyage-manoeuvres depend on real coast, detour and grid code. This slice only traverses supplied allowed paths. A next search could enumerate bounded simple alternatives over the same eligible edges, charging qualified turn delays before comparing them. Real geography, manoeuvres, deep-water comfort, vessel calibration, monitoring and live weather remain outside this model.

At most four paths of 12 edges, 48 graph edges, 48 departures, 256 intervals, 32 × 32 polar values, 10 heading iterations per encounter, 24 steps and 14 days per sample. On Windows Node 24.12.0 with tsx, 200 warmups then 2,000 calls to comparePaths on the same example measured 0.057 ms median and 0.158 ms p95 per four-sample comparison. This excludes startup, rendering and reserves. Worst-case input and device timings remain unmeasured.
