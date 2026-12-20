# MVP-005B synthetic avoidance and contingency evidence

Refs #30. Stacked on accepted [MVP-005A PR #27](https://github.com/jimxer74/sailboat-os/pull/27) at `c66111c37e64d322eff17ff66bed6ca1a95d9011`. Its main baseline is `16e42f95db390c0f2191302e92ebbcc1b2500920`. Reproduce from the repository root:

```sh
node --import tsx --test apps/web/test/mvp-005a-*.test.ts apps/web/test/mvp-005b-*.test.ts
```

## Assessed avoidance options

All times are minutes on one synthetic clock, with decision minute zero. Arrival and duration are supplied fixture assumptions. They are reported as planned times even where weather is unknown. The experiment computes no ETA. Both options use the same parent limits of 30 kn sustained, 40 kn gust and 4 m significant wave height (Hs).

| Scenario | Option | Depart | Planned arrival | Wait | Passage duration | Planned elapsed | Sustained margin (kn) | Gust margin (kn) | Hs margin (m) | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Baseline | Original | 0 | 60 | 0 | 60 | 60 | +10 | +7 | +2 | Positive assessed margins |
| Baseline | Delayed | 60 | 120 | 60 | 60 | 120 | +13 | +14 | +2 | Positive assessed margins |
| +10 kn wind and gust | Original | 0 | 60 | 0 | 60 | 60 | 0 | −3 | +2 | Excluded by gust limit |
| +10 kn wind and gust | Delayed | 60 | 120 | 60 | 60 | 120 | +3 | +4 | +2 | Positive assessed margins |

The original samples 20 kn sustained and 33 kn gust in absolute minutes 0–60. Waiting one hour samples 17 kn and 26 kn in minutes 60–120. The gust margins under sensitivity are 40 − (33 + 10) = −3 kn and 40 − (26 + 10) = +4 kn. Translating the later interval to route-relative 0–60 translates its original gust end from 120 to 60 as well. A mismatched source window remains mismatched. Gaps and delays beyond the clock horizon leave exposure unknown. If every option breaches a limit, hits a limit, or lacks a complete required assessment, the comparison reports no established assessed option. Shorter time does not offset a breach. Susceptibility remains unassessed in every row.

## Separate contingency readiness

| Synthetic barrier | Status | Evidence or gap |
| --- | --- | --- |
| Steering fallback | Unavailable | Shared power failed |
| Communications | Unavailable | Same shared power failed |
| Refuge evidence | Available | Reviewed synthetic prerequisite |
| Conventional drogue | Unknown | Condition, attachment and crew evidence unresolved |
| Series drogue | Unknown | Applicability and procedure evidence unresolved |
| Sea anchor | Unknown | Condition and sea room unresolved |

The inventory uses direct prerequisite IDs with source, revision and review status. Prerequisite lists must contain an explicit, unique identifier in every slot. Sparse lists are rejected before readiness is assessed. An unreviewed prerequisite stays unknown. Known failures and unknown reasons are both retained. Restoring the shared dependency changes both readiness rows and leaves weather comparisons identical. Readiness is an evidence inventory and supplies no deficit credit, clearance, operational procedure or device advice.

## Scope and bounds

| Criterion | Evidence |
| --- | --- |
| AC1 | Shared hourly windows, conservative route-relative gust alignment, planned and elapsed timing, independently checked margin arithmetic, and a delayed option that improves the assessed stress result. |
| AC2 | Unchanged parent screening, known breaches and incomplete required metrics shown separately, at-limit status and unassessed susceptibility preserved. |
| AC3 | Six independent categories, shared dependency failure, missing and unreviewed prerequisites, and invariant avoidance results. |
| AC4 | Up to three options, 48 hourly windows within 48 hours, two fixed scenarios per route, and at most 48 mapped intervals per route, inside the parent's 64-interval limit. At most 144 mapping checks, 288 parent scenario interval evaluations and 864 interval margin comparisons. At most eight barriers, eight direct dependencies and 64 prerequisite lookups. Tests exercise gaps, malformed and oversized inputs, missing weather, determinism and input preservation. |
| AC5 | Focused and complete verification results are recorded in the stacked draft PR. |

This experiment uses predefined hourly options and one uniform weather series. Operational geography, vessel susceptibility, validated limits and procedures remain outside its evidence. Rollback consists of discarding the child branch only.
