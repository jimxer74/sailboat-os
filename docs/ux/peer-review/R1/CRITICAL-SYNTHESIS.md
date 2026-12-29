# R1 — Comparative critical synthesis of four assessments

29 December 2026 · Research lead appraisal, following receipt of all four reports. Proposed revision for owner discussion, not an accepted R2 baseline, implementation authorization, safety assessment or product-scope change.

## 1. Review provenance and integrity

All four reports identify review package `f52b8e453a0e62c8ce0fa18c091f68e733280ada` and source corpus `8b9ea6046ef7c917af9238d6d38130bd31c65c1a`. Complete reports are preserved without editing:

| Reviewer | Original source | Archived report | Verified original and archived Git blob |
| --- | --- | --- | --- |
| Codex | `bfe02a0cf26da5f8b5b2741b980a1b909c970917` | [codex-review.md](codex-review.md) | `3de2d0c317f974369d2f873037bcc4631c480fc9` |
| Claude | `0085517a2e7e4f5f52d4877619ce678c2ee7e9f6` | [claude-review.md](claude-review.md) | `21439531d60ad80db00cfcb29d8cdfe17d26197c` |
| Grok | Owner-uploaded GR-review-R1.md | [grok-review.md](grok-review.md) | `c279fb08452a46377c061215a7cc4c7010a4b799` |
| Muse (Spark) | `e548423e2b842b6c1eb435ad154235537c634f4d` | [spark-review.md](spark-review.md) | `d988d37c2ac089e078ad06e49ba8236abb8b925f` |

Grok's original uploaded file hash was checked against its archived blob. All four recommend **narrow or revise substantially**. They report not reading one another's reports before submission. This is self-reported procedural isolation, not proof of statistically independent judgment. Muse explicitly describes substantial insider bias and used the register summaries rather than full scenarios; Grok also had prior involvement. Codex reports no prior A–C involvement, Claude no exposure to other reviews. The model identities and testing details are retained as reported, not independently authenticated.

The research lead authored much of R1, so this synthesis also has a potential confirmation bias. Reviewer scientific citations and vendor claims are not independently reappraised here; preserve access limitations from their reports. No reviewer performed a controlled human study, validated a real onboard AI or established safety. Claude and Grok report automated Chrome checks, Codex mock-DOM checks, Muse no execution. None of those tests validates the design's benefit.

## 2. Most consequential common finding

R1 has not established that missing synthesis is the underlying bottleneck. All four identify plausible simpler explanations: fragmented information, quantification, prospective memory/follow-through, timing, decision continuity, or better presentation. In N08/N09/N13 the skipper already anticipated southing, the windward turn and possible regional thunderstorms. The magnitude, future geometry, confidence, task timing, competing considerations or decision to act may have been deficient. We cannot retrospectively diagnose which was primary. [CL-01, CX-01, CX-07, GR-01, SP-01/02]

This criticism is valid against a claim that AI would have solved those events. It does NOT disprove our aspiration for whole-yacht contextual assistance or establish that a fixed reminder alone addresses all routine mental work. The original owner rationale includes avoiding repeated manual correlation and collaborative exploration, not merely discovering unknown relationships. A known relationship can still be costly to quantify, re-evaluate and apply as circumstances change. An on-demand companion could be useful even if deterministic tools establish every factual result. Conversely, an articulate recap may merely add verification work. Test these distinctions rather than replace an untested AI-first assumption with an untested rules-only conclusion.

**Proposed reframing:** Investigate the minimum assistance that improves a skipper's ability to maintain, update and act on an appropriately qualified understanding of the situation, with less avoidable cognitive effort and without degradation of independent awareness. Contextual integration, quantitative projection, external memory, reminders, flexible synthesis and interaction design are competing/complementary interventions, not a package whose benefit can be assumed.

## 3. Distinct contributions of each reviewer

