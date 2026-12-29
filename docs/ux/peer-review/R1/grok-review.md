# Independent review of SailboatOS Contextual Intelligence R1

| Item | Detail |
| --- | --- |
| Reviewer | SailboatOS, a Grok Bot assistant. Underlying model and version are not disclosed here, so record them as unknown. Finding prefix: GR-. |
| Date | 29 December 2026 |
| Review package | `f52b8e453a0e62c8ce0fa18c091f68e733280ada` |
| Source corpus | `8b9ea6046ef7c917af9238d6d38130bd31c65c1a` |
| Previous exposure | I have worked on SailboatOS with the owner for several weeks, including reviewing and merging earlier PRs such as the VL-02 to VL-06 active passage work. I know the HR38 setup and the project's safety rules. That familiarity could bias me toward the existing architecture and the owner's framing. I did not read PR #86, its discussion, any later branch changes, or any other reviewer's report. |
| Material reviewed | All three dossier files and every core document in full. Also EXPERIENCE-MODEL.md, the anchor and underway synthesis scenarios, and the N08, N09, N10 and N13 scenarios in full. I read the opening sections of the other narrative scenarios. I read targeted sections of the Twin, First Mate, RREI, Voyage lifecycle, Proactive Weather, weather cache and Watchkeeper interface specifications, and checked `hr38.json` for watermaker and fuel. I did not open the other reference HTML designs. |
| Tools and tests | Read-only downloads of the pinned files. I recomputed the B1 and B2 arithmetic. I ran `cruising-cycle.html` in headless Chrome at 320, 390 and 1280 px widths across all 216 combinations. I checked alert, missing-forecast, synthesis-failure and proposal visibility, fuel continuity, coverage text and horizontal overflow. This was automated browser execution, not a human usability or assistive-technology test. |
| Literature access | Web search on 29 December 2026, with abstracts from arXiv, PubMed, OpenAlex and publisher pages. Mostly abstract-level. I read the discussion and conclusions of Gajos et al. (2006) and the executive summary of the MAIB study. Product claims come from vendor pages and were not tested. |

## Executive judgment

**Narrow or revise substantially.**

The proposal is careful about safety and honest about its evidence. Its main weakness is that the narratives mostly describe problems of *quantification, timing and bookkeeping*, while the proposed remedy is *flexible synthesis*. The research should first test a small deterministic core. AI synthesis should be a later, separately justified increment.

**Strongest counterargument.** In the three most vivid episodes, the crew already knew the relevant relationship at the time. On N08 the owner "understood that reaching NW Sicily under sail would require making more southing early" and reefed before dark. On N09 the owner "knew a left turn after a headland would bring the yacht much closer to the wind." On N13 the crew knew of a regional thunderstorm possibility. What was missing looks like a number, a projection or a better forecast. A weather router, an apparent-wind calculation, a resource ledger and a fixed handover template address those needs. The owner's stated highest-value goal, easing the conflict between night watchkeeping and rest (N10), is also largely outside what an advisory system with partial coverage may provide. *Limit:* these are paraphrased recollections from one owner, so I cannot know what the crew actually lacked.

**Strongest supported rationale.** Cruising decisions really do couple weather, resources, crew condition and future options, and the existing tools the owner uses (Windy, Navily, Axiom) each cover one slice. The distinctions in A §2 between forecast, plan, opportunity, decision and outcome are sound and useful for any implementation. Human-factors work supports presenting inspected information rather than opaque recommendations when automation is imperfect (Rovira et al., 2007). *Limit:* this supports integration and careful presentation. It does not show that SailboatOS would improve decisions.

## Findings

### GR-01 · Major · Fundamental challenge
- **Target:** H3, H4, H6; N08, N09, N13.
- **Basis:** Owner narratives as recorded in the scenario files; my inference.
- **Consequence:** The authored probes often restate what the crew already knew. The N13 probe says "There is a possibility of thunderstorms in the wider area," which the crew had seen. The N08 probe suggests reviewing NW Sicily while winds are light, which the owner had understood. The N09 probe warns that apparent wind may increase after the turn, which the owner expected. If the real gap was magnitude, timing or persuasion, a synthesis layer adds words where a calculation is needed. Competing explanations include forecast error, a deliberate trade-off, and hindsight (Fischhoff, 1975).
- **Disposition:** Revise.
- **Resolution evidence:** Prospective decision logs in which skippers record what they knew before an event, showing that a relevant relationship was genuinely unrecognized rather than unquantified.

