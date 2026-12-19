# MVP-002B fixture gust integration evidence

Issue: [#13](https://github.com/jimxer74/sailboat-os/issues/13)  
Branch: `feat/13-mvp002b-gust-integration`  
Base: `16e42f95db390c0f2191302e92ebbcc1b2500920`  
Implementation commit: `138ffa53bb97c5cacda0e0e6073c91a40e887f23`  
Maturity: prototype / fixture bench evidence only. Not live-provider, dockside or underway validation.

## Scope

Fixture-only ICON Global gust contract, cache compatibility, bounded route exposure and one isolated planner card. Live request URLs, live acquisition, ordinary PWA display, ranking, comfort, stress counts, alarms and vessel control stay unchanged.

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

Live `forecastSources()` URLs remain sustained-only. Candidate directional URLs add `wind_gusts_10m` and are used only by `downloadCandidateGustBatch()` in tests. `parseBatch()` accepts the exact legacy URL or the exact candidate URL. Legacy caches load with gust quality `unknown`. Candidate caches keep gusts optional: malformed gusts do not discard usable sustained wind or waves. No live cache-key change, schema migration or deletion of persisted user data.

Rollback: discard this unmerged branch. Do not alter the owner workspace.

## Acceptance trace

| Criterion | Result |
| --- | --- |
| AC1 Fixture acquisition and contract | Implemented and fixture-verified. Live URLs unchanged. Candidate URL exercised with injected responses only. Gust series has quality, preceding-hour interval ends, returned cell, retrieval time. Model issue time and native resolution remain unknown. `generationtime_ms` is ignored. |
| AC2 Cache compatibility | Implemented and fixture-verified for valid candidate, legacy, expired, invalid-source and malformed-gust cases. Six-hour expiry, future-time rejection and offline no-fetch retained. |
| AC3 Route exposure | Implemented and fixture-verified for UTC boundaries, zero-duration legs, multiple cells, missing/invalid values, rollover, unmapped samples, nonprogress, excessive input and synthetic 2/3/5-day horizons. |
| AC4 Selected route UI | Implemented in isolated fixture DOM rendering only. Ordinary `plannerView()` calls omit the fourth argument and show no gust section. `+10 kn` replay is included as a fixture advisory. |
| AC5 Regression and evidence | Focused tests, typecheck, build and `npm test` recorded below. Ranking labels and normal stress counts unchanged on the same sustained fixture. |

## Before and after fixture result

Ordinary planner after loading a candidate cache, without the test-only fixture argument:

- Gust section: absent
- Selected card still shows the existing sustained-wind result

Fixture rendering of the same 10 kn sustained / 18 kn gust cache:

```
Gust exposure · fixture advisory
Peak sampled sustained wind 10.0 kn. Peak preceding-hour gust interval 18.0 kn.
Gust coverage 27/27 mapped cell-intervals · known · spatial mapped.
Gust timestamps are preceding-hour interval ends. Hourly output is not proof of independently resolved native maxima. Model issue time unknown. Native temporal resolution unknown. Retrieval 2026-12-13 00:00 UTC.
Independent sustained-wind +10 kn sensitivity · waves and gusts unchanged · Completed · Arrive 16:54 UTC · Peak sustained 20.0 kn. This is not a coherent severe-weather forecast.
Forecast advisory only. No vessel-specific gust threshold, safety clearance, probability of a safe passage, or heavy-weather equipment advice.
```

A separate 20 kn sustained fixture fails the independent `+10 kn` replay with `Wind limit · Leg …` and does not invent a stressed peak.

## Commands and results

Environment: Debian/Linux 6.12.120+ x86_64, Node v22.24.0, npm 10.9.9. `npm ci` completed with existing engine, deprecation and audit warnings. No live provider requests.

| Command | Result |
| --- | --- |
| `node --import tsx --test apps/web/test/ionian-forecast.test.ts apps/web/test/voyage-weather.test.ts apps/web/test/voyage-gust-exposure.test.ts apps/web/test/voyage-ui-forecast.test.ts` | 25 passed, 0 failed, 0 skipped |
| `npm run typecheck` | Passed |
| `npm run build` | Passed, with the existing Vite large-chunk warning |
| `npm test` | 855 passed, 0 failed, 8 skipped, 863 total, 230.5 s. The 8 skips are the existing Ionian “no route was returned” cases. |

Issue #10 reported a baseline of 845 passed / 8 skipped / 853 total on this SHA. This pass adds 10 focused tests.

## Limitations

- No live gust acquisition or display.
- Synthetic 2/3/5-day tests establish software bounds only. Native ICON resolution may coarsen beyond 78 h; hourly output is not independently resolved native maxima.
- Start, mid-leg and end nearest-cell samples do not prove complete within-leg spatial coverage. Incomplete mapping stays partial or unknown.
- Model run identity remains unknown unless a fixture supplies `model_run` / `run_id`.
- Independent implementation review and owner decision remain required. Live enablement needs a separate provider qualification.

## Implemented, verified, deferred, unverified

- Implemented and fixture-verified: candidate URL construction, optional gust parsing, cache compatibility, exposure adapter, isolated card, `+10 kn` fixture replay.
- Deferred: live acquisition, live display, cache migration, ranking or comfort use of gusts.
- Unverified: live 3-day and 5-day provider horizons, native gust resolution, Windows local checkout, Pi/onboard use.
