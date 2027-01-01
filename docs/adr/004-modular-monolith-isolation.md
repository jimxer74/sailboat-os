# ADR-004 — Modular monolith with selective isolation

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Pi resources are finite; existing supervised children provide partial isolation; growing feature scope risks excessive infrastructure. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

One process for everything; microservice per feature; keep existing independent children plus one modular intelligence process and isolate costly workloads.

## Proposed decision

Preserve alarm, Signal K, recorder and web process boundaries. Add domain modules inside a small Intelligence Service only as useful slices require; separate heavy worker when justified. Gradually evaluate independent systemd units/cgroups.

Demonstrated optional-workload containment is a mandatory capability enablement condition, not a prerequisite to accept this architecture direction. The current single systemd supervisor unit and child restarts do not establish resource or service-lifecycle isolation. Follow the [mandatory containment release condition](../runtime-platform-architecture.md#mandatory-optional-workload-containment-release-condition), including measured decision and local delivery latency under contention, pressure-triggered shedding and recovery. Select the mechanism using isolated bench evidence; keep heavy workloads disabled until independently verified.

## Consequences and trade-offs

Lower operational complexity and shared contracts; module boundaries need discipline. A shared process failure affects its modules; Pi/kernel/storage/power remain common. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Measure process tree, RSS, startup/recovery and load; terminate recorder/intelligence/worker in isolated bench and verify protected behavior. No unapproved process migration. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Extract modules when measured resource contention, fault containment, deployment or maintenance needs outweigh added cost. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
