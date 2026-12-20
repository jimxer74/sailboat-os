# Software hazard register

## HAZ-WX-01 — Wrong or stale forecast applied to a passage

A stale cache, mixed run, changed corridor or simulated response could understate wind exposure during route selection. [#35](https://github.com/jimxer74/sailboat-os/issues/35) requires separate simulated storage, explicit injected transport, matching requests, cells, values and valid times, bounded retrieval skew, expiry and route invalidation. Retain the prior paired snapshot on interrupted refresh. Verify with the Active passage restart, corruption and isolation tests in `voyage-gust-advisory.test.ts` and the forecast cache tests. Unknown run identity and resolution remain limitations. Jani's bench decision is pending. Live use requires separate authorization.

## HAZ-WX-02 — Incomplete replay mistaken for safe passage

Sparse samples, handling delays, horizon edges and budget exhaustion can hide a peak or failed leg. [#35](https://github.com/jimxer74/sailboat-os/issues/35) requires sampled denominators, separate completion and coverage, explicit unknowns for unsupported handling and incomplete traces, and bounded series, lookup and replay work. Verify through `mvp-003b-retimed-resilience.test.ts` and `voyage-gust-exposure.test.ts` including the 960/961 boundary. Intersample occupancy and stationary exposure remain unknown. Jani's bench decision is pending. Route limits and deterministic alarms remain independent.
