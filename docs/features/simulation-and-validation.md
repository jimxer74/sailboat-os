# SailboatOS — Simplicity, relevance and simulation-led validation

**Date:** 18 December 2026  
**Status:** Product principle and proposed engineering approach; not a claim that the expanded simulator exists.  
**Authority:** [VISION.md](../../VISION.md), [ROADMAP.md](../../ROADMAP.md), [AGENTS.md](../../AGENTS.md).

## 1. Explore broadly; implement selectively

Deep analysis and ambitious design are valuable for understanding the operating environment, discovering opportunities, identifying dependencies and anticipating safety issues. They do not automatically justify new product features. A specification is a hypothesis about usefulness, not a commitment to implement every idea.

SailboatOS should remain simple to operate, relevant to the skipper's actual needs, and economical to develop and maintain. Complexity inside the system is justified only when it delivers a meaningful benefit that cannot reasonably be achieved more simply. Prefer reducing cognitive load to adding information, screens, settings, notifications or AI services.

Practical utility often cannot be judged until a feature is tried in a realistic environment. Expect trial and error, including discovery that an apparently promising feature is redundant, distracting, too difficult to use, or less useful than a simpler alternative. Treat simplification, consolidation, deferral and removal of nonessential features as positive product outcomes. Preserve compatibility and review safety dependencies before removing existing behaviour; mandatory safety and reliability requirements are not optional experiments.

## 2. Need and usefulness filter

Before committing implementation effort, document a short feature hypothesis:

- Which real sailing task, decision, difficulty or risk is addressed? Who experiences it and in what conditions?
- What does the skipper currently do, and how frequently or seriously does the problem matter? Is the evidence owner experience, observed behaviour, a safety requirement or merely an assumption?
- What is the smallest useful intervention? Could existing functionality, a simple rule or a better workflow solve it without a new screen, model or service?
- What measurable benefit is expected (time, attention, fewer missed preparations, improved awareness, reliability)? What additional interaction, nuisance alerts, resource use, maintenance or dependencies might it create?
- How can the hypothesis be tested on the bench and subsequently on the yacht? What results would justify keeping, simplifying, deferring or retiring it?

Prioritize credible recurring needs, material decision improvements and safety/reliability obligations over novelty and feature count. Frequency alone must not rule out rare but high-consequence hazards. Avoid arbitrary numerical scoring that conceals uncertain evidence. When value is uncertain, use an inexpensive, reversible prototype or scenario first. Retain the canonical roadmap, safety requirements and owner approval of scope/ownership.

## 3. Simulation as a UI-led product discovery environment

29 December 2026 owner direction: substantially enrich simulation beyond a fixed hard-coded loop. The richer simulator is for the new context-aware version only. The existing v0.1 UI, fixed fake-boat loop, workflows and data paths stay as-is; no integration, migration, synchronization or parity testing with v0.1 is required. The new experience should be usable against an evolving fictional yacht, crew and environment in the normal Windows development workflow. Generate varied realistic scenarios, potentially with an LLM as an optional scenario author; do not make a model a prerequisite for playback or safety verification. This replaces the earlier assumption that authored fixed event timelines alone are sufficient for discovery. Fixed fixtures remain valuable for regression.

Source baseline: [fake-boat scenario](../../services/fake-boat/src/scenario.ts) exports a fixed 160-second anchored loop, sample generator, AIS trajectories and multiplexed NMEA/Signal K log renderer. It contains deliberately abrupt fault/threshold episodes; it is a useful regression source, not a credible multiday energy/anchoring model. [Bench baseline](../bench-baseline.md) and [recorder](time-series-recorder.md) describe existing playback/recording. Treat these paths, weather fixtures/cache, passage lifecycle and Watchkeeper replay as candidate reusable code. Reuse only where useful to the new version; no requirement to route scenarios through the legacy runtime or Signal K transport for an early UI slice. Actual current runtime and all reusable simulation mechanisms have not been independently inventoried/tested for this proposal. No new standalone app, high-fidelity physics platform or separate deployment is required.

## 4. Scenario generation and execution have different responsibilities

