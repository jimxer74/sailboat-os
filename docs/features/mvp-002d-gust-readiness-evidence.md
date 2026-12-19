# MVP-002D fixture gust readiness evidence

Issue: [#19](https://github.com/jimxer74/sailboat-os/issues/19)  
Parent PR: [#14](https://github.com/jimxer74/sailboat-os/pull/14)  
Branch: `feat/19-mvp002d-gust-readiness`  
Main: `16e42f95db390c0f2191302e92ebbcc1b2500920`  
Accepted parent: `697b5bfd6f77f15badb487a7ffec60b89b94d27d` (`feat/13-mvp002b-gust-integration`)  
Implementation commit: `8f31731dda3a328e6218f789a23533b6c18a26a4`  
Child head: exact pushed SHA is recorded on the stacked pull request against this branch.  
Maturity: prototype / fixture bench evidence only. Not live-provider, dockside or underway validation.

Implementer: Cursor cloud agent, session `bc-becdc565-205e-5b54-b060-10b11b68e32d`, model `grok-4.7-high-fast`. Owner authorized Grok for this isolated pass. Effort and cost were not metered separately. Authorized ceiling: 2 engineering hours.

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

## Incremental diff against parent `697b5bfd6f77f15badb487a7ffec60b89b94d27d`

Implementation commit only:

| Path | Insertions | Deletions |
| --- | --- | --- |
| `apps/web/src/ionian-forecast.ts` | 25 | 0 |
| `apps/web/src/voyage-gust-exposure.ts` | 117 | 40 |
| `apps/web/src/voyage-planner-view.ts` | 16 | 4 |
| `apps/web/src/voyage-weather.ts` | 7 | 2 |
| `apps/web/test/ionian-forecast.test.ts` | 81 | 1 |
| `apps/web/test/voyage-gust-exposure.test.ts` | 155 | 1 |
| `apps/web/test/voyage-ui-forecast.test.ts` | 91 | 1 |
| `apps/web/test/voyage-weather.test.ts` | 26 | 0 |

`git diff --stat 697b5bfd6f77f15badb487a7ffec60b89b94d27d` at the implementation commit: 8 files, 518 insertions, 49 deletions. The evidence note is additional in the child head.

## Cumulative diff against main `16e42f95db390c0f2191302e92ebbcc1b2500920`

Includes accepted MVP-002B parent work plus this slice. At the implementation commit: 9 files, 1371 insertions, 13 deletions, including the unchanged parent evidence note `docs/features/mvp-002b-gust-integration-evidence.md`. The child evidence note is additional on the pushed head.

## Processing bounds

Work metric is nearest-cell comparisons, Forecast identity finds, identity remaps, O(1) gust lookups and interval visits. These are software budgets, not operational vessel limits.

Parent documentation recorded 86,400 nearest-cell lookups (`240 × 3 × 120`) and omitted the final `nearestGustSeries` scan plus `find`. Independent review therefore used a conservative 316,800 comparison bound.

Revised implementation reuses the selected Forecast identity after the initial nearest-cell scan. Later remapping does not rescan the batch. Gust lookup reads `forecast.gust` from that identity.

| Limit | Value |
| --- | --- |
| Planning horizon | 5 UTC days from forecast midnight |
| Route legs | 240 |
| Forecast batch cells | 120 |
| Gust/wind/wave series length | 120 |
| Interval visits | 5 × 24 × 3 = 360 |
| Initial nearest-cell comparisons | 240 × 3 × 120 = 86,400 |
| Identity finds | 240 × 3 × 120 = 86,400 |
| Combined comparison upper bound | 172,800 |
| Gust lookups | ≤ 360, each O(1) after identity reuse |
| Timestamps | safe integer epoch milliseconds, 0…8640000000000000 |
| Coordinates | finite latitude −90…90 and longitude −180…180 |

Invalid, malformed or oversized input is rejected before nearest-cell iteration. Visit exhaustion is tested with a constructed multi-cell route whose instrumented visit count exceeds 360. Sampled-cell/time-envelope maxima remain distinct from complete spatial or retimed route coverage.

## Horizon policy

Readiness is derived from exact `forecast_days` and the approved candidate source URL. Array length and retrieval time are not used.

| Request metadata | Fixture policy |
| --- | --- |
| Candidate URL, `forecast_days=2` | Qualified candidate support |
| Candidate URL, `forecast_days=3` | Qualified candidate support |
| Candidate URL, `forecast_days=5` | Research/fixture only |
| Missing, sustained-only, or unknown horizon | Fail closed |

Two- and three-day output is not presented as guaranteed independently resolved native hourly maxima. Provider-reported gust timestamps remain preceding-hour interval ends. Longer-lead aggregation remains unresolved. Model issue time and native temporal resolution stay unknown unless established. Ordinary `parseBatch()` and live `forecastSources()` remain sustained-wind-only.

## Acceptance trace

| Criterion | Result |
| --- | --- |
| AC1 Provider-shaped horizon tests | Implemented and fixture-verified. Synthetic 48/72/120-slot arrays use `midnight + i × hour`. First midnight sentinel is excluded. Last supported interval is `[Day N 22:00Z, Day N 23:00Z]`. Final calendar hour is unknown. `22:30Z–23:30Z` covers 1/2 sampled cell-intervals. Trailing null, internal gaps, distinct cell/interval values and converted gust overflow isolation are tested. Previous `+1h` sidecar fixtures remain as labeled alternatives. |
| AC2 Processing budget and runtime hardening | Forecast identity reused. All nearest scans, identity finds, remaps, gust lookups and visits are counted. Malformed coordinates, gust keys, arrival mismatch and oversized batches fail closed before iteration. Exhaustion test records visits above the bound. |
| AC3 Forecast policy and provenance | Exact source metadata selects 2/3-day qualified candidate, 5-day research/fixture, or fail-closed. Fixture card shows Open-Meteo, DWD and CC BY 4.0, and labels synthetic/modified data. Ordinary live path stays gust-free. |
| AC4 Regression and verification | Ordinary standard and custom legacy caches load. Candidate caches stay rejected on the ordinary path. 2/3/5-day live downloads request no gusts. Ranking, arrival, track, comfort and stress outcomes remain asserted. Commands and results below. |

## Commands and results

Environment: Linux 6.12.120+ x86_64, Node v22.24.0, npm 10.9.9. No live provider requests.

| Command | Result |
| --- | --- |
| `node --import tsx --test apps/web/test/ionian-forecast.test.ts apps/web/test/voyage-weather.test.ts apps/web/test/voyage-gust-exposure.test.ts apps/web/test/voyage-ui-forecast.test.ts` | 34 passed, 0 failed, 0 skipped |
| `npm run typecheck` | Passed |
| `npm run build` | Passed, with the existing Vite large-chunk warning |
| `npm test` | 864 passed, 0 failed, 8 skipped, 872 total, 230.6 s. The 8 skips are the existing Ionian “no route was returned” cases. |

`npm ci` reported existing engine warnings for Signal K packages that request Node >=24, plus existing deprecation and audit findings. Those warnings were not introduced by this slice.

## Limitations

- No live gust acquisition or display.
- Synthetic provider-shaped tests establish software interval bounds only.
- Two- and three-day candidate support is not a native-hourly guarantee.
- Five-day gust output remains research/fixture only.
- Sampled start/mid/end cells do not prove complete within-leg spatial coverage, occupancy or retimed exposure.
- Model run identity remains unknown unless a fixture supplies it.
- Independent exact-head review and owner decision remain required.
- Windows reconciliation remains outstanding.
- CI on a stacked pull request targeting `feat/13-mvp002b-gust-integration` depends on the existing workflow, which triggers on `push` and `pull_request`. Actual check status is reported on the pull request. Workflows were not edited.

## Implemented, verified, deferred, unverified

- Implemented and fixture-verified: provider-shaped horizon tests, identity-reuse processing bounds, fail-closed input checks, fixture horizon policy, attribution on the fixture card, ordinary cache isolation.
- Deferred: live acquisition, live display, cache migration, ranking or comfort use of gusts, production enablement.
- Unverified: live provider transport in this pass, native gust resolution, Windows local checkout, Pi/onboard use.
