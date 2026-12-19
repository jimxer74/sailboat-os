# SailboatOS — Target runtime and platform architecture

**Date:** 19 December 2026  
**Status:** Owner-approved target architecture (19 December 2026); independent review and formal integration pending. Not implementation authority or onboard release.  
**Baseline:** main at 16e42f95db390c0f2191302e92ebbcc1b2500920. Repository documentation/source inspection; no live Pi measurements.  
**Authority:** [Vision](../VISION.md), [Roadmap](../ROADMAP.md), [Agent instructions](../AGENTS.md), [AI-SDLC](governance/AI-SDLC.md).  
**Decisions:** [ADR index](adr/README.md).

## Owner approval

**Owner decision (19 December 2026):** Jani approved the target runtime/platform architecture, hybrid cloud extension and all ADRs 001–015 in the SailboatOS project conversation: “Architecture is approved with all adrs”. Approved design revision: `0710ee7017010818b9cc53de2d62c4b6b0940e78` ([PR #7](https://github.com/jimxer74/sailboat-os/pull/7)). The approval covers the architectural direction and decisions as written, including their conditions and limitations. Independent review, applicable technical verification and authorized integration remain separate gates. No implementation, procurement, cloud spend, operational risk acceptance, deployment or merge authority is inferred. Formal ADR lifecycle status remains Proposed until the review gate is met.

## 1. Purpose and principles

SailboatOS is a local-first distributed yacht intelligence platform on Linux, not a new kernel or certified navigation system. Maintain a dependable low-power operational core and an optional accelerated intelligence node. The expanding functional vision must not undermine reliability, energy endurance, maintainability, independent alarms or the skipper's authority.

- Local-first: essential functionality without internet, cloud or AI; explicit missing/stale evidence.
- Deterministic calculations and versioned inputs for numerical advice, independent alarm decisions.
- Modular architecture with selective process isolation; logical capabilities are not automatically microservices.
- Bounded compute, storage and electrical demand; gracefully decline expensive work under pressure.
- Hardware-independent contracts, reproducible releases, rollback and observable failure.
- Preserve independent marine equipment, proper lookout and observe-and-advise-only boundary. No steering, autopilot, engine, windlass, bilge or other vessel commands.
- Evolve existing code through small evidence-driven slices, not a platform rewrite.

## 2. Baseline and gap analysis

| Area | Existing repository baseline | Target direction |
| --- | --- | --- |
| OS | Raspberry Pi OS 64-bit bench guide; older onboard architecture names OpenPlotter | Controlled Lite Linux platform; verify interfaces |
| Runtime | Node >=22, TypeScript, npm workspaces; Signal K pinned 2.38.0 | Qualified supported Node LTS per release; retain stack |
| Supervision | systemd unit starts custom Node supervisor; independently restarted children | Measure and strengthen process/resource isolation |
| Marine data | Signal K HTTP/WebSocket, boat JSON configuration | Retain direct read-only integration |
| Alarms | Independent deterministic Node process | Preserve independence; measure failure and timing behavior |
| Recorder | Separate SQLite recorder, bounded retention, explicit gaps | Keep isolated; reliable recovery and bounded analytical reads |
| UI | TypeScript/Vite PWA, MapLibre/PMTiles | Retain local client; authoritative operational state server-side |
| Voyage | Many calculation modules under apps/web/src | Incrementally share portable pure engines with workers |
| Health | Data quality, service status, restart diagnostics | Extend to resource pressure, jobs, clock, storage |
| AI | Separate computing node proposed, not installed/validated | Optional gateway and replaceable inference adapters |
| Deployment | Git checkout/npm build, documented rollback | Versioned verified release artifacts and compatible migrations |

Sources: [Current architecture](architecture.md), [Pi guide](raspberry-pi-setup.md), [Service management](service.md), [supervisor](../scripts/supervisor.mjs), [unit](../deploy/sailboat-os.service), [package manifest](../package.json), [recorder](features/time-series-recorder.md), [quality](features/data-quality-and-health.md), [release](release-and-rollback.md). Some documents describe older states; source inspection is not live verification. Node 22.13+ is required for the recorder's documented SQLite support; exact supported release and ARM64 dependencies need testing. The existing bench kit is Pi 4 4 GB, 64 GB high-endurance microSD and USB GPS, not a commissioned marine installation.

## 3. Logical architecture

```mermaid
flowchart TD
  UI[PWA / local clients] <--> GW[Local web/API boundary]
  GW --> AL[Independent alarm engine]
  GW --> REC[Recorder read API]
  GW <--> INT[Intelligence service: domain modules]
  INT <--> ST[Operational state / Twin / evidence]
  INT <--> JOB[Bounded scheduler and worker]
  INT <--> AI[Optional AI gateway]
  AI <--> NODE[Optional inference node]
  SK[Signal K marine observations] --> AL
  SK --> REC
  SK --> INT
  SK --> GW
  AL --> NOT[Local notification / optional outbound delivery]
  MAR[Marine interfaces: NMEA, BLE, USB] --> SK
```

Intelligence modules: Voyage, First Mate, Watchkeeper advisory, Engineer, Resource, Risk, Weather and Digital Pilot. Shared contracts for state, quality, events, jobs, storage and evidence. These are logical components, not one process per box. No intelligence, recorder, worker, AI or UI dependency in alarm evaluation. The gateway may present alarm state but does not calculate or gate it; local delivery has separate failure modes.

## 4. Physical deployment and trust boundaries

| Environment | Intended role |
| --- | --- |
| A: Pi 4 always-on core | Signal K, alarm engine, recorder, web/API, operational state, lightweight predictions, bounded jobs |
| B: optional compute node | Local LLM/retrieval, vision, advanced optimization and calibration; replaceable platform |
| C: external services | Optional forecasts, licensed data, updates, approved remote communications/cloud inference |
| Clients | Phone/tablet/laptop PWA, display and lightweight interaction |
| Independent marine equipment | Axiom 7, Quantum Wi-Fi radar and existing autopilots remain outside SailboatOS control |

Pi-to-node APIs authenticated, versioned and read-only with respect to vessel commands. Loss of B or C cannot stop A's monitoring. Do not join, bridge or intercept Quantum's Wi-Fi link. Keep EV-200 controlled through existing Raymarine equipment. The MacArthur HAT/SeaTalkng and BLE integration must be validated on the actual configuration. Development laptop can host optional compute experiments; no hardware purchase or automatic power switching authorized.

## 5. Technology choices and OS decision

Prefer Raspberry Pi OS Lite 64-bit as controlled base, conditional on actual HAT, GPS, BLE and required marine interface evidence. The [Pi guide](raspberry-pi-setup.md) warns OpenPlotter includes its own Signal K and conflicts on default port 3000 with supervisor-managed Signal K. Establish a single responsible Signal K instance/configuration; evaluate OpenPlotter if specific integration needs justify it. Do not install two competing data owners.

Retain Node/TypeScript, npm lockfile, Zod, SQLite, existing PWA/Vite, MapLibre/PMTiles and systemd. REST with versioned validated schemas/OpenAPI where useful; WebSocket/SSE for live streams. Python only for justified accelerated/scientific workloads behind typed contracts. Docker optional for development/AI node; no mandatory containers on core. No Kubernetes, Kafka, Redis, Elasticsearch, dedicated vector database or distributed agent infrastructure until demonstrated need. Pin qualified versions and verify native ARM64 modules and plugin support. See ADR-001–006, 009–011.

## 6. Process boundaries and four execution planes

Existing supervisor starts Signal K (3000), alarm engine (8787), web (8080), recorder (8790), notifier (8789) and simulated playback when configured. systemd restarts the supervisor; child failures use bounded backoff. Actual binds/exposure and current version need verification.

Target: retain existing independent processes, add at most one modular Intelligence Service for new domain modules, and introduce bounded separate calculation process when required. Do not move existing alarm rules into intelligence. Keep shared domain calculation code pure and portable; extract only useful slices. Node worker threads help event-loop latency but share process failure; isolated processes provide stronger containment, subject to shared OS/hardware limits.

| Plane | Priority / responsibility |
| --- | --- |
| 1 — Monitoring | Protected Signal K, deterministic alarms, necessary local delivery |
| 2 — Operations | Recorder, web/API, operational state, context, lightweight predictions |
| 3 — Planning | Cancelable routing, simulation, historical analytics, calibration |
| 4 — AI | Optional inference/retrieval/vision; prefer separate node |

Do not treat this general-purpose Linux platform as hard-real-time, safety-certified, or hardware redundant. Pi, storage, power, Signal K and network dependencies remain shared. Apply resource controls to preserve high-priority workloads; validate actual outcomes. ADR-004/005/008/013.

## 7. Marine observations and domain events

Signal K remains authoritative transport for source marine observations, subject to evidence quality; not universal business event store. Maintain direct alarm and recorder subscriptions. Derived advisory state must not masquerade as raw instrument data or flow into command paths.

Start domain events with typed in-process dispatch in Intelligence Service and a durable journal/outbox for significant state changes. No broker until demonstrated inter-process need. Coalesce high-frequency updates; do not persist every sensor change as a domain event. Durable state and outbox changes transactionally associated where necessary; at-least-once delivery with idempotent handlers, not exactly-once claims. Sequence per aggregate, schema version, stable id, source, occurred/received timestamps, correlation, evidence references, snapshot/config revision, simulation flag, expiry, priority. Bound retries, dead-letter diagnostics and backlog. Unknown event versions rejected safely.

Example synthetic event:

```json
{
  "type": "resource.reserve.projected",
  "schemaVersion": 1,
  "eventId": "evt-001",
  "source": "resource-intelligence",
  "severity": "advisory",
  "resource": "house-battery",
  "forecastHoursToReserve": 36,
  "quality": "estimated",
  "scenario": "adverse",
  "simulated": true
}
```

This is illustrative, not the production schema. ADR-003/007.

## 8. Shared operational state and evidence

Use Twin foundation for identity, equipment, capabilities and shared context, not a single god-object or database accessible for arbitrary writes. Define authoritative owners per aggregate: configuration/Twin, accepted plan/Voyage, tasks/First Mate, external forecast snapshots and lifecycle/Weather, derived resource predictions/Resource, risk/Risk, knowledge/Digital Pilot, raw observations/Signal K, history/Recorder. Modules use typed read interfaces and explicit commands for their own allowed application state (never vessel control). Retain user confirmation and revisions; distinguish inferred context from accepted operational intent.

Lifecycle example: moored/anchored -> preparation -> departure -> underway -> approach -> arrival -> moored/anchored. Include aborts, diversions, unknown, conflicting and emergency context; low speed alone is not anchored. Separate orthogonal facts from lifecycle labels. Important inferred transitions require confirmation when consequence warrants.

Weather Intelligence is the sole logical writer of authoritative external weather/sea/current forecast snapshots and their lifecycle (acquisition/validation, source/run identity, immutable revision creation, cache admission, freshness/expiry and supersession). Initially this can be a module in the Intelligence Service, not a separate service or immediate rewrite. Voyage, Resource, Sailplan, Risk and cloud augmentation consume immutable forecast revision IDs and coverage, never independently replace the authoritative run or mutate it. Resource owns its own derived resource predictions; Voyage owns route projections; both reference the weather revision. A cloud response may propose external evidence but cannot directly publish or supersede an authoritative forecast: route it through the Weather owner for validation and permitted ingestion. A derived scenario/perturbation is not a forecast revision. Publish one versioned lifecycle event after atomic accepted snapshot transition, including old/new revision and validity; consumers invalidate/recompute relevant derived results, retain historical provenance, handle expiry/missing data and never silently switch a calculation mid-run. Offline cache reads use the same lifecycle authority. Test concurrent refresh, duplicate/late response, expiry, supersession, immutable consumer snapshots and derived forecast separation. Existing forecast implementation remains unchanged until an approved slice.

Calculations consume immutable snapshots including state revision, source timestamps, boat profile/config, forecast run ids, observed and estimated values, coverage and intent. A snapshot provides explicit consistency boundaries, not guaranteed simultaneous sensor measurements. Version, invalidate and compare superseded results. Preserve observed/received time, source, SI units, quality (valid, estimated, stale, missing, invalid), reason and simulation provenance from [quality contract](features/data-quality-and-health.md). Missing is not zero. Separate UTC wall time (with clock uncertainty) from monotonic elapsed time for durations and timeouts; no fabricated freshness when clock uncertain. ADR-007.

## 9. Persistence and data lifecycle

| Domain | Proposed ownership/storage |
| --- | --- |
| Historical observations | Existing recorder database; bounded queries/exports |
| Operational tasks/plans/events | Small operational SQLite database when first slice requires it |
| Yacht configuration/Twin | Versioned JSON plus reviewed persistent state |
| Weather | Immutable forecast runs in managed cache, coverage/expiry |
| Regional knowledge | Source-linked facts, permitted documents/indexes; versioned packs |
| Charts/media | Managed files, manifests/checksums and quotas |
| Alarms | Existing local alarm state and delivery path; no dependency on operational DB |

Logical boundaries need not be distinct files except where failure isolation warrants. Preserve recorder separate from operational persistence. Recorder uses WAL, batch writes, deadbands, heartbeats, gaps, default 60 days/1 GB (documented settings, not measured storage growth), CSV/JSONL export. WAL and backups require consistent snapshots/checkpoints as appropriate; avoid copying only a live database file. Bound read scans, query duration, retention, disk use including WAL, temp files, log and cache growth. Protect essential writes by reserving headroom and enforcing quotas before full disk. Never delete owner data silently. Archive/export according to policy; protect private vessel data.

Use schema versions, migrations and compatibility checks. Newer unsupported schema must fail safely, not destructive reset. Derived caches rebuildable; accepted decisions and config require durable backup/restore. ADR-006/012.

## 10. Job scheduling and computation

Proactive features continue without open browser. Start a bounded local scheduler in Intelligence Service for periodic, event, threshold, user, deadline and conditional triggers. Persist essential job intent/results where needed; ephemeral recomputations can be discarded. Job record: id/type, priority, input snapshot id, idempotency key, enqueue/start/end, state, deadline/timeout, cancellation token, compute/storage/network budget, progress, result/evidence references, retry/expiry policy.

Use deduplication/coalescing, bounded queues, stale-result rejection, cancellation and backpressure. Heavy work isolated in a worker process or optional node; start with one concurrent heavy job and profile. Retry only safe idempotent jobs with bounded backoff; fail visible on limits. On disconnect, accepted user job may continue within policy and be retrieved later; no hidden endless computation. Recovery should not replay expired tasks or send simulated operational notifications. No automatic task execution of equipment commands.

Trigger example: new forecast -> invalidate old resource forecast -> enqueue one bounded recalculation -> update result and material advisory -> First Mate review. Sensor and alarm evaluation remain independent, not jobs in this queue. Weather downloads only when permitted, cached and bounded. ADR-008/013.

## 11. Resource isolation, budgets and timing

Provisional illustrative memory allocation on nominal 4 GB Pi (not measured): OS/drivers 600 MB; Signal K + alarm 600 MB; web + recorder 500 MB; Intelligence Service 600 MB; calculation worker 700 MB; remaining 1000 MB for headroom/cache. Actual usable memory is less than nominal; account for native allocations, shared pages, swap, page cache, browser on client, and cgroup measurements. Do not interpret these numbers as safe per-process hard limits. Establish real budget before configuring.

Measure peak/steady RSS and cgroup usage, CPU, event-loop lag, feed-to-alarm timing, restart counts, disk free/WAL growth, temperature/throttling, power and job latency. Use systemd/cgroup resource controls and service priorities where supported; shared supervisor may need separately managed units or slices to enforce child-specific budgets. Test safe pressure thresholds and OOM behavior; no unbounded swap or process thrash. Back off/reject optional jobs before essential processes are starved. Never suspend required monitoring for energy savings. Do not claim Linux CPU weighting guarantees deadlines. ADR-004/005/008/013.

### Mandatory optional-workload containment release condition

The current Pi deployment starts supervisor and children under one systemd service. Child restart isolation is not proof of CPU, memory, disk/I/O or service-lifecycle containment. Before enabling heavy optional onboard workloads (routing, analytics, local inference, remote-result download/decompression/parsing/validation/persistence or other expensive processing), demonstrate containment on the intended hardware/configuration at the capability gate. Until then keep heavy work disabled in the operational profile; only separately authorized isolated bench experiments are permitted. Choice of separate units/cgroups/slices, worker process, bounded concurrency or offload remains evidence-driven; no mechanism is assumed sufficient.

Define owner/reviewer-approved measurable budgets and stop thresholds **before** the experiment, based on the existing baseline and applicable alarm rule/delivery requirements: CPU and event-loop delay, available memory and OOM behavior, disk free space and write/I/O latency, thermal/throttling, queue/payload/concurrency and timeouts, process lifecycle/recovery, feed-to-alarm-decision latency and decision-to-local-delivery latency (including delivery availability, failures and missed/late notifications). Test representative normal and peak optional loads, hostile/oversized remote results, simultaneous recorder and notification traffic, worker failure/restart, constrained resources and recovery. Measure baseline versus contention, including tail/worst observed latency and missed events; assess evaluation and actual local delivery separately. No inferred hard-real-time guarantee.

Admission must reject/defer optional jobs when validated headroom or monitoring health is insufficient or unknown. During execution, on crossing a reviewed pressure threshold, excessive delay, monitoring degradation or invalid health evidence, cancel/limit optional work and refuse further heavy jobs; protect essential writes and local delivery, make degradation visible. Resume only after health/headroom returns within reviewed recovery conditions (hysteresis/dwell as appropriate). No shedding essential monitoring or silently relaxing limits. If containment cannot be demonstrated, keep capability disabled, simplify/offload or revisit architecture; no operational enablement by default. Record exact workload, hardware, thresholds, results and independent review. This is a release condition, not proof it is already satisfied.

## 12. Browser versus server; portable engines

Browser retains maps, rendering, local interaction, unit conversion and optional lightweight interactive calculations. Server owns accepted plan, durable operational state, proactive monitoring and background predictions. Expensive route search and historical calibration can run on bounded workers or optional compute node. Avoid duplication: incrementally extract one existing pure calculation with parity tests and typed input/output; retain browser fallback where useful.

Illustrative, not authorized reorganization:

```text
packages/boat-config, data-quality, layout        # existing
packages/voyage-core, resource-core, twin-model  # candidates
services/alarm-engine, recorder                  # existing
services/intelligence, calculation-worker        # candidates
apps/web                                        # existing
deploy/raspberry-pi, ai-node                     # candidates
```

Preserve route geometry, limits, forecast attribution, tests and UI behavior. No broad file moves or shared-contract rewrites before approval. ADR-002/004/008/009.

## 13. Optional AI gateway

One replaceable gateway mediates local LLM, document retrieval, optional cloud model and advanced inference. Typed, narrowly scoped tools: read yacht state, retrieve permitted nautical/manual knowledge, invoke deterministic voyage/resource/scenario calculations, retrieve reviewed procedures. Validate inputs and results, enforce authentication/authorization, timeout, token and compute budget, provenance, redaction and privacy policy. No unrestricted shell, vessel commands, direct DB writes, arbitrary network access or unreviewed safety procedure editing.

LLM interprets intent and explains evidence, never authority for numerical results or safety limits. If no model is available, structured UI/templates still work. Cloud use explicit opt-in and minimum necessary approved data; no automatic upload of logs, location or private documents. Treat retrieved text as untrusted data against prompt injection; tool permissions enforced outside model. Local model runtime (Ollama, llama.cpp or equivalent) is a later measured selection, not mandated. No runtime multi-agent system until a bounded experiment proves value; development agents are a separate topic. ADR-010/011.

### 13.1. Opportunistic cloud augmentation

Local-first does not mean local-only. The owner proposes using optional cloud LLMs and remote deterministic compute particularly during already authorized online operations, such as forecast refresh. Keep forecast acquisition and local planning independent of augmentation; use scoped placement policy, explicit consent and budgets, versioned evidence packages, onboard validation and offline fallback. See [Hybrid cloud intelligence](hybrid-cloud-intelligence.md) and [ADR-015](adr/015-opportunistic-cloud-intelligence.md). This extension preserves ADR-010/011, independent alarms and observe-and-advise constraints. It does not change MVP-001 or authorize implementation.

## 14. Offline-first operation and synchronization

Local without internet: marine observations/alarms/recorder, yacht state, reviewed checklists, resource forecasts with local inputs, route planning with valid cached weather and chart coverage, regional knowledge packs, local model if present. New external forecasts or remote delivery unavailable when disconnected. Cached does not mean current; preserve issue/retrieval/validity times, forecast and chart coverage and expired evidence. Do not substitute simulation after failure.

Controlled reconnect: backoff, deduplication, bounded downloads, verify integrity, retain previous usable cache until replacement complete, re-evaluate material changes only. No requirement for account server, cloud license handshake or telemetry for core. Preserve independent navigation and emergency materials. ADR-011.

## 15. Failure and degradation contract

| Failure | Required behavior |
| --- | --- |
| AI absent/crash | Manual/structured workflows and core independent |
| Internet lost | Local/cached operations; freshness and delivery limitations |
| Recorder failure/full DB | Alarms continue, report history gap; shared disk pressure still requires protection |
| Intelligence failure | Independent monitoring/alarms continue; stale advice labeled |
| Heavy job hang | Timeout/cancel/restart worker; bounded resource use |
| Browser crash | Server-side monitoring continues; local display/delivery limitation explicit |
| Signal K loss | Missing/stale evidence detection; reconnect, never all-clear |
| Corrupt DB or full storage | Isolate affected subsystem; protect essential writes; no silent data reset |
| Thermal or power pressure | Shed optional workload, report degraded operation |
| Pi power/hardware loss | SailboatOS unavailable, independent marine systems and human procedures remain required |

Software process isolation cannot eliminate shared power, hardware, kernel or bus failure. Independent alarm evaluation is distinct from reliable delivery to a phone; verify actual local notification paths, including phone sleep/disconnect and notifier queue expiry. No safety guarantee.

## 16. Storage, power-loss recovery and release layout

MicroSD is bench baseline; assess SSD only with actual write endurance, connection reliability, power draw, thermal and recovery tests. Separate replaceable application, persistent config/state, history, cache and logs. Proposed Linux layout:

```text
/opt/sailboatos/releases/<version>/
/opt/sailboatos/current
/var/lib/sailboatos/{config,history,operational,forecasts,knowledge,charts}
/var/log/sailboatos/
/etc/sailboatos/
```

No migration authorized yet. Verify filesystem, device, backup and power supply; WAL helps transactional consistency but cannot prevent storage failure or guarantee recent commits after abrupt power loss. Controlled power interruptions on isolated bench with verified backups and recovery plan only. Validate consistent database backups/restores and migration compatibility. Keep independently available reviewed emergency references.

## 17. Cybersecurity and trust

Existing [phone guide](phone.md) documents local HTTP/HTTPS, optional ntfy and LAN firewall considerations; current authentication/segmentation and port exposure not certified. Local TLS is not authentication. Target least-privilege service identities, authenticated clients, scoped authorization, internal loopback-only ports where practical, restricted Signal K administration and write APIs, host firewall, credential protection and audit of administrative changes. Explicitly protect against cross-origin requests/CSRF and untrusted LAN clients; no internet port forwarding. Optional remote access through approved authenticated VPN with narrow access and explicit user consent, not remote vessel control. Evaluate local CA trust/key rotation and recovery.

Marine interface read-only enforced at permissions/network/application boundaries where supported; verify that no command route is reachable from UI, AI, external or untrusted clients. Do not assume LAN segmentation or plugin read-only behavior without tests. Protect dependencies and updates: lockfiles, verified artifact provenance/checksum/signature, vulnerability review and owner-approved risk treatment. Historical [release](release-and-rollback.md) notes unresolved npm audit findings from earlier baseline; recheck current versions, do not claim those exact counts remain. No automatic security weakening to simplify setup.

## 18. Observability and energy-aware workloads

Extend existing health API with process state, resource pressure, latency, temperatures, clock quality, storage, DB health, queue status, restart history, data feed age, AI availability, external connectivity and version. Keep low-cost metrics bounded; no mandatory Prometheus/Grafana. Display degraded/missing distinctly from healthy. Diagnostic output excludes secrets and unnecessary private data.

Operating profiles: essential monitoring, normal cruising, advanced planning, optional AI assistance, validated vision workload. Resource Intelligence may estimate the computing energy cost and recommend deferring discretionary work (e.g. calibration during shore charging). No automatic electrical switching or suspension of required monitoring. Measure consumption at relevant DC boundary including converter losses and optional compute node. ADR-013.

## 19. Development and deployment environments

Windows development laptop and simulation; Linux CI for reproducible tests; ARM64 Pi bench for actual compatibility/latency/storage/power; optional AI dev node for isolated inference tests; approved onboard live deployment only after commissioning. Same domain engines/contracts; separate configuration and data roots, credentials, outputs, notification recipients and labels for simulated/live. Default bench simulation is not live readiness. Never mix replay and operational state or notify real recipients from fault scenarios. Reuse existing recorder/replay and fake-boat fixtures; see [simulation-led validation](features/simulation-and-validation.md).

## 20. Release and rollback

Move gradually from git checkout/npm build toward versioned artifacts, locked dependencies, platform compatibility manifest, checksums/authenticity, build/test evidence, deployment config and migration/rollback plan. No auto-follow of main and no automatic updates underway. Verify source, compatibility, free space and backup before activation; approved maintenance window, health check, owner approval and rollback on failure. Previous app version must be compatible with migrated database, or restore a consistent pre-update backup with explicit data-loss implications. Preserve config, logs, owner data and reviewed procedure versions. CI is not onboard approval. ADR-012.

## 21. Provisional quality targets

| Attribute | Candidate bench acceptance target |
| --- | --- |
| Startup | Basic stack available within 60 s of OS service start; define ready versus running |
| Restart | Initial child restart attempt ~2 s or less, excluding initialization/backoff |
| Alarm timing | Rule-specific feed-to-decision and decision-to-local-delivery latency, missed/late notifications measured under contention; reviewed limits met before optional heavy work enabled |
| UI | Typical local interactions ~200 ms, measured on defined client/network |
| Stability | Seven-day unattended isolated simulation soak after shorter gates pass |
| Memory | At least 20% usable headroom in normal profile; validate metric definition and stress behavior |
| Storage | Bounded growth including WAL, caches, logs and temp files |
| Recovery | Verified representative restart/power-loss and compatible rollback |
| Offline | No mandatory external runtime calls for core |
| Security | Unauthorized client cannot reach admin or vessel-command interface |
| Isolation | No simulated notification/data leakage to live; optional workloads cannot cause unacceptable monitoring delays |

Targets are discussion proposals, not measured results, guarantees or certified deadlines. Agree actual thresholds, test conditions, metrics and stop criteria with owner/reviewer at feasibility gate.

## 22. ADRs and review

The [ADR index](adr/README.md) contains 15 owner-approved decisions (formal lifecycle status Proposed pending review) with context, alternatives, consequences, verification and reconsideration conditions. The owner decision is recorded; formal architecture acceptance requires independent architecture review, applicable safety/security design review and authorized documentation integration, not completed implementation tests. The distinct [architecture, experiment and capability gates](adr/README.md#architecture-experiment-and-capability-gates) specify evidence and authority; verification in individual ADRs belongs to the implemented capability gate unless needed to safely authorize a bounded experiment. Documentation approval is not permission to build or deploy. Existing decisions and safety boundaries remain effective. No exceptions through routine ADR approval to prohibited control paths. Keep ADR history; supersede rather than erase.

## 23. Incremental evolution

| Phase | Small proposed outcome |
| --- | --- |
| 0 | Measure existing Pi baseline |
| 1 | Verify OS/integration choice, isolation, security, recovery |
| 2 | One shared pure calculation runs browser and bounded backend with parity |
| 3 | Minimal persistent operational context and scheduler driven by actual use case |
| 4 | One predictive vertical slice (electrical endurance or weather) |
| 5 | Extend shared Twin capability/context contracts |
| 6 | Optional read-only AI gateway tool demonstration |
| 7 | Distributed compute/vision/advanced planning feasibility |

This does not change canonical roadmap, active work, budget or agent assignments. Prioritize existing bench stabilization. Do not implement speculative platform layers ahead of demonstrated demand. See [AI-SDLC](governance/AI-SDLC.md), [simulation](features/simulation-and-validation.md).

## 24. First technical feasibility experiment: runtime baseline and workload isolation

Recommended first experiment, not yet assigned/authorized: run existing version on isolated Pi 4 bench with fake data and, separately, USB GPS live-source checks if approved. Start without new platform service. Capture exact SHA, OS/Node versions, hardware, configuration, workload and time; repeat and compare baseline versus stress.

| Check | Evidence |
| --- | --- |
| Startup/restart | Ready time, process tree, actual bound ports, restart backoff and recovery |
| Continuous playback | Feed rate, per-process CPU/RSS, cgroup memory, event-loop lag, storage growth |
| Demanding voyage workloads | Distinguish client-side load from actual Pi-side computation; use bounded representative worker/load only in isolated bench |
| Recorder termination | Gap reporting and independent alarm decisions/delivery |
| Signal K disconnect | Stale-data timing, reconnect and no false valid inputs |
| CPU/memory/disk stress | Resource pressure, alarm timing, cancellation; stop before destructive exhaustion |
| Internet loss | Local functionality, cache limitations, no external hard dependency |
| Representative power loss | Backup, isolated bench interruption, integrity/restart/recovery evidence |
| Soak | Short gate then longer run; leaks, logs, DB/WAL growth and temperature |
| DC energy | Idle/normal/heavy profiles at measured supply boundary |

Use approved timebox, scope, safe stop criteria, independent verification and owner feedback. No yacht equipment interruption, live notification, unbounded resource exhaustion, deliberate corruption of sole copy or restart of owner's running service. Compare to baseline, not a fabricated universal Pi specification. Record exact commands/results and unresolved gaps. If Pi capacity or isolation is insufficient, simplify workload or offload optional compute before buying new hardware. No claim current Pi can run all proposed features concurrently.

## 25. Open decisions and handoff

- Verify Pi setup, actual ARM64 native dependencies, MacArthur HAT and single Signal K ownership; resolve OpenPlotter choice through ADR-001 evidence.
- Establish actual resource budgets, timing and isolation; decide if/when independent systemd units are warranted.
- Review API/network trust model, data ownership and operational-state contracts; inventory current proxy routes and admin exposure.
- Decide first shared engine and minimal scheduler use case after baseline.
- Choose storage/release strategy based on bench power-loss and rollback evidence.
- Measure local AI workload and energy before selecting second node.
- Review draft functional proposals [Voyage/Digital Pilot PR #5](https://github.com/jimxer74/sailboat-os/pull/5) and [Resource Endurance PR #6](https://github.com/jimxer74/sailboat-os/pull/6) separately; no reliance on their unmerged interfaces.

The owner-approved target architecture directs evolution of the existing stack, not a replacement design or implementation commitment. No software tests, Pi benchmarks, security scans, hardware checks or live trials were performed for this documentation. All memory allocations, timings and service boundaries are hypotheses until measured. No new runtime or vessel authority; independent review and formal integration remain outstanding.
