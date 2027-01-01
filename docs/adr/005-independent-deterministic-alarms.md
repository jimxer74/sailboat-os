# ADR-005 — Independent deterministic alarm execution

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Existing alarm engine operates directly from Signal K, independent of recorder; general Linux and phone delivery have limitations. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Centralize alarms with intelligence; use AI for alarm decisions; retain independent deterministic rules and separately verify delivery.

## Proposed decision

Retain deterministic local alarm process and direct observation feed. No mandatory AI, recorder, planning, internet, UI or shared operational DB dependency for evaluation. Preserve independent equipment and human lookout.

Before enabling heavy optional workloads, independently verify both feed-to-alarm-decision latency and decision-to-local-delivery latency, including missed/late notifications, under representative contention and failure. Apply the [mandatory containment release condition](../runtime-platform-architecture.md#mandatory-optional-workload-containment-release-condition); local delivery availability is not inferred from rule evaluation alone.

## Consequences and trade-offs

Predictable rule tests; shared hardware and Signal K loss still matter. Notification delivery can fail independently of evaluation. No hard-real-time or certification claim. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Rule regression and timing under CPU/memory/disk stress, disconnect, recorder/intelligence/AI failure, delivery/phone sleep cases. Explicit missing/stale detection and no false all-clear. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Revisit implementation only with safety review and evidence; independence and observe-only boundaries are mandatory, not optional tradeoffs. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