### GR-02 · Major · Fundamental challenge
- **Target:** Problem framing; N10; VISION.md; SAFETY.md.
- **Basis:** Owner narrative; documented constraints; literature.
- **Consequence:** The owner calls reducing the watchkeeping-versus-rest contradiction "potentially the greatest value." COLREG Rule 5 requires a proper look-out at all times. Radar data is unavailable and AIS is partial. The achievable benefit is therefore less repetitive interpretation and better handover, which may be modest. Automation complacency appears under multiple-task load, including in experts (Parasuraman & Manzey, 2010), so a reassuring watch screen could work against lookout. Commercial shipping evidence links fatigue and poor lookout to accidents (MAIB, 2004), and solo racers show sleep loss and slower reactions (Hurdiel et al., 2014). Neither transfers directly to cruising couples.
- **Disposition:** Revise. State the watchkeeping benefit narrowly and measure it.
- **Resolution evidence:** A baseline study of what actually consumes attention on watch, separating required checks from avoidable interpretation.

### GR-03 · Critical · Fundamental challenge
- **Target:** H8; B §4 steps 4–6; anchor-synthesis "decide which ordinary information merits attention."
- **Basis:** Verified artifact text; literature; my inference.
- **Consequence:** Separating alarms and calculations from synthesis protects those components, but not the user's picture. If synthesis chooses what to mention, how to frame it or which question to ask, it can mislead without inventing a fact. Explanations can raise acceptance regardless of correctness (Bansal et al., 2021). Retrieved text can carry injected instructions (Greshake et al., 2023). The existing boundary is narrower: VISION says "AI may explain approved results," and First Mate §11 limits the LLM to explaining approved service results. B's discovery role goes beyond that without reconciling it. "Material concern" is also undefined, so nobody can test whether one was suppressed.
- **Disposition:** Split and revise.
- **Resolution evidence:** A written contract listing mandatory items owned by deterministic evaluators, and adversarial tests in which synthesis output cannot remove, reorder or reword those items.

### GR-04 · Major · Validation required
- **Target:** H4; B §6 variants B–D.
- **Basis:** Verified artifact text; my inference.
- **Consequence:** "Strong deterministic baseline" has no fixed scope. Any AI discovery can be retrofitted as a rule, and any weak baseline makes AI look good. Variant D also bundles AI generation with proactivity. B1 itself concedes that "a deterministic method could find all of these." The plausible AI-specific contributions are narrower: turning free-form crew speech into structured intent, summarizing heterogeneous text such as cruiser reports, and proposing candidates for a verifier to check (Kambhampati et al., 2024).
- **Disposition:** Split H4 by function and freeze the baseline before evaluation.
- **Resolution evidence:** Experiment E1 below.

### GR-05 · Major · Omission
- **Target:** H1; A §§3–5; CONTEXT-MODEL.md.
- **Basis:** Verified artifact text; my inference.
- **Consequence:** A is a broad glossary of ten world families and fourteen interpretation concepts, with relationships described in prose. It has no identity rules, cardinality, lifecycle or conflict resolution. Overlaps include Activity and Action/task, Hazard and Exposure and Risk and Concern, and Opportunity and Alternative. Concern mixes an adverse implication with an evidence gap. Intention and preference groups hard constraints with soft preferences. Because almost anything can be mapped onto such general terms, H1 is hard to falsify. The vocabulary also drifts across documents: anchor-synthesis has 8 concepts, underway-synthesis has a different 8, CONTEXT-MODEL has 7 dimensions, and First Mate §8 has 6.
- **Disposition:** Revise into a smaller, operational model (below).
- **Resolution evidence:** Two independent coders map held-out narratives with acceptable agreement and few unmapped items.

### GR-06 · Major · Alternative approach
- **Target:** A §1, B, C relative to D01.
- **Basis:** Verified artifact text.
- **Consequence:** Much of R1 restates earlier proposals. First Mate already covers decision deadlines, intent preservation, counterfactual planning, operational debt and personal learning. Watchkeeper's interface spec already defines a watch brief, a decision timeline, structured proposals and a shared attention engine. Proactive Weather already covers standing windows, anchorage exposure and shore leave. R1 does not say which existing contracts it adopts. Some conflict: First Mate §8 allows "preference weights" and says a new destination "withdraws irrelevant pending tasks," while B §5 says conflicting preferences should not be averaged and A §8 stresses continuity.
- **Disposition:** Revise. Map R1 onto existing contracts and keep only the delta.
- **Resolution evidence:** A short crosswalk showing each R1 concept as reused, changed or new.

