# MVP-003B retimed weather resilience and gust exposure evidence

Issue: [#25](https://github.com/jimxer74/sailboat-os/issues/25)  
Parent PR: [#21](https://github.com/jimxer74/sailboat-os/pull/21)  
Reference-only sibling: [#17](https://github.com/jimxer74/sailboat-os/pull/17)  
Branch: `exp/25-mvp003b-retimed-resilience`  
Main: `16e42f95db390c0f2191302e92ebbcc1b2500920`  
Frozen ancestor: `697b5bfd6f77f15badb487a7ffec60b89b94d27d` (`feat/13-mvp002b-gust-integration`)  
Accepted parent: `8d7b53d014c1e972f93607083ca683c9822887b5` (`feat/19-mvp002d-gust-readiness`)  
Child head: exact pushed SHA is recorded on the stacked draft PR.  
Maturity: prototype / fixture bench evidence only. Not live-provider, dockside or underway validation.

Implementer: Cursor cloud agent, session `bc-418534ab-2065-5776-9f73-c2edc330440e`, model `grok-4.7-high-fast`. Owner authorized a 3-engineering-hour ceiling including at most one corrective cycle. Effort and cost were not metered separately.

## Scope

Fixture integration of retimed weather-resilience replay and gust exposure. Ordinary live acquisition, ordinary `parseBatch()`, planner UI, route solver, ranking, comfort, alarms, workflows and dependencies stay unchanged. Parent evidence documents were not modified. MVP-003A / PR #17 was inspected only as a scenario-contract reference; nothing was merged, cherry-picked or imported from that sibling branch.

Permitted paths used:

- `apps/web/src/voyage-gust-exposure.ts`
- `apps/web/src/ionian-forecast.ts`
- `apps/web/src/voyage-robustness.ts`
- `apps/web/test/voyage-gust-exposure.test.ts`
- `apps/web/test/ionian-forecast.test.ts`
- `apps/web/src/experiments/mvp-003b/**`
- `apps/web/test/mvp-003b-retimed-resilience.test.ts`
- `docs/features/mvp-003b-retimed-resilience-evidence.md` (this file)

Rollback: discard child branch `exp/25-mvp003b-retimed-resilience` only. Parent branch `feat/19-mvp002d-gust-readiness` remains unchanged. Do not alter the owner workspace.

## Diffs

Incremental diff against accepted parent `8d7b53d014c1e972f93607083ca683c9822887b5`: 10 files, 774 insertions, 37 deletions, including this evidence note.

Cumulative diff against `main` `16e42f95db390c0f2191302e92ebbcc1b2500920`: 16 files, 2404 insertions, 13 deletions, including inherited MVP-002B/MVP-002D files. Parent evidence documents remain unchanged.

## Processing bounds

Work metrics are software budgets, not operational vessel limits.

### AC1 gust exposure

The identity scan now returns the owning forecast index. The previous uncounted `batch.indexOf` rescan is gone. `sequentialVisitWorstCase` is removed. Series-entry validation is counted separately. Attempted and executed interval visits remain distinct. The exact 960 / 961 pre-deduplication boundary and the earlier `> 360` non-hour-aligned fixture are preserved.

| Limit | Value |
| --- | --- |
| Planning horizon | 5 UTC days from forecast midnight |
| Route legs | 240 |
| Forecast batch cells | 120 |
| Gust/wind/wave series length | 120 |
| Interval visits | 5 × 24 × 8 = 960 |
| Initial nearest-cell comparisons | 240 × 3 × 120 = 86,400 |
| Identity finds, returning index | 240 × 3 × 120 = 86,400 |
| Combined comparison upper bound | 172,800 |
| Series-entry validation | 120 × 3 × 120 = 43,200 |
| Gust lookups | ≤ 960, each O(1) after identity reuse |
| Timestamps | safe integer epoch milliseconds, 0…8640000000000000 |

A constructed non-hour-aligned route records exactly 960 executed visits and succeeds. The next attempt records `visitAttempts = 961`, leaves executed visits at 960, and fails closed. Route epoch/horizon checks run for every leg before nearest-cell scans.

### AC4 MVP-003B fixture bench

| Limit | Value |
| --- | --- |
| Scenarios | 6 |
| Fixture horizon | 48 h / 48 provider-shaped slots |
| Legs | 64 |
| Parent gust batch / series / visit caps | 120 / 120 / 960 |
| Replay field-evaluation calls | 4,096 across scenarios |
| Gust assessments | ≤ 12 (original schedule plus retimed window per scenario) |
| Aggregate nearest-cell comparisons | ≤ 12 × 64 × 3 × 120 = 276,480 |
| Aggregate identity finds | ≤ 276,480 |
| Aggregate series-entry checks | ≤ 12 × 43,200 = 518,400 |

Malformed or oversized inputs are rejected before replay sampling. Budget exhaustion throws without fabricated arrival or gust metrics. This fixture run recorded 279 replay field calls.

## Scenario comparison

Independent sensitivity assumptions, not likelihoods or coherent meteorological events. Same initial departure 06:00 UTC, corridor and sail propulsion. Arrival is decimal UTC hours. Gust columns are sampled-cell/time-envelope evidence. Original-schedule and retimed windows are distinct. Incomplete replay omits complete arrival and retimed peak.

| Scenario | Replay | Arrival | Sustained kn | Hs m | Original gust | Retimed gust | First issue |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| Baseline | Completed | 8.45 | 14.00 | 1.25 | partial / 35 / 7/9 | partial / 35 / 7/9 / complete | |
| Sustained wind +10 kn | Completed | 7.75 | 24.00 | 1.25 | partial / 35 / 7/9 | partial / 35 / 9/9 / complete | |
| Gust +10 kn | Completed | 8.45 | 14.00 | 1.25 | partial / 45 / 7/9 | partial / 45 / 7/9 / complete | |
| Sustained +10 kn and gust +10 kn | Completed | 7.75 | 24.00 | 1.25 | partial / 45 / 7/9 | partial / 45 / 9/9 / complete | |
| Wave height Hs +1 m | Failed | — | — | — | partial / 35 / 7/9 | failed / — / incomplete | Wave limit, leg 1 |
| Weather 3 h earlier | Unknown | — | — | — | partial / 38 / 9/9 | unknown / — / 6/6 / incomplete | Coverage gap, leg 8 |

Gust-only perturbation leaves sailing performance and leg timing equal to baseline. Combined sustained+gust uses each offset once. The earlier scenario shifts forecast validity lookup by 3 hours and does not change actual passage travel time. Faster sustained retiming avoids the 08:00–09:00Z gust gap, changing retimed coverage from 7/9 to 9/9 while the original planned schedule remains 7/9. Sampled cells on the completed baseline/gust traces are `[1, 4, 7, 10, 13, 16, 19]`.

A completing Hs control with 0.5 m waves records peak Hs 1.5 m after the +1 m perturbation. Missing gust values remain unknown and are never coerced to zero.

## Acceptance trace

| Criterion | Result |
| --- | --- |
| AC1 Accounting, identity, runtime validation | Identity scan returns the owning index. Comparison bound is 172,800. Series-entry checks are bounded and counted. Distinct nearby cells sharing a rounded coordinate key are both sampled, keep distinct values, and preserve later-tie nearest-cell selection. A sampled mismatched gust cell returns `invalid` with no peak; the matching cell is the positive control. Retrieval and quality consistency are enforced. Fixture integration binds the exact expected candidate source. Ordinary `parseBatch()` is unchanged. Legacy sustained-wind overflow timestamps remain an explicit limitation. |
| AC2 Retimed resilience | `replayRoute` / `evaluateLeg` are reused. Opt-in `replayRouteWithTrace` exposes retimed leg windows. Default replay shape, callers and stress counts stay unchanged. Gust exposure uses scenario-specific retimed windows. Incomplete replay does not fabricate a complete arrival or gust peak. |
| AC3 Fixture and comparison table | Reproducible 48-slot two-day provider-shaped fixture with 21 sea cells, distinct interval gusts and a coverage gap. Exact timestamps, cell IDs, coverage, peaks, gust-only timing equality, combined offsets, 3 h lookup shift and failed/unknown controls are tested. Ordinary default replay remains unchanged. |
| AC4 Budgets | Inputs and work are bounded before scans. Oversized legs, horizon and field-call exhaustion fail closed. Zero live provider requests. |
| AC5 Verification | Commands and actual results are below. Independent exact-head review remains required. |

## Commands and results

Environment: Linux 6.12.120+ x86_64, Node v22.24.0, npm 10.9.9. No live provider requests.

| Command | Result |
| --- | --- |
| `node --import tsx --test apps/web/test/ionian-forecast.test.ts apps/web/test/voyage-gust-exposure.test.ts apps/web/test/mvp-003b-*.test.ts apps/web/test/voyage-weather.test.ts apps/web/test/voyage-ui-forecast.test.ts` | 40 passed, 0 failed, 0 skipped |
| `npm run typecheck` | Passed |
| `npm run build` | Passed, with the existing Vite large-chunk warning |
| `npm test` | 870 passed, 0 failed, 8 skipped, 878 total, 234.0 s. The 8 skips are the existing Ionian “no route was returned” cases. |

`npm ci` reported existing engine warnings for Signal K packages that request Node >=24, plus existing deprecation and audit findings. Those warnings were not introduced by this slice.

## Limitations

- No live gust acquisition or display, and no UI hookup for this matrix.
- Synthetic provider-shaped tests establish software interval bounds only.
- Two- and three-day candidate support is not a native-hourly guarantee.
- Five-day gust output remains research/fixture only.
- Sampled start/mid/end cells do not prove complete within-leg spatial coverage or exact gust-event timing.
- Legacy sustained-wind parsing can still retain an overflow timestamp in the wind Map. That timestamp is not claimed as valid weather data.
- Independent exact-head review and owner decision remain required.
- Windows reconciliation remains outstanding.
- CI on a stacked pull request targeting `feat/19-mvp002d-gust-readiness` depends on the existing workflow. Workflows were not edited.

## Implemented, verified, deferred, unverified

- Implemented and fixture-verified: AC1 accounting/identity/runtime corrections, opt-in retimed leg trace, six-scenario retimed gust matrix, two-day fixture, comparison table, processing budgets.
- Deferred: live acquisition, live display, production UI integration, ranking or comfort use of gusts.
- Unverified: live provider transport in this pass, native gust resolution, Windows local checkout, Pi/onboard use.
