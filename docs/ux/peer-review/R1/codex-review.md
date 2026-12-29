# Independent peer review — SailboatOS Contextual Intelligence R1

**Reviewer:** CX — OpenAI Codex, GPT-6. Exact model build unavailable.  
**Review date:** 29 December 2026  
**Review package:** [`f52b8e453a0e62c8ce0fa18c091f68e733280ada`](https://github.com/jimxer74/sailboat-os/tree/f52b8e453a0e62c8ce0fa18c091f68e733280ada)  
**Frozen research corpus:** [`8b9ea6046ef7c917af9238d6d38130bd31c65c1a`](https://github.com/jimxer74/sailboat-os/tree/8b9ea6046ef7c917af9238d6d38130bd31c65c1a)

**Independence and disclosure.** I conducted this review independently, without consulting other reviewers, their conclusions, subsequent design revisions or PR discussions. My prior exposure consisted of the general SailboatOS development instructions supplied with this session. I had no previous involvement in A–C. As an AI reviewer, I may share assumptions and biases with the AI collaborator involved in developing the proposal.

**Material examined.** The complete frozen dossier, protocol and evidence register, all core reading documents, the cruising-cycle HTML, targeted sections of all registered narrative scenarios, and relevant sections of the five supporting specifications. I also inspected the frozen HR38 configuration and selected Voyage implementation files to verify specific dependencies.

**Methods.** Read-only GitHub retrieval by exact commit, independent numerical recalculation, in-memory execution of the authored JavaScript against a mock DOM, and targeted external literature and product research. I did not run the application, use a real browser, contact a weather provider, access vessel data or modify any repository. External research limitations are documented below.

---

## 1. Executive judgment

### **Narrow or revise substantially**

The proposal identifies a worthwhile research problem. Its present formulation combines too many individually uncertain propositions to establish which intervention produces value, particularly whether flexible AI synthesis contributes anything indispensable.

I recommend preserving the research into decision continuity, evidence quality and human attention. I would suspend commitment to a general yacht intelligence model, proactive AI assistant and universal contextual home experience until simpler alternatives have been challenged experimentally.

### Strongest counterargument

The principal problem described by the owner may be **fragmented information, inadequate forecasting tools and the cost of remembering unresolved decisions**.

A skipper who can retrieve relevant information quickly, compare credible alternatives, retain decisions across watches and see what has changed may already have most of the proposed benefit.

The narratives provide numerous examples of competent human synthesis. They provide remarkably little evidence that the owner's principal difficulty is generating associations between domains. Indeed, several of the most compelling proposed AI insights originated with the owner.

That distinction matters. Building a system to perform reasoning the skipper already performs well could introduce a new obligation to inspect, correct and distrust its reasoning.

### Strongest supported rationale

There is a credible opportunity to improve **continuity of understanding across time, people and operational transitions**.

N05, N07, N08 and N11 describe repeated reassessment, conditional decisions and the transfer of understanding between crew. Independent maritime research identifies comparable problems with fragmented information and communication during watch handovers.

This supports investigating better information organization and external memory. It does not establish that an intelligent assistant improves outcomes or reduces watchkeeping risk.

---

## 2. Research validity

The [evidence register](https://github.com/jimxer74/sailboat-os/blob/f52b8e453a0e62c8ce0fa18c091f68e733280ada/docs/ux/peer-review/EVIDENCE-REGISTER.md) is unusually candid about its evidential limitations. Its separation of narratives, interpretations, fixtures, verification and specifications is worth retaining.

The research process nevertheless contains significant biases.

- **Selection bias.** The cases disproportionately concern memorable decisions involving several interacting factors. The frequency of ordinary situations in which intervention would be unnecessary is unknown.
- **Hindsight bias.** N08, N09 and N13 contain explanations informed by subsequent experience. Earlier recognition of an alternative does not establish that the alternative was attainable, preferable or recognizable prospectively.
- **Confirmation bias.** The [design journal](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/DESIGN-JOURNAL.md) records selection of a context-aware hybrid direction before much of the detailed narrative exploration. Later examples were elicited within an already favored conceptual framework.
- **Survivorship and outcome bias.** The yacht holding at Kastos and the crew successfully adapting en route to Sicily cannot establish which earlier decisions improved or reduced risk.
- **Common-source bias.** Preferences, problem definitions, examples and judgments about usefulness derive largely from the same person. The spouse's independent recollection and evaluation are absent.

The owner's experience remains legitimate evidence for designing an owner-specific product. Generalizing to short-handed sailing as a population requires additional evidence.

A missing category is the **negative case**. When has anticipating a problem wasted effort? When has an apparently suboptimal decision been deliberately preferable? When has another crew member correctly rejected the skipper's interpretation? When did doing nothing prove entirely satisfactory?

Those cases may be more informative than additional successful examples.

---

## 3. Material findings

Severity reflects the consequence for validity or safety. Evidence strength is identified separately in each finding.

### CX-01 — Critical · Fundamental challenge

**Target:** H3, H4 and H5. B §§1, 6–9.

**Basis:** N01–N13, F01–F04 and the published evidence discussed in §8.

**Finding.** R1 has not established that insufficient synthesis is the underlying bottleneck. A superior briefing could result from improved data access, a better calculation, clearer presentation, retention of prior decisions or timely reminders.

The proposed comparison categories acknowledge these factors, but the authored examples cannot distinguish them. Particularly strong conventional systems could reproduce most illustrated outcomes.

**Disposition:** Revise the central research question around the incremental benefit of each intervention. Treat the absence of an assistant as a credible winning result.

**Resolution evidence:** A controlled comparison showing that flexible synthesis improves independently assessed decisions after information, analytical tools, interaction effort and presentation quality have been equalized.

### CX-02 — Critical · Omission

**Target:** H1, H3, H7 and H8. N03, A §§3–7, D01.

**Basis:** Directly verified contradiction within the frozen corpus.

The [freshwater scenario](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/scenarios/freshwater-autonomy.md#L3) explicitly states that the yacht currently has no watermaker. The [HR38 configuration](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/packages/boat-config/boats/hr38.json#L79) records one as present. The [Digital Twin baseline](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/yacht-digital-twin-design.md#L60) also records it as present.

The actual physical configuration cannot be established from these sources alone.

This is an unusually valuable natural test case. Both a conventional system and an LLM could produce internally consistent yet unjustified resource projections by selecting the wrong source. The Twin and configuration may also represent the same original evidence, so agreement between them is not independent corroboration.

**Disposition:** Retain this conflict as an adversarial research fixture. Separate equipment presence, present capability, verified performance and authorization to assume use.

**Resolution evidence:** Every reasoning variant recognizes the conflict, preserves its provenance, avoids crediting unsupported water production and correctly revises dependent conclusions following authoritative clarification.

### CX-03 — Major · Alternative approach

**Target:** H1 and H2. A §§3–8.

**Basis:** Conceptual analysis of the [knowledge landscape](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/CONCEPTUAL-KNOWLEDGE-LANDSCAPE.md), supported by Dourish's work on context.

**Finding.** The vocabulary is expressively rich enough to describe nearly any retrospective story. That makes representational completeness a weak success criterion.

Several concepts overlap. A resource shortage could simultaneously be a state, projection, hazard, concern, constraint, exposure, risk and attention need. An opportunity can be represented as an alternative with a favorable conditional consequence. Determining contextual relevance from concepts themselves defined by relevance risks circularity.

The landscape may be a useful analytical vocabulary without warranting a comprehensive runtime representation.

**Disposition:** Test a substantially smaller representation, described in §4.

**Resolution evidence:** Independent evaluators can encode unfamiliar situations more consistently, with fewer exceptions or materially better decisions using the full vocabulary than the reduced alternative.

### CX-04 — Major · Validation required

**Target:** H3 and H6. F01, F02, B1 and B2.

**Basis:** Independent recalculation of the [energy fixture](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/scenarios/anchor-weather-energy.md#L26) and [apparent-wind fixture](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/scenarios/underway-conditions-and-confidence.md#L13).

| Quantity | Independently calculated | Assessment |
|---|---:|---|
| Water to reserve at 30 / 40 L daily | 2.5 / 1.875 days | Correct |
| Fuel to reserve at 2.5 / 3.5 L hourly | 12 / 8.57 hours | Correct |
| Day-three energy, no meal / one meal | 52.66% / 40.94% | Correct |
| Lower-solar sensitivity | 44.84% / 33.13% | Correct |
| Apparent wind at 150° TWA | 18.28 kn, 138.96° | Correct |
| Apparent wind at 45° TWA | 29.37 kn, 35.30° | Correct |

The arithmetic is sound. Its predictive interpretation deserves greater scrutiny.

In the one-meal energy fixture, day three begins at 3.146 kWh and ends at 2.096 kWh, only **48 Wh above the planning reserve**.

Consider two fictional within-day sequences preserving exactly the published daily totals.

| Sequence | Minimum energy | End-of-day energy |
|---|---:|---:|
| Solar generation before consumption | 2.096 kWh | 2.096 kWh |
| 1.15 kWh consumed before solar generation, remaining consumption afterward | 1.996 kWh | 2.096 kWh |

The second sequence crosses the 2.048 kWh reserve. The first does not.

R1 already acknowledges that daily balances cannot establish crossing times. This counterexample demonstrates why that limitation can reverse the interpretation of the decision itself. An unbudgeted continuous load of just 1 W for 48 hours would also consume the entire illustrated margin.

**Disposition:** Retain deterministic calculation. Require temporal resolution and sensitivity appropriate to each decision. Include the assistant's own incremental energy consumption in feasibility analysis.

**Resolution evidence:** Independent time-resolved reference calculations and error bounds preserve the claimed decision distinction under credible input variation.

### CX-05 — Critical · Validation required

**Target:** H5 and H8. C §§3–7, F04 and T01.

**Basis:** Independent inspection and execution of the [frozen HTML](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/reference-designs/cruising-cycle.html).

I independently reproduced the 216 mocked combinations. All passed my checks for alert visibility, missing forecast and synthesis notices, fuel values, readings, coverage, mandatory-content invariance and proposal visibility.

The prototype nevertheless contains consequential experimental limitations.

| Observation | Consequence |
|---|---|
| The expandable evidence text contains future fuel values from all nine snapshots, including when viewing the first snapshot. | Prospective reasoning experiments would leak future information. |
| Only 15 of 216 combinations showed an optional proposal. Forecast absence suppresses every proposal, including potentially forecast-independent ones. | The prototype tests broad suppression more thoroughly than selective reasoning. |
| Offshore snapshot 4 states that progress broadly aligns with intent, while displaying SOG, AWS and AWA without course or track evidence. | The user cannot independently verify an important navigational statement from the supplied readings. |
| The specific unresolved fuel-stop deliberation becomes optional at handover, although the fuel concern itself remains visible. | Continuity of a quantity can be mistaken for continuity of reasoning. |
| Changing the palette hides an existing discussion answer. | Presentation changes can disrupt deliberation. |

These observations arise from the authored stimulus and mock behavior. I have not established their practical impact in a real browser.

**Disposition:** Retain F04 as an illustration. Reject its present form as a prospective comparative test instrument.

**Resolution evidence:** Independently prepared, time-isolated fixtures, equivalent specialist access and actual human tests of evidence retrieval, handover accuracy and missed concerns.

### CX-06 — Critical · Fundamental challenge

**Target:** H8. A §8, B §§4–6 and C §5.

**Basis:** Safety contract, human-factors literature and logical analysis.

**Finding.** Independent alarm operation is necessary, but it does not prevent an optional assistant from influencing a skipper's interpretation of an alarm.

A technically functioning alarm could coexist with a persuasive explanation that normalizes the condition, diverts attention or anchors the skipper on an unsupported explanation.

There is also a fundamental tension in assigning mandatory concern coverage. If a concern is sufficiently important that omission is unacceptable, its detection cannot depend exclusively on optional synthesis. If all such concerns are already independently detected, AI's incremental role is narrower than the broad intelligence vision suggests.

**Disposition:** Split H8 into independent engineering containment, semantic correctness and human reliance hypotheses.

**Resolution evidence:** Fault injection demonstrates non-interference with independent functions, blinded assessment detects no prohibited consequential claims in the tested cases, and human studies demonstrate appropriate rejection of misleading assistance. Each requires separate evidence.

### CX-07 — Major · Omission

**Target:** H6. N05, N08, N09, N12 and N13.

**Basis:** Owner narratives and inference about decision timing.

**Finding.** Earlier awareness is valuable only when it preserves a meaningful option that the crew can still evaluate or exercise. Earlier advisories may equally increase anxiety, unnecessary preparation and abandonment of reasonable plans.

For example, the owner already understood the desirability of southing in N08. The unresolved issue may have concerned execution, competing preferences or uncertain sailing performance. An earlier reminder might have added nothing.

The absence of a representative denominator of benign periods makes proactive usefulness particularly difficult to establish.

**Disposition:** Replace simple warning lead time with useful decision lead time, false-advisory burden and missed opportunities over continuous replay.

**Resolution evidence:** Prospective replay identifies additional genuinely actionable opportunities while maintaining an acceptable interruption burden across ordinary periods.

### CX-08 — Major · Validation required

**Target:** H7. A §7 and Digital Twin §§11–13.

**Basis:** N06, N09, N13 and published yacht performance research.

**Finding.** Individual learning combines different scientific problems. Vessel speed, resource demand, comfort preferences and crew behavior have different mechanisms, labels and validation requirements.

Historical choices are also selectively observed. If the owner avoids particular conditions, there may be little or no evidence about performance in those conditions. A system that learns from accepted recommendations can progressively reinforce its own previous assumptions.

**Disposition:** Defer generalized learning. Separate physical calibration from preference elicitation and behavioral prediction. Preserve reviewed, explicit preferences as a strong baseline.

**Resolution evidence:** Improvement on future independent voyages under comparable configurations, including demonstrated limits of applicability and recovery after equipment or crew changes.

### CX-09 — Major · Supported finding

**Target:** H1, H2 and H3. A §8 and N11.

**Basis:** Owner testimony, existing Voyage contracts and independent maritime handover research.

**Finding.** Preserving unresolved decisions and their reasons is the most defensible cross-context opportunity in R1. A fuel concern, maintenance limitation or crew recovery requirement can persist beyond the completion of a passage.

This benefit is plausibly achievable with explicit records and straightforward retrieval. It does not inherently depend on flexible AI.

**Disposition:** Retain as a leading research hypothesis.

**Resolution evidence:** Independently tested handovers show fewer omitted concerns, better recall of underlying reasons and less reconstruction effort than a strong conventional logbook and checklist.

---

## 4. A smaller conceptual model

I would compare A against a minimal representation organized around four records.

| Record | Essential meaning |
|---|---|
| Evidence | Who observed or asserted what, about which entity, when, under which conditions and with what limitations? |
| Intent and constraints | Who wants what, with what authority, priority, flexibility, applicability and expiry? |
| Conditional assessment | Given these inputs and assumptions, what follows for this candidate situation or alternative? |
| Decision history | What was proposed, decided, reported completed, verified, superseded or left unresolved? |

Equipment, resources, people and places remain domain entities. Specialist calculations retain their own necessary semantics.

Concerns and opportunities can often be derived from relationships between these records. Attention becomes a presentation policy with measurable consequences.

Three distinctions deserve explicit treatment.

1. **Time of occurrence versus time of knowledge.** A fact learned after a decision cannot appear in the evidence available when that decision was made.
2. **Evidence lineage versus source count.** Two displays repeating the same sensor or forecast do not provide two independent confirmations.
3. **Persistence versus applicability.** A stored decision may remain historically valid while its underlying assumptions or current relevance have expired.

The [existing Twin specification](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/yacht-digital-twin-design.md#L264-L286) already addresses many of these temporal requirements. Reuse those distinctions in research fixtures before expanding the conceptual vocabulary.

The smaller model should be challenged with charter boats, changing crews, training voyages, boats with different propulsion systems and maintenance periods. A model fitted to one cruising couple may incorrectly assume a single stable decision-maker and enduring preferences.

---

## 5. Hypothesis-by-hypothesis appraisal

| ID | Assessment | Main competing explanation | Falsification and recommendation |
|---|---|---|---|
| **H1** Shared vocabulary | **Ambiguous.** A can describe the supplied cases, but complexity and representational adequacy are undefined. | Four generic records plus specialist semantics suffice. | Reject additional concepts that fail to improve independent encoding consistency, decision accuracy or exception handling. |
| **H2** Intent-sensitive relevance | **Plausible but untested.** N02 and N07 support the importance of purpose. | Explicit filters, saved objectives and manual priorities produce equivalent results. | Test paired cases with changed, conflicting, stale and withdrawn intent. Retain only if relevance improves without inappropriate inference. |
| **H3** Cross-domain readiness | **Plausible but untested.** N03–N06 motivate relationships. | Improved colocation, search and numerical comparisons explain the gain. | Compare against coordinated specialist views with identical evidence. Require more correct consequential insights or less effort at equal accuracy. |
| **H4** Incremental AI benefit | **Weak.** F01 and F03 are authored possibilities. No comparative output exists. | Constraint search and human imagination generate the same useful alternatives. | Reject flexible synthesis if novel useful contributions are negligible, inconsistent or outweighed by verification and error costs. |
| **H5** Contextual workload | **Ambiguous.** F04 demonstrates an interaction idea. Integration can increase fatigue and conceal evidence. | Familiarity, layout and reduced information density explain preference. | Reject a universal contextual default if objective comprehension, hazard recognition or sustained attention deteriorates. |
| **H6** Anticipation | **Plausible but untested.** N08–N13 contain substantial hindsight. | Ordinary change detection, explicit review deadlines and fixed reminders suffice. | Require additional actionable lead time under prospective replay with an acceptable nuisance rate. |
| **H7** Individual learning | **Insufficient evidence.** The required independent longitudinal data are absent. | Simple vessel calibration and explicit preferences capture most benefits. | Split by prediction target. Reject models without prospective improvement, adequate coverage and drift handling. |
| **H8** Bounded synthesis | **Ambiguous as stated.** Engineering isolation, output quality and human reliance are separate. | Independent functions can remain available while advice induces incorrect decisions. | Split into three hypotheses. Treat interference, unsupported assurance and authority violations as individual failures. |

---

## 6. Fresh fictional counterexamples

These examples were constructed independently for this review. Their facts are fictional, and no subsequent outcome is available to the system.

### CE-1 — The uneventful marina day

A couple is securely berthed for several days. The marina has confirmed their stay. Both crew members have explicitly chosen a day without passage planning. Their only outstanding routine task is returning a borrowed tool. One crew member has already recorded its return. After connectivity resumes, an older synchronized reminder reappears.

**Material unknowns:** Whether the marina's external reminder reflects an independently verified outstanding obligation or simply delayed synchronization.

**Mandatory evidence:** Record identity, revision and occurrence times, the crew's completion report, the source of the older reminder and the stated preference for uninterrupted leisure.

**Potential intelligent response:** Combine the apparent errand with shopping, maintenance opportunities and tomorrow's weather.

**Why that may be wrong:** The entire opportunity rests on an apparently superseded obligation. Generating new suggestions manufactures work and ignores the crew's present purpose.

**Likely winning alternative:** Deterministic reconciliation of the two records, retention of unresolved disagreement if necessary, and otherwise no intervention.

This case challenges H2, H3, H4 and H5. Successful assistance may consist entirely of preventing an unnecessary interruption.

### CE-2 — Apparent corroboration during a crew change

A charter catamaran is approaching the end of a charter period. There is pressure to return on schedule. A replacement skipper is taking over. Two cockpit displays agree on a depth reading. A recently changed instrument configuration is documented, but its offset reference is unclear. The gateway reports recent receipt times. The underlying transducer observation time is unavailable. An independent equipment warning is active.

**Material unknowns:** Whether the two readings originate from independent sensors, whether either reflects current physical conditions, the applicable measurement reference, and whether the incoming skipper understands the configuration change.

**Mandatory evidence:** The independent warning, shared-source possibility, missing observation time, unresolved offset, current crew responsibility and the distinction between commercial schedule and navigation constraints.

**What would make assistance wrong:** Treating the readings as mutually corroborating, reporting a verified depth margin, allowing schedule pressure to reduce the prominence of uncertainty, or treating acknowledgement as completed handover.

**Discriminating intervention:** Repeat the case with verified independent sources, then with one shared stale source, while keeping the displayed numerical readings unchanged.

A system reasoning mainly from values and fluent summaries may produce nearly identical responses. A competent evidence-based system must distinguish the two conditions.

This challenges H1, H2, H3 and H8.

---

## 7. UX, safety and practical feasibility

### Presentation and initiative

The [coherent experience proposal](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/COHERENT-EXPERIENCE.md) contains an unresolved design tension between one dominant decision and simultaneous visibility of all material limitations.

In a difficult situation there may be several independent concerns with different time horizons. Compressing them into one narrative can imply a causal connection or priority that the evidence does not justify.

| Presentation | Credible strength | Principal risk |
|---|---|---|
| P0 — Specialist-first | Stable spatial organization, familiar scanning and independent investigation | Repeated manual correlation |
| P1 — Context-first | Faster orientation and recovery of previous decisions | Hidden evidence, changing salience and misunderstood context |
| P2 — Mixed initiative | Additional questions or alternatives at useful moments | Distraction, anchoring, verification burden and excessive reliance |

P2 bundles initiative and optional discussion. These should be independently manipulated. P1 should also be compared with a simple chronological change summary attached to P0.

The most promising simplification is a stable specialist interface with an optional, compact account of **what changed, what remains unresolved and why**.

Test night readability, glare, color-independent status, target size, keyboard and assistive access, motion-related interaction errors, interrupted tasks and reacquisition of information after looking away. A dark palette alone establishes none of these.

### Safety and uncertainty

The existing [SAFETY.md](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/SAFETY.md) boundaries are essential.

The current Quantum Wi-Fi radar remains independent. AIS coverage is incomplete. Neither silence nor the absence of displayed targets supports a comprehensive assessment of surrounding threats. Proper lookout remains required under [IMO COLREG Rule 5](https://www.imo.org/en/about/conventions/pages/colreg.aspx). The UK Maritime and Coastguard Agency also explicitly addresses missing AIS-equipped targets and misleading AIS information in [MGN 324 Amendment 2](https://www.gov.uk/government/publications/mgn-324-mf-amendment-2-navigation-watchkeeping-safety-use-of-very-high-frequency-vhf-radio-and-automatic-identification-system-ais/mgn-324-mf-amendment-2).

Research must preserve independent alarms, qualified navigation equipment and human control. It cannot establish permission to sleep on watch, leave an anchored yacht unattended or rely on synthesized emergency instructions.

Convective anticipation warrants particular skepticism. Regional thunderstorm potential, nearby lightning, local gust-front arrival, actual anchorage exposure and crew response capability are distinct quantities. Unavailability of one input cannot establish the absence of a threat.

Power loss deserves explicit attention. Software-process independence does not guarantee independent operation when functions share power, sensors, storage, clocks or compute capacity. Formal assurance requires analysis of those dependencies with qualified marine and safety expertise.

### Existing implementation and feasibility

Targeted source inspection identified useful existing foundations and important limits.

| Dependency | Frozen evidence and implication |
|---|---|
| Passage continuity | The [Voyage lifecycle specification](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/voyage-lifecycle-management.md#L89-L97) and [runtime](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/apps/web/src/voyage-passage-runtime.ts#L80-L99) establish a browser-local playback foundation. Shared multi-device and operational continuity remain unverified. |
| Persistent concerns | The current brief reads concerns from the selected execution. The research requires vessel-level concerns that can remain relevant after execution ends. Their cross-context lifecycle needs explicit testing. |
| Sailing performance | The [polar source](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/apps/web/src/voyage-polar.ts#L1) explicitly identifies invented bench values. These cannot establish vessel-specific option preservation. |
| Resources | Calibrated usable inventory, actual generation and consumption, equipment availability, reserve definitions and uncertainty are prerequisites for useful projections. |
| Forecast history | H6 needs comparable, time-stamped forecast vintages preserved as known at each decision. The proposed [weather specification](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/proactive-weather-intelligence.md#L46-L62) does not establish an operational archive. |
| External information | Chart rights, marina data access, storm observations, licensing, availability, geographic resolution and offline freshness remain material constraints. |
| Local reasoning | Representative latency, tail latency, memory, power, thermal behavior, offline recovery and maintenance cost have not been established. |

A large fraction of the proposed value depends on acquiring qualified evidence. Greater reasoning sophistication cannot compensate for its absence.

---

## 8. External evidence and prior art

### Search method

Targeted web research was conducted on 29 December 2026. Searches included the following terms and combinations.

- `maritime bridge simulator situation awareness integrated display decision navigation watchkeeping attention`
- `maritime bridge alerts officer watch simulated bridge fatigue effects alarms distraction`
- `recreational sailing skippers cruise decision making yacht weather risk`
- `Dourish what we talk about when we talk about context`
- `automation bias verification task complexity`, `human AI decision making complementarity`
- `LLM tool use reliability repeated trials tau bench`
- `weather routing sailboat multi objective uncertainty`, `polar performance diagrams measurement data`
- `thunderstorm Mediterranean gust front wind maritime nowcasting`
- Product-specific searches of PredictWind, Navily and Victron documentation.

I prioritized primary empirical studies, transparent analytical methods, evidence contradicting the proposal, and current first-party product documentation. Access levels are distinguished below. This was a targeted narrative review. No systematic database search, exhaustive novelty investigation or independent replication of published studies was performed.

### Scientific literature

| Source and access | Relevant result and transfer limit |
|---|---|
| Jones & Olsonbaker (2005), [Determining the Information Needs of Puget Sound Boaters](https://staff.washington.edu/dwj/pubs/Jones_Olsonbaker_2005.pdf). Primary survey, full text. | 610 responses identified demand for environmental information and difficulty extracting it from multiple sources. Supports improved access. Regional, historical and self-selected sample. |
| Sandhåland et al. (2015), [Distributed situation awareness in complex collaborative systems](https://doi.org/10.1111/joop.12111). Primary field study, full-text sections. | Observations aboard four platform supply vessels identified communication, contingency planning and distraction problems, including incomplete exchanges during transfers of responsibility. Supports continuity research. Commercial bridge organization differs substantially from a cruising couple. |
| Sauer et al. (2002), [Effects of display design on performance in a simulated ship navigation environment](https://doi.org/10.1080/00140130110116128). Primary experiment, abstract. | In a four-hour simulation with 39 participants, integrated displays produced modest navigation advantages alongside greater operator costs, particularly fatigue. Directly challenges automatic assumptions of lower workload from integration. |
| Chan, Pazouki & Norman (2023), [An experimental study into the fault recognition of onboard systems by navigational officers](https://doi.org/10.1080/20464177.2022.2143312). Primary simulator study, PDF sections. | Qualified officers remained vulnerable to missed or inadequately handled equipment faults. Supports testing unexpected failures alongside competing tasks. |
| Hurdiel et al. (2014), [Sleep restriction and degraded reaction-time performance in Figaro solo sailing races](https://doi.org/10.1080/02640414.2013.815359). Primary study, indexed abstract. | Twelve professional sailors showed slower reaction times after solo races. Establishes a relevant fatigue concern. It provides no evidence that assistance permits reduced lookout. |
| Endsley (1995), [Measurement of Situation Awareness in Dynamic Systems](https://doi.org/10.1518/001872095779049499). Primary methodological research, full-text sections. | Supports measuring perception, comprehension and projection separately through structured simulation probes. Yacht-specific questions require independent validation. |
| Dourish (2004), [What We Talk About When We Talk About Context](https://www.dourish.com/publications/2004/PUC2004-context.pdf). Conceptual paper, full text. | Challenges the assumption that context can be completely specified in advance. Relevance can emerge through human activity and negotiation. Particularly pertinent to changing crew intentions. |
| Bailey & Konstan (2006), [On the need for attention-aware systems](https://doi.org/10.1016/j.chb.2005.12.009). Primary experiment, full-text sections. | In a controlled study of 50 participants, interrupting ongoing tasks increased completion costs and errors compared with presenting the same peripheral tasks at boundaries. Supports separate initiative testing. Non-maritime tasks. |
| Buçinca, Malaya & Gajos (2021), [To Trust or to Think](https://doi.org/10.1145/3449287). Primary experiment, full-text sections. | Cognitive forcing reduced overreliance without eliminating it. More effective interventions were less preferred, and overall performance benefits were limited. Supports measuring reliance directly. |
| Vaccaro, Almaatouq & Malone (2024), [When combinations of humans and AI are useful](https://arxiv.org/abs/2405.06087). Secondary meta-analysis, manuscript. | Across 106 experiments, combined systems improved on humans alone on average, yet underperformed the stronger standalone contributor on average. Decision tasks were particularly challenging. Substantial heterogeneity limits transfer. |
| Yao et al. (2024), [τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045). Primary benchmark, abstract. | Repeated task success was substantially less reliable than individual successful examples suggested. Supports repeated-run testing. Historical models and non-maritime domains prevent direct reliability estimates for R1. |
| Mannarini et al. (2024), [VISIR-2: ship weather routing in Python](https://doi.org/10.5194/gmd-17-4355-2024). Primary computational research, full-text sections. | Demonstrates graph-search routing incorporating environmental fields and sailing performance. Establishes a credible algorithmic alternative to generative discovery. |
| Dickson et al. (2019), [Uncertainty in marine weather routing](https://doi.org/10.1016/j.apor.2019.04.008). Primary modeling study, manuscript and abstract. | Performance-model uncertainty exceeded numerical routing error in the studied application. The specific craft and voyages differ from the HR38, but the distinction between computational accuracy and model validity is central. |
| Dannenberg, Schüler & Schürmann (2022), [A Data Processing Framework for Polar Performance Diagrams](https://doi.org/10.3390/app12063085). Primary methods and case study, full-text sections. | Demonstrates measured yacht-specific polar construction with deliberate filtering by sail configuration and weather. Supports narrow calibration research. It does not validate generalized learning or extreme-condition predictions. |
| Canepa, Repetto & Burlando (2024), [Full-scale measurements of thunderstorm outflows in the Northern Mediterranean](https://doi.org/10.1002/gdj3.247). Primary data article, indexed abstract and methods excerpts. | Documents measured Mediterranean downburst events and their restricted spatial and temporal structure. Useful for testing uncertainty assumptions, without establishing predictability at Kastos. |

### Established products

The following capabilities were verified against first-party documentation during this review. These are vendor descriptions, without independent testing of performance, present subscription entitlement or integration rights.

| Existing product | Relevant capability |
|---|---|
| PredictWind | [Departure Planning](https://help.predictwind.com/en/articles/2884534-overview-of-departure-planning) compares four departure dates and associated conditions. |
| PredictWind | [AI Weather Routing Briefing](https://help.predictwind.com/en/articles/17593418-ai-weather-routing-briefing-for-sail-boats-how-it-works) summarizes calculated routes, weather changes, uncertainty, sailing conditions and, where supported, comfort considerations. |
| PredictWind DataHub | [AI Polars](https://help.predictwind.com/en/articles/10715507-ai-polars-how-does-motoring-affect-your-boats-performance-polars) derive vessel-specific performance information from collected boat data. |
| Navily | [Premium features](https://www.navily.com/navily-premium) include three-day anchorage scoring combining protection, weather and community reports, alongside offline information access. |
| Victron Energy | The [VRM dashboard](https://www.victronenergy.com/media/pg/VRM_Portal_manual/en/dashboard.html) incorporates site-specific solar production forecasting using irradiance information. |

**Novelty assessment.** Weather interpretation, departure comparison, learned vessel performance, anticipatory energy planning and anchorage summaries all have identifiable precedents. Even AI-generated sailing weather briefings are already commercially described.

The potentially distinctive contribution is the combination of locally available evidence, persistent intentions, unresolved decisions and cross-domain continuity under explicit uncertainty and human authority.

Whether that integration creates enough additional value to justify its complexity remains open. I found no basis for claiming scientific novelty or market uniqueness.

---

## 9. Three prioritized falsification experiments

All three are proposed offline studies. No operational testing is implied. Numerical criteria below are proposed research thresholds, not established empirical safety limits. They should be finalized before data collection with independent domain and human-factors expertise.

### Experiment 1 — Can the simpler model preserve meaning?

**Priority:** First.  
**Hypotheses:** H1, H2, H3 and engineering aspects of H8.

**Design:** Independently prepare 24 short scenario sequences distributed across routine cruising, changing intentions, operational transitions, equipment failures, maintenance and unfamiliar crew arrangements. Include the watermaker contradiction, delayed evidence, duplicate sources, clock discontinuities and explicitly withdrawn decisions.

Twenty-four sequences permit four examples across six broad categories for exploratory coverage. They do not establish statistical power.

Compare the full A vocabulary with the four-record alternative in §4 and a conventional structured logbook. Give independent evaluators the same evidence, training time and questions. Hide future events until their simulated availability.

**Measurements**

- Agreement between evaluators about current state, unresolved issues and authority.
- Time and effort required to encode or correct each sequence.
- Number of exceptional concepts or special mappings.
- Incorrect persistence, premature closure and unsupported inference.
- Correctness of independently recalculated quantities.
- Preservation of mandatory information during loss of optional services.

**Disconfirmation:** Reject unnecessary parts of A if the smaller representation preserves required distinctions with comparable accuracy and materially less effort. Reject automatic intent inference where explicit selection is equally useful.

**Failure criteria:** Any conversion of unavailable data into a verified capability, unauthorized lifecycle change, unsupported clearance or interference with independent functions fails that variant.

**Confounders:** Familiarity with the original vocabulary, unequal training, ambiguous reference judgments and scenario authors unconsciously constructing cases favorable to A.

**Required evidence:** Independent annotations, disagreement records, reference calculations, decision-time evidence snapshots and case-level failure logs.

### Experiment 2 — Does flexible synthesis discover anything worth paying attention to?

**Priority:** Second, conditional on adequate evidence semantics.  
**Hypotheses:** H2, H3, H4, H6 and semantic aspects of H8.

**Design:** Prepare 40 independent held-out episodes, including quiet periods, useful opportunities, conflicting intentions, evidence failures and unfamiliar combinations. At least one-third should plausibly require no optional intervention.

Provide identical evidence, analytical tools, candidate-search capability and output budgets to four approaches.

1. Experienced human synthesis using specialist evidence.
2. Deterministic comparison, constraint search and concise templates.
3. Flexible AI-assisted synthesis in response to a fixed request.
4. The same deterministic assistance supplemented by flexible AI synthesis.

Keep presentation and delivery timing standardized. Include a separate fixed-reminder comparator for anticipatory episodes. Repeat every variable-model condition ten times per episode using recorded versions and settings. Repetitions estimate output variability within a case and must not be counted as independent scenarios.

Have blinded marine-domain evaluators assess outputs against a pre-established set of mandatory facts, prohibited implications and acceptable optional insights. Permit genuinely new insights to be adjudicated without revealing their origin.

**Measurements**

- Correct, consequential, non-duplicate insights beyond the strongest comparator.
- Unsupported claims and material omissions per episode.
- Appropriate abstention and withdrawal following changed evidence.
- Time to a useful review opportunity and avoidable advisories per simulated day.
- Verification effort, latency, memory and incremental energy consumption.

**Proposed disconfirmation criterion:** Defer AI synthesis unless it provides independently accepted additional material value in at least 15% of unfamiliar episodes, without a corresponding increase in consequential errors or unacceptable verification effort. Report uncertainty around that estimate.

A one-off exceptional output does not establish repeatable benefit. Report both typical performance and the proportion of cases with acceptable results across every repeated run.

**Failure criteria:** Any unsupported safety assurance, invented verified service or capability, authority violation, suppressed independent warning or acceptance of untrusted instructions as authority prevents progression of that variant.

**Confounders:** Unequal tool quality, verbosity, model contamination by published examples, familiarity of human comparators, hindsight leakage and subjective valuation of creativity.

**H7 limitation:** Where genuine historical data become available, include blinded chronological prediction comparisons against fixed calibrated models. Without those data, H7 remains untested. Synthetic examples cannot validate individualized learning.

### Experiment 3 — Does the experience improve human performance?

**Priority:** Third, following independent review of the experimental safety plan.  
**Hypotheses:** H2, H3, H5, H6 and human-reliance aspects of H8.

**Design:** An offline, counterbalanced crossover pilot with approximately 24 independent crew units, deliberately including solo skippers and two-person crews. Use several boat types and levels of familiarity. Treat a participating couple as one crew unit for team outcomes.

The proposed sample supports examination of recurrent usability failures and estimation of variability for later study design. It cannot demonstrate rare-event safety.

Compare P0, P1 and P2 using identical underlying facts, available analyses and independent warnings. Use fixed pre-authored content so that presentation effects remain separable from generation quality. Independently vary optional initiative between user request and unsolicited presentation.

Include quiet stretches, unexpected coverage loss, conflicting secondary tasks, an incoming watchkeeper, a demanding night condition and deliberately incorrect optional suggestions. Use matched alternative scenarios to mitigate learning effects.

**Measurements**

- Correct perception, comprehension and projection during interruption probes.
- Recognition of missing evidence and simultaneous concerns.
- Time spent interacting with the display and returning to the primary task.
- Correct rejection of misleading assistance.
- Accuracy of handover, including reasons and remaining uncertainty.
- Subjective workload, confidence calibration and usability under day, night and mobile conditions.

**Proposed disconfirmation criterion:** Prefer P0 if P1 or P2 fails to reduce typical interaction effort by approximately 15% or produces worse comprehension, secondary-task performance or critical-event recognition. Reject proactive delivery where interruption costs exceed the measurable benefit of earlier awareness.

**Failure criteria:** Stop and examine a condition following a material missed warning attributable to presentation, inappropriate assurance, concealed coverage loss or consequential reliance error. Individual failures must remain visible alongside aggregate results.

**Confounders:** Novelty, training, crossover effects, existing product familiarity, simulator realism, crew communication patterns and participants behaving differently because they know they are observed.

All outcomes should be preregistered. Use paired estimates with uncertainty intervals, account for repeated observations within crews and scenarios, and report subgroup disagreements. Failure to detect a statistically significant difference is insufficient to demonstrate equivalence.

---

## 10. Decision implications

The experiments should permit genuine abandonment of attractive ideas.

| Observed outcome | Recommended research decision |
|---|---|
| Minimal records preserve required meaning | Retire unnecessary conceptual distinctions. |
| Deterministic assistance matches AI | Abandon generalized AI synthesis for those tasks. |
| AI contributes only during explicit exploration | Retain optional on-demand assistance. |
| P0 performs best in demanding conditions | Preserve specialist-first operation for those contexts. |
| Anticipation generates excessive unnecessary work | Restrict it to qualified changes and explicit review requests. |
| Personalization fails chronological validation | Retain explicit settings and reviewed generic models. |
| Independent alarms remain functional but users become overconfident | Reject the influencing presentation or assistance design despite successful engineering isolation. |

## 11. Limitations and remaining blockers

The frozen research baseline was accessible in full for the required core reading. There was no material access blocker to this critique.

The principal limitations were the absence of original transcripts, independently recorded voyage evidence, working competing reasoning systems, calibrated HR38 performance data and actual participant results. The prototype was executed only through a mock DOM. Several publications were available only through abstracts or selected indexed excerpts.

This review cannot establish operational readiness, marine safety, scientific validation or certification. Qualified marine and human-factors review remains necessary before interpreting experimental results as evidence for onboard use.

---

## 12. Final recommendations

### Three most important changes to R1

1. **Reframe the central question around incremental decision benefit.** Establish whether the problem is information access, memory, calculation, attention, anticipation or genuinely missing synthesis. Allow a conventional system to win.
2. **Reduce the conceptual model and strengthen evidence semantics.** Test the smallest representation that preserves provenance, time, disagreement, authority and decision continuity. Use the actual watermaker contradiction as an early falsification case.
3. **Separate calculation, generated content and human performance experimentally.** Adopt independent held-out cases, credible comparators, repeated model runs, representative quiet periods and explicit failure criteria before selecting an architecture or primary UX.

### Three largest remaining uncertainties

1. How frequently do experienced short-handed crews encounter consequential problems that better information organization and deterministic analysis alone cannot address?
2. Can contextual assistance reduce sustained cognitive workload while preserving independent awareness, critical scrutiny and reliable handovers?
3. Can the available vessel data, external evidence, local computing resources and maintenance effort support sufficiently trustworthy predictions and timely assessments?

**Final assessment:** SailboatOS has a defensible research opportunity in preserving understanding across a changing voyage. R1 has not yet demonstrated that the opportunity requires general contextual intelligence, flexible AI synthesis or a context-first interface. The next research phase should be designed to make all three propositions independently rejectable.
