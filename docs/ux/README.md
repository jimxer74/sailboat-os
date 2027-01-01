# SailboatOS UX Lab — start here

2026-12-28 research initiative; 29 Dec owner direction: clean-slate next-version UI, UI-led delivery and richer simulation. Leave v0.1 as-is; reuse useful code selectively, with no legacy integration, migration, simulator hookup or parity requirement. Current direction and priorities are VISION/ROADMAP/AGENTS and selected active specs. All authored screen designs, layouts, wording, hypotheses and reviewer reports remain exploratory evidence unless selected for a slice. Frozen R1 is historical, not a second requirements catalogue. Existing UI and safety rules remain intact. T0 reconciliation in #86; no automatic implementation dispatch.

**Goal:** an extremely simple, intuitive, state-driven yacht companion with optional access to all relevant underlying evidence and analytics. Organize around the skipper's decisions, not the software's capabilities.

## Read and explore
- [Design philosophy](DESIGN-PHILOSOPHY.md): experience principles, anti-patterns and delivery guardrails.
- [Context model](CONTEXT-MODEL.md): parallel dimensions, transitions and relevance.
- [Experience and design language](EXPERIENCE-MODEL.md): information hierarchy, components and interaction behavior.
- [Scenario UX-ANCHOR-01–03](scenarios/at-anchor.md): three anchor contexts and a transition walkthrough.
- [Interactive reference UX-01/02](reference-designs/context-lab.html): standalone offline HTML; download or open from a local checkout in a browser. No npm, build, server, credentials or provider requests. Not part of the production app.
- [Design journal](DESIGN-JOURNAL.md): decisions, experiments and unresolved questions.

**Current Simulate design (1 January 2027):** [owner-approved feature specification](../features/passage-simulate.md) and [visual reference](reference-designs/passage-simulate.html). Use the visual structure directly as the implementation target, preserving the selectable sail plan and in-place detail; not a new dashboard.

## Lean handoff
Explore → prototype → iterate → agree → implement a small slice in the normal app → experience and refine. A design artifact is not an agent assignment. Once a scenario is agreed, link its narrative, exact reference revision and acceptance examples in the one implementation task. Read only the relevant artifacts; no duplicate governance or separate deployment. See [AGENTS](../../AGENTS.md), [DELIVERY](../../DELIVERY.md), [SAFETY](../../SAFETY.md), [VISION](../../VISION.md).

Use statuses **exploratory**, **agreed**, **implemented**, **validated**. Never silently promote a prototype to a production requirement. If code must deviate from an agreed interaction, record the reason and discuss with the owner. Evaluate the running UI, not just tests or a written claim. Preserve approved snapshots in git and record the next experiment in the journal.

This folder is the design reference, not a second product or release process. The prototype uses fictional inputs and is not for navigation.

- [UX-02.1 anchor weather and energy scenario](scenarios/anchor-weather-energy.md) · [interactive outlook](reference-designs/anchor-outlook.html): combined weather, shelter, opportunities and forward energy planning; illustrative and exploratory.

- [UX-02.2 cruising intent](scenarios/cruising-intent.md) · [interactive reference](reference-designs/cruising-intent.html): persistent flexible strategic goal, weather-led tactical opportunities, independent operational passage lifecycle.

- [UX-02.3 freshwater autonomy](scenarios/freshwater-autonomy.md) · [interactive reference](reference-designs/freshwater-opportunities.html): consumption-based reserve horizon, marina water service evidence, combined sailing and replenishment opportunity.

- [UX-02.3 fuel autonomy](scenarios/fuel-autonomy.md): fuel replenishment, propulsion endurance, combined opportunities and resource-aware passage preferences.

- [UX-02.4 crew intentions and shore opportunities](scenarios/crew-shore-opportunities.md): combine enjoyable activities, anchorage/weather context, shore access and predicted resource use.

- [UX-02.5 integrated anchor exploration](scenarios/anchor-synthesis.md) · [interactive reference](reference-designs/anchor-synthesis.html): synthesize shared concepts and compare alternative presentations of one context. Anecdotes are discovery probes, not a feature backlog; the possible AI synthesis role remains an open hypothesis.

- [UX-03.1 weather-window awareness](scenarios/weather-window-awareness.md): continuous tentative passage thinking, forecast evolution, timing sensitivity, comfort and sailing characteristics. Discovery, not feature commitment.

- [UX-03.2 passage experience and strategic trade-offs](scenarios/passage-experience-and-strategic-tradeoffs.md): Palma narrative, downstream windows, subjective comfort and exposure over time. Discovery only.

- [UX-03.3 collaborative passage exploration and adaptive intent](scenarios/collaborative-passage-exploration.md): crew deliberation, detailed weather/experience what-ifs, daylight arrival and contingent destination choices. Discovery only.