| Responsibility | Proposed behavior |
| --- | --- |
| Scenario author | Human, reusable scenario template, seeded sampler or optional LLM creates structured initial conditions, context, events, variations, qualitative model assumptions and evaluation questions. Natural language is a useful authoring interface. No direct writes to Signal K or product state. |
| Scenario qualification | Parse a versioned bounded declarative document; validate fields, units, timing, identifiers, geography/model coverage, causal dependencies, resource bounds, allowed operations, workload and safety isolation. Reject or ask for correction rather than silently invent missing facts. Plausibility validation is not maritime certification. |
| World progression | Reuse existing tested playback/derived-value functions; evolve coherent positions, motion, weather, resources and system states at supported fidelity. Use a seed for variation, explicit event order and simulation time. Events and model assumptions are recorded, not generated ad hoc as facts in product UI. |
| Observation layer | Generate qualified simulated observations (Signal K compatible where useful), forecast vintages and source quality/dropout; provide skipper-reported context and actions via the new UI or bench controls. Keep hidden fictional ground truth separate from what the yacht/crew could know at that time. |
| Product under test | The new contextual UI consumes qualified contracts through isolated simulation paths. Same actual decision logic, not scenario-specific response strings. No scenario names, expected answers or future events fed into advisory logic. |
| Evaluation | Replay identical evidence and decisions, compare predictions to simulated outcomes, inspect logs, owner feedback, quiet periods, missed material items, unnecessary advisories and invariant checks. No LLM-generated answer used as sole oracle. |

Generated scenarios can be nondeterministic; accepted execution should be reproducible with the saved scenario, seed, simulator/model version, initial state and event/action history. A new generation is a new scenario, not a change to an earlier run. If a future interactive scenario author proposes an event during a run, validate, timestamp and record it as an explicit branch before execution; do not require a continuously running LLM or network. Model prompts and output are untrusted authoring data, never executable code, credentials, command strings or operational authorization. No new paid model/API use assumed. Initially an owner or existing coding agent can generate a structured scenario outside the runtime and import it locally. A model failure or unavailable model must leave manual authoring and replay usable.

## 5. Realistic scenario vocabulary and coherence

Use the smallest subset required by a UI slice, evolving the format when a real need appears. Do not equate this conceptual list with required services/tables or a new general ontology.

- **Initial world:** fictional region or qualified chart/geographic fixture, time/season, vessel configuration/capabilities (actual owner profile only when verified or explicitly copied into simulation), physical situation, crew/availability/preferences, strategic and tactical intentions, resources and constraints, equipment and sensor availability.
- **Changing world:** true simulated weather and wave evolution, current if supported, position/motion, sail and propulsion state, battery generation/consumption, fuel/water usage, traffic and local exposure, equipment/dependency changes, rest and task opportunities. Represent unknowns and deliberately simplified assumptions explicitly.
- **Information available to the crew/product:** noisy, stale, delayed, absent or contradictory observations; distinct forecast issue/valid/receipt times; successive forecast revisions that need not equal later simulated truth; manual reports; unconfirmed service listings and commitments. A storm can develop without a useful warning; no automatic omniscience.
- **Events and decisions:** absolute/relative simulated time, causal preconditions, explicit user or simulated-world action, effect, duration and evidence visibility. User decisions (e.g. choose a candidate passage, report a sail change or defer a stop) remain distinct from world actions/actual state. Only supported simulated consequences may follow; unmodelled consequences stay unknown.
- **Evaluation metadata (test harness only):** rationale, seed, provenance, model fidelity, allowed ranges, expected independent invariants and test questions. Optional insights need not match a predefined sentence; no mandatory success narrative.

Consistency examples: position changes must agree with motion and elapsed time within stated approximations; heading and COG are not interchangeable; apparent wind must use coherent velocity/reference frames; fuel/water inventories respect capacity and recorded flows; energy changes agree with integrated generation/load and modeled losses; a failed power dependency affects dependent equipment only according to the simulated configuration; missing sensor evidence does not erase the world state. Abrupt values may be deliberate fault injections, not ordinary physics. Do not validate anchor holding, safe navigation, rig integrity, crew fatigue or thunderstorm prediction through invented precision. Use bounded abstract proxies and clearly stated limits, not invented physical accuracy. Real geography requires qualified data for the intended fidelity; otherwise use an explicitly fictional spatial model. No real traffic identities, charts, current forecasts or service access claimed merely because a scenario uses a familiar region.

