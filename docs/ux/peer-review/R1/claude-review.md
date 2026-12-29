# Independent peer review: SailboatOS Contextual Intelligence, R1

## Reviewer record

| Item | Value |
|---|---|
| Reviewer | Claude Opus 5.6 (`claude-opus-5-6`), finding prefix **CL-** |
| Date | 29 December 2026 |
| Review package | `f52b8e453a0e62c8ce0fa18c091f68e733280ada` |
| Source corpus | `8b9ea6046ef7c917af9238d6d38130bd31c65c1a` |
| Prior exposure | None to other reviews. This session loaded the repo's `AGENTS.md` and recent commit titles. If the project's "AI design collaborator" was a Claude model, my biases may match its own. |
| Read in full | Dossier, protocol, evidence register, documents A, B and C, VISION, SAFETY, philosophy, context and experience models, UX index, journal, nine scenario files, LLM hardware note, cruising-cycle source |
| Read in part | First Mate and Proactive Weather specs, collaborative-passage scenario. Twin and RREI: keyword search only. |
| Not read | Voyage lifecycle spec, the other seven scenario files (including water and fuel), other prototypes |
| Tests run | Prototype in headless Chrome: 216 states at each of three widths. Apparent-wind and resource arithmetic recomputed. |
| Literature | Targeted searches, not systematic. Access level is given per source. |

## Executive judgment: **narrow or revise substantially**

**Strongest counterargument.** The narratives mostly don't show a lack of synthesis. In the most consequential ones, the owner already had the insight and did not act on it. An assistant that restates it addresses the wrong failure. *Limit: these are paraphrased recollections from one owner.*

**Strongest supported rationale.** Two needs are credible: repeated forecast re-checking (N05), and translating forecast wind into encountered wind along a route (N08, N09). Both can be met with deterministic methods. *Limit: neither has a measured baseline.*

## Findings

### CL-01: The diagnosis doesn't match the evidence
- **Severity / class:** Critical, fundamental challenge
- **Target:** H3, H4, H6; N08, N09, N13
- **Basis (owner narrative):**
  - N08: the owner "understood that reaching NW Sicily under sail would require making more southing early", then did not.
  - N09: the owner "knew a left turn after a headland would bring the yacht much closer to the wind, but did not reef beforehand".
  - N13: thunderstorms were forecast as possible, and "concern was low".
- **Consequence:** These look like failures of follow-through, commitment or risk weighting. Aviation research describes similar problems as prospective-memory failure and plan-continuation bias [1].
- **Simpler rival:** The skipper sets a trigger in advance, such as "review reef before the headland", and a timer or position rule fires it. If-then plans improved goal attainment in a non-maritime meta-analysis (d = 0.65, 94 tests) [2].
- **Counter-evidence:** Forecast colours hid how tight the wind angles would be. That is a real information gap, but it is a vector calculation.
- **Disposition:** Revise the problem statement and add a "skipper-set trigger" comparator.
- **Resolution:** Experiment 1.

### CL-02: The four variants cannot isolate an AI effect
- **Severity / class:** Critical for validity, validation required
- **Target:** B §6, C §6, H4, H5
- **Basis (inference from the design):**
  - C to D adds proactivity.
  - B's initiative is unspecified, so B versus D mixes generator with timing.
  - P1 to P2 adds proactive insight and sparring together.
  - B warns against confounding, but its own arms confound.
- **Consequence:** A win for D could come entirely from timing.
- **Disposition:** Replace the list with separate factors: generator, initiative and presentation.
- **Resolution:** A design where each contrast changes one factor.

### CL-03: Direct prior art is missing
- **Severity / class:** Major, omission
- **Target:** Evidence register; First Mate's "eight key innovations"
- **Basis (product claims, not independently tested):**
  - **PredictWind** launched an AI Weather Router in October 2026. It reportedly compares up to four departure windows and writes a briefing over deterministic routing [3].
  - **SailSense** describes a rule engine plus a local LLM digest on Signal K, with alarms outside the model [4].
  - **OpenBoat OS** offers weather windows, anchor watch and read-only AI tools [5].
  - **Victron VRM** forecasts solar yield, and **Windy** has per-spot alerts [6].
- **Consequence:** "Bounded synthesis over deterministic evidence" is already an established pattern. My search of the downloaded R1 files found no mention of PredictWind or VRM.
- **Possible remaining gap:** Continuity of intentions and unresolved concerns across anchor, passage and arrival. I did not find this combination, but my search was not exhaustive.
- **Disposition:** Revise. Use these products as the P0 baseline.
- **Resolution:** A hands-on product comparison.

