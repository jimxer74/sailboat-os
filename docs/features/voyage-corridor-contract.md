# Wizard step 1 routing contract

The engine exports these fields from [voyage-corridor.ts](../../apps/web/src/voyage-corridor.ts). They are additive. Keep the existing viewport label from `coverage(view)` separate from the route check.

- Call `await corridor(departure, arrival, via, clearance)`. Points have decimal `latitude` and `longitude`. Use `maxWaypoints` (8). The local `maxPassageNm` (300) has an eastern Atlantic exception. Use the actual error's limit when rendering refusals. Minimum successive spacing is 0.1 NM. The distance cap uses the sum of requested straight sections. The overall 30-section search budget still applies.
- Draw `grid.route` in order. Each vertex contains `position`, `kind` (departure, waypoint, turn or arrival) and `nm` from the previous point, zero at departure. `grid.legs` contains consecutive `{from, to, nm}` entries. Display `grid.routeNm` for the preview. Legacy `grid.miles` measures requested direct sections. A preview can contain extra turns even if the weather grid has no mandatory gates. Never join pins as a fallback for missing geometry.
- `grid.bbox` encloses the preview including turns in degrees. `grid.coverage` contains `covered` and an optional `reason`. Treat absent or false coverage as unknown. Do not present a cleared route. The entire box must lie inside continuous detailed coverage (Mediterranean, Baltic or eastern Atlantic). The two overlapping regions at Gibraltar can jointly cover one passage. Weather alternatives must also stay within detailed coverage when the preview is covered. All intersecting chunks must load. Open water can have zero polygons, including 36,15 to 36,15.1. A failed import stops the request. A positive flag says nothing about depth, restrictions or navigability.
- Catch `PointConflict` first for explicit nearby choices. It extends `CorridorError` with code `point-conflict` and preserves index and scale. Other codes are `too-many-waypoints`, `too-close`, `too-long`, `no-passage`, `invalid-coordinate`, `invalid-margin` and `date-line`. Distance errors carry `limitNm` and `actualNm`. Unexpected loading errors remain separate. Clear stale results and preserve all input points on failure.

### Ocean integration for Grok

For trips beyond 300 local NM with every input strictly inside the eastern Atlantic rectangle, the engine sums great-circle distances up to `atlanticLimitNm` (1,000). Read `grid.ocean` after calculation. Automatic arc points are turns. Only user waypoints appear in `grid.stops`. The weather search can stay off centre across automatic arc points. User waypoints and coastal detour gates remain mandatory. See [rolling weather routing](voyage-rolling.md). Each segment still undergoes land checks. Ocean margin checks conservatively use longitude spacing at 44° N.

Use `deadlineHour(date, arrival, hour, grid.ocean)`. Ocean deadlines can reach hour 239 from departure-date midnight. The three-argument default and local routes retain hour 119. Update date controls and distance hints together. Keep the forecast horizon separate. A five-date download cannot support the full 5 kn Canaries–Cape Verde example. Present incomplete forecasts as gaps and never silently fill them with simulation.

The preview is geometry only. Weather routing can select other valid paths. Keep the original corridor for weather sampling and search. Run `node --import tsx --test apps/web/test/voyage-contract.test.ts` for the engine checks.

For the next step retain the corridor and use the [wizard scheduling contract](voyage-schedule-contract.md).
