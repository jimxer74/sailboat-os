# Ionian routing benchmark results

Jani approved all four reclassifications on 14 December 2026. The current suite checks 16 cases in both directions. All 32 classifications are mandatory.

Historical report covering observations of the mapped coastline at commit ab60e9e, 14 December 2026 (Europe/Helsinki, UTC+2). Written by Grok Build under Jani's limited Voyage exception. Codex owns all routing and coastline changes. This document and its suite change no production code.

**Not for navigation.** The coordinates are unverified bench data. A route returned by the planner means only that the code produced a candidate over the mapped coastline. A rejection means only that the mapped coastline puts a point on land. Nothing here establishes safe water, depth, clearance or a usable passage.

## Files

- `apps/web/test/ionian-routing-fixtures.ts`: the 12 original cases and four offshore controls, the 558e2cc and reviewed classifications, independent geometry helpers, the route validator, the Wikidata island references and synthetic polygons.
- `apps/web/test/ionian-routing-benchmarks.test.ts`: the offline tests (118, including one report-mode test that is silent unless ROUTING_REPORT=1). The existing glob `apps/web/test/*.test.ts` in `npm test` already runs them.
- This document.

## What the suite checks

Setup is the handoff's: 5 kn, one 06:00 UTC departure, synthetic uniform field, public `corridor()` and `planTrip()`. No network, clock, browser or credentials. Every test name carries the case and direction.

| Group | Tests | Checks |
|---|---:|---|
| Fixtures | 1 | 12 original ids and ordered pairs preserved, four offshore controls added, both Meganisi cases kept, reversal reverses intermediates, 20 routes plus 4 rejections historically, 24 routes plus 8 rejections now |
| Outcome, per case and direction | 32 | A baseline route must still return a nonempty shortlist. A baseline rejection must be the endpoint-specific mapped-land error from `corridor()`, naming the right end and not the other |
| Sound route, per case and direction | 32 (8 skip: no route returned) | Every option of every shortlist: start and end and ordered intermediates within 1e-6 degrees, finite coordinates, rows increasing, gates in the centre lane, times strictly increasing and continuous, departure in window, deadline met, positive distance, leg time equals leg length / 5 kn, route distance within 1% of the path and not below the independent great-circle bound through the required points, elapsed hours equal miles / 5, `grid.blocked` on every segment, then an independent segment-versus-ring check over the same land |
| Direction pairs | 16 | Same outcome class both ways, mirrored rejection endpoint, same required distance, same constraints satisfied. Alternatives are not required to match |
| Repeatability | 16 | Same inputs twice give identical ordered coordinates, times and options in both directions |
| Controls | 4 | Coincident endpoints, invalid coordinates with too many intermediates and bad shore margins, impossible deadline (and its edge), open water with no bends |
| Validator controls | 3 | A deliberately corrupted path (intermediate point removed, reordered, moved by 2e-6, moved by 5e-7 still accepted, leg time reversed, shortcut distance, late arrival); synthetic square and L-shaped obstacles with crossing, boundary-touch, vertex-touch, containment and clear-water cases |
| Independent evidence | 13 | Wikidata point for nine islands must lie within the stated uncertainty of mapped land; the two obstacle cases, both directions (see below) |

### Reviewed baseline

The original 558e2cc snapshot remains frozen. The reviewed classifications reflect the detailed Ionian coastline. Checks against the unrounded source polygons placed the Meganisi, Ithaca and Gouvia points inside mapped land and the former land-rejection point outside. These checks verify extraction only. The suite enforces all outcomes by default. Eight geometry checks skip because the corresponding rejection is asserted separately.

| Offshore control | Changed point (latitude, longitude) | Shortest NM forward / reverse |
|---|---|---|
| meganisi-offshore | B 38.67, 20.82 | 40.92 / 40.83 |
| ithaca-offshore | B 38.37, 20.77 | 20.11 / 19.91 |
| gouvia-offshore | A 39.65, 19.90 | 32.31 / 32.33 |
| corfu-offshore | B 39.65, 19.92 | 58.09 / 58.09 |

Each control retains the opposite endpoint. The table records the pre-refinement observations at the time of review. Length and bend counts remain observations.

### Channel refinement follow-up

The Lefkada–Meganisi control exposed a missed opening on the original search grid. Adding local steps near blocked edges reduced the zero-margin shortest option from 40.92 to 14.74 NM going south and from 40.83 to 14.75 NM going north. The reviewed classifications remain unchanged.

[Channel tests](../../apps/web/test/voyage-channels.test.ts) exercise both directions with 0, 0.005 and 0.05 NM margins. They check each returned segment against the full mapped polygons without the search index, continuity of endpoint order, fixed-speed timing, forecast station budget and nearby longitude offsets. The larger test margin produces a longer detour. The tests use broad distance ranges to catch a return of the original detour or an inappropriate shortcut. They establish no real-world clearance or channel access.