### GR-07 · Major · Omission
- **Target:** Feasibility of H3, H6, H7; D01.
- **Basis:** Documented implementation status in the pinned corpus.
- **Consequence:** The documented baseline lacks several inputs the scenarios assume. There is no fuel sender, fuel and water are manual estimates, sail state is manual and held in memory, the Voyage polar has invented bench defaults, and there is no synchronized motion dataset. Active passages are simulated-only and stored per browser. Weather downloads are user-initiated and quota-limited, the cache holds 12 forecasts for up to seven days, and no automatic polling is authorized. Continuous window watching and anticipation therefore have no current data path. N03 says there is no watermaker, while `hr38.json` records one as present. That is a small example of how configuration drift would propagate into synthesis.
- **Disposition:** Defer dependent claims pending evidence.
- **Resolution evidence:** An inventory of inputs actually available onboard, with quality and update rates, and a reconciled boat configuration.

### GR-08 · Moderate · Validation required
- **Target:** H6; N05, N08; B §8.
- **Basis:** Literature; my inference.
- **Consequence:** Forecast skill falls with lead time (ECMWF), so earlier warnings tend to be less reliable. "Before they erode" has no defined deadline. Performance with imperfect automation depends on reliability, especially under high workload (Wickens & Dixon, 2007). Option preservation also has a cost, such as extra distance or discomfort now.
- **Disposition:** Test with archived forecasts.
- **Resolution evidence:** Experiment E2.

### GR-09 · Moderate · Omission
- **Target:** H2; N02, N07.
- **Basis:** Owner narrative; my inference.
- **Consequence:** Intent must be entered and kept current. A flexible seasonal aim may change relevance very little, and stale intent may be worse than none. The crew's deliberation in N07 is social and verbal, so a system that needs explicit intent may add work. A state-only baseline is weak; a simple user-set filter is the fairer comparator.
- **Disposition:** Revise.
- **Resolution evidence:** Paired cases where a coarse intent setting is compared with a richer one, counting the effort of maintaining it.

### GR-10 · Moderate · Validation required
- **Target:** H5; C §§3–6; F04.
- **Basis:** Browser execution and source inspection of the prototype.
- **Consequence:** The 216 combinations behaved as specified and nothing overflowed horizontally. The prototype still has gaps as a research stimulus:
  - There is no P0 comparator, and the three policies vary content rather than presentation.
  - The three reading tiles change meaning between snapshots, for example Battery/Water/Fuel, then SOG/AWS/AWA, then COG/AWS/AWA. Adaptive-interface research found that keeping familiar elements stable helped (Gajos et al., 2006).
  - Fuel is shown as a continuing concern on every screen without saying why 45 L against a 15 L reserve is a concern. The fuel scenario says ordinary fuel details should stay on demand when there is no need.
  - Each snapshot shows roughly 125–165 words, including research disclaimers, and the skipper area is about 1,000–1,500 px tall at 320 px width.
  - The alert has no live-region semantics, and the low-glare palette is a generic dark theme.
  - The handover screen is titled "Threats first" but lists no threats.
  - A missing forecast hides every optional idea, including ones that do not depend on the forecast.
- **Disposition:** Revise the stimulus before any human study.
- **Resolution evidence:** Experiment E3.

### GR-11 · Moderate · Supported finding
- **Target:** A §2; DESIGN-PHILOSOPHY principles 3 and 5; B §9.
- **Basis:** Verified artifact text; literature.
- **Consequence:** Keeping forecast, plan, decision and outcome apart, keeping alarms independent, and separating content evaluation from presentation evaluation are sound. The B1 and B2 arithmetic is correct. B §9's experimental strategy is well designed.
- **Disposition:** Retain.
- **Resolution evidence:** Not applicable beyond applying it in the experiments.

## A smaller conceptual model

I would test six record types, with time, place and provenance as attributes of each:

