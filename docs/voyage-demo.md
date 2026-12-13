# Voyage comparison on the Windows bench

Run `npm run local` and open [Voyage demo](http://localhost:8080/#voyage/demo) from Home. The comparison runs in the browser. The header continues to show instrument and alarm status independently. Changing a demo limit has no effect on alarms, boat settings or stored layouts. Reloading resets the demo.

## What to try

1. Leave at 06:00 UTC at 5 kn with limits of 20 kn wind and 1.5 m waves. Direct arrives at 10:48, 72 minutes ahead of Inside. Both limits are exceeded from 09:00 to 10:48 on Direct. Inside stays within both until its 12:00 arrival.
2. Move departure to 13:00. Both passages stay within the selected limits. The same 72-minute difference remains because speed is fixed.
3. Choose 15:00 and 4 kn. Inside arrives at 22:30. Its final 90 minutes have no weather. Unknown peak conditions and exposure should be visible.

## Example data

Both alternatives have the same fictional endpoints. Each row gives constant wind in knots and wave height in metres across the entire route during that time. Times use a single synthetic day in UTC. A period includes its start and excludes its end.

| UTC | Direct, 24 NM | Inside, 30 NM |
| --- | --- | --- |
| 06:00–09:00 | 14 kn / 0.9 m | 10 kn / 0.5 m |
| 09:00–13:00 | 23 kn / 1.8 m | 17 kn / 1.0 m |
| 13:00–21:00 | 16 kn / 1.1 m | 12 kn / 0.7 m |

The [evaluator](../apps/web/src/voyage.ts) intersects the time underway with each forecast period. Time strictly above either limit counts once. Where data is incomplete, confirmed exceedances give a lower bound. A missing measurement prevents reporting a peak for that variable.

These are synthetic inputs for comparing trade-offs. There is no geographic route, chart clearance check, real forecast, current model, measured HR38 speed or recommendation to sail. The next review should identify a familiar passage and the trade-offs worth showing first.
