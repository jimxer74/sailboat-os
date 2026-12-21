# SailboatOS — architecture entry point

This is a navigation map, not a new architecture decision or permission to implement. Existing accepted contracts and ADRs remain authoritative; proposed drafts remain proposals.

- [Vision](VISION.md), [roadmap](ROADMAP.md), [development plan](docs/DEVELOPMENT_PLAN.md).
- [Current technical architecture](docs/architecture.md): TypeScript/Node, Signal K, boat profile, data quality, recorder, independent alarm engine, web UI; reuse existing modules and minimize shared-contract changes.
- [Voyage demo](docs/voyage-demo.md), [planner UI handover](docs/features/voyage-planning-ui-handover.md), [weather sources](docs/weather-data-sources.md): preserve route/forecast/cache contracts, source attribution and offline behavior.
- [Watchkeeper specification](docs/features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md), [phase 1](docs/features/watchkeeper-phase1.md): read-only, no operational control. Later autonomy research is not authorization.
- [Service](docs/service.md), [release/rollback](docs/release-and-rollback.md), [bench baseline](docs/bench-baseline.md).
- [Safety](SAFETY.md), [delivery](DELIVERY.md), [hazards](docs/governance/hazard-register.md).

DEV/PREVIEW/ONBOARD separation is a required target architecture; Preview isolation and delivery are not yet implemented or verified by this document. Do not use the existing Vite preview command (binds all interfaces on 8080) as proof of isolated Preview. Preserve existing operating service and data.