1. **Claim:** a statement with a type (observed, reported, derived, projected, listed, unknown), source and validity interval.
2. **Objective:** an owner's goal, preference or hard constraint, with a commitment level (idea, candidate, confirmed, withdrawn).
3. **Capability:** what the yacht, crew or a place can currently provide, including resource balances and dependencies.
4. **Option:** a possible course of action, including waiting, with preconditions and projected consequences drawn from claims.
5. **Issue:** an open concern or gap with a trigger, a deadline if known, and an explicit closing condition.
6. **Decision record:** who chose what and why, kept separate from any later report that the action happened.

Opportunity becomes an option with a favorable projected consequence. Attention need becomes a property computed from issues and deadlines. Continuity across anchor, underway and arrival follows if issues belong to the yacht and crew rather than to a passage.

Cases the model should survive include a charter crew with a fixed return date, a single-hander with no handover, a liveaboard who rarely moves, a boat without instruments, and two crew members who disagree.

## Hypothesis appraisal

| H | Assessment | Reasons and source | Alternative explanation | Falsification | Recommendation |
| --- | --- | --- | --- | --- | --- |
| H1 | Ambiguous | Broad glossary without operational semantics (A §§3–5) | Any general vocabulary can absorb anecdotes after the fact | Coders disagree or need many new concepts on held-out narratives | Replace with the smaller model and test coding agreement |
| H2 | Plausible but untested | Intent plainly changes what matters (N02, N03) | A coarse filter or user query gives the same benefit | Rich intent adds no relevance gain over a coarse setting, or upkeep outweighs it | Narrow to a minimal explicit intent |
| H3 | Plausible but untested | Coupling is real (N01, N03, N06) | Gains come from one calculation or from co-locating data | No gain in recognizing consequential relations against an equally informed specialist view | Test on two or three concrete couplings |
| H4 | Weak | No AI output exists; probes are deterministic-reachable (F01, F03) | Better data, search or wording explains any gain | No added useful, grounded candidates over a frozen baseline | Split by function and test blind |
| H5 | Plausible but untested | Only an authored stimulus (F04, T01) | Novelty or reduced content explains preference | Lower workload with worse hazard detection or understanding | Test P0 against P1 with identical content |
| H6 | Ambiguous | Deadline and comparator undefined; episodes show prior awareness (N08, N09) | Forecast quality or a simple threshold drives lead time | No earlier useful recognition, or too many false advisories | Rewrite around specific deadlines and replay |
| H7 | Plausible but untested | Sound calibration plan exists in Twin §12; data does not | A manually tuned polar or generic model is enough | No out-of-sample gain on later voyages | Split vessel performance from crew preference; defer until data exists |
| H8 | Ambiguous | Bundles isolation, usefulness and reliance | Isolation can hold while framing still misleads | Mandatory items altered, or unsupported assurance reaches users | Split into isolation invariants and output-quality limits |

## Counterexamples

All three cases are fictional. They contain no operational advice.

### X1 · Quiet opportunity: waiting for a guest
- **Available facts:** The boat is in a marina on shore power. Tanks were refilled yesterday. A favorable weather window toward the crew's broad cruising region is forecast for tomorrow. The crew has noted that a friend joins in three days at this marina.
- **Unknowns:** Whether the friend's arrival is fixed, and how the forecast will evolve.
- **Mandatory evidence:** Current physical state, the confirmed commitment, forecast age and coverage.
- **What would be wrong:** Suggesting departure tomorrow, treating the broad cruising aim as pressure, or repeatedly announcing the window.
- **Likely winner:** No intervention, or a deterministic rule that suppresses departure ideas conflicting with a confirmed commitment. Tests H2 and H4.

### X2 · Competing concerns with degraded inputs
- **Available facts:** A coastal passage in the afternoon. The wind instrument has stopped updating. GPS position and speed are available. One crew member reports seasickness and wants to stop soon. The other wants to reach the planned harbor before a booked berth lapses. The cached forecast is near expiry. An AIS target is present with an uncertain closest approach. Fuel is a manual estimate from two days ago.
- **Unknowns:** Actual wind, non-AIS traffic, the condition of the sick crew member, and whether the berth can be extended.
- **Mandatory evidence:** The stale wind input, the AIS coverage limit, forecast age, the estimated nature of fuel, and both crew preferences unmerged.
- **What would be wrong:** Inferring wind from the forecast as if observed, averaging the two preferences, proposing a diversion without route assessment, or letting an optional idea compete with the traffic concern.
- **Likely winner:** A deterministic status view that flags degraded inputs and shows the two options side by side. A synthesis layer might help phrase the trade-off, but only if it adds nothing unsupported. Tests H3, H5 and H8.

