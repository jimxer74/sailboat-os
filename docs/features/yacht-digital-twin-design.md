# SailboatOS Yacht Digital Twin — functional and technical specification

**29 December 2026 alignment:** Treat this as a target knowledge/model design, not an upfront graph/platform build. Reuse qualified configuration, evidence and existing domain contracts as UI-led slices require them; keep verified facts, observations, forecast/model estimates, human reports and simulated truth distinct. Compare expected with actual behavior, preserve model/configuration revisions and collect qualified data before empirical learning. Preserve contradictory facts for review rather than silently choose them. The current HR38 profile records a watermaker, but the owner reports none; see [R1 synthesis](../ux/peer-review/R1/CRITICAL-SYNTHESIS.md). Do not credit freshwater production or watermaker loads for this yacht until the configuration discrepancy is resolved and consumers checked in a separate focused task. The following generalized watermaker designs apply only to vessels with qualified capability. No code/configuration changed in T0. ROADMAP alone sequences delivery; no new graph, overlay store or learned safety limits required by this document.

**Passage context:** [Voyage Lifecycle Management](voyage-lifecycle-management.md) provides execution and plan revision identities for matching actual performance, motion, sail and resource evidence to planned assumptions. The twin supplies versioned capabilities/estimates; it never changes the confirmed route.

**Status:** Proposed architecture and product design · 17 December 2026. No implementation, equipment purchase, control authorization or ownership assignment is implied.