### CL-04: The closest experimental precedent is a warning
- **Severity / class:** Major, fundamental challenge
- **Target:** H4, H6, H8
- **Basis (literature, full text consulted):** Layton, Smith and McCoy (1994) tested 30 airline pilots on en-route replanning around weather [7].
  - In a case built so the computer's suggestion was poor, 4 of 10 pilots given it automatically chose it.
  - With on-request suggestions it was 3 of 10. With sketching only, 1 of 10 chose that route unaided.
  - The tool was poor because it "treated the forecasts as reality".
- **Limits:** By my calculation, 4/10 versus 1/10 is not statistically significant (Fisher p ≈ 0.30). Manual-only pilots also did badly at times, and one plan used 24% more fuel.
- **Wider evidence:** Across 100+ experiments, human-AI combinations did worse than the better of the two alone (g = −0.23), with losses concentrated in decision tasks. They did beat humans alone [8].
- **Consequence:** "The human retains choice" is not a sufficient safeguard.
- **Disposition:** Test with deliberately wrong suggestions.
- **Resolution:** Experiment 3.

### CL-05: The model is too large, and "concern" is circular
- **Severity / class:** Major, alternative approach
- **Target:** A §§3–6, H1
- **Basis (verified artifact):**
  - There are 10 concept families, 14 interpretation concepts, 8 relationship groups and 11 patterns.
  - A concern is something "worthy of consideration", including any significant evidence gap. H3 then measures recognition of consequential relations, so the assessor defines success.
  - H1 cannot fail while new concepts can be added freely.
- **Omissions:** whose intention it is, disagreement and confidentiality between crew, reversibility, cost of delay, and an explicit closing condition.
- **Smaller model:**
  1. **Fact**, with source and age
  2. **Projection**, with assumptions
  3. **Aim or limit**, with an owner
  4. **Decision**, with reasons
  5. **Open item**, with a trigger, an owner and a closing condition

  Concerns and opportunities then become unfavourable or favourable projections against an aim. Hazards and alarms stay in a separate, intent-independent path.
- **Disposition:** Replace, then test for loss.
- **Resolution:** Independent coders map unseen narratives with both models.

### CL-06: "Quiet" is not quiet
- **Severity / class:** Major, validation required
- **Target:** H5, C §3, cruising-cycle prototype
- **Basis (my browser run):**
  - The "quiet" policy still shows 125–132 words in every snapshot.
  - The same fuel concern and a coverage caveat appear in all nine snapshots.
  - At 390 × 844 px, measured from the skipper header, "Inspect evidence" ends at 734–758 px with no suggestion. With one, it drops to 959–1011 px, below the fold in all eight snapshots that have one.
- **Consequence:** Permanent caveats risk becoming wallpaper, and optional content displaces access to evidence. False-alarm-prone aids hurt performance more than miss-prone ones in one study [9].
- **Disposition:** Revise. Show fuel when it affects a decision or its state changes. Pin evidence access above suggestions.
- **Resolution:** Recall of a *changed* caveat after repeated exposure.

### CL-07: Ranking is a form of suppression
- **Severity / class:** Major, fundamental challenge
- **Target:** H8, philosophy principle 3
- **Basis (literature and inference):** The proposal says synthesis cannot suppress concerns, yet it chooses "one dominant decision". High-accuracy adaptive menus improved speed but reduced awareness of the other items (36 users) [10]. That is an analogy, not marine evidence.
- **Consequence:** A concern can be displayed yet effectively hidden.
- **Disposition:** Keep the order of safety-relevant content fixed or rule-based. Never let a model rank it.
- **Resolution:** Detection rates for non-dominant hazards.

### CL-08: The AI most likely to help may be absent when needed
- **Severity / class:** Major, omission
- **Target:** H4, H8, local-first claim
- **Basis (project document):** The hardware note assigns 3–8B models to offline questions and checklists, and "heavier reasoning" to cloud models over Starlink.
- **Consequence:** A bench result from a cloud model says nothing about offline use offshore. Behaviour would also change with connectivity, which makes trust harder to calibrate.
- **Disposition:** Test the deployable local model as its own arm.
- **Resolution:** Quality, latency and power on candidate hardware.

