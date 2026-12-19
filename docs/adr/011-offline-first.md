# ADR-011 — No mandatory cloud runtime dependency

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Marine operation has intermittent internet; weather, external knowledge and remote delivery naturally depend on connectivity. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Cloud-first application; permanent online assumption; local-first with optional cached external inputs.

## Proposed decision

Core monitoring, recorder, state and deterministic/manual workflows local. Cache permitted external data with provenance, age and coverage. Explicit opt-in for cloud AI/sharing; controlled reconnect.

## Consequences and trade-offs

Resilient connectivity loss but data may become stale and forecasts unavailable; cache/licensing/updates require policy. No invented fresh forecast or hidden cloud fallback. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Disconnect WAN and AI, test local operation, expiry/gaps, reconnect/backoff, no mandatory external calls or unintended private data upload. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Revisit specific optional services when offline data licensing or availability changes, never core cloud dependence without explicit owner architecture/safety review. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
