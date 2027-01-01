# ADR-014 — Simulation-first validation and live separation

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Existing fake-boat, replay and simulated/live flags support development; real vessel data and recipients must not mix with experiments. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Test directly onboard; share live data roots/recipients with simulation; isolated profiles and evidence-led progression.

## Proposed decision

Reuse deterministic replay and failure injection on isolated bench, separate data/config/credentials/recipients, unmistakable simulated labels. Gate ARM64, recovery, security and owner-approved live commissioning. Small vertical slices before large investment.

## Consequences and trade-offs

Repeatable verification without yacht risk; simulation cannot establish full real-world readiness. Separate commissioning and independent review remain mandatory. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Prove no simulated events to live recipients, deterministic fixtures, startup mode validation, source/time integrity, fault and recovery tests, separate owner-approved onboard plan. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Expand scenarios as real evidence emerges; never use simulation passes as substitute for operational release. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
