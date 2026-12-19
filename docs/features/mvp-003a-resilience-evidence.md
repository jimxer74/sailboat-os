# MVP-003A adverse-weather sensitivity evidence

Refs #15. Baseline `16e42f95db390c0f2191302e92ebbcc1b2500920`. One isolated synthetic corridor, selected route and 06:00 UTC departure on 19 December 2026. Run from the repository root:

```sh
node --import tsx --test apps/web/test/mvp-003a-*.test.ts
```

The test prints the following rows. Arrival and delta use decimal hours, rounded to two decimals. Hs is significant wave height. Peaks in the sustained and Hs columns come from completed replay samples.

| Scenario | Replay status | Arrival UTC (h) | Delta (h) | Sustained peak (kn) | Hs peak (m) | Fixed-time gust peak (kn) | Gust intervals | First issue |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Unmodified baseline | Completed | 8.45 | 0.00 | 14.00 | 1.25 | 30.00 | 3/3 | |
| Sustained wind +10 kn | Completed | 7.75 | −0.70 | 24.00 | 1.25 | 30.00 | 3/3 | |
| Gusts +10 kn | Completed | 8.45 | 0.00 | 14.00 | 1.25 | 40.00 | 3/3 | |
| Sustained wind and gusts +10 kn each | Completed | 7.75 | −0.70 | 24.00 | 1.25 | 40.00 | 3/3 | |
| Significant wave height +1 m | Failed | — | — | — | — | 30.00 | 3/3 | Wave limit at leg 1 |
| Weather deterioration 3 h earlier | Unknown | — | — | — | — | 38.00 (partial) | 2/3 | Coverage gap at leg 8 |

## Interpretation

The fixture uses 14 kn sustained wind and 1.25 m Hs until 09:00 UTC, then 16 kn and 1.5 m until weather coverage ends at 10:30. Earlier weather samples the same source three hours ahead of replay time. The existing replay uses each original waypoint and the original departure. The synthetic polar yields 5 kn boat speed in the baseline and 7 kn in the sustained sensitivity. Those invented values explain the earlier arrival in this fixture and establish no HR38 performance or operating limits. The fixture uses synthetic constraints of 25 kn and 2 m. The replay's first observed constraint or coverage failure ends the evaluation.

The gust column is a separate envelope for the original planned leg times at one explicitly assumed synthetic cell. It counts distinct preceding-hour intervals with positive overlap, including partial overlap. The earlier scenario shifts that envelope's data lookup by the same three hours. A null or absent value remains unknown and a partial maximum describes only the covered intervals. The replay API provides completion peaks and arrival on success but provides no retimed leg occupancy. The envelope remains separately labeled even for a failed or incomplete replay. It establishes neither continuous spatial coverage nor passage clearance. The optional performance-reduction and combined-adverse rows were deferred.

## Acceptance trace

| Criterion | Reproducible evidence |
| --- | --- |
| AC1 | Baseline replay agrees with the selected plan. Six deterministic rows retain departure and follow the existing replay. The fixture demonstrates completion, constraint failure and unknown coverage. |
| AC2 | Gust-only replay calls and timing match the baseline. Sustained +10 changes the sampled wind and timing. Combined wind makes both independent changes, and absent gust values stay unknown. |
| AC3 | A completing control measures the +1 m wave effect. The time-varying fixture verifies the three-hour advance, including a separate completing control and a coverage gap. Incomplete rows omit arrival and complete-route sustained and Hs peaks. |
| AC4 | Fixed six-row matrix, 48-hour horizon, one assumed cell, at most 64 legs, 48 gust readings, 80 interval visits before deduplication and 4,096 weather samples across all replays. Tests cover exact boundaries, repeated intervals, missing/null readings, invalid timestamps and oversized fixtures. Repeated runs preserve the route, context, original field, ranking and ordinary stress results. |
| AC5 | Test and build results are recorded in the draft PR for the tested commit. Inputs are synthetic and the experiment has no production entry point. |

Rollback is to discard the unmerged experiment branch. Independent review should verify the fixed-route replay, perturbation arithmetic, distinction between sampled gust envelope and retimed exposure, input bounds, and additions-only diff.
