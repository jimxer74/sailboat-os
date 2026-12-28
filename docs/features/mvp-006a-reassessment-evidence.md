# MVP-006A forecast-change-triggered voyage reassessment evidence

Issue: [#31](https://github.com/jimxer74/sailboat-os/issues/31)  
Parent PR: [#28](https://github.com/jimxer74/sailboat-os/pull/28)  
Owner authorization: [#3 comment](https://github.com/jimxer74/sailboat-os/issues/3#issuecomment-7882672417)  
Path claim: [#31 comment](https://github.com/jimxer74/sailboat-os/issues/31#issuecomment-7882686581)  
Branch: `exp/31-mvp006a-reassessment`  
Stacked draft PR target: `exp/25-mvp003b-retimed-resilience`  
Main: `16e42f95db390c0f2191302e92ebbcc1b2500920`  
Frozen parent: `e84d961a9f6112f7275f55c1fbd1a5da4c29b114` (`exp/25-mvp003b-retimed-resilience`)  
Implementation commit: `53035c2af7cef06f44995db8f873eda992418401`  
Evidence commit: `f1a5eb8fd53d7c76bb8219aef2c2ac2548643fc3`  
Child head: exact pushed SHA is recorded on the stacked draft PR.  
Maturity: prototype / fixture bench evidence only. Not live-provider, dockside or underway validation.

Original implementer: Cursor cloud agent, model Grok 4.7. Owner authorized a 3-engineering-hour ceiling including at most one corrective cycle. Effort and cost were not metered separately. Independent exact-head review remains required. The author does not self-approve.

## Follow-up to the independent review of 95985b7

The [six findings](https://github.com/jimxer74/sailboat-os/pull/33#issuecomment-8141395992) are covered by the owner-requested follow-up. Complete retimed sampling can require a different number of intervals. With the fixture polar extended to 60 kn, wind rising from 14 to 18 or 20 kn changes 9/9 to 10/10 or 11/11. Both comparisons show material deterioration. Sampled peaks can be compared, but differing denominators do not establish matched cell-hour gains. A gap in either revision still requires review.

Rejected updates report `not-assessed` and leave the prior decision to the caller. A replay gap retains earlier breaches as unresolved in the reason without assigning a current peak. A known model issue time cannot move backwards. The fingerprint includes the reference height, minimum period, night restrictions and rules midnight.

The legacy inputs `requireIntervalCoverage` and `thresholds.coverageIntervals` remain validated for compatibility and have no effect on classification. Any incomplete sampled window requires review, regardless of those settings.

Windows verification passed all 23 MVP-006A tests and 36 tests including MVP-003B and gust exposure. Typecheck and build passed with the existing Vite chunk-size warning. During a concurrent build, the first full suite reported one Signal K startup timeout. A standalone rerun of npm test passed 894 tests with 8 skips and zero failures.

## Initial corrective cycle by Codex

Starting head `3a2714e41690c355eb5a7a21bc52c5367ef6a095`. The [independent review](https://github.com/jimxer74/sailboat-os/pull/33#issuecomment-7882865917) identified hidden stress breaches, incomplete evidence, identity gaps and unbounded copying. This correction stays in the fixture bench.

The series ID and synthetic source must match. A distinct revision ID, greater sequence and strictly later retrieval are all required. Known model issue time must precede retrieval. The fingerprint includes the corridor origin, leg midpoints and endpoints, timing, propulsion, trip constraints, comfort settings and bounded polar data. The confirmed fix must equal the origin at departure. Replay currents are unsupported.

All six scenarios contribute to the decision. A new breach takes priority over a persistent one, then incomplete or incomparable evidence, material worsening, any smaller adverse change, and material improvement. Only a complete comparison without any of these findings can remain current. The trigger requests review and therefore stays on for unresolved breaches. Per-row breaches and coverage remain visible together. A failed wind, wave or deadline constraint supplies a reason without a fabricated peak.

The complete control fills the gust gap, removes the replay gap and relaxes unrelated synthetic stress limits. At a 24.1 kn limit, the sustained scenario crosses from 24 to 24.2 kn while baseline wind rises from 14 to 14.2 kn. At 30 kn the same change reduces margin. Separate controls verify 14 to 15 kn deterioration, 15 to 14 kn improvement and identical 14 kn revisions.

## Scope

Synthetic fixture comparison of two independently identified forecast snapshots on the accepted MVP-003B retimed replay. Ordinary live acquisition, planner UI, route solver, ranking, alarms, workflows and dependencies stay unchanged. Parent MVP-003B files and evidence documents were not modified. No unmerged sibling branch was imported.

Permitted paths used:

- `apps/web/src/experiments/mvp-006a/**`
- `apps/web/test/mvp-006a-reassessment.test.ts`
- `docs/features/mvp-006a-reassessment-evidence.md` (this file)

Rollback: discard child branch `exp/31-mvp006a-reassessment` only. Parent branch `exp/25-mvp003b-retimed-resilience` remains unchanged. Do not alter the owner workspace.

## Diffs

Incremental diff against frozen parent `e84d961a9f6112f7275f55c1fbd1a5da4c29b114` at evidence commit `f1a5eb8fd53d7c76bb8219aef2c2ac2548643fc3`: 8 files, 1360 insertions, 0 deletions.

Cumulative diff against `main` `16e42f95db390c0f2191302e92ebbcc1b2500920` at that evidence commit: 24 files, 3992 insertions, 13 deletions, including inherited MVP-002B/MVP-002D/MVP-003B files. Parent evidence documents remain unchanged.

The stacked draft PR records the exact child head after push. A later docs-only SHA note, if present, does not change parent files.

## Processing bounds

Work metrics are software budgets, not operational vessel limits. Comparison and validation work is counted and capped before `runRetimedResilience` is called.

| Limit | Value |
| --- | --- |
| Snapshots per comparison | 2 |
| Scenarios per snapshot | 6 |
| Scenario evaluations per comparison | ≤ 12 |
| Route legs | ≤ 64 |
| Fixture horizon | 48 h |
| Replay field-evaluation calls | ≤ 8,192 (`2 × 4,096`) |
| Gust assessments | ≤ 24 (`2 × 12`) |
| Gust copy entries | ≤ 23,040 (`2 × 11,520`) |
| Locate levels | ≤ 12 |
| Gust batch cells | ≤ 120 |
| Series entries per cell | ≤ 48 |
| Comparison/validation operations | ≤ 100,000 |

Neither entrypoint clones a snapshot. Before replay, each cell allows three value maps and up to four direction/period maps with at most 48 entries each, all within hours 0–47. Two snapshots therefore have at most 80,640 map entries, plus at most 11,520 gust quality rechecks. Fixture helpers copy only after validation. The parent perturbation copy budget is separate. Current and ensemble collections are rejected. The validation counter covers snapshot, leg and series checks. Geometry and performance checks have independent bounds of 64 legs and a 64 by 64 polar table.

## Fixture sequence

Caller synthetic limits: sustained wind 20 kn, sampled gust 40 kn, Hs 2 m, arrival 12 h, legacy interval flag false (ignored). Material-change thresholds: 1 kn, 1 kn, 0.2 m, 0.25 h, 1 interval. These are not HR38 operating limits and not a safety clearance.

Common UTC epoch: `2026-12-19T00:00:00.000Z`. Original retrieval `2026-12-18T22:00:00.000Z`. Model issue time remains `unknown`. Replay weather is a separately synthesized field, not the parsed gust fixture. Comparison starts from the caller-confirmed fixture fix at departure 06:00 UTC, not a projected endpoint.

The envelope describes the sampled passage time range only. Counts cannot identify a missing cell, a lost key or an affected timestamp. The parent reports partial spatial coverage even with 9/9 sampled intervals. A sampled peak can establish a breach with incomplete intervals, but cannot establish a pass or a comparable gust delta. Any sampled gap requires review, even if the caller does not require full interval coverage.

| Step | Revisions | Replay | Arrival h | Sustained kn | Gust kn | Hs m | Original gust | Retimed gust | Decision |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- | --- |
| 1 Original | `rev-1` seq 2 | met | 8.445316386846388 | 14 | 35 | 1.25 | partial / 35 / 7/9 | partial / 35 / 7/9 | `new-known-exceedance` in sustained stress, coverage incomplete |
| 2 Worsened wind | `rev-1` → `rev-2` | met | 7.746654562033133 | 24 | 35 | 1.25 | partial / 35 / 7/9 | partial / 35 / 9/9 | `new-known-exceedance`; prior plan `superseded` |
| 3 Coverage lost | `rev-1` → `rev-3` | met | 8.445316386846388 | 14 | unknown | 1.25 | unknown / — / 0/9 | unknown / — / 0/9 | `persistent-known-exceedance` in sustained stress, no gust delta |
| 4 Small wind increase | `rev-1` → `rev-2b` | met | 8.445316386846388 | 14.2 | 35 | 1.25 | partial / 35 / 7/9 | partial / 35 / 7/9 | `persistent-known-exceedance`, review required |
| 5 Duplicate | `rev-1` → `rev-1` | not run | — | — | — | — | — | — | rejected; no deltas |
| 5 Out-of-order | `rev-1` seq 2 → `rev-0` seq 1 | not run | — | — | — | — | — | — | rejected; no deltas |
| 6 Changed fix | `rev-1` → moved fix | not run | — | — | — | — | — | — | `new-baseline-required`; no splice |

Hand-checkable worsened deltas: sustained wind `24 − 14 = 10` kn, which exceeds the 20 kn synthetic limit; gust delta withheld due to incomplete prior coverage; Hs `1.25 − 1.25 = 0`; arrival `7.746654562033133 − 8.445316386846388 = −0.6986618248132546` h; retimed coverage `9 − 7 = 2` intervals. Original-schedule coverage stays `7/9` on both revisions. Retiming matters because the faster remaining passage finishes before the `08:00–09:00Z` gust gap, changing retimed coverage from `7/9` to `9/9` while the planned schedule geometry is unchanged. Sampled peak remains 35 kn. `row.status` is `met` on both completing baseline rows; that status is replay completion, not gust-coverage authority.

The original `7/9` partial window cannot pass. Nonzero manoeuvre delay keeps retimed gust exposure `unknown`.

## Acceptance trace

| Criterion | Result |
| --- | --- |
| AC1 Snapshots and comparison gates | Two synthetic snapshots share a stable series ID and carry distinct revisions, retrieval timestamps, revision ids, a 48 h validity window, unknown model issue time, separate replay-weather and gust-fixture provenance, and a common UTC midnight. Comparison requires matching route fingerprint, caller-confirmed fix, departure, units, frames and epoch. Older, duplicate and mismatched revisions are rejected without fabricated deltas. Changed fix or route geometry returns `new-baseline-required`. No new route solver. |
| AC2 Deterministic trigger | `runRetimedResilience` supplies baseline and the six-scenario matrix. Outcomes distinguish new known exceedance, reduced margin, material deterioration, material improvement, unavailable/invalid coverage and unchanged/nonmaterial updates. Missing or partial evidence cannot pass required constraints. No weighted safety score. Prior plan stays `superseded` or `outdated` when evidence changes. No route is selected or activated. |
| AC3 Fixture sequence | The table above is the hand-checkable sequence, including retiming evidence, coverage invalidation without a numeric gust delta, nonmaterial control, duplicate/out-of-order rejection and changed-fix new baseline. Review actions ask the skipper to rerun the planner or request a new baseline. They are not steering or departure instructions. No notification delivery or UI. |
| AC4 Bounds and adversarial tests | Bounds in the table above are enforced. Tests cover malformed timestamps, retrieval/issue-time confusion, missing evidence, incompatible epoch, changed fix/route, invalid limits/thresholds, budget exhaustion, oversized legs, manoeuvre-unknown exposure, deterministic repeats and input preservation. |
| AC5 Verification | Commands and actual results are below. Independent exact-head review remains required. |

## Initial corrective verification

The isolated Windows worktree passed all 17 focused tests, typecheck and build (existing Vite chunk-size warning). The full local suite passed 886 tests with 8 skips and zero failures. The last two focused controls for epoch mismatch and equal counts with different gaps were added after that suite started. Exact-head CI covers the final test file. See the draft PR for commit and run links.

## Original verification before correction

Environment: Linux 6.12.120+ x86_64, Node v22.24.0, npm 10.9.9. No live provider requests.

| Command | Result |
| --- | --- |
| `node --import tsx --test apps/web/test/mvp-006a-*.test.ts apps/web/test/mvp-003b-*.test.ts apps/web/test/ionian-forecast.test.ts apps/web/test/voyage-weather.test.ts apps/web/test/voyage-gust-exposure.test.ts apps/web/test/voyage-ui-forecast.test.ts` | 49 passed, 0 failed, 0 skipped |
| `npm run typecheck` | Passed |
| `npm run build` | Passed, with the existing Vite large-chunk warning |
| `npm test` | 879 passed, 0 failed, 8 skipped, 887 total, 232.0 s. The 8 skips are the existing Ionian “no route was returned” cases. |

`npm ci` reported existing engine warnings for Signal K packages that request Node >=24, plus existing deprecation and audit findings. Those warnings were not introduced by this slice.

## Limitations and preserved qualifications

- No live forecast download, background monitoring, production UI, alarm change, route export or automatic replanning.
- Synthetic fixture tests establish software comparison bounds only.
- `#19` / `#25` residual integration and safety requirements remain: sampled-cell/time-envelope evidence only; no continuous spatial coverage, native hourly resolution or exact gust-event time; replay weather remains separate from the parsed gust fixture; `row.status` is not gust coverage; unknown manoeuvre exposure stays unknown; retrieval time is not model issue time.
- Partial original coverage `7/9` is not a pass and not an all-clear.
- Independent exact-head review, owner acceptance, Windows reconciliation and separate production integration/release/live enablement remain mandatory.
- CI on a stacked pull request targeting `exp/25-mvp003b-retimed-resilience` depends on the existing workflow. Workflows were not edited.

## Implemented, verified, deferred, unverified

- Implemented and fixture-verified: synthetic snapshot identity and provenance, revision/geometry comparison gates, deterministic reassessment classification, retimed remaining-passage evidence, coverage-loss handling without fabricated gust deltas, processing bounds, and the AC3 control sequence.
- Deferred: live acquisition, persistent forecast history, production UI, notification delivery, automatic planner rerun.
- Unverified: live provider transport, native gust resolution, Pi/onboard use, independent exact-head review.

## Independent review request

Please review the exact stacked draft PR head against issue `#31` AC1–AC5, the frozen parent `e84d961a9f6112f7275f55c1fbd1a5da4c29b114`, and the new-file-only write scope. Do not merge, deploy or close `#31` from this slice.