## 6. Example scenario families (not hard-coded stories)

A scenario generator should compose variations from a few reusable building blocks, including ordinary periods and counterexamples rather than always escalating to a crisis.

| Family | Variations and discovery question |
| --- | --- |
| Life at anchor over several days | Quiet weather vs forecast shift, shelter unknown, cloudy periods and energy balance, water demand, crew rest/shore intentions, optional sailing window. Is the UI useful without always generating a concern? |
| Strategic cruising and preparation | Broad regional goal, multiple tentative departure windows, differing forecast runs, daylight preference, conditional fuel/rest stop, delayed or withdrawn intent. Does analysis corroborate or challenge the skipper without assuming commitment? |
| Underway | Normal reaching, later turn/relative wind change, revised wind outlook, changing destination attractiveness, varied sail state, traffic, handover and limited resources. Are review opportunities timely and actual vs planned distinct? |
| Approach and settling | Daylight timing, unconfirmed services, local geometry/holding unknown, alternative destination, reported completion. Does the UI maintain the unresolved resource/technical concern after arrival? |
| Degraded situation | One or more source losses, conflicting vessel facts, storage/restart, unqualified forecast, power/communication interruption, simultaneous independent alarm. Can the new experience still show correct limitations and independent alarm state? |

For example, an author requests "three days anchored, an eastbound intention with no deadline, declining freshwater, a possible weather window, and uncertain convection; include a quiet variant." The authoring tool proposes initial quantities, correlated weather/resource timelines, forecast vintages and alternate seeds; qualification rejects inconsistent values. The user can run the exact case in the new UI, advance time, explicitly change an intention and observe supported consequences. The scenario cannot declare a safe anchorage, usable route or confirmed refill simply by naming one. Include variants where staying, changing plan, or no additional advice is reasonable.

## 7. Interactive simulation controls in the actual app

Provide an owner-accessible bench-only control surface, separate from normal contextual presentation. Start small: choose/import/validate a scenario, start/reset it, pause/advance supported time, inspect current simulated time and events, and save/replay the same run. Later allow bounded parameter variation, branch from a checkpoint and optional natural-language scenario authoring. The new working contextual UI is the test surface, using the normal development workflow. v0.1 is not a target for this work. Scenario controls must be clearly marked as simulation; no separate deployment or hidden mock responses.

Time acceleration needs care: existing components may use wall-clock freshness, timeouts, expiry, alarm dwell and provider limits. First inventory clock consumers. Begin with deterministic stepping/replay of supported new-version components; integrate transport only when the selected slice needs it; do not claim global 60x speed if services still use wall time. Use consistent virtual timestamps/clock boundaries for scenario evaluation, explicit reset/session isolation, and separate real-time soak/restart/audio tests. Never accelerate or reset operational/provider quota clocks, actual equipment or live data retention. Distinguish event simulation from actual Signal K transport and live provider access. No real weather request is needed for generated scenarios; use versioned synthetic weather inputs through a supported isolated fixture path.

## 8. Proposed incremental implementation sequence

Use this existing simulation specification as the single reference. Proposed identifiers below are slice labels, not additional permanent backlog or authorization. Select only the next useful slice with the owner, aligned with [UI transition](../ux/INTEGRATION-PLAN.md).