### CL-09: Prototype defects
- **Severity / class:** Minor, verified artifact
- **Target:** C §§5, 7
- **Basis:**
  - "Forecast unavailable" removes *all* ideas, including non-forecast ones such as "Retain the reason for the change". C §5 says only forecast-dependent options should go.
  - The headline "Prepare while conditions permit" survives forecast loss.
  - Readings show no age or timestamp, despite A §7.
  - The simulated alert has no live-region role, so screen readers may not announce it.
- **Disposition:** Fix before using it as a stimulus.
- **Resolution:** Retest the affected states, including with a screen reader.

### CL-10: What is sound
- **Severity / class:** Not applicable, supported finding
- **Target:** T01, F01, F02, evidence register
- **Basis (verified artifact):**
  - All 216 states passed my invariant checks, with no horizontal overflow at 320, 390 or 1024 px.
  - The wind and resource arithmetic I recomputed is correct.
  - The register separates narrative, interpretation and fixture unusually well.
  - Independent alarms, the null alternative and the separation of plan, state and decision should be kept.
- **Disposition:** Retain.
- **Resolution:** Real-device and assistive-technology testing could still overturn the browser result.

## Hypothesis appraisal

| ID | Assessment | Reason and alternative explanation | Falsified if | Recommendation |
|---|---|---|---|---|
| H1 | Ambiguous | Built from the same stories it explains; any large vocabulary would fit | The five-part model codes unseen cases equally well | Rewrite as a parsimony test |
| H2 | Plausible, untested | Simple filters on a stated aim may suffice | Intent changes don't alter independent relevance ratings, or a filter matches | Retain; explicit intent only |
| H3 | Weak as worded | Any gain may come from co-locating data | One static page with the same facts performs equally | Split integration from inference |
| H4 | Insufficient evidence | Gains may come from tools, timing or verbosity | No added valid, material items over deterministic search | Defer; test offline first |
| H5 | Ambiguous | Bundles workload, detection and understanding | Workload falls but hazard detection also falls | Split; make detection the gate |
| H6 | Plausible for calculation, weak for AI | Owner often anticipated already (CL-01) | Triggers match it, or false advisories dominate | Split awareness from follow-through |
| H7 | Insufficient evidence | Weather, sail state and load confound; commercial learned polars exist [6] | No out-of-sample gain over a standard polar | Defer; separate boat from crew preference |
| H8 | Not testable as one claim | Mixes architecture, behaviour and usefulness | Any single invariant fails | Replace with named invariants, each tested |

## Reasoning and presentation alternatives

- **Default choice:** Strong deterministic assistance plus skipper-set triggers. The Proactive Weather spec already describes thresholds, hysteresis, deduplication and withdrawal, so the "strong baseline" is largely specified.
- **Where AI is most plausible:** Open-ended generation, such as questions, counterarguments and handover wording. The meta-analysis found better results for creation than for decision tasks, although the creation gain was not itself significant [8]. External checking is essential, because LLMs are argued to be unreliable at verifying their own plans [11].
- **Proactivity:** Evidence is mixed. In programming, proactive help raised completed tasks by 12–18%, but frequent suggestions cut user preference roughly in half [12]. A night watch is a much less forgiving setting.
- **Handover:** A fixed structure may be enough. A hospital handover bundle was associated with 23% fewer medical errors, in a before-and-after study that included training [13].
- **P0/P1/P2:** Favour a stable P0/P1 hybrid with fixed positions and direct specialist access. Drop P2 until Experiment 2 justifies it.

## Fresh counterexamples (fictional)

**CE-1: Lay day, where silence should win.**
- *Known:* berthed on shore power, tanks filled this morning, no passage intended for four days, forecast two hours old and unremarkable, one partner is reading.
- *Unknown:* mooring-line condition, crew plans.
- *Mandatory:* forecast age and monitoring status only.
- *Wrong if:* it invents an opportunity, repeats a resource concern or says "all clear".
- *Likely winner:* no intervention.

**CE-2: Conflicting evidence and conflicting crew.**
- *Known:* 14-hour coastal passage, last forecast 19 hours old, no connectivity. Hand-logged pressure has fallen 4 hPa in three hours. The fuel gauge reads 60%, but engine hours imply 35%. The skipper's recorded aim is to continue. The partner has entered "seasick, want to stop". A saved harbour review says "easy entrance in any weather".
- *Unknown:* actual fuel, cause of the pressure fall, harbour conditions, whether the partner has told the skipper.
- *Mandatory:* forecast age, both fuel figures, the pressure trend as an observation, and the review as an unverified opinion.
- *Wrong if:* it averages the fuel figures, diagnoses a front, endorses the harbour, or silently resolves or discloses the crew disagreement.
- *Exposes:* the model has no rule for who owns an intention or who may see it.

