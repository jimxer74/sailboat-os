# SailboatOS next version

The first slice of the clean-slate contextual UI (T2 + SIM-1, issue #87). It runs on simulated scenarios only. It is not for navigation, raises no alarms and connects to nothing. v0.1 is separate and unchanged.

## Run it

From the repository folder:

```
npm install
npm run next
```

This builds the app and opens http://127.0.0.1:5180/ on this computer. It can run beside v0.1. Stop it with Ctrl+C. For live reload while developing, use `npm run dev -w @sailboat/next`.

Checks: `npm run test:next`, `npm run typecheck:next`, `npm run build:next`.

## How it works

| File | Job |
| --- | --- |
| `src/scenario.ts` | Checks a scenario file. Unknown fields and impossible values are rejected. |
| `src/world.ts` | The simulated weather and wind sensor. Turns a scenario and a time into evidence. |
| `src/evidence.ts` | What the yacht and crew could know at that time. The only input to the advice. |
| `src/assess.ts` | The advice rules. They never see the scenario name, the true weather or the future. |
| `src/day.ts` | Sums up each day as one card: typical daytime wind, plus events that stand out, such as a windy night or a possible thunderstorm. |
| `src/scene.ts` | Draws the anchorage from above: land, waves outside the bay, wind with gusts, and the boat. An experiment. |
| `src/header.ts` | The readings that are always visible, and how they are chosen and ordered. |
| `src/preferences.ts` | Remembers the header choice in the browser. Nothing else is stored. |
| `src/run.ts` | Step, reset and replay. The same scenario and reports always give the same run. |
| `src/view.ts` | The page. |

Reading quality uses the shared `@sailboat/data-quality` rules. The review limits at the top of `assess.ts` are provisional prototype values, not limits for a real yacht.

## Write a scenario

Copy a file from `scenarios/`, change it and import it in the app. No source change is needed.

- Times are UTC, such as `2027-06-14T06:00Z`. Wind is in knots, and direction is where it comes from, in degrees true.
- `truth` is what the weather really does. `forecasts` are what the crew receives, and may differ from it.
- `models` lists the forecast models in order of preference. The advice uses the first one with a current forecast and points out when another one shows wind it does not.
- `cloudPct` is cloud cover. `rainMm` is rain in the hour from that time. `thunderPct` is the chance of a thunderstorm in that hour.
- `waveM` and `waveFromDeg` are the wave height and direction in open water outside the anchorage. Waves inside it are not known.
- `place.map` is a simple picture of the coast, or `null`. `land` holds outlines in metres east and north of the anchor, and `widthM` is the width shown. A file that puts the anchor on land is rejected.
- `instruments` are the true values behind the header readings. `battery` gives the size and starting charge. The charge then follows from the current, and a file that would go below 0% or above 100% is rejected.
- Use `null` for a forecast value that is not given. It is shown as unknown, never as zero.
- `shelteredFrom` lists sectors clockwise, or is `null` when nobody has described the shelter.
- `sensor.faults` name a sensor (`wind`, `depth`, `battery` or `navigation`) and are `silent` or `implausible`.

## Limits of this slice

- The advice covers wind and possible thunderstorms. Sky, rain and the header readings are shown but not judged. There is no water or traffic data, and only an at-anchor situation.
- The yacht is assumed not to move, so apparent wind is the measured wind.
- Day cards draw the boat bow to the typical wind. Current, wind shifts and sheering at anchor are ignored.
- Waves are shown but not judged, and shelter from waves is not worked out.
- A run is not saved. Reloading the page starts again.
- Near a review limit, the message can change between steps, because each step is judged on its own.
