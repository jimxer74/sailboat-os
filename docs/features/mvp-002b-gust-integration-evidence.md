# MVP-002B fixture gust integration evidence

Issue: [#13](https://github.com/jimxer74/sailboat-os/issues/13)  
Branch: `feat/13-mvp002b-gust-integration`  
Base: `16e42f95db390c0f2191302e92ebbcc1b2500920`  
Previous head: `346ad85d7c7047151164fad4ae5521271ec15090`  
Maturity: prototype / fixture bench evidence only. Not live-provider, dockside or underway validation.

Implementer: Cursor cloud agent, session `bc-f346e5a4-4e18-5b7c-a392-9b1e1c83b3e5`. Issue #13 designated Cloud Codex. The owner authorized this Cursor corrective pass after independent review. Effort and cost were not measured separately.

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

Live `forecastSources()` URLs remain sustained-only. Ordinary `parseBatch()` accepts the exact legacy sustained-only source URL only. Candidate directional URLs add `wind_gusts_10m` and are parsed only by `parseFixtureGustBatch()` / `downloadCandidateGustBatch()`. The fixture downloader requires an injected request and does not default to live `fetch`. Ordinary planner reload rejects a candidate cache. Fixture rendering can load a candidate cache only when the test-only fourth argument is present. Legacy caches load with gust quality `unknown`. No live cache-key change, schema migration or deletion of persisted user data.

Rollback: discard this unmerged branch. Do not alter the owner workspace.

## Provenance

All expanded hourly values in tests are synthetic. Issue [#12](https://github.com/jimxer74/sailboat-os/issues/12) recorded an owner-supplied Open-Meteo/DWD ICON Global sample, including one attributed row: location 1, time `1797807600`, sustained 22.9 kn, direction 173°, gust 31.1 kn. That live row is not reused as a mixed synthetic fixture here. Provider documentation describes `wind_gusts_10m` as a 10 m preceding-hour maximum. Native resolution may coarsen beyond 78 h.

## Acceptance trace

| Criterion | Result |
| --- | --- |
| AC1 Fixture acquisition and contract | Implemented and fixture-verified. Live URLs unchanged. Candidate URL exercised with injected responses only. Ordinary parser rejects the candidate source. Gust series has quality, preceding-hour interval ends, returned cell, retrieval time. Model issue time and native resolution remain unknown. `generationtime_ms` is ignored. |
| AC2 Cache compatibility | Implemented and fixture-verified for valid candidate on the fixture parser, legacy ordinary load, expired, invalid-source and malformed-gust cases. Ordinary reload rejects candidate caches. Six-hour expiry, future-time rejection and offline no-fetch retained. Custom planner cache path deferred. |
| AC3 Route exposure | Implemented as a sampled-cell/time-envelope maximum. Start/mid/end samples do not prove occupancy or coverage between samples. All positive-duration legs remain unproven. Distinct cell/time values, exact counts, missing/invalid distinction, rollover, gaps, oversized batch, unsafe epoch and 48/72/120-slot bounds are tested. |
| AC4 Selected route UI | Implemented in isolated fixture DOM rendering only. Coverage wording reports sampled cell-intervals, partial status and unknown intersample coverage. `+10 kn` replay is included as a fixture advisory. |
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
| `node --import tsx --test apps/web/test/ionian-forecast.test.ts apps/web/test/voyage-weather.test.ts apps/web/test/voyage-gust-exposure.test.ts apps/web/test/voyage-ui-forecast.test.ts` | 26 passed, 0 failed, 0 skipped |
| `npm run typecheck` | Passed |
| `npm run build` | Passed, with the existing Vite large-chunk warning |
| `npm test` | 856 passed, 0 failed, 8 skipped, 864 total, 225.3 s. The 8 skips are the existing Ionian “no route was returned” cases. |

## Limitations

- No live gust acquisition or display.
- Synthetic 2/3/5-day tests establish software bounds only. Native ICON resolution may coarsen beyond 78 h.
- Sampled start/mid/end cells do not prove complete within-leg spatial coverage or occupancy.
- Custom planner cache path was deferred in this corrective pass.
- Model run identity remains unknown unless a fixture supplies `model_run` / `run_id`.
- Independent re-review and owner decision remain required. Live enablement needs a separate provider qualification.

## Implemented, verified, deferred, unverified

- Implemented and fixture-verified: candidate URL construction, optional gust parsing on the fixture path, ordinary legacy-only cache acceptance, sampled-cell exposure, isolated card, `+10 kn` fixture replay.
- Deferred: live acquisition, live display, cache migration, ranking or comfort use of gusts, custom planner cache-path evidence.
- Unverified: live 3-day and 5-day provider horizons, native gust resolution, Windows local checkout, Pi/onboard use.