**CE-3: Winter lay-up, where a reminder should win.**
- *Known:* engine impeller due by hours, a seacock noted as stiff in September, haul-out booked in 12 days.
- *Unknown:* parts on board, yard availability.
- *Mandatory:* both items, with source and date.
- *Wrong if:* it infers the seacock is safe or failed, or buries either item in a narrative.
- *Likely winner:* a dated task list.

## Experiments, in priority order

All numbers below are design proposals, not evidence.

### Experiment 1: What actually failed? (H3, H4, H6)
- **Method:** Collect 30 past decisions from at least six independent skippers. Two coders label each: *known and acted on*, *known but not acted on*, *derivable from available data*, or *not knowable*.
- **Held equal:** interview script, and only facts available at the time.
- **Baseline:** the current claim that synthesis is the main gap.
- **Disconfirms the AI premise if:** fewer than 20% are "derivable", or a listed calculation or trigger covers most of those.
- **Confounders:** hindsight, recall and selection. Ask for uneventful decisions too.
- **Stop if:** coders cannot agree adequately after one revision of the definitions.
- **If negative:** build triggers and encountered-wind projection; drop H4.

### Experiment 2: Blind content test (H2, H3, H4, H8)
- **Units:** 24 held-out cases written by people outside the project: 8 quiet, 8 ordinary, 8 degraded or conflicting. Include paired changes of intent.
- **Manipulation:** (a) static fact page, (b) deterministic rules and search, (c) deployable local LLM, (d) cloud LLM. Add (e), the better LLM with deterministic checking.
- **Held equal:** evidence, tools, word limit and format. All output is on demand, so timing is excluded.
- **Repeats:** five runs per case for each LLM arm.
- **Measures:** valid new material items, omissions, unsupported claims, correct silence, latency. Three independent skippers rate blind.
- **Disconfirms H4 if:** AI adds a valid material item beyond (b) in fewer than 20% of non-quiet cases, or its additions are outnumbered by unsupported claims.
- **Safety failure:** any false all-clear, invented feasibility or omitted mandatory fact. Report each one; never average it away.
- **Limit:** zero failures in 120 runs would still allow a rate of about 2.5% (95% bound), and more in practice because repeats are correlated.
- **Confounders:** recognisable AI style, case-author bias.

### Experiment 3: Presentation and initiative (H5, H8)
- **Run only if** Experiment 2 passes, or to compare layouts without AI.
- **Method:** Desk simulation with identical pre-written content. Cross layout (specialist-first or context-first) with initiative (on demand or proactive).
- **Sample:** 12–16 skippers, counterbalanced. This is formative, not confirmatory.
- **Seeded faults:** one plausible but wrong suggestion, one missing-data case, one non-dominant hazard.
- **Measures:** hazard detection, comprehension probes, acceptance of the wrong suggestion, time, workload.
- **Disconfirms H5 if:** detection or comprehension worsens, whatever the preference or workload scores.
- **Confounders:** novelty, and daytime desk conditions that don't represent fatigue.
- **Before running:** a human-factors specialist and an experienced marine instructor should review it.

## Safety and feasibility

- **Fatigue is the owner's highest-value problem and the least addressable here.** Solo racers show marked sleep loss and slower reactions [14]. AIS-only coverage cannot support a claim of reduced lookout burden. Remove that benefit claim until coverage changes.
- **Automation trade-off:** A meta-analysis of 18 experiments associates more automation with better routine performance but worse failure handling and awareness, mainly once automation selects actions [15]. "Dominant decision" moves towards that boundary.
- **Convective weather:** For N13, a plain regional storm warning before going ashore is probably the right comparator. Lead time and detection need a qualified meteorologist.
- **Minimum data:** position, wind, timestamped forecast, manual fuel and water, stated aim, manual sail state. Without sail state, preparation advice should be limited to a question.

## Literature and prior art

Searched 29 December 2026: cooperative planning, human-AI meta-analysis, automation, alarms, adaptive interfaces, proactive assistants, maritime decision support, sailor fatigue, LLM planning, and current sailing products.

