# ADR-002 — Retain Node.js and TypeScript

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Existing npm workspaces, Signal K 2.38.0, shared TS packages, recorder using node:sqlite and web PWA. Existing code and tests have value. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Keep current minimum without pinning; rewrite in Python/Go/Rust; retain TS/Node with qualified pinned LTS and optional adapters.

## Proposed decision

Retain Node/TypeScript as primary core runtime. Qualify an exact supported LTS version and ARM64 dependencies per release (recorder docs require Node 22.13+). Python/other runtimes only for demonstrably useful isolated workloads.

## Consequences and trade-offs

Avoid rewrite and duplicate algorithms; Node event-loop and native dependency risks need measurement. Pinning requires deliberate maintenance and dependency review. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Reproducible npm ci/build/typecheck/tests on Windows/Linux/ARM64; verify serialport/BLE dependencies, SQLite and representative event-loop/load behavior; review dependency advisories. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Revisit for measured inability to meet timing/resource requirements or unsupported dependencies, after profiling and smaller mitigation. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
