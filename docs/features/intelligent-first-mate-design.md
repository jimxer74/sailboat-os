# SailboatOS Intelligent First Mate — detailed product and architectural design

**29 December 2026 alignment:** First Mate is a logical coordination capability within the clean-slate contextual companion, not a required standalone app/tab or a prerequisite generic orchestration platform. The initial value is deterministic understanding, projections, preparation and continuity; physical state, strategic intention, tentative options and confirmed passage remain distinct. Reuse existing Voyage, Watchkeeper, weather, recorder and vessel contracts; do not generate domain calculations twice or make UI depend on AI. Analytical corroboration must support, challenge or qualify the skipper's view on the same evidence, not echo it. Flexible discovery and bounded cognitive autonomy remain later ambitions. Use the [current integration direction](../ux/INTEGRATION-PLAN.md), [simulation](simulation-and-validation.md) and ROADMAP to select the next UI-led slice; detailed screens, modules and MVP sequences below are candidate designs, not concurrent assignments. No change to authority or safety.

**Passage lifecycle dependency:** the [canonical Voyage Lifecycle Management specification](voyage-lifecycle-management.md) defines candidate plans, selected next intention, active execution and explicit completion. First Mate consumes this context for preparations, phase, arrival and debrief rather than maintaining a second route library.

17 December 2026 · Proposed design, not implementation or release authorization.

Parent documents: [canonical vision](../../VISION.md), [strategic roadmap](../../ROADMAP.md), [initial Operational Intelligence design](operational-intelligence.md), [strategic opportunities](../strategic-opportunities.md). This specification expands the initial design without superseding validated contracts, existing safety boundaries or delivery milestones. Follow current [AGENTS.md](../../AGENTS.md); historical agent assignments are not active. All examples are hypothetical; no real voyage advice is implied.

## 1. Executive summary

The Intelligent First Mate maintains an understanding of what the skipper intends to achieve, what is happening aboard, what may happen next, and what preparations or decisions are becoming necessary. It compensates for the absence of additional crew by reducing cognitive and administrative workload while the skipper retains physical control and responsibility.

This is not a chatbot, a static checklist, an autopilot or an alternative alarm engine. Its differentiator is anticipatory operational intelligence: organize attention, prepare earlier, identify task conflicts, preserve options, and connect navigation, weather, resources, crew and vessel condition.

Eight key innovations:
- Operational foresight: anticipate demands minutes, hours or days ahead, within available evidence.
- Attention management: identify competing demands, limit nonessential interruptions.
- Intelligent task scheduling: preparation windows, dependencies, deferral and completion.
- Decision deadline intelligence: identify when alternatives may become less viable.
- Intent awareness: preserve objectives and distinguish changing conditions from changed preferences.
- Cross-domain reasoning: connect weather, voyage, equipment, energy and crew.
- Operational resilience: evaluate remaining capabilities after faults or loss of evidence.
- Experiential learning: learn task durations, preferences and boat behaviour with reviewable assumptions.

| Conventional electronics | First Mate |
| --- | --- |
| Shows wind and forecasts | Identifies changing preparation requirements |
| Shows ETA | Coordinates tasks around arrival |
| Reports low battery | Anticipates resource consequences |
| Provides anchor alarm | Prompts review of future exposure, without modifying alarm |
| Static checklist | Contextual, resumable workflow |
| Records voyage | Supports debrief and reviewed learning |
| Responds to questions | Surfaces useful review questions proactively |

## 2. Research foundations and design analogies

Single-pilot aviation resource management inspires task management, situational awareness, decision-making and automation management. Maritime human factors motivate attention protection, interruption recovery and conservative fatigue-related assumptions. Spaceflight mission management inspires managing constrained resources, preparation windows and recovery options. These analogies do not establish marine certifications or proven safety outcomes.

Proposed Five-P continuous assessment (SailboatOS adaptation, not a maritime standard):

