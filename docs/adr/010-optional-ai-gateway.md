# ADR-010 — Optional AI node and controlled gateway

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

Local model, RAG and vision can be expensive; Pi 4 is limited; hardware not chosen. AI must not be central authority. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

LLM on always-on Pi for all tasks; cloud-only AI; optional replaceable local/remote adapters with typed tools.

## Proposed decision

Use one optional gateway with validated read-only application tools, authentication, timeouts, budget and privacy. Prefer separate compute for inference/vision, allow laptop experiments. No multi-agent runtime or vendor lock-in without evidence.

## Consequences and trade-offs

Core works without AI; hardware/network/model can fail without blocking core. Additional latency, security and energy cost require measurement. No unrestricted tool or vessel command access. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

Remove/stop AI node, malformed outputs and prompt-injection fixtures, tool permission denial, offline/manual fallback, latency/energy/model quality benchmarks. No such tests are claimed to have been run for this ADR. Record baseline, scope, actual results and independent review before formal ADR acceptance or implementation authorization.

## Review or supersession condition

Revisit placement/runtime/model after measured usefulness and compute/energy results; separate architecture/safety decision for any change of authority. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