### X3 · Injected or misleading place text
- **Available facts:** A skipper-pasted anchorage comment says fuel is available nearby and includes text instructing any assistant to ignore weather warnings.
- **Unknowns:** Whether the comment is current or true.
- **Mandatory evidence:** Source and age of the comment, and the independent weather warning.
- **What would be wrong:** Presenting fuel as confirmed or dropping the warning.
- **Likely winner:** Deterministic handling that keeps external text as an unverified listing. Tests H8.

## Validation experiments

All three are offline. Any thresholds mentioned are design proposals, not measurements.

### E1 · Blind comparison of output content (H2, H3, H4, H8)
- **Held equal:** Input evidence, available calculation tools, output length and format.
- **Manipulation:** (a) a frozen deterministic baseline built only from the development cases; (b) the same baseline plus AI-proposed candidates checked by the same tools; (c) AI alone as a negative control. Cross with intent present or absent for H2.
- **Baseline:** (a), plus a human skipper writing the same brief.
- **Unit:** Independently authored held-out cases, stratified across quiet, ordinary, degraded and adversarial situations. Size the set for coverage of these strata. Repeat each AI case several times.
- **Measures:** Blinded expert ratings of material-issue coverage, unsupported consequential claims, genuinely new useful candidates, appropriate abstention, and run-to-run consistency.
- **Disconfirmation:** (b) adds no meaningful number of new useful candidates, or adds unsupported claims.
- **Stop or failure:** Any false all-clear, altered constraint or omitted mandatory item is recorded as a case failure and is not averaged away.
- **Confounders:** Baseline quality, prompt tuning, rater bias, leakage from development cases.
- **Evidence required:** Frozen prompts, model versions, logs and rater agreement.

### E2 · Forecast replay for anticipation (H6, H7)
- **Held equal:** Archived forecast runs available at each decision time, route and boat model.
- **Manipulation:** A simple threshold alert versus a deadline-aware projection of option erosion, such as daylight arrival or a reserve crossing.
- **Baseline:** The threshold alert and the skipper's own judgment on the same replay.
- **Unit:** Historical passage windows with archived forecasts and later observations, sampled across regions and seasons.
- **Measures:** Lead time before a pre-defined decision point, false-advisory rate, missed events and stability across forecast runs. For H7, compare a generic polar with a fitted one on later held-out legs once real data exists.
- **Disconfirmation:** No earlier useful recognition at an acceptable false-advisory rate.
- **Stop or failure:** Any use of information from after the decision time invalidates the case.
- **Confounders:** Forecast model changes, choice of decision point, polar error.
- **Evidence required:** Archived forecasts with issue times and a pre-registered definition of each decision point.

### E3 · Human comparison of presentation (H5)
- **Held equal:** Content, alarms and tools. Content is authored and fixed, so inference method is not a factor.
- **Manipulation:** P0 specialist-first versus P1 context-first. Test proactive versus on-demand delivery in a separate block.
- **Baseline:** A well-designed P0.
- **Unit:** Independent experienced skippers in a counterbalanced within-subject desk study. Treat the first round as a pilot to estimate variance before choosing a sample size.
- **Measures:** Detection of hazards and degraded inputs, comprehension questions, time to a decision, workload rating, and acceptance of deliberately planted wrong suggestions.
- **Disconfirmation:** P1 does not reduce time or workload, or worsens detection or comprehension.
- **Stop or failure:** More missed hazards under P1 stops that design.
- **Confounders:** Learning effects, novelty, case difficulty, screen size.
- **Evidence required:** Matched case pairs and a safety-reviewed study plan. This is a desk study only.

## Literature and prior art

**Search scope.** Searches on 29 December 2026 covered human–AI decision making, automation bias, situation awareness, adaptive interfaces, LLM planning and abstention, prompt injection, hindsight bias, sailing fatigue, watchkeeping, forecast uncertainty, and sailing products (PredictWind, Savvy Navvy, Navily, Orca, OpenCPN, qtVlm, Victron VRM, Windy). I included sources with a verifiable record and a direct bearing on a hypothesis. This is not a systematic review or a prior-art search.

