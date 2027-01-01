# SailboatOS — Opportunistic cloud computing and hybrid intelligence

**Date:** 19 December 2026  
**Status:** Owner-approved architecture extension, 19 December 2026; independent review and formal integration pending. Not an implementation commitment, provider selection, spending authorization or onboard release.  
**Context:** [Runtime/platform architecture](runtime-platform-architecture.md), [ADR-015](adr/015-opportunistic-cloud-intelligence.md), [ADR-010](adr/010-optional-ai-gateway.md), [ADR-011](adr/011-offline-first.md), [ADR-008](adr/008-bounded-computation-workers.md), [ADR-013](adr/013-energy-aware-workload-priority.md), [AI-SDLC](governance/AI-SDLC.md), [Vision](../VISION.md).  
**Delivery boundary:** [MVP-001 issue #10](https://github.com/jimxer74/sailboat-os/issues/10) and its [draft prototype PR #11](https://github.com/jimxer74/sailboat-os/pull/11) are not changed by this proposal.

## Owner approval

**Owner decision (19 December 2026):** Jani approved the target runtime/platform architecture, hybrid cloud extension and all ADRs 001–015 in the SailboatOS project conversation: “Architecture is approved with all adrs”. Approved design revision: `0710ee7017010818b9cc53de2d62c4b6b0940e78` ([PR #7](https://github.com/jimxer74/sailboat-os/pull/7)). The approval covers the architectural direction and decisions as written, including their conditions and limitations. Independent review, applicable technical verification and authorized integration remain separate gates. No implementation, procurement, cloud spend, operational risk acceptance, deployment or merge authority is inferred. Formal ADR lifecycle status remains Proposed until the review gate is met.

## 1. Owner insight and product principle

SailboatOS is local-first, not local-only. When network connectivity is already needed (e.g. downloading a new marine forecast), use the same connectivity opportunity to augment the onboard system with advanced cloud LLM reasoning, external research and computationally demanding deterministic analyses, where explicitly permitted and useful. Do not equate network availability with authorization, affordability or service reliability.

The Pi remains the independently functioning operational core. Optional local AI hardware and optional remote computation are complementary resources, not mandatory layers. The goal is to deliver useful intelligence at the lowest practical complexity, energy and cost, with a robust disconnected mode. No cloud dependency for monitoring, independent alarms, emergency references, core deterministic/manual workflows or existing navigation equipment. Preserve proper lookout and human authority; no vessel control or autonomous distress.

## 2. Logical architecture and responsibility boundaries

```mermaid
flowchart TD
  SK[Signal K] --> AL[Independent local alarm engine]
  SK --> CORE[Onboard state / deterministic domain engines]
  SK --> REC[Local recorder]
  CORE <--> CACHE[Validated local evidence and packages]
  UI[Local PWA / First Mate] <--> CORE
  CORE --> JOB[Bounded advisory job scheduler]
  JOB --> P[Hybrid placement policy / permissions]
  P --> L[Local calculation worker]
  P --> A[Optional local AI gateway adapter]
  P --> R[Optional authenticated remote adapter]
  R --> C[Cloud deterministic compute and / or LLM]
  L --> V[Onboard result validation]
  A --> V
  C --> V
  V --> CACHE
  CACHE --> CORE
```

Arrows describe logical dataflow, not an instruction to expose onboard endpoints. Prefer outbound requests from onboard to approved services, with polling/resume if needed. No inbound cloud access to Signal K, admin interfaces, alarm decisions or vessel command paths. Cloud responses are untrusted evidence, not commands or accepted plans. Local validation is not a guarantee of correct meteorology, seaworthiness or safe navigation.

The Hybrid Intelligence Orchestrator is initially a small policy function within the proposed job scheduler / AI gateway, not an independent service, distributed cluster, agent framework or new broker. Typed computation contracts should allow the same deterministic engine version to execute locally or remotely where practical. Use explicit capability negotiation rather than silently switching incompatible implementations.

## 3. Workload placement

| Workload | Default / eligible placement | Constraint |
| --- | --- | --- |
| Signal K, data quality, deterministic alarms, necessary local delivery | Onboard core | No cloud or LLM dependency |
| Yacht state, accepted decisions, history, reviewed emergency references | Onboard authoritative | No remote overwrite or mandatory sync |
| Lightweight passage and resource calculations | Local | Preserve offline deterministic baseline |
| Weather download and official warning retrieval | Optional online data adapter | Raw forecast acquisition not blocked by optional LLM job |
| Weather-run comparison and briefing | Local structured calculation + optional cloud interpretation | Separate numeric evidence from narrative |
| Large scenario, ensemble or route search | Local bounded worker or authorized cloud deterministic worker | Validate returned candidates against local constraints and matching inputs |
| Sailplan/VPP generation, calibration, complex simulations | Optional local or remote compute | Provenance, model revision, independent validation; no automatic safety-limit adjustment |
| Nautical knowledge research and technical manuals | Optional online research/retrieval, locally cached licensed content | Source, rights, freshness and review |
| Conversational explanation | Structured offline UI, optional local model or cloud model | Typed tools only; no authoritative numeric invention |
| Time-critical watchkeeping and perception | Local only for validated runtime workloads | Never depend on remote inference for collision warnings |

Cloud LLM and cloud computation are different capabilities. An LLM can interpret intent, synthesize documented weather context and explain deterministic results. A remote deterministic worker can perform expensive calculations using versioned algorithms. Do not treat free-text reasoning as a verified numerical optimization or hazard assessment.

## 4. Weather-refresh intelligence workflow

1. User initiates or previously authorizes a bounded weather refresh. Fetch forecast data from approved provider; validate field units, coverage, model run/retrieval/validity times, attribution and schema. Gusts remain separate from sustained wind; no assumed gust availability.
2. Weather Intelligence, the sole logical writer of authoritative forecast snapshots and lifecycle, commits usable raw forecast to local cache independently of optional augmentation. Other modules consume immutable forecast revision IDs; cloud results cannot directly overwrite or supersede them. Preserve previous valid cache during download; old data remain marked stale if expired. Weather refresh succeeds even if subsequent augmentation fails.
3. Build immutable planning snapshot from permitted minimum data: forecast run IDs, relevant region/route, approved yacht model revision, sail/performance constraints, operational context and preference revisions. Avoid raw sensor history, identities or precise position unless essential and explicitly permitted.
4. Evaluate connectivity, cost, energy, data rights, consent, deadline, task eligibility and local capacity. If eligible, request optional cloud work; otherwise continue locally. No mandatory provider or API call for offline core.
5. Cloud deterministic analysis may compare forecast runs, weather windows, adverse scenarios and candidate routes. Cloud LLM may summarize model disagreement, documented synoptic situation, official warnings and implications with sources. Any external research has explicit permitted scope; no claim complete warnings coverage if unavailable.
6. Return structured versioned package, not just prose. Validate against originating snapshot, expiry, evidence, units, schema, integrity, local geometry/constraint checks as applicable and calculation version. Reject malformed, stale, unauthorized, incompatible or unsupported outputs; do not activate unverified remote numerical results as trusted.
7. Display validated advisory and provenance, keep prior accepted voyage plan until skipper explicitly accepts a revision. Local monitoring compares observations/changed context against valid evidence and triggers review; invalidate affected conclusions when inputs change.

Example (synthetic): new forecast shows stronger gusts and earlier deterioration on planned route; local or remote deterministic replays expose an adverse constraint exceedance, while an optional LLM summarizes reasons and suggests reviewing an earlier departure, alternative route or sail configuration. All conclusions depend on supported evidence. No safe-passage claim, exact forecast certainty or recommendation to deploy heavy-weather equipment without reviewed vessel-specific applicability.

## 5. Placement policy and operating modes

| Mode | Policy |
| --- | --- |
| Fully offline | No external requests; use local calculations and permitted cached material, clearly label expired/unknown evidence |
| Local AI | Optional onboard model plus local deterministic tools; external downloads only as separately authorized |
| Opportunistic cloud | Augment eligible tasks while a user-authorized connectivity window is available; local workflow never waits indefinitely |
| Maximum intelligence | Explicitly permitted combination of local and cloud resources within budgets and deadlines; no relaxation of safety/privacy boundaries |

These modes are proposed UI policies, not fixed implementation. Data-fetch consent is separate from LLM processing consent. Network already active does not authorize vessel data disclosure or spending. Initial default: cloud augmentation off until explicitly enabled, with per-task/provider/data-category policy, visible status and ability to cancel/revoke future work.

Evaluate placement in order: (a) reject forbidden/time-critical work; (b) apply user consent, data/license restrictions and approved provider; (c) check network availability and quality, time remaining, data size, incremental energy, resource pressure and cost; (d) choose eligible local or remote engine, or decline optional task; (e) keep bounded timeouts, retries and result acceptance. Never activate optional cloud link or onboard hardware automatically solely because a job wants compute. No mandatory cloud heartbeat, subscription handshake or remote key service for essential functions.

### Authorization revision and revocation semantics

Every remote job request and returned package is bound to the exact authorizing policy revision (including consent scope, provider, task/data categories, retention/display rights and budgets), request ID and snapshot revision. The local policy owner maintains a monotonically versioned policy and revocation state. Recheck authorization against the current policy before dispatch, each retry/resume or additional transfer, before admission to the advisory cache (including atomic commit), and before display/use. A reply is not authorized solely because it matches the original request. If policy changed, require explicit current authorization for that operation and original scope; if revoked, incompatible or uncertain, fail closed. No automatic reauthorization by reconnect, retry or a new policy revision.

On withdrawal, mark affected in-flight jobs revoked, stop new/retry work, cancel remotely where supported and invalidate affected local admission rights. A late reply to a revoked job is rejected even if otherwise valid, with no advisory-cache admission, display or use; discard payload (bounded minimal non-content audit metadata only as permitted). Re-enabling cloud requires a newly authorized job, never resurrects the revoked request. Serialize admission/revocation or recheck policy revision at commit to avoid races. Already admitted packages are rechecked before display/use: retain/display only if current explicit retention/use policy permits, otherwise suppress and remove or quarantine according to applicable policy. Preserve separately authorized raw forecast cache and local deterministic operation. Distinguish local handling from provider-side processing/retention/deletion and charges already incurred: cancellation/deletion requests are best effort under provider terms, record confirmed vs unknown outcomes and costs; never promise remote erasure or refunds.

Mock acceptance: dispatch under policy r1, revoke while in flight (r2), deliver otherwise valid reply, assert no cache admission or display/use, no retry, local forecast and monitoring unchanged; test revocation between validation and atomic commit, cached package display after withdrawal, and re-enable with a new request only. Record provider-side deletion/cost as unknown in mock unless evidenced.

## 6. Voyage Intelligence Package

Download intelligence as well as raw data, subject to licensing. A self-contained, locally usable package may hold forecast snapshots/references, model disagreements and official warning references, deterministic route/departure/sailplan candidates, adverse-scenario results, hazard findings and unresolved evidence gaps, permitted regional knowledge, alternatives and reviewed contingency references, review triggers and narrative explanation. Only include actually supported capabilities; never imply all these fields are available in MVP-001.

Suggested logical contracts:
| Record | Essential fields |
| --- | --- |
| JobRequest | job ID, capability, input snapshot hash/revision, engine/schema version, allowed data categories, consent scope and authorizing policy revision, idempotency key, deadline, resource/cost/data budget |
| ExecutionPolicy | monotonic policy revision, revocation state, allowed modes/providers, per-job and period ceilings, network/energy conditions, retention/sharing settings |
| EvidenceManifest | source IDs/URLs where applicable, retrieval/issue/validity times, run/model, units, spatial/time coverage, quality, rights, checksums |
| JobResult | request ID, authorizing policy revision, exact inputs, engine/model version, deterministic metrics with provenance, optional narrative separately marked, gaps/errors, computation time, observed usage/cost if known |
| IntelligencePackage | manifest, originating request and authorizing policy revision, payload schema, snapshot IDs, generation/expiry, per-component freshness and applicability, integrity, local validation status, revision and supersession |
| ReviewTrigger | relevant change, affected conclusion/interval, evidence, reason and required user review |

Use typed schemas, UTC, canonical units and reproducible deterministic fixtures. Integrity/authenticity checks protect transport/artifacts, not truth. Validate numeric range, geometry, known constraints, source coverage, compatible input/model versions, and replay representative checks where justified. For a route where full local verification is not possible, keep result explicitly conditional/unverified rather than treating remote success as clearance. Separate pending, validated advisory, stale, rejected and superseded package states. Do not silently downgrade checks for complex results.

Packages are immutable revisions, not authoritative live yacht state. Cache atomically after validation; retain previous valid compatible revisions until superseded, within quotas. Derived output expires with its relevant source evidence and context, not merely when download occurs. Offline operation shows latest locally available evidence and gaps. No automatic application of new plan, safety-limit change, learned coefficients or equipment actions.

## 7. Failure, synchronization and recovery

| Failure | Required behavior |
| --- | --- |
| Network loss during weather download | Keep existing usable cache; explicit expiry/unknown; retry only under policy |
| Forecast download succeeds, cloud job fails | Weather available; local structured analysis continues; optional briefing unavailable |
| Remote job timeout or delayed result | Cancel/expire locally, do not apply late incompatible result; bounded retry with idempotency |
| Changed position, sailplan, forecast or configuration | Revalidate snapshot; reject or label stale; never overwrite actual state |
| Invalid units/schema/numeric results | Reject package or affected component; show evidence gap, preserve local baseline |
| Cloud provider/model unavailable or rate-limited | Local/manual fallback, no uncontrolled provider switch or cost escalation |
| Budget exhausted or consent revoked | Stop new/retry work; cancel where supported; reject late replies to revoked jobs, recheck cached display/use, preserve separately authorized forecast data; record known/unknown provider retention and charges |
| Local AI node unavailable | Core unchanged; optional cloud only if separately eligible |
| Pi failure | SailboatOS unavailable; cloud is not redundant onboard safety system |

Bound job queues, payload size, timeouts, retries and storage. Heavy onboard receipt, decoding, validation and storage of remote results are subject to the mandatory containment release condition in [runtime architecture](runtime-platform-architecture.md#mandatory-optional-workload-containment-release-condition); offloading computation does not waive it. Deduplicate refresh-triggered requests and avoid reconnect storms. Use resumable transfer only where useful and supported, no hidden endless compute. Cloud cancellation is best effort; may not undo completed processing or charges. Expose status and known cost. No mandatory background task scheduling independent of actual user authorization.

## 8. Security, privacy, licensing and trust

Reuse existing proposed AI gateway with authenticated typed read-only application tools. Prefer outbound TLS, service identity, least privilege, server-side secrets and restricted network endpoints; no secrets in PWA, logs, git or imported packages. Separate cloud model/provider adapter from marine interfaces. Explicit data-category allowlists and redaction before transmission, minimum necessary location detail, retention/deletion policy and audit of what was sent and why. Provider terms, data processing/training/retention, geographical residency, forecast licensing and redistribution rights require verification before selection. No assumption ChatGPT/Codex subscription includes onboard API credits or deployment access.

Treat weather reports, web sources, retrieved pilot books and LLM output as untrusted content. Prevent prompt injection from enabling tool use or changing policy. No unrestricted shell, vessel commands, direct remote DB writes or credential access. Review response schema and references; verify sources, not just model-generated citations. Do not transfer private logs, crew/medical info, AIS history, copyrighted documents or complete yacht state by default. Offline/core operation does not require user identity or cloud account access. No automatic public sharing.

## 9. Energy and economic trade-offs

Measure incremental consumption at DC supply boundary, including network terminal, converters, Pi processing, optional accelerator and retries. When connectivity is already powered for weather download, incremental transfer/processing energy may be small; still measure bandwidth, connection duration, link quality and actual marginal energy. Starting a network terminal solely for a computation may erase savings. Cloud costs, quotas, latency, subscription/API terms and data transfer matter.

Illustrative only: avoiding 20 W additional local AI draw for 8 h/day saves gross 160 Wh/day (12.5 Ah at nominal 12.8 V), 3.36 kWh over 21 days. Excludes link, conversion, transfer and residual compute. Net onboard energy saving = avoided local energy minus additional networking and local handling energy; if negative, cloud may still add quality but is not an energy saving. Use actual measured power and workload duration, not advertised hardware ratings. Resource Intelligence may advise when to schedule optional jobs, never switch off required monitoring or automatically energize hardware.

## 10. Hardware strategy and evolutionary implementation

Avoid committing to a dedicated AI computer before evidence:
- Start with Pi core, existing deterministic tools and approved cloud-only development/simulation. Use laptop or cloud for offline/online comparison when available.
- Demonstrate optional weather-refresh augmentation and deterministic remote/local parity; evaluate response quality, provenance, cost and failure behavior.
- Add local inference or accelerated vision hardware only if useful offline workload, latency, energy or continuity requirements justify it. Continuous camera detection must be local if relied upon for advisory monitoring; optional cloud cannot provide time-critical availability.
- Adopt a second node or dedicated remote compute only after measured resource needs; no mandatory vendor, model or orchestrator selection.

This is not a roadmap change or permission to procure hardware, enable cloud egress, create accounts or spend API budget.

## 11. First proposed feasibility experiment (separate approval required)

After MVP-001 review and appropriate weather contract work, consider one small weather-refresh augmentation experiment: use a recorded/synthetic forecast-run pair and one immutable minimal context snapshot. Local deterministic code computes differences and a stress finding. A mocked remote adapter returns structured evidence-linked briefing or an optional explicitly approved real-model request in a later pass. Compare local structured summary with augmented explanation. Verify local refresh/cache independently completes even when remote adapter fails or times out. Start with no real provider/network requirement, no new service and no yacht data. The result should demonstrate added decision usefulness rather than just longer prose.

| Acceptance scenario | Expected evidence |
| --- | --- |
| Offline or cloud disabled | Zero augmentation requests, local workflow unchanged |
| Forecast valid, augmentation fails | Forecast cached and usable; optional briefing unavailable |
| Malformed or injected response | Rejected; no unauthorized tool or write |
| Late result for superseded forecast/position | Not used as current advice |
| Reply after consent revocation | Mock r1 dispatch/r2 revoke: no admission, display, use or retry; race at commit and cached-use recheck tested |
| Remote/local deterministic fixture | Matching input/engine version; numeric parity or explicit discrepancy |
| Provenance and uncertainty | Reviewer identifies source, validity, limitations, and narrative vs numerical facts |
| Privacy and budgets | No non-allowed data transfer; cost/bytes/deadline limits exercised |
| Reconnect and duplicate | Bounded requests, no duplicate durable result |
| Energy/performance | Measure if real hardware/link available; otherwise unknown, no invented savings |
| Independent monitoring | Alarm and recorder behavior unchanged, no live control or notifications |

Agree exact scope, allowed paths, timebox, security review, data policy, provider/price evidence and independent verifier with owner before implementation. Stop if remote work makes the local path mandatory, if numerical evidence cannot be validated, if privacy/licensing cannot be verified or if a broad platform rewrite is needed.

## 12. Open decisions and handoff

Select eligible use cases first, then define minimal data contracts, allowed provider/hosting, data rights and retention, user consent, cost ceilings, authentication, reproducibility, expiry and validation requirements. Investigate actual onboard network/power and model workload performance before buying AI hardware. Retain ADR-010 and ADR-011; ADR-015 elaborates their optional-cloud policy rather than superseding them.

This is documentation only. No live cloud request, provider research or price verification, new subscription, deployment, benchmark, software test or MVP-001 scope change has been performed. Specific modes, budgets, data structures and hardware stages require independent review and separate implementation decisions.
