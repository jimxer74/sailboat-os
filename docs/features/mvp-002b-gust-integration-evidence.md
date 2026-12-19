# MVP-002B fixture gust integration evidence

Issue: [#13](https://github.com/jimxer74/sailboat-os/issues/13)  
Branch: `feat/13-mvp002b-gust-integration`  
Base: `16e42f95db390c0f2191302e92ebbcc1b2500920`  
Previous reviewed head: `346ad85d7c7047151164fad4ae5521271ec15090`  
Corrective head before this checklist close-out: `2df1fb8bbb47b456d6b4551f781b6bb77ae507a4`  
Checklist close-out commit: `8f187e62955b2226860343887d9377513c9964ef`  
Maturity: prototype / fixture bench evidence only. Not live-provider, dockside or underway validation.

Implementer: Cursor cloud agent, session `bc-f346e5a4-4e18-5b7c-a392-9b1e1c83b3e5`. Owner confirmed Cursor as authorized implementer for this slice, including the original Cloud Codex substitution. Effort and cost were not measured separately.

## Scope

Fixture-only ICON Global gust contract, cache compatibility, bounded sampled-cell exposure and one isolated planner card. Live request URLs, live acquisition, ordinary PWA display, ranking, comfort, stress counts, alarms and vessel control stay unchanged.

Permitted paths used:

- `apps/web/src/ionian-forecast.ts`
- `apps/web/src/voyage-weather.ts`
- `apps/web/src/voyage-planner-view.ts`
- `apps/web/src/voyage-gust-exposure.ts` (new)
- `apps/web/test/ionian-forecast.test.ts`
- `apps/web/test/voyage-weather.test.ts`
- `apps/web/test/voyage-ui-forecast.test.ts`
- `apps/web/test/voyage-gust-exposure.test.ts` (new)
- `docs/features/mvp-002b-gust-integration-evidence.md` (this file)

## Version strategy

Live `forecastSources()` URLs remain sustained-only. Ordinary `parseBatch()` accepts the exact legacy sustained-only source URL only. Candidate directional URLs add `wind_gusts_10m` and are parsed only by `parseFixtureGustBatch()` / `downloadCandidateGustBatch()`. The fixture downloader requires an injected request and does not default to live `fetch`. Ordinary planner reload, including the custom cache key, rejects a candidate cache. Fixture rendering can load a candidate cache only when the test-only fourth argument is present. Legacy caches load with gust quality `unknown`. No live cache-key change, schema migration or deletion of persisted user data.

Rollback: discard this unmerged branch. Do not alter the owner workspace.

## Fixture processing limits

These bounds match the existing 2/3/5-day planner scope. They are software budgets, not operational vessel limits.

| Limit | Value |
| --- | --- |
| Planning horizon | 5 UTC days from forecast midnight |
| Route legs | 240 |
| Forecast batch cells | 120 |
| Interval visits | 5 × 24 × 8 |
| Nearest-cell lookups | 240 × 3 × 120 |
| Timestamps | safe integer epoch milliseconds, 0…8640000000000000, UTC midnight for the forecast day |
| Coordinates | finite latitude −90…90 and longitude −180…180 |

Invalid or excessive input is rejected before interval enumeration.

## Provenance

All expanded hourly values in tests are synthetic. Issue [#12](https://github.com/jimxer74/sailboat-os/issues/12) recorded an owner-supplied Open-Meteo/DWD ICON Global sample, including one attributed row: location 1, interval end `1797807600`, sustained 22.9 kn, direction 173°, gust 31.1 kn. That owner-supplied row is cited here and is not mixed into the synthetic fixtures. Provider documentation describes `wind_gusts_10m` as a 10 m preceding-hour maximum. Native resolution may coarsen beyond 78 h. Terms remain the previously reviewed non-commercial Open-Meteo / CC BY 4.0 attribution context; this slice does not fetch provider data.

## Checklist audit of the five findings

| Finding | Status |
| --- | --- |
| 1 Spatial exposure reporting | Closed. Result is a sampled-cell/time-envelope maximum. Denominator is sampled cell-intervals. Status stays partial when sampled values exist. Counterexample: all three samples resolve, intervening coverage remains unverified, exact 4/4 sampled intervals, peak 28 kn. |
| 2 Fixture isolation | Closed. Candidate downloader requires an injected request. Ordinary parser and ordinary/custom reload reject candidate sources. No production runtime switch. |
| 3 Bounded validation | Closed. Safe epochs, converted provider timestamps, departure/gap checks, finite valid coordinates, batch/lookup/visit budgets, and negative tests for unsafe epoch, oversized batch, malformed geometry and timing gaps. |
| 4 Regression evidence | Closed for standard and custom cache paths. Distinct interval/cell values, exact counts, 48/72/120-slot horizon checks, selected geometry/arrival/ordering/stress outcomes, and offline counters after async turns. |
| 5 Evidence provenance | Closed. Synthetic fixtures distinguished from the owner-supplied #12 row. Cursor session and unknown effort/cost recorded. |

## Acceptance trace

| Criterion | Result |
| --- | --- |
| AC1 Fixture acquisition and contract | Implemented and fixture-verified. Live URLs unchanged. Candidate URL exercised with injected responses only. Ordinary parser rejects the candidate source. |
| AC2 Cache compatibility | Legacy caches load on the ordinary path with gust `unknown`. Candidate caches load only on the fixture path, including the custom cache key. Expiry, invalid source, malformed gusts and offline no-fetch retained. |
| AC3 Route exposure | Sampled-cell/time-envelope maximum only. Intersample coverage remains unknown even when start/mid/end samples resolve. |
| AC4 Selected route UI | Isolated fixture DOM only. Coverage wording matches the sampled-cell limitation. `+10 kn` replay included. |
| AC5 Regression and evidence | Focused tests, typecheck, build and `npm test` recorded below. Ranking, selected arrival, selected track geometry and stress outcomes unchanged on the same sustained fixture. |

## Before and after fixture result

Ordinary planner after a candidate cache is stored: saved-forecast button stays disabled; gust section absent.

Fixture rendering of a synthetic 10 kn sustained / 18 kn gust cache:

```
Gust exposure · fixture advisory
Peak sampled sustained wind 10.0 kn. Peak preceding-hour gust interval 18.0 kn sampled-cell/time-envelope maximum.
Gust coverage 27/27 sampled cell-intervals · partial · spatial sampled · 12 legs with unproven intersample coverage.
Sampled-cell/time-envelope maximum only. Coverage between samples is unknown. Gust timestamps are preceding-hour interval ends. Hourly output is not proof of independently resolved native maxima. Model issue time unknown. Native temporal resolution unknown. Retrieval 2026-12-13 00:00 UTC.
Independent sustained-wind +10 kn sensitivity · waves and gusts unchanged · Completed · Arrive 16:54 UTC · Peak sustained 20.0 kn. This is not a coherent severe-weather forecast.
Forecast advisory only. No vessel-specific gust threshold, safety clearance, probability of a safe passage, or heavy-weather equipment advice.
```

A separate synthetic 20 kn sustained fixture fails the independent `+10 kn` replay with `Wind limit · Leg …` and does not invent a stressed peak.

## Commands and results

Environment: Debian/Linux 6.12.120+ x86_64, Node v22.24.0, npm 10.9.9. No live provider requests.

| Command | Result |
| --- | --- |
| `node --import tsx --test apps/web/test/ionian-forecast.test.ts apps/web/test/voyage-weather.test.ts apps/web/test/voyage-gust-exposure.test.ts apps/web/test/voyage-ui-forecast.test.ts` | 27 passed, 0 failed, 0 skipped |
| `npm run typecheck` | Passed |
| `npm run build` | Passed, with the existing Vite large-chunk warning |
| `npm test` | 857 passed, 0 failed, 8 skipped, 865 total, 229.1 s. The 8 skips are the existing Ionian “no route was returned” cases. |

## Limitations

- No live gust acquisition or display.
- Synthetic 2/3/5-day tests establish software bounds only. Native ICON resolution may coarsen beyond 78 h.
- Sampled start/mid/end cells do not prove complete within-leg spatial coverage or occupancy.
- Model run identity remains unknown unless a fixture supplies `model_run` / `run_id`.
- Independent re-review and owner decision remain required. Live enablement needs a separate provider qualification.
- Windows reconciliation remains outstanding.

## Implemented, verified, deferred, unverified

- Implemented and fixture-verified: candidate URL construction, fixture-only gust parsing, ordinary legacy cache acceptance, sampled-cell exposure, isolated card, `+10 kn` fixture replay, standard and custom cache isolation.
- Deferred: live acquisition, live display, cache migration, ranking or comfort use of gusts.
- Unverified: live 3-day and 5-day provider horizons, native gust resolution, Windows local checkout, Pi/onboard use.