## Historical baselines compared

Same 24 runs, `docs/features/grok-routing-benchmarks/baseline.mjs`, clean checkouts:

| Commit | Routes | Rejections | Differences from 558e2cc |
|---|---:|---:|---|
| 558e2cc | 20 | 4 | reproduces BASELINE.md exactly |
| b02976e | 20 | 4 | only the rejection wording ("offshore arrival point") |
| 9e7bd54 "Route custom passages against detailed Ionian land" | 16 | 8 | lefkada-meganisi-east and nidri-ithaca now rejected; paxos-crossing 3 bends (was 2); two-via 1 bend (was 2) |
| ab60e9e (HEAD at time of writing) | 16 | 8 | additionally gouvia-othonoi rejected; land-rejection now routes |

(Counts are of the 24 runs. At ab60e9e lefkada-meganisi is still rejected as in the baseline, gouvia-othonoi is newly rejected and land-rejection newly routes, so the totals match 9e7bd54 but the cases differ.)

## Historical findings before review

Margins are from `ROUTING_REPORT=1`: how far the bench point is from the nearest mapped edge. All are small against the 0.01 degree (about 1.1 km) precision of the bench coordinates, so these are classification boundary cases, not evidence of gross errors.

| # | Case | Direction | Input (lat, lon) | Baseline 558e2cc | Now (ab60e9e) | First change | Review |
|---|---|---|---|---|---|---|---|
| 1 | lefkada-meganisi-east | A to B, B to A | 38.86, 20.74 to 38.67, 20.8 | Route, 11.74 NM direct, 12.72 NM shortest, 0 bends | `Arrival touches mapped land. Choose an offshore point.` (B to A: `Departure …`). End point 10 m inside a ring | 9e7bd54 | regression candidate |
| 2 | nidri-ithaca | A to B, B to A | 38.7, 20.73 to 38.37, 20.75 | Route, 19.82 NM direct, 20.38 NM shortest, 1 bend | Same wording at the Ithaca end. End point 53 m inside a ring | 9e7bd54 | regression candidate |
| 3 | gouvia-othonoi | A to B, B to A | 39.65, 19.88 to 39.83, 19.45 | Route, 22.59 NM direct, 32.86 NM shortest, 3 bends | `Departure touches mapped land. …` (B to A: `Arrival …`). Gouvia point 9 m inside a ring | ab60e9e | regression candidate |
| 4 | land-rejection | A to B, B to A | 38.93, 20.68 to 39.649, 19.853 | Rejected: `Arrival touches mapped land` | Routes, 57.76 NM direct, 58.88 NM shortest (A to B), 4 bends. End point is now 173 m outside mapped land | ab60e9e | reclassification, needs joint review before expectations change |

Notes for the review:

- 1 and 2: the two cases are 0.02 degrees from rejected neighbours (lefkada-meganisi at 81 m inside land is rejected in the baseline too). A one-hundredth-degree probe sitting 10 m inside a ring is more likely a boundary effect of the new detail than a lost passage, but that is Codex and Jani's call, not this suite's.
- 3 and 4 involve the same marina area from opposite sides: the Gouvia start point (39.65, 19.88) is now inside land and the land-rejection end (39.649, 19.853) is now outside it. Both moved in ab60e9e.
- Baseline tolerance: BASELINE.md says no distance or bend count is an acceptance threshold, so none is asserted. Informational drift: paxos-crossing 3 bends (was 2) and 6.96 NM (was 6.49); corfu-crossing 6 and 7 bends (was 5); two-via 1 bend (was 2).

## Per case and direction (ab60e9e)

Required NM is the great-circle distance through the required points. Shortest NM is the shortest option returned. Bends added are `grid.gates` minus `grid.stops`. Runtime is wall clock for corridor() plus planTrip() on this PC and is informational only; no test asserts a time limit.

