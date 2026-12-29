# Operational Intelligence Engine — initial feature design

**Status clarification — 29 December 2026:** Retained initial design/history; [Intelligent First Mate](intelligent-first-mate-design.md) is the consolidated functional proposal, VISION/ROADMAP and [integration direction](../ux/INTEGRATION-PLAN.md) govern current development. Do not treat the original first-release checklist/phase UI as a second mandatory product design. Adopt relevant behavior through small UI-led slices; no separate operational engine or competing state store presumed.

**Shared context dependency:** use the [Voyage Lifecycle Management](voyage-lifecycle-management.md) execution and plan revision for OperationalContext; selected next intention supports preparation, active execution supports underway tasks and explicit completion supports debrief.

> **Detailed design:** [Intelligent First Mate — product and architectural design](intelligent-first-mate-design.md) expands this initial specification with use cases, novel opportunities, operational state and intent, task scheduling, data requirements, safety, MVP, version roadmap and test matrix. This initial design is historical input to the detailed design, not a separate current contract or implementation order.

Status: proposed, 17 December 2026. First detailed design under the [canonical vision](../../VISION.md). No implementation or ownership assignment is implied.

## Goal and first release

Reduce the skipper's planning and preparation burden by correlating voyage phase, intended arrival, forecast changes, vessel evidence, crew preferences and outstanding tasks. First release: manual/confirmed phase, reusable departure and arrival checklists, simple deterministic preparation windows, prioritized review brief and debrief. Runs offline on existing TypeScript/Pi architecture. No language model required.

## Scenario: approaching an unfamiliar harbour

The skipper confirms intended arrival and expected ETA window. A cached forecast suggests increasing wind before arrival. The engine surfaces a harbour-information review, lines/fenders preparation, crew briefing and review of alternatives. It explains the forecast age and uncertainty; if ETA slips, it recalculates windows. If the route is unknown or conditions are stale, it removes timing claims, preserves manual tasks and states missing evidence. During a high-priority alarm, nonurgent presentation may be deferred, but alarm presentation and delivery are never intercepted. No instruction to leave lookout unattended, no claim a manoeuvre is safe.

## Proposed domain contracts

The [detailed First Mate design](intelligent-first-mate-design.md) expands these initial contracts. Use the [shared architecture](../../ARCHITECTURE.md#shared-intelligence-architecture--22-december-2026) and [decision timeline/attention policy](watchkeeper-human-interface.md) for common advisory identity, revisions, urgency and presentation. Operational tasks and physical completion remain First Mate responsibilities.

- OperationalPhase: at-berth, preparing-departure, manoeuvring, motoring, sailing, approaching-arrival, anchored, maintenance, unknown. Manual confirmation overrides inferred phase; confidence, timestamp and source retained. No inference from SOG alone.
- OperationalContext: voyage ID, phase, confirmed destination, ETA range, weather evidence, vessel capability state, crew preferences, outstanding tasks and quality coverage. Unknowns explicit.
- TaskTemplate: version, applicability, prerequisites, duration estimate, preparation lead-time range, priority, required evidence, user-verification prompts, safety classification.
- TaskInstance: stable ID, template version, status (suggested, accepted, deferred, completed, dismissed, withdrawn), optional time window, reason, source references, dependencies, acknowledgement and audit history. Never auto-complete a physical action from inference alone.
- Advisory: stable ID, observation time, expiry, priority, explanation, assumptions, evidence references, limitations and withdrawal reason. Advisory is distinct from deterministic alarm.
- Capability: available, degraded, unavailable, unknown; verified fallback, dependencies, evidence and consequences.

Use pure reducers with explicit time and input snapshots. Persist only state/events needed for resume and replay; avoid a new database or broker unless justified. Define units, evidence age and identity using existing quality contract. Do not duplicate Signal K or mutate boat configuration without approval.

## Rule and scheduling semantics

1. Validate inputs and classify availability.
2. Identify applicable templates from confirmed phase/intent and known constraints.
3. Instantiate stable tasks idempotently; keep user completion/dismissal.
4. Calculate preparation windows from ETA range and configurable lead time only when inputs support it; retain untimed tasks otherwise.
5. Identify overlapping windows and unmet prerequisites. Surface conflict and alternatives rather than forcing an infeasible schedule.
6. Rank urgency by deterministic priority and review window; do not generate or suppress safety alarms.
7. On changed conditions, withdraw or update superseded advice with reason; never silently resurrect dismissed tasks.
8. Present concise brief and detailed evidence on demand. Record state transitions for replay/debrief.

Initial templates: departure readiness, harbour information review, arrival equipment preparation, anchorage review, crew briefing and passage debrief. Checklists assist memory, not certification of readiness. Phase suggestions never trigger physical commands.

## MVP UI

Home entry: First Mate. Compact current phase, next three tasks, unresolved prerequisites, data coverage and time of update. Task details show rationale, assumptions, evidence, status and configurable checklist. Manual phase and ETA entry available offline. Use explicit acknowledge/complete/defer/dismiss; avoid notification floods, preserve urgent alarm banner. Low-distraction approach mode is a manual choice. Future voice or LLM uses same read-only contracts.

## Integration and isolation

Read from existing Signal K quality, recorder, voyage result and watchkeeper advisory interfaces only through agreed adapters. Start with fixture inputs and a standalone module, then additive UI integration under the current owner-selected end-to-end task. Proposed paths (not assigned): packages/operational-intelligence, apps/web/src/first-mate-* and tests. Preserve existing shared contracts; focused independent review for material shared-contract changes per SAFETY.md. No writes to Signal K controls, no new mandatory cloud, no dependence of alarm engine on First Mate. Use independent failure handling and preserve physical fallbacks. HR38 radar remains invisible to this engine unless a supported future source is approved.

## Acceptance and tests

| Scenario | Expected behaviour |
| --- | --- |
| Arrival with valid ETA and forecast | Stable tasks with evidence and review windows |
| ETA slips | Windows update; completed tasks stay completed |
| Forecast expires / missing GPS | Withdraw unsupported timing or weather advice; retain manual checklist |
| Restart / replay | Same deterministic inputs produce equivalent state, no duplicate tasks |
| Phase ambiguous | Unknown or confirmation prompt; no false inference |
| Conflicting tasks | Explain overlap and allow human reprioritization |
| Critical alarm active | Independent alarm unchanged; noncritical advice visually distinct |
| Offline / AI unavailable | Core tasks, brief and audit still function |
| User dismisses task | No repeated nuisance reminders without material change and explicit policy |
| Simulated versus real data | Clear provenance on every result |
| Integration failure | No effect on alarm engine or existing voyage/watchkeeper features |

Measure time to prepare a passage and arrival, missed noncritical tasks, unnecessary reminders, number of interactions and perceived usefulness versus manual checklists. Validate with skipper walkthroughs, replay, bench and then supervised onboard trials. No safety claims based on passing tests.

## Iteration plan

1. Agree phase vocabulary, contracts and minimal checklist templates; test with synthetic scenarios.
2. Build pure reducer and replay fixtures; review task identity, expiry and conflict semantics.
3. Add manual UI and local persistence; test offline restart.
4. Integrate read-only Voyage ETA and quality adapters using existing contracts.
5. Evaluate arrival/departure walkthroughs and debrief; expand only after feedback.

Open questions: manual versus suggested phase UX, scope of arrival templates, appropriate reminder policy, persistence approach, what existing voyage UI should expose, and who owns implementation. Future extensions: contingency deadlines, resource forecasts, workload, technical capability graph, anchorage and shore coordination. No requirement to build them all before MVP.
