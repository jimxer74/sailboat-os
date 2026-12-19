# ADR-008 — Bounded scheduling and calculation workers

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Browser-only calculations cannot provide continuous proactive features; heavy routing/analytics could starve core. Worker threads share process risks. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Keep all calculations client-side; run unrestricted jobs in core; bounded scheduler plus portable engines and isolated worker/offload as needed.

## Proposed decision

Start one bounded scheduler only with real use case; job snapshot, timeout, dedup, cancellation and budget. Heavy/unpredictable tasks in separate process or optional node; portable shared engine and client fallback where useful.

## Consequences and trade-offs

Background continuity and cancellation; added job lifecycle and recovery complexity. Limits must be measured, not presumed. Do not schedule independent alarm rules here. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

One existing calculation parity browser/backend; load/cancel/timeout/restart, stale-result rejection, queue saturation, measured alarm latency and core responsiveness. No such tests are claimed to have been run for this ADR. Record baseline, scope, actual results and independent review before formal ADR acceptance or implementation authorization.

## Review or supersession condition

Revisit concurrency/process model based on measured latency, memory and reliability; no broker/cluster by default. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