| Reviewer | Especially useful contribution | Qualification / research response |
| --- | --- | --- |
| Claude | CL-01 distinguishes knowing from acting; proposes skipper-set triggers as a comparator. CL-02 isolates generation, initiative and presentation. CL-06/07/09 show how ranking, permanent caveats and layout can effectively hide information. CL-03 raises additional prior art. | Do not assume prospective-memory or plan-continuation bias caused owner incidents. Test triggers and predictions as rivals. Reviewer browser measurements concern one engine and simulated viewports. |
| Codex | CX-02 verifies contradictory watermaker assertions; CX-04 demonstrates time-resolution and 48 Wh energy margin issues; CX-05 identifies hindsight leakage and missing track evidence; CX-06 distinguishes engineering containment, semantics and human reliance; CX-09 identifies decision continuity as leading hypothesis. | These are strong concrete research probes, not a full runtime audit. The energy example is fictional. A small record model remains a candidate. |
| Grok | GR-02 narrows watchkeeping benefit; GR-03 defines material concern/framing problem and identifies existing First Mate authority boundary; GR-06 calls for a reused/changed/new contract crosswalk; GR-07 identifies data-path limitations; E2 specifies time-valid forecast replay. | The pinned implementation is not a verified current vessel inventory; a review of documentation is not operational qualification. Maintain high-value workload aspiration but do not claim reduced lookout. |
| Muse (Spark) | SP-01 challenges number and overlapping scope of hypotheses; SP-02 calls for negative cases; SP-03 accounts for hybrid inheriting deterministic maintenance cost plus model overhead; SP-04 emphasizes authority/expiry/conflict; SP-06 turns H8 into explicit failure modes; SP-08 asks why prior marine DSS research stalls. | Insider critique and abstract-level literature; no browser test. Its preferred deferral of generalized learning is not a prohibition on data collection or narrow empirical calibration. |

## 4. Agreement, disagreement and adjudication

| Topic | Review finding | Lead disposition proposed |
| --- | --- | --- |
| Underlying need | All: insufficient evidence for AI-specific discovery. Claude emphasizes follow-through; Grok quantification/timing/bookkeeping; Codex external memory and continuity; Muse scope and falsifiability. | Retain problem; narrow claim. Diagnose actual decision bottlenecks before building general synthesis. |
| Vocabulary | All: too broad/circular to falsify by fitting the same narratives. Claude proposes five records, Codex four, Grok six; Muse suggests portability test and parking H1. | Retain A as discovery vocabulary; compare compact representations, do not implement a new ontology. |
| Intent | All: relevant but richer/inferred intent may not beat coarse explicit settings; ownership, conflicting crew, expiry and authority incomplete. | Explicit minimal intent and user-set filters are strong baselines. Preserve unresolved disagreement and confidentiality/permission boundaries. |
| AI | All: strong deterministic baseline first. Claude suggests trigger/analysis then local/cloud comparison; Codex permits optional on-demand if that's all that adds value; Grok function-specific AI candidates; Muse would abandon H4 on negative result. | Test AI increment separately. Permit deterministic or no-assistant result. Distinguish natural language access, summarization, candidate generation and proactivity. |
| UX | All: context-first may worsen awareness despite preference. Claude emphasizes pinned evidence and layout; Codex suggests P0 with compact change summary; Grok stable reading semantics; Muse gives hazard detection primacy. | Preserve original simplicity goal but not a universal adaptive home or dominant decision. Compare stable specialist-first, context summary, and separately controlled initiative. |
| Anticipation | All: define useful decision deadline and nuisance rate; hindsight not evidence. Grok explicitly prioritizes historical replay; Claude triggers; Codex continuous benign periods; Muse narrow H6. | Treat timing as distinct from insight generation. Test contemporaneous forecast vintages and fixed reminders. No promise of convective prediction. |
| Learning | All: broad H7 untested. Muse recommends indefinite deferral; others allow narrow chronological calibration once data exist. | Defer generalized learning; keep legitimate data-recording readiness and manually reviewed polar/resource calibration as independently justified work. |
| Safety | All: independent alarms essential but insufficient for human safety. Claude ranking, Codex three-part split, Grok mandatory-item contract, Muse enumerated failure constraints. | Preserve existing safety authority. Separate non-interference, claim integrity and human reliance; no claim that finite passing tests prove safety. |
| Novelty | All: existing literature/product precedents; possible distinctive combination not established. Muse emphasizes low readiness/failure reasons; Claude mentions additional projects and comparators. | Review primary sources and actual products before claims. No requirement to be academically novel to be useful to owner. |
| Local feasibility | All: missing or unqualified evidence, computing and offline limits undermine hypotheses. | Treat data availability and deployable local model operating envelope as gates. Cloud outputs are not proof of offshore value. |

The reviewers' conclusions agree more than their specific remedies. We should not average their proposed models or effect thresholds, nor equate severity labels with empirical evidence. In particular, Muse's suggestion to park H1 is compatible with a cheap semantics test but not with discarding all useful conceptual distinctions; Claude's retrospective diagnosis experiment requires protection against hindsight, and Grok's forecast replay may require archives not available today.

## 5. Immediate verified discrepancy and artifact limitations