| Dimension | Question |
| --- | --- |
| Plan | Is the intended voyage still appropriate? |
| Platform | Is the yacht capable of completing it? |
| People | What are declared crew abilities, preferences and demands? |
| Performance | Is the yacht behaving as expected? |
| Priorities | What should be reviewed now, and what can wait? |

Research starting points for future validation: [FAA aviation handbooks](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation), [UK MCA human element guidance](https://www.gov.uk/government/organisations/maritime-and-coastguard-agency), [IMO](https://www.imo.org/) fatigue and collision regulations, [NASA human integration guidance](https://www.nasa.gov/), [RYA](https://www.rya.org.uk/) recreational passage planning and safety. These are reference organizations, not a newly verified bibliography or exhaustive literature review. Specific claims, procedures and their sources must be verified before implementation. Consult skippers to establish actual needs and baseline workload.

## 3. Operational horizons

| Horizon | Support |
| --- | --- |
| Now | Changes, outstanding actions and concerns |
| Next 30 minutes | Manoeuvre preparation, weather, supplementary traffic context |
| Next 3 hours | Arrival, preparation windows, energy and task conflicts |
| Next 24 hours | Destination suitability, alternatives, reserves and crew preferences |
| Next 7 days | Weather windows, provisioning, maintenance and shore commitments |

Long horizons are limited by forecast and data coverage; no extrapolated certainty. Every brief answers: what changed, what it means, what needs human review next? Provide material changes since last review, not a repetitive list of measurements.

## 4. Practical use cases

### 4.1 Full coastal sailing day

Hypothetical HR38 passage from Preveza towards Corfu, not a route or forecast:
- 07:00 morning brief: weather, alternatives, arrival window, resources and unfinished work.
- 08:00 departure: contextual readiness checklist and unresolved verification.
- 09:30 underway: progress, deviations and supplementary awareness.
- 12:00 mid-passage: forecast changes, ETA and alternative review.
- 14:00 preparation: review tasks before a predicted demanding section, only if actual conditions and lookout permit.
- 16:00 arrival: consolidate harbour information, berth uncertainty, observed wind and preparations.
- 17:30 secured: skipper confirmation, draft logbook, energy and overnight exposure.
- 20:00 tomorrow: voyage options, maintenance and weather outlook.

### 4.2 Departure readiness

Adapt templates to a short coastal trip, overnight or offshore passage, unfamiliar harbour or demanding forecast. Surface navigation and forecast coverage, resource assumptions, redundancy, crew and equipment readiness, communications and alternatives. Distinguish machine-observed evidence, manual confirmation, unresolved items and unavailable data. Examples: instrument updates received, voyage reviewed, berth not confirmed, fuel quantity unknown. Physical tasks remain skipper-confirmed; checklist completion is not certification of seaworthiness or permission to depart. Templates require owner/qualified review.

### 4.3 Preparation opportunity detection

Model upcoming demand peaks (headlands, weather changes, arrival, planned tasks) and suggest reviewing suitable noncritical preparations earlier. Example: meal, harbour information, sail-configuration review and arrival equipment compete for attention later. A low modelled workload is not proof of safe conditions or permission to interrupt lookout. Do not prescribe unsupervised deck work or certify manoeuvres.

### 4.4 Arrival and departure playbooks

Five arrival stages: destination review, preparation, approach, manoeuvring, secured. Review verified access/berth, weather, ETA and alternatives; organize lines/fenders and crew tasks; provide concise outstanding items; use manually chosen low-distraction mode; confirm secured and draft log. Potential playbooks: Mediterranean stern-to, alongside, anchoring, mooring buoy, unfamiliar marina. Use skipper-approved procedures rather than improvised AI instructions. Departure is the reciprocal workflow, including intended destination, unresolved defects, communication and preparation. Initial use case is arrival preparation, not automated docking.

### 4.5 Equipment loss changes voyage feasibility

A confirmed primary autopilot failure may invalidate original workload assumptions. First Mate surfaces remaining verified steering capability, unknown backup availability, increased human demand, voyage reassessment and repair/alternative options. Distinguish confirmed fault from absent telemetry. Apply same reasoning to charging, watermaker, engine, communications and GPS. Do not command equipment or claim a fallback is working without verification.

### 4.6 Living at anchor

Coordinate forecast exposure, battery outlook, freshwater, tomorrow's passage, maintenance and shore plans. A forecast wind shift and reduced generation may warrant reviewing anchorage and reserves before a shore visit. Existing anchor alarm stays independent; no assurance that an unattended boat is safe.

### 4.7 Offshore passage and handover

Daily mission-style brief: progress, forecast coverage, vessel capabilities, resources, unfinished tasks, anticipated demands and alternatives. For multi-person crew, handover includes changes, contacts/concerns from existing Watchkeeper, sail configuration, evidence limitations and next review. For solo sailing, reduce nonessential workload only; no unattended watch or sleep-window recommendations.

## 5. Novel feature opportunities

### Operational debt
Persistent unfinished work, its dependencies and consequence of postponement. Examples: refilling water, investigating a defect, downloading harbour information, replacing spares, reviewing alternatives. Prioritize maintenance and administrative tasks during owner-confirmed suitable periods, not by implying they are safe to perform underway. Distinguish planned deferral from forgotten work.

### Decision deadlines
Track how alternative opportunities evolve, rather than only ETA. In a hypothetical fixed-duration example with six hours of daylight, alternatives taking 2.5, 4 and 5.5 hours have nominal margins of 3.5, 2 and 0.5 hours. After a one-hour delay the last margin is negative. Actual implementation must recompute from current position and forecast, include ETA uncertainty and verified navigational constraints, and treat daylight as one factor, not evidence of safety. Extend to tidal gates, fuel/energy reserves, weather windows, opening times and communications availability. Expose a review deadline or range, not a guaranteed last safe moment.

### Cognitive interruption recovery
Keep resumable workflows. Record completed items, interrupted step, remaining items and time/evidence. A task interrupted by traffic or an alarm is not automatically complete. On resume prompt physical verification where appropriate; re-evaluate expired assumptions. Example: harbour info reviewed and lines prepared, fenders interrupted, berth arrangements outstanding.

### Personal learning
Estimate common task durations, preferred briefing times, departure patterns, comfort and anchorage preferences, consumption habits and recurring postponements. Show proposed changes and evidence; require approval before use, allow rollback. Learned preferences never relax safety rules or imply risk tolerance from past exposure.

### Intent preservation and plan drift
Store skipper-confirmed objectives (daylight arrival, comfort, low motoring, battery reserve, connectivity) separately from the active plan and current observations. Show when the current plan no longer meets original objectives; request review rather than silently changing them. Hard constraints and preferences remain distinct. Keep revision history.

### Operational resilience
A capability graph distinguishes equipment from what the yacht can do. Examples: automatic steering depends on power, pilot, steering hardware and sensors; electrical autonomy on capacity, charging and loads; freshwater production on watermaker and power; navigation on position, independent displays and charts; communications on equipment/power/uplink; manoeuvring on propulsion, steering, crew and conditions. Model required versus optional dependencies and verified fallback. Unknown telemetry does not establish physical failure or availability.

### Counterfactual operational planning
Explore alternate departures, anchor versus marina, hypothetical equipment failure, reduced motoring, and work/connectivity requirements. Use explicit hypothetical inputs, call Voyage/Vessel/other approved analytical services, compare outcomes and show unavailable calculations. Never change active plan without approval. Local AI can explain, but does not calculate unsupported results.

## 6. User experience

Optional First Mate home view:
- Current phase and confirmed intent; ETA range and source.
- Next three review priorities with reasons, time windows and confidence/limitations.
- Unresolved prerequisites, material changes, data coverage and last updated.
- Task list and shared decision timeline with status, defer, dismiss, accept, resume and explicit complete actions. Reuse the [Watchkeeper human interface](watchkeeper-human-interface.md); do not build a competing notification timeline.
- Detailed evidence, alternatives, review history and assumptions on demand.
- Manual low-distraction mode for approach/manoeuvring; independent alarm banner and delivery unaffected.
- Distinguish underway, arrival and anchored views; no "all clear" badge based on incomplete sensor coverage.

Illustrative display: sailing towards confirmed destination, ETA 17:00–18:00; review changed wind forecast, unconfirmed berth and higher-than-assumed electrical use. In arrival mode, surface remaining preparation, berth and independent approach information. Anchored mode emphasizes overnight weather, battery outlook and next departure. Always indicate missing radar coverage on HR38 where relevant.

Voice: reuse the [shared audio/voice design](audio-and-voice-assistant.md). Basic deterministic spoken advisories are early Watchkeeper work; full conversational mode is later. Push-to-talk initially, local recognition if practical. Questions: what changed, what next, why ETA changed, outstanding preparations, reserves, spare location, summarize passage. Context-based reminders and log drafts require confirmation. Voice cannot command vessel equipment, silently mark physical tasks complete or mask alarms. Test wind/noise, gloves, language, offline latency and accidental activation. No continuous listening by default.

## 7. Technical architecture

The [Yacht Digital Twin specification](yacht-digital-twin-design.md) defines the proposed shared evidence, vessel configuration, capability and model contracts. First Mate consumes read-only snapshots and capability assessments; it owns intent, task scheduling and operational briefs, not the underlying vessel facts or domain calculations.

First Mate coordinates operational intent, tasks, preparation windows and briefs; it is not a new domain calculation or agent-orchestration platform. Existing domain services remain authoritative for calculations. The [shared intelligence architecture](../../ARCHITECTURE.md#shared-intelligence-architecture--22-december-2026) and [attention policy](watchkeeper-human-interface.md) define common decision records and delivery. Start with pure TypeScript modules and read-only adapters, not a fleet of microservices.

```mermaid
flowchart TD
  SK[Signal K and verified adapters] --> Q[Data quality and recorder]
  SK --> AL[Independent local alarm engine]
  Q --> T[Yacht Digital Twin and operational evidence]
  T --> V[Voyage / Watchkeeper / Vessel / Cruising services]
  V --> O[Operational Intelligence Engine]
  T --> O
  I[Skipper-confirmed intent and tasks] --> O
  O --> D[Shared decision and attention policy]
  V --> D
  D --> U[Shared timeline / contextual First Mate view / voice]
  AL --> U
  O --> J[Operational journal and replay]
```

Arrows represent information flow, not control. Alarm operation and delivery do not depend on First Mate or its UI.

| Component | Responsibility |
| --- | --- |
| Operational State Engine | Activity, phase and context |
| Intent Manager | Objectives, preferences, constraints and revisions |
| Task Engine | Templates, instances, dependencies and lifecycle |
| Temporal Planning Engine | Preparation windows, review deadlines |
| Event Correlation Engine | Material changes across domains |
| Workload Engine | Task demand and conflicts, not medical assessment |
| Capability adapter | Consume Twin capability and dependency assessments, not a second equipment graph |
| Advisory adapter | Emit First Mate proposals and consume shared attention policy; own task validity, not a duplicate notification engine |
| Learning Engine | Reviewable noncritical planning assumptions |
| Explanation Service | Evidence-linked summaries |
| Operational Journal | Confirmations, decisions, event history and replay |

Reuse [data quality](data-quality-and-health.md), [recorder](time-series-recorder.md), [Watchkeeper phase 3](watchkeeper-phase3.md), [rolling routing](voyage-rolling.md), and existing boat config. Never duplicate CPA, weather routing or independent alarm calculations. A partial rolling stage does not imply a forecast-backed destination ETA. Use versioned contracts and additive adapters under the owner-selected end-to-end task; review material shared-contract changes per SAFETY.md.

## 8. Operational state and intent

A flat phase enum alone is insufficient. Support independent dimensions:

| Dimension | Values (proposed) |
| --- | --- |
| Voyage phase | preparation, departure, transit, arrival, completed, unknown |
| Propulsion | sail, motor, motor-sailing, stopped, unknown |
| Location | berth, offshore, coastal, harbour, anchorage, unknown |
| Human activity | routine, preparing, manoeuvring, declared busy, unknown |
| Capability | available, degraded, unavailable, unknown |
| Intent | current destination/activity and confirmed objectives |

The initial phase vocabulary in [operational-intelligence.md](operational-intelligence.md) is historical input; adapt relevant semantics for the next-version experience. Lifecycle: berth -> preparation -> departure -> underway -> approach -> manoeuvring -> confirmed anchored/moored; permit interruption, diversion, maintenance and unknown. Manual phase confirmation initially; later suggest state with provenance from position, speed, RPM, wind, heading changes, active voyage and anchor watch. Do not infer berth/anchor from low speed alone. Human override must have timestamp and applicability; stale inference cannot silently replace a confirmed state.

Intent fields: voyage/intent ID and revision, selected destination, ETA range/source, confirmed objectives, preference weights or ordering, crew count/capabilities/preferences, known limitations, source and timestamp. Keep active versus hypothetical plan separate. New destination withdraws irrelevant pending tasks with reason; preserve historical completion.

## 9. Data requirements (HR38 first)

| Data | Intended source | Use and limitation |
| --- | --- | --- |
| Position, COG, SOG | Axiom/Signal K or GPS | Progress and context; verify actual source |
| Heading | Raymarine network | Context; distinguish true and magnetic |
| Apparent/true wind | Existing instruments | Sailing/forecast context; distinguish reference |
| Depth/STW | DST810 | Supplementary context/performance |
| AIS targets | Marine network / Watchkeeper | Consume existing advisory, coverage explicit |
| House battery | Victron SmartShunt | Resource outlook; not guaranteed capacity |
| Solar | Victron MPPT | Energy forecast; verify telemetry |
| Steering workload | Supported EV-200 data or labelled estimates | Workload; actual paths unverified |
| Weather, route, ETA | Voyage Intelligence | Forecast-backed horizon, age, uncertainty |
| History | Existing recorder | Replay and learning, preserve gaps |
| Sail configuration | Manual initially | Context |
| Fuel/freshwater | Manual estimates initially | Resources, no invented sensor values |
| Crew preferences | Optional explicit input | Nonmedical planning only |
| Equipment status | Verified inventory and observations | Dependency reasoning |
| Radar targets | Not available via current Quantum Wi-Fi | Explicit coverage limitation |

Onboard availability is subject to commissioning. Simulated, valid, estimated, stale, missing and invalid evidence must be distinguished. Reuse shared envelope (path, SI value, observedAt, receivedAt, source, quality, reason, ageMs) and add origin/session/reference IDs and forecast issue/retrieval/validity times where appropriate. Separate observation, forecast, assumption, human confirmation and derived result. Version each template, model and input snapshot. Missing data is never zero.

## 10. Task model, lifecycle and scheduling

Illustrative TypeScript contract (not final API):

```ts
interface OperationalTask {
  id: string;
  templateId: string;
  templateVersion: number;
  voyageId: string;
  title: string;
  category: string;
  status: "suggested" | "accepted" | "deferred" | "in-progress"
    | "completed" | "dismissed" | "withdrawn";
  priority: "routine" | "important" | "review-soon";
  earliestStart?: number;
  latestReview?: number;
  estimatedDurationMinutes?: number;
  dependencies: string[];
  requiredEvidence: string[];
  evidenceRefs: string[];
  requiresHumanConfirmation: boolean;
  rationale: string;
  limitations: string[];
  createdAt: number;
  updatedAt: number;
  expiresAt?: number;
}
```

Use UTC epoch milliseconds internally; display local time explicitly. Task templates define applicability, prerequisites, duration estimate/range, lead time, evidence requirements, review prompts, priority and version. Stable instance identity derives from voyage, template and occurrence, not time of recalculation. Acknowledgement is not completion; a dismissed task is not silently resurrected. Material changes can create a separately explained review event per explicit policy. Withdraw obsolete timing/advice on expiry; keep applicable manual tasks and history. Physical completion requires human confirmation.

MVP reducer sequence:
1. Validate context and evidence, using explicit clock and input revision.
2. Select applicable templates and instantiate idempotently.
3. Preserve user decisions and task history; reconcile changed intent.
4. Calculate review windows when evidence supports them.
5. Check dependencies and overlapping windows; report conflicts/infeasibility.
6. Rank by deterministic priority and review deadline, stable tie break.
7. Update/withdraw advisories with reason; separate from alarms.
8. Emit brief, audit events and replayable state.

Example: arrival 16:30–17:30, assumed preparation lead 45 min plus 10 min uncertainty margin: review by 15:35 using earliest ETA. The values are illustrative/configurable; expired ETA removes timing claim. Distinguish review deadline from instruction to start a physical action.

Workload scheduling is resource-constrained project scheduling. Tasks have duration estimates, dependencies, time windows and human resource demand. Illustrative sequence: forecast review 15 min, arrival information 20 min, equipment preparation 25 min, arrival briefing 10 min = 70 min serial; with two available qualified crew and independent tasks, information and equipment preparation could overlap for a hypothetical 50 min elapsed schedule. Real task eligibility, proper lookout and vessel operation take precedence. Never assume a crew member is available or assign watch-incompatible work. Initial deterministic heuristic is adequate; later investigate constraint solving with dependencies, crew availability, equipment and uncertainty. Report infeasibility rather than fabricate a schedule.

Advisory lifecycle: reuse shared decision ID/revision, material-change signature, observation/review/expiry time, evidence, assumptions, limits, priority, status and withdrawal reason. First Mate retains task completion semantics; domain proposals retain their own evidence/eligibility and withdrawal authority. Recalculate on material input change or expiry tick; coalesce noncritical notices. Do not delay, suppress, merge away or acknowledge independent alarms. Persist event IDs and state revisions for restart/replay; use explicit handling for out-of-order input, clock changes, stale forecasts and session changes.

## 11. AI and learning architecture

Layer 1: deterministic state, task logic, deadlines, dependencies, quality and advisory lifecycle (required MVP).
Layer 2: statistical prediction using reviewed data: task duration distributions, resource use, performance and anomaly models (later).
Layer 3: optional local LLM for conversational queries, draft summaries, manuals retrieval and explanation of approved service results. Never responsible for alarm delivery or physical commands.

Example question: why is this passage less attractive than this morning? Retrieve original and current voyage evaluation, changes, resource outlook, ETA and relevant limitations. Explain grounded differences with source references. If an input is absent, say so. Treat imported documents and user-provided content as untrusted data; do not allow them to authorize tools or change boundaries. Validate tool requests and structured results, allowlist read-only functions, refuse unsupported claims, retain deterministic text fallback. Draft task/log actions require explicit user confirmation. Avoid storing private crew details unnecessarily.

Rolling averages, robust distributions, regression and event correlation can be explored on the current Pi/laptop. Jetson and onboard LLM hardware are not prerequisites; measure CPU, memory, latency and energy before buying hardware. Learned values are scoped to vessel/equipment configuration and conditions; keep samples/provenance, quality filters, model version, review and rollback. Never learn away a safety limit.

## 12. Safety, trust and failure modes

[RREI](risk-resilience-emergency-intelligence.md) adds mission-specific risk review, verified barriers, dynamic risk accumulation, preparedness tasks and an independently accessible reviewed QRH. First Mate consumes risk findings and manages mitigation tasks; it cannot certify barriers, improvise emergency action sequences or delay independent alarms or immediate actions.

Observe and advise only. No vessel command, no autopilot/engine/windlass/bilge/seacock/light control, no automatic distress call, no remote control. Independent alarms must remain operational without First Mate, AI, UI or internet. Existing chartplotter and Quantum radar stay independent; no radar-link joining/bridging/interception. Proper lookout remains mandatory under COLREG Rule 5. No claim that skipper can sleep or leave lookout unattended, no claim of safe water or safe passage. No clinical fatigue diagnosis.

| Failure | Behaviour |
| --- | --- |
| Internet loss | Local tasks/history and supported cached results remain |
| Forecast expiry | Withdraw unsupported timing/weather advice |
| GPS loss | Position-dependent conclusions unavailable |
| AIS loss | Display lost coverage; no clear-water claim |
| Radar unavailable | Explicit limitation; keep independent equipment |
| Crew information missing | Unknown workload assumptions |
| First Mate crash | Alarms independent; recover state and revalidate |
| LLM unsupported claim | Withhold claim, use deterministic fallback |
| Task status inconsistent/interrupted | Verify physical state with skipper |
| Restart | Restore durable state, revalidate expiries, no duplicates |
| Conflicting sensor data | Expose disagreement; do not select favourable source |
| Clock discontinuity | Invalidate affected deadlines and reassess |
| Storage full | Report journaling/persistence failure; preserve independent alarms |
| External data stale/untrusted | No unsupported route, harbour or procedure claims |

Information classes: routine (on demand/brief), upcoming preparation (task list), developing concern (advisory with reason), urgent deterministic alarm (existing channel). Limit nonessential notifications; manual quiet/approach mode never alters alarms. Distinguish acknowledging advice from resolving the condition. Keep user-owned/private records local; opt-in sharing only through separately designed authorization.

## 13. MVP scope and proposed module layout

Original First Mate MVP concept (candidate requirements, not SailboatOS v0.1 or a selected task): confirmed operational phase, intent/destination/ETA range/crew preferences, versioned contextual checklists (departure/arrival first), task lifecycle and dependencies, simple preparation windows and conflicts, next-priority view, local operational history, restart/replay and basic post-voyage debrief. Runs offline with no new sensors or LLM, on laptop and later Pi. Start with fixtures and manual input. Integrate actual voyage data after agreeing adapter contracts.

```text
packages/operational-intelligence/
  src/types.ts
  src/context.ts
  src/intent.ts
  src/tasks.ts
  src/scheduling.ts
  src/advisory.ts
  src/reducer.ts
  test/
apps/web/src/
  first-mate-view.ts
  first-mate-state.ts
  first-mate-adapters.ts
```

Proposed paths only; no code or ownership implied. Follow [AGENTS.md](../../AGENTS.md). Keep changes bounded and reuse existing Voyage, Watchkeeper and shared UI contracts; one owner-selected implementer owns the end-to-end slice, with focused independent review where required. Keep existing tests and contracts. Persist locally using existing suitable storage pattern after review; no mandatory new database, broker or account. Keep deterministic core independent of DOM, network, wall clock and LLM for reproducible replay.

Out of MVP: automatic phase classification, full scheduling optimizer, vessel control, LLM, cameras, acoustic monitoring, remote coordination, learned models, automated distress, docking guidance and complete digital twin. No need to wait for these to deliver contextual workflow value.

## 14. Development milestones (proposed, not dated commitments)

| Version | Capability | Dependency / gate |
| --- | --- | --- |
| 0.1 Contextual | Manual phase, intent, checklists, tasks, preparation timeline, journal | Laptop, deterministic replay, local persistence |
| 0.2 Connected | Read-only Voyage ETA, Signal K evidence and existing weather results | Agreed contracts and freshness tests |
| 0.3 Anticipatory | Material changes, task conflicts, decision deadlines and workload windows | Scenario tests and verified assumptions |
| 0.4 Vessel-aware | Digital twin dependencies, resource outlook and capability reasoning | Verified inventory and source coverage |
| 0.5 Learning | Reviewable task durations, preferences and behaviour | Representative onboard observations |
| 1.0 Integrated companion | Operational reasoning, optional voice/AI and cruising/shore coordination | Field validation, measured compute needs and privacy controls |

Protect current bench stabilization through May 2027 and June 2027 earliest onboard commissioning. New work requires owner selection after current Voyage verification and prioritized early Watchkeeper work; no separate parallel stream.

## 15. Test matrix and validation

| ID | Scenario | Expected result |
| --- | --- | --- |
| FM-01 | Normal departure/arrival | Contextual tasks appear |
| FM-02 | ETA slips two hours | Update timing; no duplicate tasks |
| FM-03 | Forecast expires | Unsupported advice withdrawn |
| FM-04 | Conflicting deadlines | Explain overlap and infeasibility |
| FM-05 | User dismisses recommendation | No repetitive nuisance resurrection |
| FM-06 | Equipment telemetry unavailable | Unknown, not confirmed failure |
| FM-07 | Confirmed equipment failure | Affected capabilities flagged; fallback verified |
| FM-08 | First Mate unavailable | Existing alarms independent |
| FM-09 | Simulated versus real | Explicit provenance |
| FM-10 | Restart | Restore state, revalidate and deduplicate |
| FM-11 | Interrupted preparation | Resume, prompt physical re-verification |
| FM-12 | Changed destination | Withdraw superseded tasks; retain history |
| FM-13 | Critical alarm active | Alarm presentation/delivery unaffected |
| FM-14 | No internet | Core workflows functional |
| FM-15 | Invalid AI explanation | Withhold unsupported claims |
| FM-16 | Out-of-order/duplicate event | Deterministic identity and state |
| FM-17 | Clock change/expired input | Reassess deadlines, no stale certainty |
| FM-18 | Missing forecast horizon | No invented final ETA |
| FM-19 | Task conflict with lookout | No instruction compromising watch |
| FM-20 | Storage full/failed recovery | Explicit loss of persistence, alarms independent |

Use pure unit tests, deterministic scenario replay, restart/dropout tests, PWA interaction tests and skipper walkthroughs. Compare simulated outputs with recorded evidence, then supervised dockside and underway trials following existing commissioning gates. Success metrics: administrative preparation time, missed noncritical tasks, screen interactions, reassessment time, nuisance advisory rate, technical information retrieval time, task-duration forecast error and perceived workload. Preserve offline operation and independent alarms. Establish baseline and review with representative solo/couple users; do not claim measured improvement before trials. Software test success alone does not establish operational safety.

## 16. Long-term direction

Across multiple seasons, reviewed observations could build a vessel-specific knowledge base of performance, electrical and steering demand, maintenance, typical operational difficulties and skipper preferences. Better briefs emerge by connecting tomorrow's weather window, resource reserve, unfinished maintenance and intended destination, not by presenting more dashboards. Data value depends on representative coverage, quality and validated interpretation; no guaranteed learning curve or delivery date.

Three foundational engines: context and intent, anticipatory task management, cross-domain operational reasoning. Start with arrival/departure as a recurring, clearly bounded practical application, then extend to passage management, anchorage, resources and resilience. The Yacht Digital Twin is the next shared architecture design subject. Subsequent design exercises: detailed operational event/temporal contracts, arrival and departure playbooks, human workload modelling.

Ultimate ambition: let the skipper concentrate on sailing while SailboatOS handles as much surrounding information processing, anticipation, preparation and coordination as reasonably possible.

## 17. Open decisions and scope

Owner decisions: implementation agent ownership; phase UI and templates; reminder/dismissal policy; task persistence and retention; whether to offer an optional home view; first replay fixture and baseline user study; integration contract with Voyage and Watchkeeper. These are proposed designs and examples, not implemented features, validated algorithms, confirmed market novelty or authorized safety changes.
