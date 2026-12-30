# PLAN-02 · Fictional path comparison

## PLAN-02B · Discover alternatives

From the repository root, compare two independently received forecast snapshots on the same fictional graph.

```sh
node --import tsx --input-type=module -e "import {searchExample} from './apps/next/src/passage-planning/example.ts'; import {searchPaths} from './apps/next/src/passage-planning/index.ts'; for (const revised of [false,true]) { const r=searchPaths(searchExample(revised)); console.log(r.vintage.revision,r.search); console.table(r.samples.map(s=>({path:s.pathId,departure:new Date(s.departure).toISOString(),...s.estimate,limits:s.limits.join(', '),unknown:s.unknown.join(', ')}))) }"
```

The 05:30 run puts the 06:00 direct path into a headwind with a 23 kn gust and an hour of conditional motoring. The longer path takes two hours sailing with 14 kn peak gust. The 05:50 revision moves that headwind to 09:00. The same 06:00 direct option now takes 72 minutes under sail. Neither snapshot selects a departure.

- Pass `SearchInput` to `searchPaths` without authored paths. Use `search.paths` to resolve path IDs into ordered edge IDs. The key is route revision, path ID and departure. IDs encode positions in the sorted allowed edge list and survive input reordering and weather revisions. A graph change requires a new route revision.
- The search adapts the layered frontier in v0.1 planTrip. It follows exact endpoint matches, skips repeated vertices and excludes blocked and unknown edges. Each layer uses edge ID order. It retains up to 12 complete paths and uses the same timed evaluation as comparePaths. There is no geometric distance cutoff or optimality claim. Equal metrics retain ties in discovery order.
- `search.status` describes connectivity only. A partial result can have zero samples. Always show `search.truncated` with it. Search stops at 512 eligible extensions (optionally lower via the second argument) or a thirteenth path. Branches beyond 12 legs are cut. Earlier layers and edge ID order can exclude useful alternatives. No eligible path applies only to the supplied graph.
- `byDeparture` identifies separate duration, motor and peak exposure tradeoffs among fully timed samples with complete assessed weather. Those samples can still have limits. Modeled sail-only or track infeasibility counts as constrained without entering the minima. Keep unassessed counts visible alongside allAssessedConstrained. Always show the corresponding `samples` limits, gaps and timed steps. The summary cannot establish safety or clearance.
- Next integration should pass only the currently received simulation vintage, preserve revisions and surface partial results before presenting comparisons. Scenario import, reserves integration, preparation identity and Plan UI remain separate work.

Windows Node 24.12.0 with tsx, warmed synchronous search excluding UI and startup. Four samples took 0.112 ms median and 0.289 ms p95 over 2,000 calls after 200 warmups. Twelve independent four-edge paths, 48 departures and 240 hourly edge intervals yielded 576 timed samples in 37.47 ms median and 47.64 ms p95 over 60 calls after 10 warmups. This larger example can exceed a display frame. Avoid recalculating it on every render. These measurements do not bound worst-case timings.

## Supplied paths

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