The synthesis lead independently re-read these exact frozen files:
- [hr38.json, line 79](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/packages/boat-config/boats/hr38.json#L79) records watermaker present.
- [Yacht Digital Twin, line 60](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/yacht-digital-twin-design.md#L60) also records present, details unknown.
- [Freshwater scenario, line 3](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/scenarios/freshwater-autonomy.md#L3) records current owner statement no watermaker and marina-dependent refills.

The contradiction is real in R1; it is not two independently confirmed sources versus one. Do not credit production from an unverified capability. Owner statement suggests a configuration correction is necessary; review current configuration and dependent assumptions separately before changing production. Keep the frozen contradictory pair intact as a test case.

Other reviewer findings to preserve:
- Energy daily totals hide possible intraday reserve crossing; one-meal nominal day-three margin is only 48 Wh. Include own system consumption and credible sensitivity. Arithmetic verified by reviewers, but no real energy model validated.
- Authored prototype leaks later fuel values at earlier snapshots, lacks an actual P0 comparator and track evidence for course consistency, repeats fuel concern without a specific decision trigger, removes all optional ideas when forecast is absent, and has accessibility/visibility issues. Preserve F04 as an illustration only; do not use unchanged for prospective user studies.
- Current Quantum Wi-Fi radar remains independent; AIS-only is incomplete. Reduce avoidable interpretation and handover reconstruction, not lookout duties. Night-rest contradiction is a legitimate long-term problem, but R1 cannot establish that the current advisory approach can solve it.

No production data, prototype or frozen A–C files were changed by this synthesis.

## 6. Proposed smaller model to compare, not select

The alternative models converge on a small decision-memory core with existing domain-specific semantics retained. One provisional comparison vocabulary:

1. Evidence/claim: subject, source/lineage, observation and knowledge times, validity, reference frame, quality and conflicts. Observed/reported/derived/projected/listed/unknown remain distinct.
2. Intent and constraint: owner/authority, flexibility, applicability, expiry and commitment. Distinguish preference, permission and non-negotiable constraints.
3. Conditional assessment/option: qualified inputs, prerequisites, alternatives, assumptions, consequences, temporal resolution and limitations.
4. Open item and decision history: unresolved question, trigger/deadline, responsibility, closing evidence, proposed/decided/reported action/verified outcome and reason. May warrant separate records; test loss rather than assume four is optimal.

Vessel, crew, resource, place and weather remain domain knowledge; do not collapse physical semantics into generic text. Capability is not merely presence. A persistent historical decision can be no longer applicable. An open concern is not automatically an alarm. Independent safety events and required evidence are not derived solely by optional synthesis. Compare this family with full A and simpler structured logbook against held-out cases, independent annotations and effort/exception counts. No schema/service selection.

## 7. Candidate R2 hypothesis structure

Retain original H1–H8 unchanged in R1. For discussion, reduce primary claims and treat other propositions as narrower mechanisms/assumptions or later studies:

| Proposed primary claim | R1 trace | Disconfirmation |
| --- | --- | --- |
| R2-P1: Qualified integration, projection and decision continuity reduce avoidable reconstruction/interpretation or improve understanding compared with equally informed specialist tools, logbook and reminders. | H2/H3/H6; N05/N07/N11 | Equivalent or worse accuracy/effort; simpler comparator achieves benefit. |
| R2-P2: Flexible synthesis adds independently accepted, consequential, non-duplicate value beyond a frozen strong deterministic comparator at acceptable verification, latency, energy and maintenance cost. | H4 | No meaningful additional value or errors/cost outweigh it; defer/reject for tested tasks. |
| R2-P3: Contextual presentation and/or initiative improve comprehension or reduce effort without worsening recognition of material hazards, unknowns or inappropriate reliance. | H5, aspects of H2/H6/H8 | No meaningful benefit or material degradation; specialist-first, stable summary or on-demand wins. |

Secondary tests: representational adequacy and parsimony (H1); explicit minimal intent vs simple filter and richer intent upkeep (H2); action deadline/lead time and false-advisory burden (H6); narrow physical calibration versus fixed reviewed baseline (H7, defer until data). H8 becomes non-interference constraints plus separate semantic and human-reliance evaluations; not a broad safety-benefit claim. Pre-register thresholds before experiments; no arbitrary acceptance thresholds adopted here. A result may support one mechanism and reject another.

## 8. Proposed sequence of small research exercises

Prefer a lean sequence over launching every review experiment simultaneously. No live vessel, operational watch or new paid access authorized.

**Step 0 — Diagnose and qualify (cheap discovery, before model building).** Extend narrative elicitation to negative/uneventful cases and prospectively recorded decisions where possible, including other skippers and independent crew accounts. For each, distinguish missing data, insufficient projection, memory/follow-through, deliberately accepted trade-off, missed relationship and unknowable outcome; allow multiple causes and unresolved coding. Independent coders; record disagreement, contemporaneous information and task burden. In parallel compare the small record model on a few unfamiliar sequences (crew conflict, stale/duplicated source, closed/reopened concern, maintenance, watermaker contradiction). Inventory existing authoritative contracts/data path and identify availability gaps; avoid full governance/audit. This is formative, not statistically representative. Reviewer suggested counts/thresholds differ and are not adopted.

**E1 — Offline content/mechanism comparison.** Freeze an evidence corpus and strong deterministic calculations, search, dependency reasoning and explicit review triggers before held-out cases. Compare (i) specialist evidence plus logbook/reminders and human synthesis, (ii) deterministic contextual assistance, (iii) same base with optional flexible synthesis; isolate on-demand generation with identical tools, output budgets and presentation. Include quiet, conflict, degraded/adversarial and unseen scenarios, repeat model runs with exact versions; measure independently judged correct material information, genuinely new useful non-duplicates, omissions, abstention, verification work, latency and incremental power/maintenance. Include deployable local model if available; cloud not substitute. Named mandatory items/forbidden implications pre-established, case-level failures never averaged away. No model selection or purchase.

**E2 — Time-valid anticipation replay, conditional on evidence availability.** Use archived forecasts as actually issued, route/boat assumptions appropriate to the test and pre-defined review deadlines. Compare simple threshold, skipper-set trigger, and deadline-aware projection. Continuous ordinary periods matter for nuisance/false-advisory denominator. Measure actionable lead time, missed opportunities, false advisories and stability under forecast changes. No future leakage, no historical inference if archives unavailable. Narrow H6 accordingly. H7 physical calibration only when qualified longitudinal data exists.

**E3 — Human presentation and initiative comparison.** First revise research stimuli, independently review study safety, use identical authored facts/calculations/warnings and independently vary layout (stable specialist view, concise context summary) and initiative (on request vs unsolicited). Include fixed evidence controls, quiet cases, non-dominant hazard, contradictory sources, deliberate wrong suggestions and degraded coverage. Use independent skippers/crew units and matched counterbalanced desk scenarios; measure perception, comprehension, projection, hazard recognition, correction/verification, handover quality, primary-task interruption and subjective workload. Safety-related recognition and appropriate reliance gate progression; preference alone does not win. Pilot size and meaningful margins determined before study with domain/human-factors expertise; no rare-event safety claim.

E1 and E3 isolate generated content from presentation. E2 isolates useful timing from generation. Step 0 addresses model ambiguity and actual problem definition. If E1 shows deterministic equivalence, drop/defer optional synthesis for tested tasks; E3 can still test UI independently. If E2 lacks credible archives, do not invent a successful replay. If E3 shows missed hazards or harmful reliance, reject/repair that design irrespective of workload. Preserve opportunity to abandon any of the interventions.

## 9. Recommended owner decision before R2

Accept, challenge or revise this synthesis. Revisit where the owner believes the actual cognitive burden arises; prior anecdotes can reflect several simultaneous bottlenecks. Preserve research distinctions and the broad whole-yacht vision, but make narrower, independently rejectable claims. Do not automatically turn reviewer suggestions into a backlog, architecture or additional governance. A cheap formative research iteration is compatible with ongoing stabilization of the existing product; keep those decisions separate.

All four original assessments and R1 frozen evidence remain available. No reviewer agreement constitutes empirical validation. No source literature was newly verified, no new experiments run, no product changes approved, and no reviewer report altered. This document is the lead's proposed synthesis, not a fifth independent review.

## Subsequent owner discussion

[Owner response 01](OWNER-RESPONSE-01.md) clarifies analytical corroboration of already-known relationships as a distinct possible value mechanism and the complementary multi-instrument environment as the appropriate UX comparison boundary. The original synthesis remains the pre-discussion appraisal; refinements are proposed for R2, not accepted results.

[Owner response 02](OWNER-RESPONSE-02.md) retains discovery and longer-term autonomy as explicit aspirations, while staging predominantly deterministic foundations before more ambitious intelligence and requiring evidence at each progression. Negative results narrow tested mechanisms, not automatically the whole vision. Physical autonomy remains separately governed future research; no change in present authority.
