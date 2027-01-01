# ADR-012 — Versioned releases and controlled rollback

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Current git/npm build suits development. Onboard updates and schema changes need reproducible recovery; data must survive software replacement. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Auto-follow main; manually rebuild without artifact record; versioned verified release with compatible rollback.

## Proposed decision

Gradually adopt pinned artifacts/manifests, authenticity/integrity checks, separate persistent data, approved maintenance windows, backup and migration/rollback plan. No automatic underway updates.

## Consequences and trade-offs

More reproducible operations; release tooling and migration discipline add effort. App rollback alone insufficient after incompatible migration. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Clean build, verify artifact and platform, consistent backup/restore, simulate failed upgrade and compatible rollback on isolated Pi; record exact version and health evidence. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Revisit packaging method based on actual deployment needs, not speculative container orchestration. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
