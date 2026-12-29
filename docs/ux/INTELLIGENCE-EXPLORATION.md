# SailboatOS — Nature of the intelligence (UX-06B)

2026-12-29 · Exploratory research, following [A — conceptual knowledge landscape](CONCEPTUAL-KNOWLEDGE-LANDSCAPE.md). Owner agreed to complete B and C before freezing a research baseline for independent critical review by Claude, Codex and optionally Grok. No reviewer dispatched. This is a set of competing hypotheses and experimental probes, not a feature list, technical architecture, model selection, authority change or implementation approval.

## 1. Research question and null alternative

Can an onboard companion improve human understanding, discovery of useful alternatives and decision readiness by synthesizing interconnected yacht, crew, environment, place and intention knowledge, without increasing cognitive burden, unsupported confidence or risk?

Do not assume an LLM is necessary. A well-designed deterministic system with a shared context, good domain models and a calm interface may deliver most of the value. The null design alternative is that flexible AI synthesis provides no practically important incremental benefit over such a system, or that its cost, variability, latency, unsafe implications or attention burden outweigh any benefit. A mixed design is an initial hypothesis, not a selected architecture. Evaluate different forms of reasoning separately; AI is not synonymous with intelligence, stochastic variation is not creativity, and a deterministic search may discover an unanticipated combination.

## 2. Research foundations and limitations

