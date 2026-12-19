# MVP-004B joint corridor and sailplan comparison

Refs #22. Child of accepted [PR #20](https://github.com/jimxer74/sailboat-os/pull/20) at `7a980f4a6913995ba99920e24694de7cb249c593`, from main `16e42f95db390c0f2191302e92ebbcc1b2500920`. The fixture reuses the [five parent configurations and transition costs](mvp-004a-sailplan-evidence.md). Reproduce from the repository root:

```sh
node --import tsx --test apps/web/test/mvp-004a-*.test.ts apps/web/test/mvp-004b-*.test.ts
```

## Consistent geometry and weather

Local Cartesian coordinates are east and north in nautical miles. The direct corridor runs from (0, 0) to (0, 20). The broad reach adds (8, 10), giving two equal legs of √164 NM and a total of 25.6125 NM. Clockwise headings from north are 0° direct and 38.6598°/321.3402° on the reach. Wind comes from 180° everywhere. The direct relative angle is 180° and both reach angles are 141.3402°. The same forecast applies at every point: 8 kn until minute 230, then 12 kn until minute 600. Every scenario starts at minute 0 in B. The only inventory change in the control is removal of the pole.

| Evaluation | Route | Distance (NM) | Sequence | Arrival (min) | Avg speed (kn) | Changes | Change minutes | Workload |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| With pole, fastest evaluated | Direct | 20.00 | C | 247 | 4.86 | 1 | 15 | 3 |
| With pole, intermediate frontier | Broad reach | 25.61 | A→A | 322 | 4.77 | 1 | 12 | 2 |
| With pole, lowest workload | Direct | 20.00 | B | 329 | 3.65 | 0 | 0 | 0 |
| No pole, fastest evaluated | Broad reach | 25.61 | A→A | 322 | 4.77 | 1 | 12 | 2 |
| No pole, lowest workload | Direct | 20.00 | B | 329 | 3.65 | 0 | 0 | 0 |
| Fixed B, either inventory | Direct | 20.00 | B | 329 | 3.65 | 0 | 0 | 0 |
| Fixed B, either inventory | Broad reach | 25.61 | B→B | 342 | 4.49 | 0 | 0 | 0 |

Average speed divides distance by all elapsed time, including sail changes. Configuration-aware search with the pole favors the direct corridor by 75 minutes over the broad-reach frontier schedule. Removing the pole reverses that preference. The reach still improves on the best fixed-B result by seven minutes, with one change. The broad reach also has a branch with incomplete weather evidence in each control. The frontier compares completed schedules, and the unknown branches limit any claim of optimality.

## Timeline and hand reference

| Schedule | Stationary change | First leg sailing | Second leg sailing |
| --- | --- | --- | --- |
| Direct C | B→C at 0–15 | 15–230 at 8 kn wind, 230–247 at 12 kn | |
| Reach A→A | B→A at 0–12 | 12–162 at 8 kn wind | 162–230 at 8 kn, 230–322 at 12 kn |
| Direct B | None | 0–230 at 8 kn wind, 230–329 at 12 kn | |
| Reach B→B | None | 0–193 at 8 kn wind | 193–230 at 8 kn, 230–342 at 12 kn |

C makes 5 kn boat speed in the first band and 7.5 kn in the second. Its remaining distance at minute 230 is 20 − 215×5/60 NM, requiring 17 more whole minutes. For direct B, 3.5 kn then 4 kn yields 230 + ceil((20 − 230×3.5/60)×60/4) = 329 minutes. On the reach, polar interpolation with fraction (141.3402−120)/50 gives A about 5.1464 kn then 4.5732 kn and B 4 kn then 5.5732 kn. Rounding each leg up gives the tested 162/322 minute A arrivals and 193/342 minute B arrivals. A separate control moves the shared wind change to minute 10, during B→C. The next sailing sample at delayed departure minute 15 uses the new wind.

## Acceptance and processing

| Criterion | Evidence |
| --- | --- |
| AC1 | Shared endpoints, geometry and wind model, actual route reversal, hand calculations, fixed-B controls, and pole exclusion verified in the tests. |
| AC2 | One optional scheduler result field exposes evaluated complete schedules. The sorted sweep compares arrival and workload, retains equal-objective ties in deterministic input order, and rejects dominated schedules. The 322-minute reach is the intermediate alternative. |
| AC3 | Changes are charged once and clock-time sampling follows changes and sailing. The original 26 NM parent fixture still gives 272 minutes for A→C→B and 330 minutes fixed. Incomplete results carry no fabricated arrival. |
| AC4 | At most three routes and two inventory modes for six invocations. Each retains the parent limits of eight legs, 48 hours, 16 forecast periods per leg, 4,096 candidates, and 100,000 weather samples. Aggregate ceilings are 24,576 candidate evaluations, 600,000 samples and 24,576 retained completed schedules, plus at most six fixed results. Each inventory's Pareto input is capped at 12,288 completed schedules. A stable sort and linear sweep avoid pairwise comparisons. The fixture used four invocations, 40 candidates and 8,298 samples, retaining 19 complete schedules across the two modes. Tests cover malformed geometry, missing weather, equipment, ties, budget exhaustion and input immutability. |
| AC5 | Exact commands, build and test results, and CI status are in the stacked draft PR. |

The corridors are predefined. The static catalog, minute rounding and allowed waypoint changes constrain the evaluated outcomes. The experiment uses synthetic performance, uniform spatial weather and stationary transitions. Windows reconciliation remains outstanding. Rollback consists of discarding the child branch only.
