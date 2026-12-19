# ADR-013 — Resource-aware workload prioritization

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Limited Pi memory, CPU, storage and yacht electrical supply; optional AI and planning could harm essential monitoring. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Run all jobs concurrently; fixed unverified hard limits; profile and enforce bounded workload priorities with pressure feedback.

## Proposed decision

Protect monitoring plane; measure CPU/RSS/lag/storage/temperature/power, bound optional work and queue, cancel/defer under pressure. Use systemd/cgroup controls where supported. Energy-aware scheduling advisory only; no switching or required-monitoring suspension.

## Consequences and trade-offs

Improves containment but no hard-real-time guarantee. Nominal 4 GB not fully usable; proposed budgets provisional. Energy savings depend on measured DC draw. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Baseline vs bounded stress, alarm timing, OOM/thermal/storage behavior, optional-node loss, actual DC energy profile and recovery. Agree stop thresholds before testing. No such tests are claimed to have been run for this ADR. Record baseline, scope, actual results and independent review before formal ADR acceptance or implementation authorization.

## Review or supersession condition

Adjust budgets after measured evidence or hardware change; simplify/offload before expanding capacity. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
