# ADR-004 — Modular monolith with selective isolation

**Status:** Proposed  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Pi resources are finite; existing supervised children provide partial isolation; growing feature scope risks excessive infrastructure. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

One process for everything; microservice per feature; keep existing independent children plus one modular intelligence process and isolate costly workloads.

## Proposed decision

Preserve alarm, Signal K, recorder and web process boundaries. Add domain modules inside a small Intelligence Service only as useful slices require; separate heavy worker when justified. Gradually evaluate independent systemd units/cgroups.

## Consequences and trade-offs

Lower operational complexity and shared contracts; module boundaries need discipline. A shared process failure affects its modules; Pi/kernel/storage/power remain common. The alternative choices above are not selected for the initial target; this is a proposal pending evidence, not an irreversible rejection.

## Verification and acceptance

Measure process tree, RSS, startup/recovery and load; terminate recorder/intelligence/worker in isolated bench and verify protected behavior. No unapproved process migration. No such tests are claimed to have been run for this ADR. Record baseline, scope, actual results and independent review before acceptance or implementation authorization.

## Review or supersession condition

Extract modules when measured resource contention, fault containment, deployment or maintenance needs outweigh added cost. If superseded, link the successor and retain this record. Owner decision, date and review evidence are pending.
