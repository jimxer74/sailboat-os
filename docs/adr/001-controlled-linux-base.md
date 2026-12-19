# ADR-001 — Controlled Linux base platform

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architect and applicable safety/security review outstanding.  
**Context:** [Target runtime/platform architecture](../runtime-platform-architecture.md) · [AI-SDLC](../governance/AI-SDLC.md) · [ADR index](README.md).

## Context and constraints

The bench guide uses plain Raspberry Pi OS Lite 64-bit; older architecture names OpenPlotter. Both may launch Signal K on port 3000. The Pi 4 bench has USB GPS; actual HAT and BLE integration remain unverified. Local-first, observe-and-advise only; protect independent alarms and existing marine equipment. No implementation or deployment authority is granted here.

## Options considered

Retain bench-only setup with no onboard choice; adopt full OpenPlotter and its managed Signal K; use plain Lite with one controlled Signal K and required integration components.

## Proposed decision

Prefer Raspberry Pi OS Lite 64-bit for the controlled baseline, conditional on verified MacArthur HAT/SeaTalkng, USB GPS and BLE support. One responsible Signal K instance/config owner. OpenPlotter may be selected if integration evidence favors it.

## Consequences and trade-offs

Fewer packages and controlled upgrades; additional marine integration work may be needed. No duplicate Signal K or unsupported assumptions about driver support. Do not modify the active Pi or wiring. The alternative choices above are not selected for the initial target; the owner-approved direction remains conditional on evidence and independent review, not an irreversible rejection.

## Verification and acceptance

On isolated ARM64 bench verify install, device/serial permissions, boot, Signal K configuration, one listener, GPS and supported HAT/BLE paths when available. Record exact versions and evidence. No such tests are claimed to have been run for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Revisit if required drivers, maintenance burden or hardware integration are materially worse than supported OpenPlotter. If superseded, link the successor and retain this record. Owner approval recorded on 19 December 2026; independent review evidence and authorized integration remain outstanding.
