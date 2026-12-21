# Software hazard register

## HAZ-PREVIEW-01 — Experimental software reaches operational systems

[#49](https://github.com/jimxer74/sailboat-os/issues/49) uses a standalone entry point, dedicated Edge profile and loopback static server. No Signal K, credentials, operational charts, alerts, remote control, service worker or proxy routes. Verify denied destinations, old workers, host checks, offline reload and rollback with scripts/preview. HAZ-WX-01 applies. Preview supports the #16 public example only, with one approved acquisition per profile, 231 observed maximum weighted units and no gusts. External quota, profile reset, model uncertainty and human reliance remain risks. Initial isolation requires independent review and owner acceptance.

## HAZ-WX-01 — Wrong or stale forecast applied to a passage

[#41 ordinary planner](https://github.com/jimxer74/sailboat-os/issues/41) keeps gust acquisition disabled in code pending #16 and explicit approval. The provider adapter bounds requests and response sizes, checks each source, time, cell and requested layer, separates storage from simulation and revalidates the last fresh matching pair on reuse. See `voyage-planner-weather.test.ts` for closed-gate, offline, cancellation, corruption, interruption and expiry checks. Provider access and entitlement remain unverified.

[#39 MapLibre](https://github.com/jimxer74/sailboat-os/issues/39) adds isolated injected storage bound to corridor samples and requested weather layers. Abort before publishing late data. Check fresh pair retention, interrupted refresh, expiry, corrupt input and no offline transport in `voyage-wizard-gust.test.ts`. Unmodified builds cannot activate the bench from stored data or a URL.

A stale cache, mixed run, changed corridor or simulated response could understate wind exposure during route selection. [#35](https://github.com/jimxer74/sailboat-os/issues/35) requires separate simulated storage, explicit injected transport, matching requests, cells, values and valid times, bounded retrieval skew, expiry and route invalidation. Retain the prior paired snapshot on interrupted refresh. See [Active passage evidence on #36](https://github.com/jimxer74/sailboat-os/pull/36#issuecomment-7904944579) for the separate demo configuration. Unknown run identity and resolution remain limitations. Jani's bench decision is pending. Live use requires separate authorization.

## HAZ-WX-02 — Incomplete replay mistaken for safe passage

[#39 MapLibre](https://github.com/jimxer74/sailboat-os/issues/39) binds option IDs to engine routes and the same plan’s replay context. Check route selection, ETA, weather parity, unsupported windows, handling delays and date invalidation in `voyage-wizard-gust.test.ts`. No gust input to ranking, limits or the comfort score.

[#41 ordinary planner](https://github.com/jimxer74/sailboat-os/issues/41) requires the selected route’s replay context, matching sampling grid and UTC day. Preserve partial coverage, missing intervals and the +47 h final interval end. Check default layers and retimed comparisons in `voyage-planner-weather.test.ts`. Unsupported handling and departure windows remain unqualified.

Sparse samples, handling delays, horizon edges and budget exhaustion can hide a peak or failed leg. [#35](https://github.com/jimxer74/sailboat-os/issues/35) requires sampled denominators, separate completion and coverage, explicit unknowns for unsupported handling and incomplete traces, and bounded series, lookup and replay work. Verify through `mvp-003b-retimed-resilience.test.ts` and `voyage-gust-exposure.test.ts` including the 960/961 boundary. Intersample occupancy and stationary exposure remain unknown. Jani's bench decision is pending. Route limits and deterministic alarms remain independent.