| Slice | Smallest useful outcome in the normal app |
| --- | --- |
| SIM-1 — reusable scenario playback | Retain original loop unchanged as regression. Inspect reusable generators/clock only as needed and add a small validated, importable scenario definition and two contrasting examples (quiet anchor and changing conditions) for the new UI. Reuse selected playback/fixture code where useful, without requiring the old runtime. Owner can select/reset/replay with visible provenance; no model required. |
| SIM-2 — coherent temporal context | Extend only as needed for first UI slices: forecast vs observed weather, resource trajectory, explicit intention/state transitions and event timing; controlled advancement/stepping where clocks support it. Normal UI renders actual derived results and unknowns, not fixture-specific messages. |
| SIM-3 — generative scenario authoring | Human/agent or optional LLM authors structured candidate scenarios from a brief and schema/examples. Validate and save with seed/version; replay multiple variations without modifying app source. Start with offline import; later add optional app-side authoring UI if useful and authorized. |
| SIM-4 — responsive variants and replay | Bounded simulated user choices, checkpoint/branch, scenario variation and fault injection, comparing the same evidence across new-version UI alternatives or revisions. Preserve action history and independent expected invariants. |
| Later — measured replay and calibration | Reuse recorder exports from actual sailing (with permission and privacy handling); reproduce contemporaneous inputs, gaps and forecasts, compare synthetic behavior with observed. No automatically learned safety limits or assurance from simulation alone. |

**SIM-1 as built (#87):** [apps/next](../../apps/next/README.md) has the scenario format, three supplied scenarios, step, play, reset, replay and file import. Forecasts from several models carry wind, cloud and rain. Observations and advice cover wind only. Saving a run, branching from a checkpoint and other weather or resource data are not built.

SIM-1 is an early enabling slice adjacent to the first clean-slate contextual UI, not a large simulator project before UI work. If selected existing playback code can support the very first UI, reuse it without changing v0.1; grow the simulator alongside each meaningful user-facing slice. Protect E04/E05 alarms, E10 recording and commissioning work. Keep fixed regression fixtures, generated exploratory scenarios and independently prepared held-out tests distinct.

## 9. Trial-and-error and verification

Run the actual app, not an isolated mockup. Let owner explore a generated scenario without showing hidden future events or prescribed answers, compare alternative new-version views or revisions, and identify what helped, confused, distracted or was missed. Record scenario version/seed, input and decision history, app commit, observed results and concise feedback. Replay after refinement or generate new variants to avoid fitting one story. Keep evaluation of algorithm correctness and UI usefulness separate. Same scenario/seed/actions should yield equivalent deterministic results within defined model tolerances; no need to demand identical optional AI wording. Check known arithmetic/physical bounds independently, source freshness and coverage, repeatability, event chronology, simulation isolation and reset, bounded resource use, quiet and degraded cases, user access to specialist evidence, invariant independent alarm behavior. A generated case may be implausible despite schema validation; manual review and explicit fidelity limits remain necessary.

Acceptance of first slice: v0.1 and its fixed regression preserved without requiring new scenarios to run there; at least two genuinely different validated scenarios accepted without modifying source; malformed/inconsistent or unauthorized inputs rejected; repeatable playback through the new version's qualified data path, simulation mode visible and reset isolated; no external writes/requests; actual new contextual UI can be exercised; v0.1 left unchanged; limitations and actual checks reported. No actual browser/UI/transport verification has been performed for this document. Simulation supports development, but cannot settle ecological usefulness, real vessel behavior or operational safety; continue owner-authorized real-world observation and commissioning under existing rules.

## 10. Isolation and safety

Simulation is explicitly selected, isolated bench mode with persistent visual/data provenance. Keep live and simulated data, stores, sessions and identifiers separate as required by existing architecture; verify startup/restart/mode transitions and prevent leakage. No real vessel-facing writes, remote/distress notifications, bookings, actual provider requests, real-world control or new paid use from scenario generation or execution. Simulated faults cannot affect real equipment. Do not make independent deterministic alarms depend on an LLM or optional simulator control. Synthetic alerts are simulation only, not assurance that all hazards are observed. Current Axiom and Quantum Wi-Fi radar remain independent; synthetic radar evidence, if ever separately introduced, does not imply actual radar access. Preserve [SAFETY](../../SAFETY.md), provider restrictions and proper lookout. No operational authority or new hardware/model purchase approved. The scenario schema, model fidelity, clock implementation and scope of each slice remain proposed engineering choices; no production implementation, new task dispatch or operational release by this document.
