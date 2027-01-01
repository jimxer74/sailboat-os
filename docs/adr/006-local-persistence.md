# ADR-006 — SQLite and managed local files

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Recorder already uses SQLite WAL, bounded retention and explicit gaps. New durable state and large assets have different lifecycles. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

One unrestricted shared DB; external database/time-series/vector stack; separate recorder, small operational store and managed files.

## Proposed decision

Reuse SQLite and managed files, with separate recorder ownership and a small operational DB only when needed. Version schemas, bound queries/retention, preserve durable data and replaceable caches. No direct alarm dependency on new persistence.

## Consequences and trade-offs

Low footprint and portable format; shared disk still a failure mode. Backup consistency, migration compatibility, WAL and power-loss behavior need testing. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Replay, transaction/integrity checks, consistent backup/restore, controlled isolated power interruption, storage quotas including WAL/cache/temp, incompatible schema refusal. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Revisit if measured concurrency, query, capacity or recovery requirements cannot be met through bounded access/aggregation. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
