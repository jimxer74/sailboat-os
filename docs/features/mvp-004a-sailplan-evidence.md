# MVP-004A synthetic sailplan experiment

Refs #18. Pinned base `16e42f95db390c0f2191302e92ebbcc1b2500920`. Run from the repository root:

```sh
node --import tsx --test apps/web/test/mvp-004a-*.test.ts
```

All inputs are invented for the experiment. The fixture starts in B at minute 0 and uses a fixed synthetic corridor of 10, 10 and 6 NM. The reported polars and limits carry no HR38 calibration or operating recommendation.

## Configurations and synthetic polars

Speed values in each row are boat speed in knots, ordered by true wind speed. Angles are unsigned water-relative true wind angles in degrees. Unlisted sails are down or unused. The drifter and poled setups require a clear foredeck in the fixture.

| ID and revision | Sail state | Required equipment | Sailing envelope (kn / degrees) | Polar wind knots | Angle → boat speed knots |
| --- | --- | --- | --- | --- | --- |
| A · bench-A1 | Full main + drifter | Main, drifter | 4–14 / 60–180 | 6, 8, 12, 14 | 60 → 4, 4.5, 5, 5 · 120 → 6, 6, 5, 4 · 170 → 4, 4, 4, 4 · 180 → 3, 3, 3, 3 |
| B · bench-B1 | Full main + full genoa | Main, genoa | 4–18 / 45–180 | 6, 8, 12, 18 | 45 → 3, 3.5, 5, 5 · 120 → 4, 4, 6, 6 · 170 → 3, 4, 5, 5 · 180 → 3, 3.5, 4, 4 |
| C · bench-C1 | Poled full genoa and staysail, wing-on-wing, main down | Genoa, staysail, pole | 8–18 / 150–180 | 8, 12, 18 | 150 → 4, 6, 6 · 170 → 5, 8, 7 · 180 → 5, 7.5, 7 |
| D · bench-D1 | First reef + reduced genoa | Main, genoa | 6–24 / 45–180 | 6, 12, 24 | 45 → 0, 3, 5 · 120 → 0, 4, 6 · 180 → 0, 3, 5 |
| E · bench-E1 | Second reef + staysail | Main, staysail | 10–28 / 45–180 | 10, 18, 28 | 45 → 2, 4, 5 · 120 → 3, 5, 6 · 180 → 2, 4, 5 |

The static catalog declares every permitted transition, its equipment, clearance flag and its own handling envelope. Duration and workload for the eight directed changes are B→A 12/2, A→B 8/1, A→C 15/3, B→C 15/3, C→B 10/2, B→D 9/2, D→E 11/2 and E→D 11/2. Remaining in the current configuration consumes zero change time or effort. The synthetic transition envelope is checked at each modeled minute while changing. The target sailing envelope and equipment apply from the first minute under sail. A change occupies the waypoint with no modeled forward progress or drift.

## Timeline and comparison

All times are minutes from the common departure. Each leg uses the same corridor and its time-indexed weather for every strategy.

| Fastest evaluated leg | Change (start–end) | Change weather (TWS / TWA) | Sailing (start–arrival) | Sailing weather (TWS / TWA) |
| --- | --- | --- | --- | --- |
| 1 · A | B→A 0–12 | 6 kn / 120° until minute 8, then 8 kn / 120° | 12–112 | 8 kn / 120° |
| 2 · C | A→C 112–127 | 12 kn / 170° | 127–202 | 12 kn / 170° |
| 3 · B | C→B 202–212 | 12 kn / 120° | 212–272 | 12 kn / 120° |

| Strategy | Sequence | Leg arrival minutes | Final arrival | Delta from fixed | Change duration | Changes | Workload |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Fixed initial configuration | B→B→B | 150, 270, 330 | 330 | 0 | 0 | 0 | 0 |
| Fastest evaluated feasible | A→C→B | 112, 202, 272 | 272 | −58 | 37 | 3 | 7 |
| Low-workload | B→B→B | 150, 270, 330 | 330 | 0 | 0 | 0 | 0 |

Fixed and low-workload use 6 kn / 120° for the first eight minutes and 8 kn / 120° for the rest of leg 1. Legs 2 and 3 use 12 kn / 170° and 12 kn / 120° respectively. Low-workload minimizes workload first, then changes, then arrival. Fastest sorts by arrival, then workload, then changes. Equal scores retain deterministic enumeration order. The short 1 NM fixture gives a hand check: B takes 15 minutes, A takes 10 minutes sailing plus 12 minutes changing. Ignoring the change would select A.

## Acceptance and limits

| Criterion | Evidence |
| --- | --- |
| AC1 | Five different validated polars. A yields 6 kn against B's 4 kn in the light-wind example. C yields 8 kn against B's 5 kn in the deep-angle example. Gear, clear foredeck and envelopes can exclude choices. |
| AC2 | Search retains configuration, time and workload for every complete prefix. The test checks the hand-calculated fastest sequence, the initial and subsequent costs, and weather sampled during and after a delayed change. |
| AC3 | The three strategies share inputs. Missing transition or sailing weather and unsupported model coverage return unknown. A known envelope violation or a modeled zero-speed stall is infeasible. Incomplete alternatives omit arrival. |
| AC4 | Fixed catalog of five configurations and eight transition edges. Inputs allow up to eight 0.01–100 NM legs, 16 forecast periods per leg and 48 hours. The search caps candidate evaluations at 4,096 and weather samples at 100,000, including the fixed comparison. Tests exercise invalid inputs and budget exhaustion, reproducibility and unchanged fixture and catalog. |
| AC5 | Focused and full verification evidence is recorded in the draft PR for the tested commit. |

Choices occur only at leg boundaries. Simulated weather is piecewise constant per leg, with minute samples during sailing and transitions. Each sailing minute uses the starting sample and rounds final arrival up to a whole minute. The shared polar interpolates only within covered axes. The search neither prunes on ETA nor claims an optimum outside this discretization and transition graph. Exhausting either budget leaves the search result unknown. Cases with missing evidence remain distinct from established feasible alternatives.

The experiment omits drift, tack changes within a leg, sail-handling procedures, route optimization, currents, sea state, rig loads and stability. Roll back by discarding the unmerged experiment branch. Independent review should verify the model catalog, handling constraints, hand reference, incomplete outputs and additions-only diff.
