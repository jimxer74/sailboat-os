# MVP-002D fixture gust readiness evidence

Issue: [#19](https://github.com/jimxer74/sailboat-os/issues/19)  
Parent PR: [#14](https://github.com/jimxer74/sailboat-os/pull/14)  
Stacked PR: [#21](https://github.com/jimxer74/sailboat-os/pull/21)  
Branch: `feat/19-mvp002d-gust-readiness`  
Main: `16e42f95db390c0f2191302e92ebbcc1b2500920`  
Accepted parent: `697b5bfd6f77f15badb487a7ffec60b89b94d27d` (`feat/13-mvp002b-gust-integration`)  
Reviewed child before this corrective pass: `1a58a849cc3d191d2158444be8f5146b79c5deae`  
Corrected child head: exact pushed SHA is recorded on PR #21.  
Maturity: prototype / fixture bench evidence only. Not live-provider, dockside or underway validation.

Implementer: Cursor cloud agent, session `bc-becdc565-205e-5b54-b060-10b11b68e32d`, model `grok-4.7-high-fast`. Owner authorized the original 2-hour pass and one additional 1-hour corrective pass. Effort and cost were not metered separately.

## Scope

Fixture-only production-integration readiness for ICON Global gusts. Live request URLs, live acquisition, ordinary PWA display, ranking, comfort, stress counts, alarms and vessel control stay unchanged. `docs/features/mvp-002b-gust-integration-evidence.md` was not modified.

Permitted paths used:

- `apps/web/src/ionian-forecast.ts`
- `apps/web/src/voyage-gust-exposure.ts`
- `apps/web/src/voyage-weather.ts`
- `apps/web/src/voyage-planner-view.ts`
- `apps/web/test/ionian-forecast.test.ts`
- `apps/web/test/voyage-gust-exposure.test.ts`
- `apps/web/test/voyage-weather.test.ts`
- `apps/web/test/voyage-ui-forecast.test.ts`
- `docs/features/mvp-002d-gust-readiness-evidence.md` (this file)

Rollback: discard child branch `feat/19-mvp002d-gust-readiness` only. Parent branch `feat/13-mvp002b-gust-integration` remains unchanged. Do not alter the owner workspace.

## Review findings 1–4

| Finding | Status |
| --- | --- |
| 1 Runtime input hardening | Closed for this fixture slice. Route, legs, endpoints, timing and arrival are prevalidated before nearest-cell scans. Malformed legs return `invalid` instead of throwing. Negative wind/wave values fail closed. Mismatched gust coordinates are isolated from the selected wind cell and do not change usable sustained/wave maps. |
| 2 Strict forecast-policy enforcement | Closed for this fixture slice. Canonical `https://api.open-meteo.com/v1/forecast` parsing rejects wrong host/path, model prefix/suffix, wrong units and duplicate `forecast_days`. Batch-wide source/horizon is checked before numeric gust display. Fail-closed presentation suppresses numeric gust claims. |
| 3 Nonvacuous regression evidence | Closed for this fixture slice. Arrival, track, ranking, stress and comfort outputs are asserted present before comparison. Ordinary refresh asserts the actual 5-day sustained-only URLs. Separate 2/3/5-day downloader and fixture-cache policy tests remain. |
| 4 Processing limits and forecast identity | Closed for this fixture slice. Visit ceiling restored to 960. Exact 960 succeeds; the 961st attempt fails closed. A previously supported non-hour-aligned route exceeds 360 visits. Interval keys use Forecast identity rather than rounded coordinates. |

## Diffs

Incremental corrective diff against reviewed child `1a58a849cc3d191d2158444be8f5146b79c5deae` before the evidence update: 7 files, 238 insertions, 71 deletions. `apps/web/src/voyage-weather.ts` was unchanged in the corrective pass.

Cumulative diff against accepted parent `697b5bfd6f77f15badb487a7ffec60b89b94d27d` before the evidence update: 9 files, 823 insertions, 59 deletions, including this evidence note from the first pass.

Cumulative diff against `main` `16e42f95db390c0f2191302e92ebbcc1b2500920` before the evidence update: 10 files, 1666 insertions, 13 deletions, including the unchanged parent evidence note.

## Processing bounds

Work metric is validation checks, nearest-cell comparisons, Forecast identity finds, identity remaps, O(1) gust lookups, executed interval visits and attempted interval visits. These are software budgets, not operational vessel limits.

Parent documentation recorded 86,400 nearest-cell lookups (`240 × 3 × 120`) and omitted the final `nearestGustSeries` scan plus `find`. Independent review therefore used a conservative 316,800 comparison bound.

Revised implementation reuses the selected Forecast identity after the initial nearest-cell scan. Later remapping does not rescan the batch. Gust lookup reads `forecast.gust` from that identity. Interval keys use the Forecast index, so nearby cells that collide under `toFixed(4)` remain distinct.

| Limit | Value |
| --- | --- |
| Planning horizon | 5 UTC days from forecast midnight |
| Route legs | 240 |
| Forecast batch cells | 120 |
| Gust/wind/wave series length | 120 |
| Interval visits | 5 × 24 × 8 = 960 |
| Initial nearest-cell comparisons | 240 × 3 × 120 = 86,400 |
| Identity finds | 240 × 3 × 120 = 86,400 |
| Combined comparison upper bound | 172,800 |
| Gust lookups | ≤ 960, each O(1) after identity reuse |
| Validation work | counted separately as `validationChecks` before scans |
| Timestamps | safe integer epoch milliseconds, 0…8640000000000000 |
| Coordinates | finite latitude −90…90 and longitude −180…180 |

Invalid, malformed or oversized input is rejected before nearest-cell iteration. A constructed non-hour-aligned route records exactly 960 executed visits and succeeds. The next attempt records `visitAttempts = 961`, leaves executed visits at 960, and fails closed. Sampled-cell/time-envelope maxima remain distinct from complete spatial or retimed route coverage.

## Horizon policy

Readiness is derived from exact canonical candidate URL metadata. Array length and retrieval time are not used.

| Request metadata | Fixture policy |
| --- | --- |
| Candidate URL, `forecast_days=2` | Qualified candidate support |
| Candidate URL, `forecast_days=3` | Qualified candidate support |
| Candidate URL, `forecast_days=5` | Research/fixture only |
| Missing, sustained-only, mixed-batch, or unknown horizon | Fail closed |

Two- and three-day output is not presented as guaranteed independently resolved native hourly maxima. Provider-reported gust timestamps remain preceding-hour interval ends. Longer-lead aggregation remains unresolved. Model issue time and native temporal resolution stay unknown unless established. Ordinary `parseBatch()` and live `forecastSources()` remain sustained-wind-only.

## Acceptance trace

| Criterion | Result |
| --- | --- |
| AC1 Provider-shaped horizon tests | Implemented and fixture-verified. Synthetic 48/72/120-slot arrays use `midnight + i × hour`. First midnight sentinel is excluded. Last supported interval is `[Day N 22:00Z, Day N 23:00Z]`. Final calendar hour is unknown. `22:30Z–23:30Z` covers 1/2 sampled cell-intervals. Trailing null, internal gaps, distinct cell/interval values and converted gust overflow isolation are tested. Previous `+1h` sidecar fixtures remain as labeled alternatives. |
| AC2 Processing budget and runtime hardening | Forecast identity reused. Validation, nearest scans, identity finds, remaps, gust lookups, executed visits and attempted visits are counted. Malformed routes, negative wind/wave values, mismatched gust cells and oversized batches fail closed or isolate gusts before attribution. |
| AC3 Forecast policy and provenance | Canonical source metadata selects 2/3-day qualified candidate, 5-day research/fixture, or fail-closed. Fixture card shows Open-Meteo, DWD and CC BY 4.0, and labels synthetic/modified data. Ordinary live path stays gust-free. |
| AC4 Regression and verification | Ordinary standard and custom legacy caches load. Candidate caches stay rejected on the ordinary path. Ordinary refresh requests exact 5-day sustained-only URLs. 2/3/5-day downloader and fixture-cache policy paths are tested separately. Ranking, arrival, track, comfort and stress outcomes are asserted nonvacuously. |

## Commands and results

Environment: Linux 6.12.120+ x86_64, Node v22.24.0, npm 10.9.9. No live provider requests.

| Command | Result |
| --- | --- |
| `node --import tsx --test apps/web/test/ionian-forecast.test.ts apps/web/test/voyage-weather.test.ts apps/web/test/voyage-gust-exposure.test.ts apps/web/test/voyage-ui-forecast.test.ts` | 34 passed, 0 failed, 0 skipped |
| `npm run typecheck` | Passed |
| `npm run build` | Passed, with the existing Vite large-chunk warning |
| `npm test` | 864 passed, 0 failed, 8 skipped, 872 total, 225.8 s. The 8 skips are the existing Ionian “no route was returned” cases. |

`npm ci` reported existing engine warnings for Signal K packages that request Node >=24, plus existing deprecation and audit findings. Those warnings were not introduced by this slice.

## Limitations

- No live gust acquisition or display.
- Synthetic provider-shaped tests establish software interval bounds only.
- Two- and three-day candidate support is not a native-hourly guarantee.
- Five-day gust output remains research/fixture only.
- Sampled start/mid/end cells do not prove complete within-leg spatial coverage, occupancy or retimed exposure.
- Legacy sustained-wind parsing can still retain an overflow timestamp in the wind Map. That timestamp is not claimed as valid weather data. The gust parser isolates the overflow and leaves usable sustained wind and wave readings available.
- Continuity uses a 1e-9 hour tolerance rather than bitwise `===` so ordinary floating route times remain assessable.
- Route legs expose `endPoint` only; start geometry is the previous leg endpoint or the demo origin `{ row: 0, lane: 4 }`.
- Model run identity remains unknown unless a fixture supplies it.
- Independent exact-head review and owner decision remain required.
- Windows reconciliation remains outstanding.
- CI on a stacked pull request targeting `feat/13-mvp002b-gust-integration` depends on the existing workflow, which triggers on `push` and `pull_request`. Actual check status is reported on the pull request. Workflows were not edited.

## Implemented, verified, deferred, unverified

- Implemented and fixture-verified: provider-shaped horizon tests, identity-reuse processing bounds, fail-closed input checks, canonical fixture horizon policy, attribution on the fixture card, ordinary cache isolation, 960/961 visit boundary.
- Deferred: live acquisition, live display, cache migration, ranking or comfort use of gusts, production enablement.
- Unverified: live provider transport in this pass, native gust resolution, Windows local checkout, Pi/onboard use.
