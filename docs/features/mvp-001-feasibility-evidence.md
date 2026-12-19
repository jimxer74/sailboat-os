# MVP-001 — Synthetic voyage wind exposure

Refs #10. Baseline `16e42f95db390c0f2191302e92ebbcc1b2500920`. The prototype runs in the test harness and is absent from the running PWA.

## Reproduce the demonstration

From the repository root after installing the locked dependencies:

```sh
node --import tsx --test apps/web/test/mvp-001-*.test.ts
```

The first test prints the same text it asserts in the isolated DOM card.

```text
Simulation only — wind exposure
Baseline sustained wind peak: 20 kn. Synthetic sustained limit: 25 kn. Fixture margin: +5 kn.
Synthetic gust interval peak: 30 kn.
Gust coverage: 2/2 distinct mapped cell-intervals. Each value is a preceding-hour UTC maximum.
Synthetic sustained wind +10 kn: 30 kn sustained input. Input vs. synthetic limit margin: −5 kn. Gusts and waves held fixed.
Replay failed at leg 1: Wind limit.
Independent sensitivity check using synthetic data and limits. It provides no passage clearance.
```

## Verification trace

| Criterion | Evidence in the focused suite |
| --- | --- |
| AC1 | The existing planner produces a timed route with a leg crossing 07:00 UTC. Test fixture mapping assigns one synthetic cell to its segments. The pure adapter counts positive-duration overlap with the hours ending at 07:00 and 08:00, without smoothing their 24 and 30 kn maxima. Tests cover exact boundaries, zero-duration legs, deduplication and separate cell IDs. |
| AC2 | One extra call to the existing replay evaluates the same selected route and fails at leg 1 with the wind-limit reason. The 30 kn input and −5 kn margin come from the constant fixture, since failed replays do not return a peak. Route, options, weather, sidecar and ordinary stress results are checked before and after. |
| AC3 | A null reading produces 1/2 coverage and a partial 24 kn peak. Absent or malformed data produces unknown or invalid evidence. An unmapped segment makes route coverage incomplete even when all mapped intervals have readings. The existing forecast view consumes the exact legacy sustained-only format through an in-memory storage harness, performs no fetch or persistence on reload, and expires the snapshot at six hours. The sidecar stays in memory. |
| AC4 | A separate fixture supplies an explicit synthetic polar for both 20 and 30 kn. The completed adverse replay samples the same geometry from the same departure, reaches samples at different times and arrives earlier under that synthetic model. It retains the wave input. The missing-weather replay renders unknown with the first affected leg. |
| AC5 | A LinkeDOM assertion fixes the observable card text. Separate labels identify sustained wind, preceding-hour gust maxima, coverage, fixture margins and the replay result. The prototype presents no safety clearance, probability, vessel limits or equipment instructions. |
| AC6 | New files only under the issue's experimental source, test and evidence paths. The original workspace, production imports, route ranking, stress counts, alarms, caches, manifests and lockfile are outside the diff. |

The adapter accepts safe integer UTC milliseconds within the synthetic day of 19 December 2026, including midnight at the end of the day. It rejects more than 64 segments, 256 interval visits before deduplication, 256 sidecar readings, or cell identifiers longer than 64 characters. The fixture converts planner hours to whole milliseconds at the adapter boundary. These limits apply to the experiment.

The no-request assertions cover valid and expired reloads in the existing single-point forecast view. The experiment does not integrate with the production voyage planner cache. When a replay is unknown, the card labels the arithmetic margin as a comparison of the synthetic input with the fixture limit and marks the assessed passage exposure margin unavailable.

The cell mapping is a fixture assumption. Neither the output nor its coverage denominator establishes real spatial coverage, live provider support, an approved HR38 limit, or actual high-wind sailing performance. The prototype has no live weather, control, notification or deployment path. Windows work remains unreconciled and Pi and onboard validation remain open.

## Handoff

Cloud Codex implemented this in the cloud issue #10 task on branch `exp/10-mvp001-gust-exposure`. Local and provider prerequisites for production integration remain unresolved. Rollback is to discard the unmerged experiment branch.

Recommend proceeding to independent review of the prototype. The reviewer should verify the exact PR head, interval boundaries and spatial assumptions, the source of the failed replay's margin, fixed geometry with recalculated timing, presentation of unknowns, and an additions-only diff. Owner acceptance and any further investment decision remain separate.
