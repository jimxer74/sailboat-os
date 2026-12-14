# Wizard step 1 routing contract

The engine exports these fields from [voyage-corridor.ts](../../apps/web/src/voyage-corridor.ts). They are additive. Keep the existing viewport label from `coverage(view)` separate from the route check.

- Call `await corridor(departure, arrival, via, clearance)`. Points have decimal `latitude` and `longitude`. Use `maxWaypoints` (8) and `maxPassageNm` (300) for hints. Minimum successive spacing is 0.1 NM. The distance cap uses the sum of requested straight sections. The overall 30-section search budget still applies.
- Draw `grid.route` in order. Each vertex contains `position`, `kind` (departure, waypoint, turn or arrival) and `nm` from the previous point, zero at departure. `grid.legs` contains consecutive `{from, to, nm}` entries. Display `grid.routeNm` for the preview. Legacy `grid.miles` measures requested direct sections. A preview can contain extra turns even if the weather grid has no mandatory gates. Never join pins as a fallback for missing geometry.
- `grid.bbox` encloses the preview including turns in degrees. `grid.coverage` contains `covered` and an optional `reason`. Treat absent or false coverage as unknown. Do not present a cleared route. The engine requires the entire box inside detailed Ionian coverage and coastline polygons in the search area. This conservative evidence check can mark open water unknown, including a short test from 36,15 to 36,15.1 inside the dataset bounds. A positive flag says nothing about depth, restrictions or navigability.
- Catch `PointConflict` first for explicit nearby choices. It extends `CorridorError` with code `point-conflict` and preserves index and scale. Other codes are `too-many-waypoints`, `too-close`, `too-long`, `no-passage`, `invalid-coordinate`, `invalid-margin` and `date-line`. Distance errors carry `limitNm` and `actualNm`. Unexpected loading errors remain separate. Clear stale results and preserve all input points on failure.

The preview is geometry only. Weather routing can select other valid paths. Keep the original corridor for weather sampling and search. Run `node --import tsx --test apps/web/test/voyage-contract.test.ts` for the engine checks.

For the next step retain the corridor and use the [wizard scheduling contract](voyage-schedule-contract.md).
