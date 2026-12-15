# Wizard handover · passage restrictions and shared options

15 December 2026 · Engine delivery for request 10. Grok owns the wizard connection.

**Wizard status (same day):** settings mapping and `toScheduleRequest` forward all three fields; step 3 uses `highlights` / `feasibleWindows` and restriction reason labels; support chips mark period and night rules as supported; wizard steps reorganised so date/timing sits on step 1 and step 2 is **Weather and Safety**.

## Step 2 request mapping

Pass these optional top-level fields unchanged through the settings draft, `toScheduleRequest`, exact and window searches, the missing-download path and rolling controls. Invalidate previous results on any change.

| Field | Contract |
|---|---|
| `minWavePeriodS` | Positive seconds when supplied. Apply only at the maximum wave height. Use the actual `waveLimit` from settings. |
| `noNightSailing` | When true require daylight for the entire underway passage, including motoring, turns and arrival. |
| `noNightArrival` | When true require daylight at the actual destination ETA. Earlier night travel is allowed unless the other box is also checked. |

With a 2 m maximum and 4 s minimum, 1.99 m at 2 s passes the period rule. At 2 m, 3.99 s fails and 4 s passes. Higher waves already exceed the height limit. The review-only retry preserves the original reference height. Missing period evidence remains unknown. Timing-only mode can enforce both daylight rules but cannot check waves.

The [daylight model](../../apps/web/src/voyage-restrictions.ts) uses the [NOAA solar equations](https://gml.noaa.gov/grad/solcalc/solareqns.PDF) with the conventional 90.833° sunrise and sunset zenith. It samples UTC time and position at leg ends and at most five minutes apart. No time zone conversion is needed in the engine. This approximation excludes terrain, weather visibility and local horizon effects. It is not a guarantee of daylight at every instant. Rolling stage targets do not count as destination arrivals while a remainder exists.

## Step 3 rendering

Use [the existing scheduler](voyage-schedule-contract.md) and [shared highlights](../../apps/web/src/voyage-options.ts).

- Exact forecast success through `planWithAdvisories` or `planPassage` — call `result.highlights(signal)` once after checking that there is no advisory and `weatherUsed` is true. It runs the existing stress and optional ensemble assessment. Keep `result.plan.options` for the underlying shortlist.
- Window success through `compareDepartures` — use `result.highlights` when `status === "compared"`. Keep `result.options` for an expanded list. `feasibleWindows` groups adjacent successful samples by first and last UTC instant and sample count. Show these as tested times. No feasibility is implied between samples.
- Both highlight lists contain `{ option, labels, withinAllowance, delta }`. The option has `route`, `positions`, `departureUtc`, `arrivalUtc` and `uncertainty`. Render one card per entry, showing all labels. Use `positions` for geometry. Deltas are relative to the recommended option. Negative minutes mean earlier arrival, less time underway or less motoring. Flag options outside the arrival allowance.
- Failure codes in `ScheduleError.reasons` and `slots[].reasons` include `period`, `night` and `night-arrival`. The low-level planner exposes these under `failure.restrictions`. Stress and ensemble replay use the same checks. Suggested text includes “Wave period too short at maximum height”, “Part of the route falls after dark” and “Arrival falls after dark”.
- Estimates have `violations` with the same codes for known conflicts on the estimated track. Always show them with the existing gap and limit warnings. Estimates have no recommended selection. Unknown weather cannot establish compliance. Do not feed review-only results into the shortlist.
- Never silently shift an exact departure. Offer an explicit window search when a rule blocks it. Windows retain both endpoints. When daylight rules are active, spare slots within the 49-sample budget can test a daylight interval missed by coarse sampling. A preliminary speed estimate only picks additional candidate times. Full route evaluation checks actual ETA and intermediate progress. Continuous passages do not automatically add overnight stops.

## Initial display thresholds

The recommended option is always present. An eligible robustness improvement has its own role. Additional alternatives use these initial presentation thresholds. The thresholds do not change hard constraints.

| Role | Minimum benefit against recommendation |
|---|---|
| Earliest arrival / Fastest underway | 10 minutes earlier or 10 minutes less underway respectively |
| Gentlest | 10 minutes less continuous or total discomfort, or 10% lower wave exposure |
| Less motoring | 15 minutes less motor time in fallback mode |
| Easiest | One fewer manoeuvre or two fewer course changes, minimizing manoeuvres first |
| Less headwind | 10% lower accumulated headwind exposure |
| Alternative weather window | Later departure with at least 10% lower peak wind or wave height, neither peak higher |

If an objective identifies an already displayed winner, the engine can add its label without creating another card. Keep the existing crew arrival allowance explicit. The engine defaults to zero extra minutes. A meaningful allowance is necessary for many slower proposals to qualify as preferred.

Run `node --import tsx --test apps/web/test/voyage-restrictions.test.ts` for the integration fixtures. Wizard checks should confirm that both exact and window requests actually forward all three settings and that no control still claims missing engine support.
