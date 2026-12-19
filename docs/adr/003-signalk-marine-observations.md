# ADR-003 — Signal K marine observation boundary

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Signal K already integrates marine observations; alarms and recorder subscribe directly. Higher-level app events have different semantics. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Use direct protocol adapters in each feature; put all events into Signal K; retain Signal K for observations and separate typed domain events.

## Proposed decision

Retain Signal K as marine observation integration bus, with source/quality/time provenance. Separate application events from marine data and keep direct independent alarm/recorder paths. No publishing vessel commands.

## Consequences and trade-offs

Reuse ecosystem and preserve read-only boundary; Signal K remains shared dependency. Do not confuse inferred advice with sensor data. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Replay and live-source commissioning: units/signs/freshness/source, disconnect/reconnect, direct subscription, no command-capable paths from app/AI. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Revisit only for a demonstrated unsupported integration or reliability gap; never waive physical safety/control boundaries. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
