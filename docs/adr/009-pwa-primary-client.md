# ADR-009 — PWA primary user interface

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Existing TypeScript/Vite PWA, MapLibre/PMTiles, local HTTP/HTTPS and client-side computation support phones/tablets/laptop. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Native apps per platform; replace frontend framework; retain PWA with server-owned durable state.

## Proposed decision

Retain local PWA as main interface, browser for maps/rendering/light interactions, server for accepted plans and continuous tasks. Use authenticated local APIs and validated event streams; optional voice as separate interface.

## Consequences and trade-offs

Cross-platform and low maintenance; browser background/sound/TLS limitations affect UX and delivery. Cached shell is not live data; no reliance on browser for alarms. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Test local offline/cache freshness, client disconnect/reconnect, phone/tablet/desktop, TLS/auth, stale/simulated labels, notification delivery limitations and existing route UI parity. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Revisit native companion only if measured platform restrictions make an important workflow unreliable. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
