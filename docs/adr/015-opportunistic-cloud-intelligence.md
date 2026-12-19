# ADR-015 — Opportunistic cloud computing and hybrid intelligence

**Status:** Proposed — owner approved; independent review pending  
**Owner approval:** Jani, 19 December 2026; see [decision record](README.md#owner-approval).  
**Date:** 19 December 2026  
**Decision owner / approver:** Jani (product owner); independent architecture, security/privacy and applicable safety review outstanding.  
**Context:** [Hybrid intelligence design](../hybrid-cloud-intelligence.md) · [Runtime architecture](../runtime-platform-architecture.md) · [ADR index](README.md) · [ADR-010](010-optional-ai-gateway.md) · [ADR-011](011-offline-first.md) · [ADR-013](013-energy-aware-workload-priority.md) · [AI-SDLC](../governance/AI-SDLC.md).

## Context and constraints

Owner identified that SailboatOS can benefit from cloud resources and advanced LLMs during operations that already require connectivity, such as refreshing weather data. Pi resources and yacht electrical supply are limited; internet connectivity is intermittent. Forecast and knowledge acquisition are naturally online, but core functions must remain independently local. Local-first does not mean local-only. Existing observe-and-advise boundaries, independent alarms/navigation, proper lookout and human authority remain mandatory.

## Options considered

- Keep all computation and AI local, using network only to download raw data: strongest simple privacy boundary, but limits advanced reasoning and may increase onboard hardware and energy demand.
- Cloud-first or mandatory online runtime: potentially high compute availability, unacceptable dependency for essential operation.
- Permanently assign optional tasks to one cloud provider or local accelerator: simpler initial routing but rigid, higher lock-in and limited adaptation to connectivity, cost and energy.
- Opportunistic policy-based local/remote placement with a locally complete baseline, typed optional adapters and validated cacheable results.

## Proposed decision

Adopt opportunistic cloud augmentation for eligible non-time-critical advisory work, especially during already authorized online refresh windows. Keep local deterministic and manual workflows independent. Reuse a small placement policy within the proposed scheduler/AI gateway (no new orchestration infrastructure by default). Separate cloud deterministic computation from LLM interpretation; LLM never sets numerical outcomes, safety constraints or controls.

Allow optional cloud weather analysis, source-linked research, route/ensemble/scenario computation, calibration and explanations through authenticated, scoped adapters, with separate user consent, approved providers, data minimization, privacy/licensing policy, timeouts, bounded retries and cost/data/energy budgets. Network availability is not consent. Default cloud augmentation disabled until configured. Maintain outbound-only interaction; no inbound remote vessel access or command tools. Cloud results are untrusted, versioned packages with source/run, input/config revisions, validity and evidence; validate onboard before advisory use, label unverifiable results, reject stale/incompatible output, retain local cache/manual fallback and skipper authority. Weather acquisition and local planning must not wait on cloud augmentation. No automatic deployment, hardware switching, route acceptance or safety-limit changes.

ADR-010 and ADR-011 remain in force; this proposed ADR elaborates them, not supersedes them. No change to issue #10 or approved MVP-001 experiment.

Bind requests and returned packages to the authorizing policy revision. Recheck current authorization before dispatch/retry/resume, cache admission/atomic commit, and display/use. Reject and discard late replies from revoked jobs, even if otherwise valid; do not retry or resurrect them. Recheck previously cached packages for permitted retention/display; preserve independently authorized forecasts. Provider retention/deletion and incurred costs are separate, confirmed or unknown. Include mock revocation-in-flight, commit-race and cached-display tests; see [revocation semantics](../hybrid-cloud-intelligence.md#authorization-revision-and-revocation-semantics). Heavy onboard remote-result handling is subject to the [containment release condition](../runtime-platform-architecture.md#mandatory-optional-workload-containment-release-condition). Weather Intelligence alone writes authoritative forecast revisions; cloud augmentation consumes immutable revisions and cannot supersede them.

## Consequences and trade-offs

Potentially richer intelligence and lower marginal onboard energy/hardware requirements when link already active; gains are unmeasured and depend on actual transfer, link, compute and quality. Additional latency, service outage, privacy, licensing, cost, vendor, model drift, synchronization, remote-result and security risks require review. Local fallback may provide less sophisticated explanation or fewer search alternatives, with explicit limitations. Avoid buying dedicated inference hardware until offline workload evidence justifies it; local time-critical processing remains local.

## Verification and acceptance

First prove a small weather-refresh augmentation fixture with mock remote adapter, immutable snapshot, validated evidence package and unchanged local path. Test disabled/offline/no consent, timeout, malformed/malicious result, incompatible model/forecast revisions, stale/late results, privacy/permission denial, budget exhaustion and reconnect deduplication. Compare deterministic local/remote parity where applicable and narrative evidence quality; measure actual energy/latency/cost only when authorized and instrumented. Verify independent alarms and no vessel writes. Actual provider/terms, contracts and safeguards must be reviewed before real external requests. No tests or operational evidence claimed for this ADR. Apply the [distinct architecture, experiment and capability gates](README.md#architecture-experiment-and-capability-gates). Design acceptance requires independent design review and authorized documentation integration; experiment authorization requires a bounded test plan and safe execution prerequisites. Record actual verification results and independent evidence at capability acceptance, before enabling the affected capability; no completed implementation test is a circular prerequisite for authorizing its experiment.

## Review or supersession condition

Revisit placement and provider decisions after measured decision usefulness, quality, latency, costs, privacy/security and onboard energy evidence. If cloud is required for essential functions, stop and reassess; no routine exception to protected safety boundaries. Retain history and link successor records if superseded. Owner approval recorded on 19 December 2026; independent review and authorized integration remain outstanding.