| Case | Direction | Required NM | Shortest option NM | Bends | Options | Outcome | ms |
|---|---|---:|---:|---:|---:|---|---:|
| preveza-corfu | A to B | 53.25 | 53.22 | 0 | 2 | Route | 181 |
| preveza-corfu | B to A | 53.25 | 53.22 | 0 | 1 | Route | 83 |
| preveza-paxos | A to B | 27.63 | 27.61 | 0 | 2 | Route | 86 |
| preveza-paxos | B to A | 27.63 | 27.61 | 0 | 1 | Route | 67 |
| lefkada-meganisi | A to B | 11.56 | — | — | — | Rejected, arrival (as baseline) | 7 |
| lefkada-meganisi | B to A | 11.56 | — | — | — | Rejected, departure (as baseline) | 8 |
| lefkada-meganisi-east | A to B | 11.75 | — | — | — | Rejected, arrival (finding 1) | 6 |
| lefkada-meganisi-east | B to A | 11.75 | — | — | — | Rejected, departure (finding 1) | 9 |
| vasiliki-fiskardo | A to B | 8.41 | 8.40 | 0 | 1 | Route | 80 |
| vasiliki-fiskardo | B to A | 8.41 | 8.40 | 0 | 1 | Route | 72 |
| gouvia-othonoi | A to B | 22.60 | — | — | — | Rejected, departure (finding 3) | 11 |
| gouvia-othonoi | B to A | 22.60 | — | — | — | Rejected, arrival (finding 3) | 8 |
| sivota-lakka | A to B | 9.74 | 9.74 | 0 | 1 | Route | 60 |
| sivota-lakka | B to A | 9.74 | 9.74 | 0 | 1 | Route | 55 |
| nidri-ithaca | A to B | 19.84 | — | — | — | Rejected, arrival (finding 2) | 10 |
| nidri-ithaca | B to A | 19.84 | — | — | — | Rejected, departure (finding 2) | 16 |
| paxos-crossing | A to B | 5.58 | 6.96 | 3 | 1 | Route | 85 |
| paxos-crossing | B to A | 5.58 | 7.01 | 3 | 2 | Route | 99 |
| corfu-crossing | A to B | 19.42 | 35.82 | 6 | 1 | Route | 164 |
| corfu-crossing | B to A | 19.42 | 35.64 | 7 | 2 | Route | 178 |
| two-via | A to B | 54.30 | 54.90 | 1 | 2 | Route | 111 |
| two-via | B to A | 54.30 | 54.66 | 1 | 2 | Route | 131 |
| land-rejection | A to B | 57.80 | 58.88 | 4 | 2 | Route (finding 4) | 183 |
| land-rejection | B to A | 57.80 | 58.81 | 4 | 1 | Route (finding 4) | 182 |

Every returned option in every shortlist (all 16 route runs) passed the full validator. No option was shorter than the great-circle bound, none crossed mapped land by either check, none moved a requested point, and every repeat run was identical.

Observations that are not failures:

- **Suspicious shortcuts:** none found.
- **Direction asymmetry:** outcomes are symmetric. Shortlist size differs (preveza-corfu, preveza-paxos, paxos-crossing, corfu-crossing, land-rejection return 1 and 2 options in opposite directions), shortest distance differs by up to 0.24 NM (two-via) and corfu-crossing adds 6 bends one way and 7 the other. The handoff does not require identical alternatives.
- **Runtime outliers:** none. Slowest run 183 ms; rejections under 15 ms.
- **Detours:** corfu-crossing is 84% longer than the straight line and paxos-crossing 25% longer, both consistent with going round an island rather than a shortcut, but how good a detour is cannot be judged here.

## Independent evidence status

| Case or check | Status |
|---|---|
| Geometry helpers | Own haversine, own segment-versus-ring intersection with inclusive boundary touch, own point-in-ring. Tested on synthetic square and L-shaped polygons including crossing, touch, containment and clear-water cases |
| 9 Wikidata island points (Corfu, Paxos, Meganisi, Ithaca, Lefkada, Kalamos, Kastos, Othonoi, Skorpios) | Pass: mapped land lies within the point's rounding plus half the island's equivalent radius. **Partial evidence.** A representative point is not a shoreline and proves only that an island is present on the map |
| paxos-crossing, corfu-crossing (both directions) | Pass: the Wikidata point lies on the requested line (Paxos) or within half the equivalent radius of it (Corfu); the direct line is blocked by the code and by the independent check; every option is at least 1% longer than the straight line and every segment keeps more than the point's stated uncertainty from the island point. **Real geography remains unverified** because no independent shoreline polygon was available |
| Source for the reference points | Wikidata, https://www.wikidata.org, property P625 (coordinate location) and P2046 (area), via the wbgetentities API on 14 December 2026. Item ids and revision numbers are in `ISLAND_REFERENCES`. Rights: CC0 1.0. Coordinate order: latitude, longitude in decimal degrees (WGS 84). Uncertainty: the coordinate's own rounding per item (1 m to about 930 m) |
| Clearance, depth, safe passage | Not evidence-based. The suite never asserts any |

An independent shoreline for any case (for example an OpenStreetMap extract, ODbL with attribution, or a chart the owner holds) would upgrade the partial evidence; it was not downloaded or inferred.

## Reproduce

From the repository root (PowerShell):

```
node --import tsx --test apps/web/test/ionian-routing-benchmarks.test.ts
$env:ROUTING_REPORT = '1'; node --import tsx --test apps/web/test/ionian-routing-benchmarks.test.ts   # prints the current tables
node --import tsx docs/features/grok-routing-benchmarks/baseline.mjs
node --import tsx --test apps/web/test/voyage-corridor.test.ts
npm.cmd run typecheck
npm.cmd test
```

Note on typecheck: `apps/web/tsconfig.json` includes only `src`, so `npm run typecheck` does not cover these test files. They were checked separately with a throwaway tsconfig outside the repository (strict, no errors).