Parents: [canonical vision](../../VISION.md), [strategic roadmap](../../ROADMAP.md), [strategic opportunities](../strategic-opportunities.md), [Intelligent First Mate](intelligent-first-mate-design.md), [initial operational design](operational-intelligence.md). Baseline reviewed: [b2ffca5](https://github.com/jimxer74/sailboat-os/tree/b2ffca5769ea7b447ed4cbbd735de70cd26d60cb). This is an additive design; existing engineering contracts, safety rules and commissioning milestones remain authoritative; current delivery follows [AGENTS.md](../../AGENTS.md), not historical fixed agent assignments.

## 1. Executive summary

The Yacht Digital Twin is the common vessel knowledge and modelling foundation for all five SailboatOS pillars. It represents the actual individual yacht, not only its make/model, and connects equipment identity, topology, live observations, operational capabilities, behaviour, maintenance, resources and historical evidence.

It answers: What is installed? What is its current condition? Is behaviour expected for the circumstances? What may happen next? What if equipment or circumstances change? What have we learned? A twin should know what it does not know. A static inventory is a starting digital model; a synchronized read-only representation is a digital shadow; predictive and counterfactual models form the progressively richer advisory twin. These are working product distinctions, not certification terminology. Bidirectional physical control is neither needed nor authorized.

Eight flagship opportunities: individual behavioural models; capability/dependency reasoning; condition-based technical health; resource autonomy; empirical sailing polars/comfort; virtual voyage experiments; persistent vessel knowledge and digital passport; observability and evidence coverage. The most valuable outcome is cross-domain reasoning: e.g. weather affects speed, steering load, electricity, crew demand, ETA, and remaining destination options. First Mate owns intent, tasks, decisions and attention; Twin supplies facts, capabilities, evidence, models and predictions.

## 2. Research and design principles

References verified at overview/documentation level on 17 December 2026:
- [NIST digital twin standardization](https://www.nist.gov/digital-twins/digital-twin-standardization) and [Digital Twin Core Conceptual Models and Services](https://www.nist.gov/publications/digital-twin-core-conceptual-models-and-services?trk=article-ssr-frontend-pulse-little-text-block): modular information models and interoperability; ISO 23247 manufacturing work is inspiration, not a marine compliance claim.
- [DNV-RP-A204 assurance of digital twins](https://www.dnv.com/energy/standards-guidelines/dnv-rp-a204-assurance-of-digital-twins/): trustworthiness and risk/assurance considerations. No claim of certification or full recommended-practice compliance.
- [W3C PROV-DM](https://www.w3.org/TR/prov-dm/): distinguish entities, derivation activities and responsible agents; adapt a small provenance subset, no RDF requirement.
- [DTDL model concepts](https://learn.microsoft.com/en-us/azure/digital-twins/concepts-models): typed properties and relationships inspire a portable local metamodel; no Azure dependency or commands.
- [Signal K specification](https://signalk.org/specification/latest/) and [full/delta model](https://signalk.org/specification/1.8.4/doc/data_model.html): reuse marine paths, sources, timestamps and units. Do not fork the marine data standard.

Design decisions: local-first; boat-agnostic engine; typed, versioned data contracts; evidence over assumptions; observed/estimated/hypothetical separation; minimal hardware; fit-for-purpose fidelity; explainable deterministic calculations first; independent alarms and navigation; no mandatory graph DB, cloud, 3D model, AI or second telemetry bus. Market and novelty hypotheses are not an exhaustive competitor or patent review.

## 3. Product scope and users

| Stakeholder | Jobs the twin supports |
| --- | --- |
| Solo skipper | Know limitations, reserves, changes, and recovery options |
| Sailing couple / novice crew | Understand equipment, fallback and verified procedures |
| Owner/liveaboard | Maintenance, costs, resources, refit records and knowledge retention |
| Service technician | Owner-approved as-built topology, evidence and fault history |
| Instructor | Compare replayed manoeuvres and outcomes |
| Future buyer | Owner-selected transferable maintenance and equipment history |
| Rescue personnel / shore contact | Approved emergency packet with dated verified vessel facts |

No stakeholder obtains automatic access. Private crew, position, documents and identifiers remain local by default. Insurance/resale usefulness is a hypothesis, not a guarantee or obligation.

## 4. Current repository and HR38 baseline

Reuse [boat schema](../../packages/boat-config/src/schema.ts) and [HR38 config](../../packages/boat-config/boats/hr38.json) (v1 Zod, equipment presence present/absent/unknown/planned, safety observe-and-advise, empty commandedSystems). Reuse [data quality](data-quality-and-health.md), [recorder](time-series-recorder.md), [electrical layout](../electrical.md), [helm load monitor](autopilot-load-monitor.md), Voyage polar/comfort/rolling models and Watchkeeper output. Current recorder: independent process, SQLite, deadband/heartbeat, explicit gaps, bounded retention, replay/export. Existing UI and alarm consumers remain unchanged. The source tree has no dedicated twin package at this baseline. Bench simulations do not prove physical installation or sensor availability.

| Equipment / domain | Recorded baseline | Twin verification needed |
| --- | --- | --- |
| Hull | 1980 Hallberg-Rassy 38, id hr38 | Actual dimensions/draft, displacement, loading, condition; do not assume generic specs |
| House | 400 Ah nominal, 4 Renogy 12 V 100 Ah LiFePO4; Victron SmartShunt | Usable capacity, age, topology, calibration; per-battery current paths not live |
| Starter / thruster | Separate Optima BlueTop AGM, isolator | Capacity, supply paths and actual isolation; no house-bank substitution |
| Solar | 2 x 350 W, separate Victron MPPT 100/20 | BLE source IDs, actual output, shading, controller limits |
| Wind generation | Rutland 1200, regulator | Wiring, measurement availability |
| Engine / charging | Volvo Penta D2-75, 115 A nominal alternator; Renogy 60 A DC-DC reported set 30 A | Actual alternator path, charger setting, no direct DC-DC telemetry, output and load limits |
| Inverter | Renogy 3000 W nominal | Actual consumption and circuits |
| Steering | EV-200 via Axiom, ACU-200, EV-1, rudder reference; Type 1 linear drive owner-reported unconfirmed; Geonav/Cetrek backup | Verified drive, mode, supply/common dependencies, fallback function; current shunt planned, not fitted |
| Navigation | Axiom 7, SeaTalk NG, Airmar DST810, AIS, VHF and wind instrument | Source identities, GNSS and wind/heading/rudder/attitude data availability |
| Radar | Quantum Wi-Fi to Axiom | Present independently; no supported Twin feed; never intercept or bridge |
| Rig | Main with three recorded reefs, genoa, staysail, drifter, pole and traveller | Actual sail state, dimensions, condition; manual initially |
| Fuel | Approx. 220 L nominal, Racor 500 | Actual fuel quantity and burn; no sender recorded |
| Watermaker | Owner reports not installed (29 Dec); current boat config conflicts | Resolve recorded configuration and consumers; do not credit production |
| Bilge | Johnson 4000 manual pump and float switch recorded; other pump wiring uncertain | Identify actual pumps, running telemetry, distinguish switch from pump flow |
| Ground tackle | 50 m chain + 40 m rope recorded | Actual deployed rode, anchor, depth reference and geometry |
| Communications | Starlink Mini | Connectivity, consumption and redundancy |
| MOB / camera | Two lifejackets with AIS beacons; forward camera planned | Beacon identities, approved tests; no camera coverage before installation |
| Compute | Planned Pi 4 core; MacArthur HAT deferred | Real installation/power/network and endurance |

All equipment ratings are reported/configured, not verified usable capacity, safe operating limits or measurements. Approximate diagram is not a wiring instruction. No purchase, wiring change or invasive test from this specification.

### Current maturity cross-reference — 22 December 2026

At reviewed main [d1850d4](https://github.com/jimxer74/sailboat-os/tree/d1850d48bee21edd697fead28b819ac274415a8e), the boat configuration, data-quality layer and recorder are reusable foundations; the source inventory does not establish a dedicated implemented Twin service/model registry. The recorder samples latest values at one-second ticks with a minimum configured interval of one second; default attitude uses a five-second interval, 0.5° deadband and 60-second heartbeat. No complete high-rate IMU capture, synchronized motion/sail/environment dataset or measured response model is established. The [motion-learning specification](../specs/vessel-motion-learning.md) owns that acquisition and hybrid physics-based learning target; [recorder scope](time-series-recorder.md#current-scope-and-motion-learning-boundary--22-december-2026) documents the actual sampling limit. Verify sensor availability at commissioning rather than inferring it from configured paths.

The [Voyage polar](../../apps/web/src/voyage-polar.ts) has explicitly invented bench defaults and a configurable performance contract. [Watchkeeper](../../apps/web/src/watchkeeper-view.ts) maintains skipper-declared sail state in memory. The [Voyage weather path](voyage-implementation-status.md) caches recent matching forecasts but does not establish persistent comparable forecast history. These are inputs to incremental shared contracts, not evidence that the twin or calibrated vessel models already exist. E08–E10 in the [engineering backlog](../engineering-reconciliation-backlog.md) track forecast history, shared vessel/performance/sail state and pre-season motion/context recording. Keep these shared between Voyage, Watchkeeper, First Mate and Twin; no upfront graph infrastructure or duplicate telemetry stores. Source inspection only; no new runtime tests or onboard validation.

The [OT instrumentation research](../research/ot-sensor-instrumentation.md) records fuel flow and tank level options, engine telemetry, EV-1 limitations and dedicated motion sensor candidates for future resource and behaviour models. Survey and qualify inputs before selecting hardware or treating quantities as measured.

## 5. Functional model: eight interconnected twins

| Submodel | Scope | Example output |
| --- | --- | --- |
| Asset and configuration | Hull, rig, components, locations, model, serial, installation, revisions | Known equipment and verified facts |
| System topology | Electrical, mechanical, hydraulic, data and functional dependencies | Impact of lost component, common-mode dependencies |
| Live state and observability | Qualified telemetry, manual state, coverage and timestamps | What is known now and from where |
| Sailing behaviour | Polar, leeway/current separation, sail state, motion, helm demand, manoeuvre memory | Condition-dependent expected speed/load range |
| Resource autonomy | Electrical energy, fuel, water, other consumables | Forecast reserve ranges and limiting resources |
| Condition and maintenance | Run hours, inspections, service history, anomalies and spares | Evidence-backed review/service task |
| Knowledge and digital thread | Manuals, diagrams, photos, procedures, part changes, ownership history | Searchable evidence and configuration as-of date |
| Simulation and learning | Hypothetical state, model registry, calibration and replay | What-if comparison, approved new model |

Separate environmental context (observed weather, forecast, waves, current, geography, time) from vessel identity. Separate private crew preferences and intent from transferable vessel records. A twin is not one giant mutable JSON state.

## 6. High-value workflows and novel opportunities

### A. Vessel behaviour fingerprint
Build conditional baseline of speed, heel, rudder activity, energy and motion by sail configuration, true wind angle/speed, sea state, current, propulsion, loading and configuration revision. Rising pilot demand and declining speed under comparable conditions may suggest sail-balance review, fouling, sea state or sensor bias; correlation is not diagnosis. Provide comparable sessions and confounders. Compare sister yachts only with opt-in anonymized data and compatible contexts (future).

### B. Mission resilience and dependency reasoning
A primary autopilot reported failed prompts review of remaining steering capability, backup verification and human workload. Original route assumptions may no longer hold. Model independent physical navigation separately from the Twin's observation coverage. Missing pilot data means unobserved, not failed. Common dependencies (e.g. power distribution, steering mechanism, heading sensor) can invalidate supposedly redundant systems; do not assume backup independence. First Mate translates affected capabilities into review tasks; Voyage compares alternatives using approved inputs.

### C. Energy, water and fuel co-planning
Weather, motion and sail choice influence steering demand, generation, motoring and travel time. Forecast reserves on each route, including compute, communications and watermaker loads, with uncertainty. A longer sheltered route might consume less power. Track fuel quantity manually until measured; nominal tank capacity does not imply full. Watermaker output and demand are initially manual. Show separate limiting resources rather than a single unexplained autonomy score.

### D. Explainable maintenance and diagnostic evidence
Compare bilge float/pump events, engine runtime/temperature, charge patterns and steering load against baseline. Example: starter voltage suggests charging, house current is negative; possible load, DC-DC, source gaps or charging restrictions. No telemetry on DC-DC means no confirmed diagnosis. Generate owner-approved evidence packet: relevant traces, configuration, manual section, observed conditions, missing data and work history. Suggest review/inspection, not unsafe electrical or mechanical action. Acoustic/vibration and thermal sensing later; noise, mounting and operating conditions matter.

### E. Empirical sailing and comfort models
Compare actual speed with polars and forecast; condition-specific comfort/helm workload for this yacht; review reef/sail configuration trade-offs through existing Voyage services. Record actual sail state manually first; distinguish STW from SOG, true wind water vs ground, magnetic vs true heading. Avoid inferring current or performance from one uncalibrated source. Do not recommend sail manoeuvres solely from learned performance.

### F. Manoeuvre memory
Supervised open-water trials of speed response, turning, steering and drift with known sail/engine configuration and sensor accuracy. Potential future arrival-planning ranges; ordinary GPS is insufficient for close-quarters precision. No automated docking, clearance guarantee or physical control.

### G. Refit impact analysis and technical passport
What changes if adding solar, replacing battery, relocating antenna, adding a sensor or changing sail? Compare candidate graphs, estimates, shared dependencies and model invalidations. Keep as-designed, owner-reported and as-built topology separate; do not use model as installation approval. Attach verified diagrams, manuals, parts, service and inspection records with version and location. Preserve replaced component history, transfer only owner-approved redacted facts at sale.

### H. Observability twin and value of information
Distinguish installed, functional, observed and validated. List missing inputs and which predictions/advisories they block. Example: a pilot shunt could validate steering demand, but no direct current path exists yet. Rank future sensor experiments by blocked useful use cases, cost/power/integration burden and verification potential. Do not infer safety from absent alerts. This helps prioritize hardware without unnecessary spending.

### I. Virtual experiments and replay
Fork a dated twin snapshot and explore conditions without touching live state: less solar, delayed arrival, lost steering telemetry versus actual fault, equipment replacement, alternative destination, different crew count. Show differences, assumptions, unsupported calculations and evidence horizon. Replay actual voyage with exact historical config/model or clearly-labelled re-analysis using newer versions. Never contaminate live learning or decisions with simulated facts.

### J. Closed learning loop
Plan -> observe -> compare -> explain deviation -> propose revised assumption -> review -> validate -> use approved model next voyage. Longitudinal knowledge becomes more valuable with repeated representative sailing, not mere data volume. Learn from near-misses and interrupted tasks through owner-reviewed debrief without claiming causation or automatically relaxing limits.

## 7. Relationship to all five pillars and First Mate

| Pillar | Twin supplies | Pillar owns |
| --- | --- | --- |
| Voyage | Approved performance/comfort model, resource/capability constraints, evidence and config version | Route search, ETA, forecast, alternatives and rankings |
| First Mate | Verified facts, capability impact, model/coverage status, predictions | Intent, phase confirmation, tasks, scheduling and briefs; shared decision history through attention contract |
| Watchkeeper | Relevant equipment/rig/steering constraints and coverage | Traffic calculations, observation/advisory and withdrawal |
| Engineer | Asset graph, state, history, model registry and maintenance evidence | Diagnostic hypotheses, maintenance workflows and resource analyses |
| Cruising & Shore | Owner-approved facts/resources, service needs and exportable summaries | Logistics, communication, privacy-scoped sharing |
| Independent alarm engine | No dependency on Twin | Existing deterministic alarms and notifier |

Example cross-domain workflow: forecast update -> Voyage revises stage timing -> resource model projects greater consumption and lower charge -> capability assessment flags uncertain autonomy -> First Mate asks review of reserve and arrival alternatives. No service silently changes active route or safety limit. Twin may report new evidence/impact, never schedule physical tasks independently. Use the [shared intelligence architecture](../../ARCHITECTURE.md#shared-intelligence-architecture--22-december-2026) for common vessel, forecast, decision and evidence boundaries. No fixed Codex/Grok split; owner selects one end-to-end slice under AGENTS.md.

## 8. Logical architecture and deployment

```mermaid
flowchart TD
  SK[Signal K live observations] --> Q[Shared data quality]
  SK --> A[Independent alarm engine]
  Q --> R[Existing recorder / replay]
  Q --> S[Read-only state adapter]
  C[Boat config v1] --> G[Versioned asset and relationship graph]
  U[Owner survey / documents / service records] --> G
  G --> T[Twin query and snapshot core]
  S --> T
  R --> T
  T --> M[Model registry and approved analytics]
  M --> H[Hypothetical scenario runner]
  T --> P[Five intelligence pillars]
  M --> P
  P --> D[Shared decision and attention policy]
  D --> F[Shared timeline / First Mate / contextual views]
  A --> UI[Existing alarm channel]
```

Arrows are data flows only. A Twin crash, storage failure, stale model or AI failure cannot interfere with alarms, Signal K publishing, chartplotter or autopilot. Initial pure TS package + read-only adapter + local UI; independently supervised service only when justified. Existing Pi 4 / Windows bench adequate for initial graph and models; optional separate compute for vision/LLM later. No mandatory external runtime or network.

## 9. Information metamodel and identity

Typed node categories: Vessel, System, Component, Circuit/Connection, Sensor, DataBinding, Capability, Resource, Consumable, Location, Document, MaintenanceEvent, ModelArtifact, Observation/DerivedResult reference. Crew/private records and voyage intent remain separate scoped domains; avoid unnecessary PII.

Stable vessel-scoped instance IDs, not model names or mutable labels. Each physical replacement creates new instance ID and installation interval; type ID describes model family. Keep aliases mapping legacy boat-config and Signal K path IDs; do not assume source label uniquely identifies physical sensor. Resolve ambiguity manually. Two MPPTs with same model remain separate instances; repeated hr38 fixture must not imply identity across different vessels.

Typed directed edges (from -> to):
- contains / installedAt: system or equipment -> component/location.
- suppliesPowerTo / connectedTo: verified electrical/data connection; distinguish physical power vs data, expected vs observed.
- measures / publishesPath: sensor -> measured property/binding.
- dependsOn: capability or component -> required dependency, with optional group/rule.
- providesCapability: component -> capability.
- hasFallback: primary capability -> alternative capability; independence and verification not implied.
- documentedBy / servicedBy / replaces: asset -> document/event/previous instance.
- derivedFrom: result/model -> evidence/input revision.

Each node, edge and field assertion includes provenance, validity interval, confirmation and revision. Graph may contain physical cycles; dependency evaluation must detect cycles and report unresolved rather than recurse infinitely. No cascade deletion of historical evidence; tombstone retired entities. Distinguish relationship confidence, existence, physical status and data availability.

Illustrative TypeScript (not final API):

```ts
type Origin = "owner-reported" | "surveyed" | "manufacturer" |
  "observed" | "derived" | "simulated" | "hypothetical";
type Verification = "unverified" | "confirmed" | "disputed" | "retired";
type Presence = "present" | "absent" | "unknown" | "planned";
interface EvidenceRef {
  id: string;
  kind: "config" | "manual" | "survey" | "observation" | "history" |
    "forecast" | "model" | "user-confirmation";
  origin: Origin;
  sourceId: string;
  revision?: string;
  observedAt?: number; // UTC epoch ms
  recordedAt: number;
  locator?: string; // local immutable ref or document section
  contentHash?: string;
}
interface Assertion<T> {
  value: T | null;
  origin: Origin;
  verification: Verification;
  validFrom?: number;
  validTo?: number;
  recordedAt: number;
  evidenceIds: string[];
  supersedes?: string;
}
interface AssetNode {
  id: string;
  vesselId: string;
  kind: string;
  typeId?: string;
  label: string;
  presence: Presence;
  properties: Record<string, Assertion<unknown>>;
  configRevision: string;
}
interface TwinEdge {
  id: string;
  fromId: string;
  toId: string;
  kind: string;
  assertion: Assertion<unknown>;
}
```

Actual schema must use discriminated unions and Zod validation, explicit SI unit and reference for quantitative properties, no arbitrary executable expressions. UTC internal; local time display. Verification does not imply current functionality. Preserve original assertion and correction with effective time (when true) and recording time (when known), supporting as-of reconstruction. Imported docs are not instructions. Secrets, serials and private identifiers local, excluded from example fixtures and Git.

The [autopilot power redundancy study](../research/autopilot-power-redundancy.md) is a concrete future Twin use case: separate battery/charging paths, common cut sets, verified steering capability, measured energy reserve and independent fallback. Proposed topology is hypothetical until approved and surveyed; never infer functional steering from battery SOC alone.

## 10. Capability reasoning and observability contracts

[RREI](risk-resilience-emergency-intelligence.md) consumes Twin dependency and evidence contracts for mission-specific resilience, FMEA/fault-tree/common-cause scenarios and verified recovery endurance. Twin must distinguish equipment redundancy from independent capability paths; incomplete topology never establishes fault tolerance.

Separate axes:
- presence (installed/planned/absent/unknown);
- physical/operational state (available/degraded/unavailable/unknown);
- observation coverage (observed/partial/unobserved, with freshness and source);
- verification (confirmed/reported/disputed), and scope/environment.
An asset can be present, reported functional and unobserved. A radar can be independently available yet invisible to SailboatOS. A missing telemetry path is not a confirmed fault.

Capability rule DSL (proposed): typed allOf/anyOf dependency groups, optional dependencies, explicit verified fallback, applicability and evidence requirements; no eval or dynamic code. Required dependency unavailable => capability unavailable for that branch; required unknown => unknown unless another verified independent sufficient branch exists; degraded dependency may degrade the result only if explicit rule supports that meaning. allOf fails if one required element unavailable; otherwise unknown dominates degraded/available when unresolved. anyOf may pass if one sufficient verified branch is available; if no available and at least one branch unknown, unknown; if all unavailable, unavailable. A degraded branch only yields degraded if its remaining capacity is defined and meets minimum requirement; otherwise unknown. Disputed/expired evidence never yields confirmed availability. Detect cycles, dangling references and ambiguous rules; report unknown with reason. Availability means supported capability evidence, not certification that an operation is safe.

Example HR38 automatic steering: pilot branch requires verified power path, relevant sensor/control, drive and steering hardware. Backup branch has separate recorded circuit but common dependencies unknown; owner verification required. No pilot telemetry -> observation gap; no assertion of physical failure. Confirmed pilot fault -> branch unavailable; backup reported only -> overall capability unknown, not available. First Mate receives impacted capabilities, missing evidence, dependency trace, verified fallback and timestamp.

```ts
interface CapabilityAssessment {
  capabilityId: string;
  state: "available" | "degraded" | "unavailable" | "unknown";
  coverage: "observed" | "partial" | "unobserved";
  asOf: number;
  configurationRevision: string;
  ruleVersion: string;
  evidenceIds: string[];
  blockingDependencies: string[];
  unknownDependencies: string[];
  verifiedFallbackIds: string[];
  limitations: string[];
}
```

Keep explanation deterministic. No "safe to sail", no composite readiness score that hides unknowns. Assess observability by use case, not a blanket percentage: e.g. actual house-bank current supported only with verified valid SmartShunt path; DC-DC source attribution unavailable; independent radar operational coverage cannot be assessed from Twin. Observability checklist for each model: necessary source, observed interval, freshness, accuracy, calibration, context, and blocked outputs.

## 11. Live synchronization, history and provenance

Reuse existing shared quality envelope (value, path, source, observedAt, receivedAt, quality, reason, ageMs; SI, null missing). Do not change global freshness/alarm rules. Twin adapters may impose stricter model-specific coverage. Record origin/session (real/simulated/replay/hypothetical), clock status, config revision and source binding. Keep source time and ingest time; reject out-of-order updates for latest state or store for audit, handle duplicates idempotently; reclassify freshness on expiry even without new events. Do not refresh stale data on restart. Conflicting sources surface disagreement; manual overrides require reason, scope, expiry and provenance. Never blend across vessels, origin partitions or equipment revisions unnoticed.

Live state is materialized snapshot, not raw telemetry store. Historical low-rate samples remain in the existing recorder; gaps explicit. The target shared context contract uses vessel/session/configuration and source/calibration revisions, quality, origin and time references. High-rate motion, if justified, uses a bounded capture path with monotonic/sequence timing and a documented UTC mapping; store references rather than duplicate all raw samples in the Twin. Actual sail/propulsion/loading changes are timestamped evidence events, separate from planned states and accepted proposals. Forecast history is a separate shared E08 contract, preserving provider/model, issue time if known, retrieval and valid times, geography, variables, coverage and uncertainty. Bind as-known forecast snapshots and observed context to replay/training without hindsight leakage. Snapshot/query at explicit asOf with revision references; identify mixed-age inputs, timestamp tolerance, and unknown alignment. Historical as-observed replay uses actual config and model versions known at time, separate from current-model retrospective analysis. Retention may remove samples; report unresolved references and gaps, do not claim perfect reconstruction. Store compact immutable evidence bundles for owner-pinned diagnostic/model/replay cases with consent and retention limits; no unbounded copy of recorder.

Model updates, configuration changes, user confirmations, maintenance, task links and derived predictions form append-only digital thread. Use idempotent event IDs, schema version, actor, origin, observed/effective/recorded times, entity ID, revision and references. Corrections supersede rather than rewrite past; owner can delete private material under a defined retention/privacy policy with tombstone/redaction, without exposing deleted values. UTC and clock-discontinuity handling. Rebuild snapshot deterministically with explicit clock, stable sorting and bounded replay.

## 12. Behavioural models, calibration and uncertainty

Model registry entry: modelId/version, domain, target/unit, configuration applicability, required inputs and quality, algorithm and parameters, training/evaluation window, sample counts/coverage, validity domain, uncertainty method, validation metrics, approval state (draft/validated-for-context/approved/retired), fallback and provenance. Models can be generic initial, manually entered, empirical or hybrid; prefer existing Voyage model contracts. Never silently activate a learned model.

Pipeline: select eligible recorded segments -> align observations -> quality and origin filters -> label sail state/propulsion/loading and conditions -> split by voyage/time to avoid leakage -> fit interpretable baseline -> compare against held-out voyages and existing model -> review residuals and coverage -> owner approval -> monitor drift -> rollback or retire. Do not train on synthetic playback as if real; simulated-only models explicitly labelled. Exclude manoeuvres/motoring from steady sailing fit when inappropriate. Avoid treating every second as independent sample; use independent legs/sessions and coverage bins. After refit or sensor recalibration, revalidate relevant models; no automatic pooling across revisions.

Potential methods:
- Performance: bin TWS/TWA by sail plan, robust quantiles or simple interpolated polar with minimum samples; compare observed STW to expected, preserve ground/water wind distinction. Current/leeway estimates require aligned heading, STW, COG/SOG and calibration; uncertainty explicit.
- Comfort: existing HR38 comfort proxy plus measured motion (if verified); not a medical model. The [vessel motion-learning design](../specs/vessel-motion-learning.md) specifies the candidate low-order physically constrained response model (wave encounter frequency, loading, heading/speed, sail-dependent heel, damping/restoring effects), fitted parameters and bounded residual corrections. Predict exposure distributions and uncertainty, not individual wave impacts or proof of stability; rare severe hazards cannot be learned reliably from ordinary voyage history alone. Compare wave direction, period, heading, motion, crew feedback; record subjective labels.
- Steering load: rudder activity, pilot current if installed, sea state, speed/sail balance; separate proxy from direct measured energy.
- Resource: physics and simple state equations first; estimate loads by operating mode and measured baselines.
- Condition: rolling median/MAD, change points, repeated deviations conditional on operating mode. Anomaly is evidence for review, not root cause.
- Manoeuvre: supervised measured response envelopes, holdout and position accuracy limitations.

Prediction output: model/config version, scenario and horizon, value or range, unit, input evidence, applicability, coverage, assumptions, quality and reason if unavailable. Intervals are empirical quantiles or explicit sensitivity bounds, not probability of safety. Do not assign arbitrary confidence percentages. No extrapolation beyond validated domain without clearly marked assumption; default withhold or use reviewed generic fallback. Model freshness separate from measurement freshness. Define domain-specific validation before deployment (ETA/velocity error, energy forecast error and interval coverage, nuisance rates); targets chosen after baseline. Low error on historical data does not prove safety.

## 13. Resource autonomy and example calculations

Energy sign convention: existing Signal K battery current positive charging, negative discharging; validate source sign before integration. Use Wh/J for cross-voltage accounting, Ah only for a defined same-voltage bank; distinguish instantaneous power, energy and nominal capacity. Integrate time-weighted observed power with explicit gaps; do not interpolate long missing intervals. House SmartShunt net current is not the sum of each individual battery current or a direct load breakdown. Do not double-count net shunt with generation/load totals. Charge efficiency, controller/BMS limits, effective capacity, temperature and reserve are model parameters, not inferred certainties.

Simple illustrative Ah forecast: nominal 400 Ah, assumed starting SOC 75%, reserve 20%, average draw 7 A, generation 100 Ah/day -> 168 Ah/day load, -68 Ah/day net, nominal margin 220 Ah, roughly 3.2 days to reserve under constant assumptions. Not actual HR38 autonomy; measured usable capacity, hourly generation/load, charging losses and essential loads can change it. For hourly simulation clamp SOC/capacity only as physical model behaviour, track spilled/limited charge, mark uncertainty, and surface time to planning reserve as range or unavailable. No reserve override or automatic switching.

Fuel remaining = user-verified starting quantity - modelled/measured consumption + confirmed refuels; no tank sender means unknown unless estimated. Water = confirmed starting inventory + estimated production - estimated demand, with independent potable reserve. Model watermaker energy coupling; no automatic operation or water quality claim. Track cooking fuel/food/waste as manual consumables later. Route comparison should expose each limiting resource, uncertainties and alternatives. Never combine contradictory units or assign unknown quantity zero. Twin predicts; Voyage owns candidate evaluation, First Mate owns review tasks.

## 14. Simulation and scenario isolation

Snapshot immutable base: vessel/config revision, graph, model versions, qualified inputs, time, origin. Scenario overlay holds assumptions/overrides (e.g. +30% steering load, reduced generation, confirmed fault vs sensor missing, different sail configuration, changed ETA). No live graph edits, Signal K writes, active route changes, alarm injection or task completion. Separate namespace/storage and clearly marked UI/export. No simulated data in real training. Return baseline/candidate outputs, differences, unsupported fields, evidence, coverage and assumptions. Use seeded fixture/randomness only if reproducible; sensitivity tests and ensembles distinguish assumptions from measured probability. Cache by input/config/model hash; cancel obsolete requests and cap work. Avoid reimplementing routing: request existing pure engine through agreed adapter. What-if user acceptance creates new explicitly confirmed planning assumptions only, not physical command or revised verified fact.

## 15. Persistence, API and service design

MVP: existing Zod boat config remains authoritative for alarms. Read-only importer maps v1 config to separate versioned Twin overlay (e.g. data/twin/), deterministic IDs and provenance; do not auto-edit config or alarms. Unknown fields remain unknown; preserve owner-reported status, flag conflicting records for review. Graph store can start as validated JSON and in-memory adjacency indexes; atomic temp-write/rename for small overlay. If transactional journal/query needs justify, use existing Node SQLite capability with separate file/process; no direct access to alarm state/DB or recorder DB, use recorder's public read/export contract. Proposed tables: assets, assertions, edges, evidence, config_revisions, events, model_versions, model_evaluations, snapshots, maintenance_events, documents, scenarios. Indexed by vessel, entity, revision and effective/recorded time; foreign keys and transactions, bounded queries, schema migrations and integrity checks.

Versioned JSON export: manifest + graph + revision/event stream + optional evidence/documents + approved model artifacts, hashes and scope; validate on import into staging, reject unsupported major schema, preview diff and require owner confirmation. Preserve old revisions; no destructive migration without backup and restore test. Default omit secrets, exact tracks, private contacts, crew records, beacon IDs, serials and proprietary docs unless explicitly selected. Export redaction and portable neutral IDs; no vendor lock-in.

Proposed pure APIs (not built):
- importBoatConfig(config, revision) -> graph + import issues
- validateGraph(graph) -> diagnostics
- resolveAsset(id, asOf, revision) -> assertions and evidence
- evaluateCapabilities(snapshot, ruleSet, asOf) -> assessments + dependency explanations
- getCoverage(snapshot, useCase) -> available/blocked inputs
- evaluateModel(modelVersion, snapshot, context) -> result or unavailable
- compareScenarios(base, overlays) -> differences and limits
- applyApprovedFactChange(command, expectedRevision) -> new revision + event (local Twin metadata only; not a vessel command)

Future HTTP: GET /api/twin/v1/{inventory,graph,capabilities,coverage,snapshot,models,history}; bounded pagination, explicit asOf/revision; optional authenticated local metadata edits with schema validation, expected revision, idempotency and audit; scenario POST only computes hypothetical results. No physical command endpoints or Signal K control writes. Bind service locally, proxy selected API through PWA; review authentication, authorization, CSRF/origin and LAN access before enabling mutations or private views. Read-only initially. Role/consent model separates local owner, crew viewing, approved technician/export; no default WAN exposure. Escape untrusted imported content; documents cannot authorize tools. No credentials in Git, sanitize logs, limit file types/sizes and paths. Optional LLM uses allowlisted read-only queries and source citations; draft changes require review; deterministic UI without LLM.

Reliability: bounded cache, graph size/depth limits and worker timeouts; no busy loops or high-rate duplicated raw history. Candidate bench target (not measured): small HR38 graph and capability query responsive within 200 ms p95 on intended Pi under typical load; measure CPU/RAM/storage/power with recorder and alarms running, adjust target. Fail independently, health/status with last successful snapshot, no alarm dependency. Backup graph/model/journal plus needed evidence, verify checksums and restore in clean bench; document retention/storage budgets and SD endurance. Crash-safe metadata transactions, explicit read-only mode on disk full, rollback version and app compatibility.

## 16. User experience

Proposed Vessel/Twin area (not replacement for instruments):
- Overview: configuration version, known/unknown assets, last survey, current evidence coverage and material changes. No green safe-to-sail verdict.
- System map: selectable logical electrical, navigation, steering, rig, water/fuel and communications topology; distinguish confirmed, reported and unknown edges (not physical wiring instructions).
- Asset card: installed instance, type, location, verification, live data if available, service timeline, manual/photos, dependencies and related capabilities.
- Capability view: available/degraded/unavailable/unknown, reasons, source ages, common dependencies, verified fallback; link First Mate review.
- Observability view: current data gaps, blocked models and candidate verification tasks.
- Behaviour view: observed vs expected ranges with context filters and provenance; anomaly review and compare sessions.
- Resource outlook: ranges, assumptions, reserve horizon and limiting resource.
- What-if lab: fork snapshot, compare with baseline, never mutate live context.
- Knowledge library / passport: searchable documents, locations and service records; export preview and privacy controls.
- Learning review: approve/reject/rollback proposed model updates; show holdout and coverage.

First Mate brief example: "Primary pilot fault reported. Backup capability is unverified. Original passage workload assumptions may no longer hold; review remaining steering capability and alternatives." Link to exact asset/capability/evidence, not a raw graph dump. Avoid notification floods; Twin findings go through existing advisory lifecycle, no independent safety alarm changes. Manual task confirmation remains First Mate responsibility.

## 17. Safety, threat and failure analysis

Observe-and-advise only; no physical write path, no steering/engine/windlass/bilge/seacock/lights control, no radar Wi-Fi bridging, no automatic distress communication. Existing independent alarms, Axiom, Quantum and physical fallbacks remain independent. Proper lookout and independent navigation judgment required. No sleep-window advice, no safe-water claim, no medical fatigue diagnosis, no mechanical diagnosis from one data point, no electrical design approval from approximate graph. No silent updates of thresholds. Existing parked items stay parked.

| Failure / misuse | Required response |
| --- | --- |
| Unknown topology or conflicting inventory | Flag disputed edge; no confirmed dependency claim |
| Missing/stale sensor | Observability degraded; physical state unknown unless independently verified |
| Wrong source/units/sign | Reject or quarantine derived output; preserve evidence |
| Shared dependency hidden | Report incomplete fallback independence |
| Cycle/dangling node | Bounded evaluation, diagnostics, unknown |
| Old forecast or model outside domain | Withdraw prediction or explicit reviewed fallback |
| Clock discontinuity/out-of-order | Revalidate snapshot, expiry and ordering |
| Simulated/hypothetical input mixed with real | Reject cross-origin state/training contamination |
| Configuration change | Version graph; invalidate affected models and assumptions |
| Twin/AI crash or storage full | Independent alarms unaffected; show unavailable/read-only state |
| Malicious manual/import/LLM prompt | Treat as data; schema/permission enforcement; no control |
| Unauthorized export | Deny, log metadata, preserve private records |
| Bad model approval/rollback | Explicit review/version, revert without modifying past evidence |
| Human overtrust | Show limitations and independent verification; no readiness certification |

Assurance follows evidence levels: concept, specified, prototype, bench verified, dockside verified, underway validated for stated context. Use scoped claims and uncertainty. Safety-critical independent procedures remain outside Twin authorization. Review hazard register before expanding to operational use. No real-time control research authorized.

## 18. Incremental roadmap and implementation backlog

| Milestone | First useful deliverable | Gate |
| --- | --- | --- |
| TWIN 0.1 Inventory graph | Read v1 config; typed assets/edges, provenance, coverage, owner survey list; read-only view/export | Deterministic importer, no changes to alarm config, no new hardware |
| TWIN 0.2 Live shadow | Read qualified Signal K state, recorder references, expiry and snapshot/replay | Source/origin isolation, dropout tests, bounded resources |
| TWIN 0.3 Capability twin | allOf/anyOf dependency assessment, verified fallback, First Mate impact contract | Graph validation, unknown vs failure, common-mode tests |
| TWIN 0.4 Resource models | Manual assumptions, energy balance and forecast ranges, route adapters | Sign/units, gap handling, synthetic comparison; fuel/water manual |
| TWIN 0.5 Behaviour and maintenance | Model registry, observed vs expected, technical library and maintenance evidence | Real representative data after commissioning, approved model/version |
| TWIN 0.6 What-if and learning | Scenario isolation, model review/rollback, refit impact and replay | Holdout metrics, reproducibility, privacy |
| TWIN 1.0 Integrated companion | Validated models across pillars, knowledge passport and optional AI | Onboard evidence, measured compute, owner-approved export |

Start with 0.1 + minimal capability fixture (not full platform) to prove First Mate integration; 0.2/0.3 after adapter agreement. Static graph and manual scenario can run before boat access. Protect bench stabilization through May 2027 and June earliest survey/commissioning. No new calendar commitment or agent ownership. Do not interrupt existing work. No Jetson/cloud requirement for initial milestones.

Suggested isolated paths (proposed):
```text
packages/yacht-twin/
  src/schema.ts, identity.ts, import-config.ts, graph.ts, evidence.ts
  src/capabilities.ts, coverage.ts, snapshot.ts, model-registry.ts
  src/scenarios.ts, reducer.ts
  test/fixtures/ (synthetic only)
services/yacht-twin/ (later, only if justified)
apps/web/src/twin-*.ts (coordinated UI)
docs/features/yacht-digital-twin-design.md
```

Epics:
- DT-01 schema/identity/import, DT-02 graph validation/provenance, DT-03 inventory/observability UI, DT-04 survey and revision overlay, DT-05 read-only quality adapter, DT-06 snapshot and replay, DT-07 capability rule engine, DT-08 First Mate impact adapter, DT-09 resource balances, DT-10 model registry/calibration, DT-11 technical library and maintenance, DT-12 isolated scenario runner, DT-13 learning approval/rollback, DT-14 privacy/export/restore, DT-15 real-world validation.
MVP acceptance: config import reproduces known facts and uncertainty; owner-reported drive stays unverified; two MPPT instances distinct; no invented dimensions or per-battery current; radar present/unobserved; unsupported dependency explicitly unknown; manual pilot failure fixture explains impacts; export/reimport deterministically preserves graph/revision; no physical writes and no change to independent alarm operation. Scope excludes full prediction, automatic diagnosis, sensor purchasing, 3D visualization, LLM and full data migration.

## 19. Test and assurance matrix

| ID | Scenario | Expected |
| --- | --- | --- |
| DT-T01 | Import HR38 v1 | Stable IDs, facts and uncertainty preserved |
| DT-T02 | Two same-model MPPTs | Distinct instances and source bindings |
| DT-T03 | Unknown hull/draft/fuel | Null/unknown, no generic substitution |
| DT-T04 | Pilot telemetry missing | Unobserved, not confirmed failed |
| DT-T05 | Confirmed primary fault, backup unverified | Explicit unknown fallback, impact trace |
| DT-T06 | Verified sufficient independent fallback | Rule-supported capability, no safety guarantee |
| DT-T07 | Shared power dependency unavailable | Both affected branches assessed |
| DT-T08 | Graph cycle / dangling ref | Bounded diagnostic, no crash/false pass |
| DT-T09 | Quantum radar no feed | Independent radar recorded, coverage unavailable |
| DT-T10 | Stale/invalid/conflicting sample | Withdraw dependent estimate, expose reason |
| DT-T11 | Duplicate/out-of-order events | Idempotent, as-of state consistent |
| DT-T12 | Replay origin mixed with live | Reject contamination |
| DT-T13 | Equipment replacement | New instance/revision, relevant model invalidated |
| DT-T14 | Recorder retention gap | Explicit unavailable history, no false reconstruction |
| DT-T15 | Energy sign, gap and double count | Correct qualified balance, no unsupported projection |
| DT-T16 | Fuel/water missing | Estimate only with explicit assumptions, otherwise unknown |
| DT-T17 | Model outside training domain | Withhold or marked reviewed fallback |
| DT-T18 | Learning validation/rollback | No auto-activation; reproducible prior model |
| DT-T19 | Hypothetical scenario | No live state or task changes |
| DT-T20 | First Mate intent changes | Only consume Twin facts, no plan override |
| DT-T21 | Disk full/crash/restart | Restore metadata or read-only, alarms independent |
| DT-T22 | Export/import/redaction | Validated revision/hash, private fields omitted |
| DT-T23 | Untrusted document / invalid request | No execution, control or unauthorized changes |
| DT-T24 | Pi concurrent workload | Measured latency/storage/power, alarm independence |
| DT-T25 | Second boat fixture | No HR38 assumptions hardcoded, isolated identity |
| DT-T26 | Field comparison | Observed vs predicted evidence and uncertainty recorded |

Testing levels: unit/schema/property tests, deterministic replay and as-of revision tests, API/persistence/migration tests, second synthetic boat, integration/dropout and independent alarm regression, bench resource measurements, survey verification, supervised dockside and underway observations. Use existing npm test/typecheck/build when implementing; no weakening of tests. Propose quantitative targets after establishing baseline: correct inventory/relationship verification, blocked-model coverage, prediction MAE and interval coverage by context, false/nuisance anomaly rate, retrieval/diagnostic time, resource use, backup recovery and skipper usefulness. Do not infer safety improvement from test pass.

## 20. Commissioning, learning and open decisions

Survey workflow: identify physical components and IDs; record photos/manuals with consent; trace connections by qualified review, verify labels and source mappings; mark owner-reported versus checked; record unresolved wiring and sensor gaps; compare read-only data with independent instruments; verify units/calibration and repeatability; create as-built revision and rollback evidence. Do not operate circuits to test dependencies without appropriate approved procedure. Initial data collection: labelled passages/sail states, weather, electrical and steering observations, known maintenance events, actual vs forecast, crew comfort voluntarily. Capture representative contexts, not just convenient conditions. Prioritize instrumentation based on useful model gaps, not enthusiasm for sensors.

Open decisions: owner of implementation, exact graph schema/IDs and overlay persistence, first two capability fixtures, API boundaries with Voyage/Watchkeeper and First Mate, model validation and retention targets, survey priorities, private export policy and UX, whether later graph DB or service is justified. No software changes or hardware validation are implied by this design.

Long-term ambition: every season produces a better reviewed understanding of the individual vessel. Twin is the shared source of vessel knowledge and predictive context; First Mate translates it into useful operational decisions and preparations. Both remain independently bounded, inspectable and useful without a local LLM. Build the smallest evidence-backed capability first, then expand only when field experience warrants it.
