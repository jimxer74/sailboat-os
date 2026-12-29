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
| `src/halfday.ts` | Sums up the forecast as a morning and an afternoon for three days. |
| `src/run.ts` | Step, reset and replay. The same scenario and reports always give the same run. |
| `src/view.ts` | The page. |

Reading quality uses the shared `@sailboat/data-quality` rules. The review limits at the top of `assess.ts` are provisional prototype values, not limits for a real yacht.

## Write a scenario

Copy a file from `scenarios/`, change it and import it in the app. No source change is needed.

- Times are UTC, such as `2027-06-14T06:00Z`. Wind is in knots, and direction is where it comes from, in degrees true.
- `truth` is what the weather really does. `forecasts` are what the crew receives, and may differ from it.
- `models` lists the forecast models in order of preference. The advice uses the first one with a current forecast and points out when another one shows wind it does not.
- `cloudPct` is cloud cover. `rainMm` is rain in the hour from that time.
- Use `null` for a forecast value that is not given. It is shown as unknown, never as zero.
- `shelteredFrom` lists sectors clockwise, or is `null` when nobody has described the shelter.
- `sensor.faults` can be `silent` or `implausible`.

## Limits of this slice

- The advice covers wind only. Sky and rain are shown but not judged. There is no swell, energy, water, traffic or thunderstorm data, and only an at-anchor situation.
- A run is not saved. Reloading the page starts again.
- Near a review limit, the message can change between steps, because each step is judged on its own.