- [UX-04.1 underway anticipation and option preservation](scenarios/underway-anticipation-and-option-preservation.md): Sardinia narrative, early positioning, preparation before conditions worsen, changing destination reachability and experienced conditions. Discovery only.

- [UX-04.2 experienced conditions and grounded confidence](scenarios/underway-conditions-and-confidence.md): Roscoff narrative, apparent wind across course changes, rough-night outlook, yacht response and evidence-limited confidence. Discovery only.

- [UX-04.3 underway watch and attention](scenarios/underway-watch-and-attention.md): three primary concerns, offshore/coastal relevance, night workload and crew rest, evidence coverage and watch handover. Discovery only.

- [UX-04.4 watch continuity and deliberate pacing](scenarios/watch-handover-and-deliberate-pacing.md): handover priorities, shared situation, crew relief, slowing or pausing underway and arrival timing. Discovery only.

- [UX-04.5 integrated underway intelligence](scenarios/underway-synthesis.md): common concepts, reasoning relationships, attention and evidence boundaries across underway contexts.

- [UX-05.1 approaching and arriving](scenarios/approach-and-arrival.md): initial discovery hypotheses and owner narrative prompt, not approved arrival requirements.

- [UX-05.2 arrival suitability and preparation](scenarios/arrival-suitability-and-preparation.md): complement Navily, stay-horizon suitability, anchoring equipment/space relationships, and context-dependent sail handling. Discovery only.

- [UX-05.3 anchoring, settling and changing exposure](scenarios/anchoring-settlement-and-convective-risk.md): iterative anchoring, intended vs actual spatial arrangement, environmental protection, Kastos thunderstorm and response readiness. Discovery only.

- [UX-06A conceptual knowledge landscape](CONCEPTUAL-KNOWLEDGE-LANDSCAPE.md): first-cycle cross-context concept consolidation, semantic distinctions, relationship vocabulary, narrative traceability and bridge to intelligence exploration; no feature or architecture selection.

- [UX-06B nature of the intelligence](INTELLIGENCE-EXPLORATION.md): competing human/deterministic/AI assistance, authored research probes, falsifiable hypotheses and proposed evaluation; no architecture or implementation approval.

- [UX-06C coherent contextual experience](COHERENT-EXPERIENCE.md) · [interactive cruising-cycle reference](reference-designs/cruising-cycle.html): nine fictional snapshots, stable interaction, optional insights, evidence access and degraded cases; no final UI or implementation approval.

## Research R1 — independent critical review

- [Research dossier](peer-review/README.md): pinned A–C corpus, reading order, hypotheses and comparison designs.
- [Evidence and limitations register](peer-review/EVIDENCE-REGISTER.md): narrative provenance, authored examples, verification, literature and missing validation.
- [Independent review protocol](peer-review/REVIEW-PROTOCOL.md): identical assignment, finding rubric, counterexamples and experimental proposals. Review a supplied immutable commit; return separate private reports before synthesis. No product implementation or reviewer dispatch implied.

### R1 — four assessments received

- [Codex](peer-review/R1/codex-review.md), [Claude](peer-review/R1/claude-review.md), [Grok](peer-review/R1/grok-review.md), [Muse (Spark)](peer-review/R1/spark-review.md): complete original reports, verified against original Git blobs or uploaded file hash. All review the frozen R1 package.
- [Comparative critical synthesis](peer-review/R1/CRITICAL-SYNTHESIS.md): common and distinct findings, proposed narrower hypotheses and experimental sequence, for owner discussion. No R2 acceptance, product changes or validation implied.

- [R1 owner response 01](peer-review/R1/OWNER-RESPONSE-01.md): analytical corroboration versus confirmation bias; SailboatOS as a complementary interface in the existing instrument environment; proposed R2 refinements.

- [R1 owner response 02](peer-review/R1/OWNER-RESPONSE-02.md): graduated intelligence ambitions, deterministic-first delivery, discovery retained and autonomy subject to evidence and separate scope approval.

## Transition to practical delivery

[Integration plan](INTEGRATION-PLAN.md): owner direction to move from conceptual exploration to UI-led existing-app development and real-world learning. Build the next-version contextual UI independently; preserve v0.1 as a reference and selectively reuse useful code, not its workflows or state. T0 canonical documentation reconciliation is essential before new dispatch; T0–T6 sequence, contract crosswalk and protected pre-season readiness are proposed. The UX research corpus is evidence, not a second canonical requirements catalog. No accepted backlog reorder or implementation yet.

[Simulation and validation](../features/simulation-and-validation.md) supports UI-led experimentation with realistic variable scenarios, optional AI scenario authoring and reproducible isolated playback. Treat as a shared enabling specification, not another UX research catalogue.