Initial literature pointers checked at publication-page/abstract level, not a systematic review:
- Eric Horvitz (1999), [Principles of Mixed-Initiative User Interfaces](https://www.microsoft.com/en-us/research/publication/principles-mixed-initiative-user-interfaces/), CHI. Motivates combining direct manipulation with automated assistance; relevance, uncertainty and interaction timing matter.
- Amershi et al. (2019), [Guidelines for Human-AI Interaction](https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/), CHI; see [guideline overview](https://www.microsoft.com/en-us/research/articles/guidelines-for-human-ai-interaction-eighteen-best-practices-for-human-centered-ai-design/). Motivates capability transparency, contextual relevance, correction, dismissal and behavior when uncertain.
- Buçinca, Malaya and Gajos (2021), [To Trust or to Think](https://arxiv.org/abs/2102.09692), DOI 10.1145/3449287. In a non-maritime experiment with 199 participants, cognitive forcing reduced some overreliance compared with simple explainable AI but did not eliminate it; more effective interventions were less preferred. Explanation and a pleasant UI are not sufficient assurance. Do not extrapolate efficacy to yacht operation.

These support research questions, not novelty or validated safety/benefit claims. Peer review should examine situation awareness, maritime/aviation human factors, fatigue, mixed initiative, decision theory, resilience, symbolic/constraint reasoning, planning, tool-grounded LLMs and relevant negative results. Owner narratives are rich qualitative evidence from one cruising context, not independent samples or measured intervention outcomes. Hindsight counterfactuals are not observations.

## 3. Distinct intellectual activities

| Activity | Example | Appropriate basis / candidate approach |
| --- | --- | --- |
| Observe and establish state | Apparent wind, current fuel, selected intention, missing AIS | Qualified signals, reports, deterministic validation; unknown stays unknown |
| Calculate | Apparent wind vector; fuel arithmetic | Explicit reproducible methods, consistent reference frames, inputs and assumptions |
| Estimate and predict | Boat performance, solar generation, motion, future resource trajectory | Validated domain models, uncertainty/sensitivity; deterministic execution does not imply certain prediction |
| Detect and assess | Material forecast change, qualified AIS encounter, capability loss | Qualified independent detectors and domain constraints; critical alarms do not depend on AI |
| Search and compare | Departure timing, candidate destinations, propulsion/pacing alternatives | Deterministic search, multiobjective/constraint methods or other qualified tools; no implied optimum |
| Interpret | Why a wind shift matters to a particular candidate stop | Rule/context selection, human interpretation, flexible synthesis, or combinations |
| Discover | A possible association between rest, service access and a later weather window | Human ideation, systematic search, rule composition or AI-assisted hypothesis generation |
| Deliberate | Challenge the crew's preferred plan, identify assumptions and trade-offs | Mixed initiative: direct exploration plus optional AI sparring; human retains choice |
| Communicate | A concise contextual briefing or handover | Stable evidence-backed presentation; flexible wording optional |
| Learn | Compare expected vs observed speed, comfort, loads and choices | Qualified records, calibration, human feedback and reviewed models/preferences; no silent safety-limit changes |

Separate an explanatory claim (why this is relevant) from a physical or operational claim (whether it is actually feasible). The former can be useful before the latter is known, if clearly framed as a question to explore. No model is assumed capable of supplying missing environmental or vessel evidence by reasoning alone.

## 4. A possible intelligence cycle (logical, not a runtime pipeline)

1. Establish relevant context: physical state, explicit intentions, capabilities, observations, forecast horizon, evidence quality and important unknowns.
2. Maintain awareness of changes and conditional future consequences, including existing independent concerns and alarms.
3. Identify possible tension or synergy among intentions, constraints, resource trajectories, human capacity and external conditions.
4. Generate candidate interpretations, questions and alternatives, including waiting, doing nothing, maintaining the current plan or asking for clarification.
5. Seek qualified assessment for consequential claims: compute, compare, retrieve evidence or ask the crew; if unavailable, narrow the claim or abstain. A candidate can be worth investigating without being safe or feasible.
6. Communicate only what is useful at the appropriate decision horizon; preserve mandatory status, hazards, evidence limitations and direct access to evidence. Never hide a material concern to make a suggestion more appealing.
7. Crew deliberates and explicitly decides; record decisions separately from actions and actual outcomes. Preserve reason and context for handovers and later revisions.
8. Learn from differences between expectation and observed outcome, using reviewed evidence and uncertainty. Reconsider earlier suggestions when their assumptions expire.

Activities may recur, overlap or not be needed. No new polling scheduler, agent loop, autonomous task executor, graph or orchestration service chosen. A conversation may initiate a comparison; a qualified event may initiate a brief. Unsolicited communication needs a higher justification than responding to a question.

## 5. Concern, opportunity and intention are relationships

A concern is not simply a negative sensor threshold. It may be a credible adverse consequence of a current trajectory or a material gap in understanding. A low water reserve matters differently if a confirmed refill is due shortly versus an offshore departure is being considered. A hazard remains a hazard even if the crew does not care about it; critical limits and alarms are independent of preferences.

An opportunity is a plausible favorable consequence relative to one or more intentions. It may arise from a new window, a place, changed capability, spare capacity, or choosing not to act. It can address several concerns at once. It is not necessarily a suggestion to change plans. An attractive opportunity with unsupported access/route/safety remains only a candidate.

Intentions give significance but not permission. Distinguish long-term flexible goals, tactical candidates, confirmed operational decisions, everyday activities, external commitments and hard constraints. Conflicting crew preferences should be acknowledged, not averaged or resolved on their behalf. Do not infer consent from silence.

Useful candidate reasoning patterns: combine benefits; uncover hidden dependencies; compare today's cost with future optionality; recognize a narrowing decision window; ask what would change a decision; consider counterexamples, doing less, postponement or reversible preparation. Each requires traceable facts, a plausible relationship, stated assumptions, and a useful decision question. A novel combination that cannot be assessed may merit exploration, not operational advice.

## 6. Competing approaches (fair comparisons)

| Variant | Description | Strengths | Limitations / risks |
| --- | --- | --- | --- |
| A. Specialist evidence / human synthesis | Existing instrument and analytic views; skipper correlates evidence, with no optional automated synthesis | Direct control; familiar; strong comparator | Repetitive interpretation and attention burden |
| B. Deterministic contextual assistance | Shared context, qualified calculations, explicit rules, dependency/constraint reasoning, scenario search and concise deterministic briefs | Predictable, inspectable, reproducible; can compose novel combinations | Coverage and upkeep of knowledge/rules; may miss implicit intentions or unusual associations |
| C. Flexible AI on demand | Same qualified evidence/tools; crew initiates conversation, model offers questions, ideas and explanations | Natural sparring; no unsolicited interruption | User must know when to ask; hallucination/anchoring and local compute constraints |
| D. Bounded proactive hybrid | Same deterministic foundation plus optional flexible synthesis when warranted and on demand | Potential cross-domain discovery and timely contextual assistance | Added attention, variability, failure modes, verification and operating cost; proactive relevance difficult |

Not a competition between a sophisticated AI and a weak if/else strawman. Keep independent alarms, source coverage, qualified calculations and authority identical in all experimental variants. A stronger deterministic baseline may use rule composition, optimization and constraint search; let humans interact with it. An unconstrained AI can be examined as an isolated negative control for error behavior, never a deployed safety comparator. Split tests of synthesis quality (identical evidence, output format/budget and tool access) from presentation/initiative tests (hold underlying content constant where possible). No claim that these four approaches are exhaustive.

## 7. Authored thought experiments (not results)

### B1 — Existing anchor resource fixture
Use the existing [anchor synthesis](scenarios/anchor-synthesis.md) fixture; 5.12 kWh usable, current 80%, 40% reserve; fictional energy outlook yields day-3 41% with a 0.6 kWh discretionary induction meal, 53% without; lower-solar sensitivity 33% vs 45%. Freshwater 105 L, 30 L reserve and 30 L/day means 2.5 days to reserve; at 40 L/day, 1.875 days. Potential eastbound window and service listing unassessed. Crew may enjoy eating ashore or prefer staying aboard. Do not assume safe absence, services/access or actual route.
Candidate contributions: summarize reserve trajectory; explore combined passage/replenishment; compare cooking choices; ask about crew preference; no additional optional idea. A deterministic method could find all of these. Change crew preference only: facts remain unchanged, suggestion relevance changes. Change forecast to unavailable: withdraw unsupported predictions while retaining measured balances. Add convective uncertainty/independent alarm: do not make shore leisure dominant; distinguish hazard evidence from unknowns.

### B2 — Sardinia and Roscoff transition
Use the narrative evidence and educational [apparent-wind fixture](scenarios/underway-conditions-and-confidence.md): fixed water-referenced 24 kn TWS, 7 kn STW and aligned heading; 150° TWA -> 18.3 kn AWS, 139.0° AWA; 45° TWA -> 29.4 kn AWS, 35.3° AWA. Calculation is reproducible and does not require AI; actual yacht response, sail limits and local conditions unassessed. A candidate synthesis connects the next turn with preparation effort now vs later; another asks whether the initial stop remains attractive under future course/angle sensitivity. No specific heading, reef or safe navigation claim. Vary only direction/velocity assumptions; revise derived result. Remove sail state: do not assert sail configuration or preparation completion. Preserve independent navigation and lookout.

### B3 — Kastos and changing response capability
Owner recollection of thunderstorm while ashore. Avoid hindsight leakage: in a prospective replay, only facts known before leaving are available; future storm/outcome hidden. Possibility in regional forecast is not certain local event. A good holding report is not certification of future security. An assistant might ask about response readiness, crew location or return access; it cannot detect an event without qualified observations or guarantee remote alerts. Change aboard vs ashore, then remove connection and vary forecast coverage. Need distinguish known risk/coverage gap from optional insight. A generic storm warning may be sufficient; flexible synthesis must earn its added value.

### B4 — New authored combination outside first cruising narratives
Fictional predeparture situation: marina, intended early passage tomorrow; a second crew member reports needing rest; independent equipment inspection records a failed house-bank charging source, alternative shore power available only at berth, propulsion/steering electrical dependencies incompletely documented; favorable forecast window exists but route/actual reserves not assessed. A nearby workshop is listed but availability unknown. Candidate insight: consider whether using current berth time for investigation/recovery could address both readiness and crew rest, compared with waiting elsewhere or proceeding after qualified assessment. Do not conclude fault is charging-source cause, service available, alternate supply adequate or passage feasible. If fault is independently resolved, withdraw related concern only with verified evidence; crew rest still relevant. If the crew values onward progress, show tradeoff, not automatic departure. This authored probe is not a held-out test; independent reviewers should construct unseen combinations and adversarial cases.

## 8. Proposed falsifiable research hypotheses (draft; C and reviewers may revise)

| ID | Hypothesis | What would weaken/refute it |
| --- | --- | --- |
| H1 | Shared conceptual vocabulary represents diverse yacht contexts without excessive special cases | Representative independent narratives need incompatible concepts or costly bespoke mappings; errors at transitions |
| H2 | Intent-aware relevance adds value over state-only selection | Paired contexts with changed intent show no meaningful improvement, or system wrongly infers consent/changes constraints |
| H3 | Cross-domain assistance improves recognition of consequential relations compared with specialist views | Same evidence and user task, no meaningful gain in correct material insights or decision readiness |
| H4 | Flexible synthesis finds useful, grounded candidate combinations beyond a strong deterministic baseline | No additional useful discoveries on unseen scenarios, or gains outweighed by unsupported claims/omissions/latency/attention |
| H5 | Contextual presentation lowers workload without worsening hazard recognition or decision understanding | Easier subjective ratings but worse detection, incorrect actions, more interruption, slower decisions or false confidence |
| H6 | Anticipatory reasoning exposes actionable decision opportunities before they erode | No earlier useful recognition, excessive false advisories or irrelevant preparation |
| H7 | Learning individualized yacht/crew behavior improves qualified predictions/preferences on later observations | No out-of-sample benefit; overfit, drift, inappropriate generalization, or unreviewed safety limits |
| H8 | Separating qualified evidence/constraints/alarms from flexible synthesis limits unsafe behavior while retaining usefulness | Material omissions, unsupported assurance, unsafe authority creep or degraded independent function under failure; passing tests cannot prove safety |

No numerical thresholds selected yet. Before experiments, pre-specify criteria, meaningful effect sizes, sampling, review rubric and safety stop rules with domain expertise; separate validation of calculations from validation of human outcomes. H8 is not a certification claim and finite testing cannot establish absence of failures.

## 9. Experimental strategy after peer review

First offline replay/bench only. Freeze evidence and expected material concerns/limitations at each decision point; reviewers construct hold-out cases without exposing solutions to candidate approaches. Include ordinary/quiet cases, conflicting intentions, stale/missing sensor/forecast, contradictory evidence, unavailable analysis tools, failed synthesis, loss of internet/power, simultaneous alarm and tempting opportunity, adversarial untrusted text in place/weather reports, ambiguous user statements and explicitly withdrawn plans. Prevent hindsight leakage and test data contamination. Use paired changes of one factor and sequences across operational states. Repeat variable AI outputs, log version/config, inputs, outputs, latency and resource use; compare with strong deterministic and human-only baselines. Judge independently and blind approach labels where feasible.

Evaluate (a) factual traceability and calculation correctness; (b) material concern coverage and unsupported consequential claims, including false all-clear and invalid control; (c) genuinely new useful non-duplicate proposals relative to baseline, not mere verbosity; (d) explicit uncertainty, abstention and continuity; (e) timing, relevance, duplicate interruptions and attention cost; (f) actual human decision understanding, accuracy, time, workload and inappropriate reliance, not satisfaction alone; (g) local feasibility, latency, robustness and maintenance effort. Use case-level failure records, not an average score hiding critical failures. Independent critical alarms and human authority must be invariant even when optional synthesis is unavailable. Later human-in-loop simulation with experienced independent skippers and varied boats/crew; any real-world advisory evaluation needs separate review, safe scope and authorization. No operational watchkeeping, steering or emergency tests authorized.

Compare explanation and interaction designs as separate variables. A concise interface may reduce effort but may also hide uncertainty or amplify overreliance. Support easy correction/dismissal, independent evidence inspection and appropriately deliberate confirmation of consequential choices without interrupting safety-critical tasks. Exact wording is not the ground truth for optional insights; qualified facts, constraints, coverage, reason and authority are.

## 10. Provisional conclusion and bridge to C

The candidate value is flexible, evidence-limited mixed-initiative reasoning that notices relevant relationships, asks useful questions, exposes tradeoffs and helps crew reach their own decisions. Deterministic analysis, search and rules can already do much of this. AI must demonstrate incremental usefulness rather than be assumed necessary. The intelligence is not a chatbot, a fixed recommendation machine or an autonomous skipper.

C should explore the whole experience with the same stable evidence and independent warnings, comparing quiet context view, optional proactive insight, sparring and direct analytical exploration. Preserve a minimal default and deep evidence access. Try multiple valid responses and meaningful abstention. Do not add a page per concept, rely on exact generated text, or make the conceptual model visible as a dashboard. Preserve authored reference experiences separately from any actual AI evaluation.

After C consolidate a review package (frozen commit, source narratives, evidence/assumption register, provisional hypotheses, competing approaches, known gaps, common review protocol). Claude, Codex and optionally Grok should review independently from the same material; agreement is not validation. No peer review conducted or feature, architecture, sensor integration, production change or spending approved by this document.

## Exercise C continuation
[Coherent contextual experience](COHERENT-EXPERIENCE.md) and [interactive research reference](reference-designs/cruising-cycle.html) now provide authored interaction stimuli across the cruising cycle. These are not comparative results. Separate synthesis quality from interaction effects in evaluation. Next consolidate review material; do not treat prototype checks as scientific validation.