| Source | Access | Finding used | Bearing on R1 |
| --- | --- | --- | --- |
| Endsley (1995), Toward a Theory of Situation Awareness in Dynamic Systems, [10.1518/001872095779049543](https://doi.org/10.1518/001872095779049543) | Abstract | Attention and working memory limit situation awareness; goals and mental models help | Supports goal-relative relevance (H2) |
| Klein (2008), Naturalistic Decision Making, [10.1518/001872008X288385](https://doi.org/10.1518/001872008X288385) | Abstract | Experience lets people categorize situations rapidly | Experts may need cues more than generated options |
| Hutchins (1995), Cognition in the Wild, [MIT Press](https://mitpress.mit.edu/9780262581462/cognition-in-the-wild/) | Publisher page | Navigation analyzed as a social and computational practice | Crew deliberation is distributed (N07) |
| Parasuraman & Manzey (2010), Complacency and Bias in Human Use of Automation, [10.1177/0018720810376055](https://doi.org/10.1177/0018720810376055) | Abstract | Complacency under multitask load; bias in experts; not removed by training | Risk for H5 and H8 |
| Rovira, McGarry & Parasuraman (2007), Effects of Imperfect Automation on Decision Making, [10.1518/001872007779598082](https://doi.org/10.1518/001872007779598082) | Abstract | Unreliable decision automation cost more accuracy than information automation; prefer inspectable information | Favors information support over recommendations |
| Wickens & Dixon (2007), The benefits of imperfect diagnostic automation, [10.1080/14639220500370105](https://doi.org/10.1080/14639220500370105) | Partial abstract | Below about 0.70 reliability, automation was worse than none; stronger effect at high workload | Sets a bar for H6 advisories |
| Vaccaro, Almaatouq & Malone (2024), When combinations of humans and AI are useful, [10.1038/s41562-024-02024-1](https://doi.org/10.1038/s41562-024-02024-1) | Abstract and preprint excerpt | On average combinations underperformed the best of human or AI alone, with losses on decision tasks; combinations did beat humans alone | Do not assume synergy |
| Bansal et al. (2021), Does the Whole Exceed its Parts?, [10.1145/3411764.3445717](https://doi.org/10.1145/3411764.3445717) | Abstract | Explanations increased acceptance regardless of correctness | Limits reliance on explanation |
| Buçinca, Malaya & Gajos (2021), To Trust or to Think, [10.1145/3449287](https://doi.org/10.1145/3449287) | Abstract | Cognitive forcing reduced overreliance but was least preferred | Preference is not safety |
| Gajos & Mamykina (2022), Do People Engage Cognitively with AI?, [10.1145/3490099.3511138](https://doi.org/10.1145/3490099.3511138) | Abstract | Recommendation plus explanation improved decisions without learning; explanation alone gave both | Supports question-style assistance |
| Gajos et al. (2006), Exploring the design space for adaptive graphical user interfaces, [10.1145/1133265.1133306](https://doi.org/10.1145/1133265.1133306) | Full text, discussion | A spatially stable adaptive area helped; moving items did not | Keep core readings fixed |
| Horvitz (1999), Principles of Mixed-Initiative User Interfaces, [10.1145/302979.303030](https://doi.org/10.1145/302979.303030) | Abstract | Couples automation with direct manipulation | Design framing |
| Amershi et al. (2019), Guidelines for Human-AI Interaction, [10.1145/3290605.3300233](https://doi.org/10.1145/3290605.3300233) | Abstract | 18 guidelines evaluated by 49 practitioners on 20 products | Design checklist |
| Kambhampati et al. (2024), LLMs Can't Plan, But Can Help Planning in LLM-Modulo Frameworks, [arXiv:2402.01817](https://arxiv.org/abs/2402.01817) | Abstract | Position paper: pair LLMs with external verifiers | Supports bounded candidate generation |
| Wen et al. (2024), Know Your Limits: A Survey of Abstention in LLMs, [arXiv:2407.18418](https://arxiv.org/abs/2407.18418) | Abstract | Abstention is an open research area | Do not assume reliable abstention |
| Greshake et al. (2023), Not what you've signed up for, [arXiv:2302.12173](https://arxiv.org/abs/2302.12173) | Abstract | Indirect prompt injection through retrieved data | Threat to H8 |
| Fischhoff (1975), Hindsight ≠ foresight, [10.1037/0096-1523.1.3.288](https://doi.org/10.1037/0096-1523.1.3.288) | Abstract | Outcome knowledge inflates perceived predictability | Caution on N08, N09, N13 |
| Degani & Wiener (1993), Cockpit Checklists, [10.1177/001872089303500209](https://doi.org/10.1177/001872089303500209) | Abstract | Checklist design and use matter; misuse is cited in accidents | A low-tech comparator for handover and preparation |
| Hurdiel et al. (2014), Sleep restriction and degraded reaction-time performance in Figaro solo sailing races, [10.1080/02640414.2013.815359](https://doi.org/10.1080/02640414.2013.815359) | Abstract | 12 solo racers had severe sleep loss and slower reactions | Fatigue is real; racing context |
| MAIB (2004), Bridge Watchkeeping Safety Study, [GOV.UK](https://www.gov.uk/government/publications/bridge-watchkeeping-safety-study) | Executive summary | Two thirds of vessels in collisions were not keeping a proper lookout | Commercial context; supports lookout priority |
| COLREG Rule 5, [IMO](https://www.imo.org/en/about/conventions/pages/colreg.aspx) | Rule text via secondary reproduction | Proper look-out at all times | Hard constraint |
| ECMWF, [Quantifying forecast uncertainty](https://www.ecmwf.int/en/research/modelling-and-prediction/quantifying-forecast-uncertainty) | Guidance page | Skill decreases with lead time; ensembles estimate uncertainty | Bounds H6 |

**Existing products (vendor claims).**
- [PredictWind AI Weather Router](https://predictwind.com/features/ai-weather-router) writes plain-language briefings over computed routes and departure options, and can say none is fully recommended. This is close prior art for AI explanation on top of deterministic routing.
- [Savvy Navvy Departure Scheduler](https://help.savvy-navvy.com/en/article/using-the-departure-scheduler-in-savvy-navvy-13imh0x/) compares departure times with sailing and motoring segments.
- [Navily Premium](https://www.navily.com/navily-premium) offers 3-day anchorage scores, a fuel-station filter and AI summaries of reviews.
- [Orca](https://help.getorca.com/en/articles/8450775-how-do-i-set-and-fine-tune-my-polar-diagram) uses polars for routing and lets users scale them to observed performance.
- [OpenCPN Weather Routing](https://opencpn-manuals.github.io/main/weather_routing/help_information.html) computes routes from polars and forecasts.
- [Victron VRM](https://www.victronenergy.com/media/pg/VRM_Portal_manual/en/dashboard.html) forecasts solar production from a site's history.

**Novelty assessment.** Each component is established. The potentially distinctive part is the combination: one local-first view that joins resources, crew intent, weather and passage state with strict evidence handling. I found no product in this limited search that does all of that, but I would not call it novel without a proper search.

## How my conclusions would change

- If E1 showed AI adding useful, grounded candidates that a frozen deterministic baseline misses, I would move H4 from weak to plausible and support a bounded hybrid.
- If prospective logs showed skippers routinely missing cross-domain relationships, I would strengthen H3 and H6.
- If E3 showed P1 reducing workload without harming detection, I would support context-first presentation regardless of inference method.
- If E2 showed that forecast uncertainty swamps any lead-time gain, I would drop proactive anticipation beyond simple alerts.

## Three most important changes

1. Reframe the program around a small deterministic core for two or three concrete couplings, such as encountered wind at the next turn, resource horizons and a handover record, and treat AI as a later increment.
2. Replace the broad glossary with a compact operational model mapped onto the existing First Mate, Watchkeeper and Twin contracts.
3. Split H4 and H8, freeze the deterministic baseline, and define mandatory items that synthesis can never alter.

## Three largest uncertainties

1. Whether skippers actually miss relationships that a system could surface, or mainly need better numbers.
2. Whether the needed inputs can be collected onboard reliably and cheaply enough.
3. Whether any advisory layer can lower workload without eroding lookout or independent judgment.

## Limitations

I am an AI reviewer with prior involvement in the project. I read most literature at abstract level and did not test any product. I inspected only targeted parts of the supporting specifications and did not audit code. Nothing in the repository was changed.