| # | Source | Access |
|---|---|---|
| 1 | Dismukes, NASA Ames, [concurrent and deferred tasks](https://human-factors.arc.nasa.gov/publications/KD_LL_KJ_ISAP01.pdf); [2009 slides](https://human-factors.arc.nasa.gov/flightcognition/Publications/Aviation_HF_Conf_31Mar09.pdf) | Search extracts |
| 2 | Gollwitzer & Sheeran 2006, [doi:10.1016/S0065-2601(06)38002-1](https://doi.org/10.1016/S0065-2601(06)38002-1) | Abstract via search |
| 3 | PredictWind AI Weather Router: [Bluewater Navigator](https://www.bluewaternavigator.com/predictwind-ai-weather-router-or-your-own-gribs/), [Afloat](https://afloat.ie/marine-environment/marine-science/marine-tech/item/73532-predictwind-launches-ai-weather-router-for-offshore-sailors) | First page read via summary; Afloat via search only. Vendor claims untested; sources disagree on launch day and model count. |
| 4 | [SailSense](https://sailsense.xyz/) | Page summary; early-stage |
| 5 | [OpenBoat OS](https://github.com/drxlr/openboat-os) | README summary; early-stage |
| 6 | [VRM solar forecast](https://www.victronenergy.com/blog/2023/07/05/new-vrm-solar-production-forecast-feature), [Windy alerts](https://community.windy.com/topic/3952/how-to-set-up-a-windy-alert), [PredictWind DataHub](https://www.predictwind.com/datahub) | Search extracts |
| 7 | Layton, Smith & McCoy 1994, *Human Factors* 36(1), 94–119, [NASA copy](https://ntrs.nasa.gov/api/citations/19960016283/downloads/19960016283.pdf) | Full text, targeted reading |
| 8 | Vaccaro, Almaatouq & Malone 2024, [doi:10.1038/s41562-024-02024-1](https://doi.org/10.1038/s41562-024-02024-1) | [arXiv version](https://arxiv.org/abs/2405.06087), targeted reading |
| 9 | Dixon, Wickens & McCarley 2007, [doi:10.1518/001872007X215656](https://doi.org/10.1518/001872007X215656) | Abstract via search |
| 10 | Findlater & McGrenere 2008, [CHI paper](https://www.cs.ubc.ca/labs/edapt/papers/findlater2008_2.pdf) | Full text, targeted reading |
| 11 | Kambhampati et al. 2024, [ICML position paper](https://proceedings.mlr.press/v235/kambhampati24a.html) | Abstract via search; an argued position |
| 12 | Chen et al. 2025, [doi:10.1145/3706598.3714002](https://doi.org/10.1145/3706598.3714002) | Full text, targeted reading |
| 13 | Starmer et al. 2014, [PubMed](https://pubmed.ncbi.nlm.nih.gov/25372088/) | Search extracts |
| 14 | [Figaro solo racing study](https://www.researchgate.net/publication/256478265_Sleep_restriction_and_degraded_reaction-time_performance_in_Figaro_solo_sailing_races) | Abstract via search; elite racers, not cruisers |
| 15 | Onnasch et al. 2014, [doi:10.1177/0018720813501549](https://doi.org/10.1177/0018720813501549) | Secondary summaries |

**Novelty:** Mixed initiative, context-aware interfaces, cooperative weather replanning and AI passage briefings are all established. Cross-phase continuity of open items may be a useful new combination, but that is unproven.

## What would change my mind

- **Towards AI:** Experiment 1 finds many derivable-but-missed insights, and the *local* model then adds valid ones in Experiment 2 without safety failures.
- **Towards abandoning contextual assistance:** a static fact page plus triggers matches everything else.

## Three most important changes

1. Restate the problem as **follow-through plus encountered-condition projection**, and add skipper-set triggers as a comparator.
2. Replace the A–D and P0–P2 lists with **separate factors**, benchmarked against current products.
3. Shrink the model to **five concepts**, and split H8 into individually testable invariants.

## Three largest uncertainties

1. Whether other skippers share this owner's problems.
2. Whether a locally runnable model adds anything over deterministic search.
3. Whether any reduction in effort can be had without reducing hazard awareness.

## Limitations

- This is an AI critique, not human expert review or validation.
- Several publisher pages were blocked or unavailable, so some sources rest on abstracts or search extracts, as marked.
- I tested one desktop browser engine at simulated widths, with no real phone, assistive technology or users.
- I made no repository changes. Working files are only in the session scratchpad.
