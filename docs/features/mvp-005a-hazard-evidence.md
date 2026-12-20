# MVP-005A synthetic voyage hazard screening

Refs #26. Baseline `16e42f95db390c0f2191302e92ebbcc1b2500920`. Reproduce the deterministic comparison from the repository root:

```sh
node --import tsx --test apps/web/test/mvp-005a-*.test.ts
```

## Evidence card

| Synthetic scenario | Passage time | Sustained margin (kn) | Gust margin (kn) | Hs margin (m) | Assessed constraints | Vessel susceptibility |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Baseline, fast | 60 min | +10 | +7 | +2 | Positive assessed margins | Unassessed |
| Baseline, slow | 120 min | +13 | +14 | +2 | Positive assessed margins | Unassessed |
| Adverse +10 kn, fast | 60 min | 0 | −3 | +2 | Excluded by assessed gust limit | Unassessed |
| Adverse +10 kn, slow | 120 min | +3 | +4 | +2 | Positive assessed margins | Unassessed |

The independent fixture limits are 30 kn sustained, 40 kn gust and 4 m Hs. On the fast passage the stressed gust input is 33 + 10 = 43 kn, so the margin is 40 − 43 = −3 kn. The sustained input reaches its limit, 30 − (20 + 10) = 0 kn. The sensitivity changes the supplied wind values once. Hs and the supplied passage times stay fixed. No routing, interpolation or physical forecast is inferred. Travel time does not offset a breach.

Inputs explicitly distinguish environmental quantities from passage intervals, data coverage, source and revision. The gust value describes a preceding-hour maximum. This fixture requires exact coincidence of that hour and the exposure interval before making a comparison. Partial overlap stays unknown because the hour's maximum could have occurred outside the exposure interval. A sampled exceedance can be established under partial coverage when its own input is comparable. An otherwise positive partial margin cannot establish a passing whole-passage assessment. Resilience is a separate evidence record. A synthetic bench note on the slower case carries no credit against limits or susceptibility gaps.

## Sea-state reference

For an intrinsic peak period of 8 s, 200 m depth and explicit zero current, the deep-water approximation gives 9.81 × 8² / (2π) = 99.92384 m. Hs of 2 m yields Hs/L ≈ 0.020015. The approximation requires depth at least half the calculated wavelength and supported intrinsic period and zero-current inputs. Missing depth, current or period, a different period definition, or shallower water leaves dispersion applicability unassessed. Hs is significant wave height. Relative wave-from direction uses true water-relative heading, so 170° from and 350° heading yield following waves at 180°. The aft-quarter label is geometric, without a hazard threshold.

Knockdown, capsize, broaching, pitchpole, severe rolling, and structural, rig or steering overload are possible mechanisms. Each identifies its relevant interval evidence and missing vessel susceptibility variables. The model establishes no event probability, dynamic response, advice or safety clearance.

## Acceptance and bounds

| Criterion | Evidence |
| --- | --- |
| AC1 | Bounded synthetic interval input includes quality, source, revision, units and frames. Optional period, depth, current, wave-from, heading and water speed remain explicit. Reviewed fixture limits are checked independently for applicability. |
| AC2 | Baseline and +10 kn sensitivity use independent L−x margins. Tests cover positive, zero, negative, missing and partial assessments. A partial observed breach remains visible. |
| AC3 | Deep-water wavelength and relative Hs match the hand reference. Tests exercise direction and unsupported applicability. Mechanisms remain unassessed for vessel susceptibility. |
| AC4 | Faster stress case is excluded and slower retains assessed margins with unknown susceptibility. Tests check missing gust and period/direction, incompatible units/frames, invalid numerics, partial and gapped coverage and deterministic outputs. |
| AC5 | Maximum three routes, two fixed scenarios per route, 64 intervals per route, 48 hours and eight input limit records with unique supported metric IDs. The upper bound is 384 scenario interval evaluations and 1,152 interval margin comparisons. Structural invalidity rejects before screening. Numerical ingestion ranges bound the fixture and carry no vessel-safety meaning. Exact test evidence is in the draft PR. |

Rollback consists of discarding the isolated, unmerged branch. Independent review should verify the margin vector, partial evidence behavior, applicability guards, mechanism wording, and additions-only scope.
