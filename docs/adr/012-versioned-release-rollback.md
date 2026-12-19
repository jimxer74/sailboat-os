# ADR-012 — Versioned releases and controlled rollback

**Status:** Proposed  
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

More reproducible operations; release tooling and migration discipline add effort. App rollback alone insufficient after incompatible migration. The alternative choices above are not selected for the initial target; this is a proposal pending evidence, not an irreversible rejection.

## Verification and acceptance

Clean build, verify artifact and platform, consistent backup/restore, simulate failed upgrade and compatible rollback on isolated Pi; record exact version and health evidence. No such tests are claimed to have been run for this ADR. Record baseline, scope, actual results and independent review before acceptance or implementation authorization.

## Review or supersession condition

Revisit packaging method based on actual deployment needs, not speculative container orchestration. If superseded, link the successor and retain this record. Owner decision, date and review evidence are pending.
