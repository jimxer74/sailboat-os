# ADR-007 — Shared operational state and domain contracts

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Functional pillars need consistent context and data ownership. Independent feature state can conflict; Signal K is not a business-event store. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Feature-specific disconnected state; one mutable god-object; typed owned aggregates with snapshots and small event dispatcher/journal.

## Proposed decision

Define authoritative aggregate owners, versioned schemas, immutable calculation snapshots, evidence provenance and typed domain events. Initially in-process dispatch, durable idempotent handling where needed. Separate raw observations and accepted intent.

## Consequences and trade-offs

Reduces contradictions and duplicated logic; requires explicit contract evolution and conflict resolution. No atomic simultaneity assumption for sensor data. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Contract tests for units, timestamps, quality, inferred/confirmed context, schema changes, duplicate events, restart, stale snapshot rejection and simulation isolation. No such tests are claimed to have been run for this ADR. Record baseline, scope, actual results and independent review before formal ADR acceptance or implementation authorization.

## Review or supersession condition

Revisit if actual cross-process coordination requires a broker or state boundary changes; preserve backward compatibility and owner approval. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
