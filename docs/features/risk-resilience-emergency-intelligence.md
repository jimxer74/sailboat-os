# Risk, Resilience and Emergency Intelligence (RREI)

**29 December 2026 alignment:** Risk and resilience remain cross-cutting, not a separate mandatory UX workflow. Concise relevant context can lead to approved independent procedures and specialist evidence; never hide mandatory warnings or make emergency reference access depend on context inference, internet or AI. Early deterministic capability/decision support and later bounded reasoning are distinct. All procedure and safety review requirements below remain; scenario generation may exercise fictional faults but cannot generate approved emergency procedures. Use ROADMAP for actual task order.

**Status: proposed cross-cutting safety management design, 17 December 2026.** This is a design for decision support, not a certified safety management system, approved operational handbook, permission to sail, hardware design or authorization for physical control. Every actual emergency procedure requires vessel-specific verification and competent review before operational use.

Parents: [VISION](../../VISION.md), [ROADMAP](../../ROADMAP.md), [Intelligent First Mate](intelligent-first-mate-design.md), [Yacht Digital Twin](yacht-digital-twin-design.md), [Operational Intelligence](operational-intelligence.md). Baseline reviewed at [f941dd5](https://github.com/jimxer74/sailboat-os/tree/f941dd5c67e98ec72af6db6868bfba4d1b8e543a). No ownership or date changes.

## 1. Purpose and strategic principles

Risk management is continuous: identify hazards before departure, assess them against the mission, plan and verify barriers, monitor changes and accumulating risks, prepare and rehearse responses, manage emergency workload, recover, learn. RREI is cross-cutting, not a sixth product pillar. Yacht capability redundancy is not equipment duplication. Two pilots with shared power, rudder, steering electronics or crew can fail together. A yacht adequate for a coastal day sail may not be adequately prepared for an offshore passage even with unchanged hardware. Evaluate actual exposure, remoteness, assistance delay, crew and environmental conditions, not just geographic labels.

Eight capability areas: mission risk assessment (VRAT), capability resilience, preventive mitigations, dynamic risk accumulation, yacht-specific QRH, emergency cognitive assistance, training/drills, incident/near-miss learning. The system should reduce probability and consequence through actionable evidence, not merely alarm after a failure.

Non-negotiable: observe and advise; no physical commands or automated distress transmissions; no interference with independent alarms, Axiom, Quantum radar Wi-Fi or other independent equipment; proper lookout and human judgment; no guarantee of safe voyage, sleep or unattended vessel. Unknown is not low risk. No artificial aggregate score may hide critical unresolved outcomes. Risk acceptance is an explicit skipper decision, not an app certification or override of external requirements. No LLM-generated emergency action sequences at runtime. Emergency aid must remain usable without SailboatOS, house bank, phone or internet.

## 2. Research basis and adaptation

- [FAA Flight Risk Assessment Tool](https://www.faa.gov/general/flight-risk-assessment-tool-frat-faa-safety-team) and [FAA Practical Risk Management Tools](https://www.faasafety.gov/gslac/alc/libview_chapter.aspx?chapter=Practical+Risk+Management+Tools&id=6107): structured preflight risk assessment, pilot/aircraft/environment/external pressure (PAVE), perceive/process/perform. Adapt to yacht, crew and mission. FAA tool uses categorized scores; SailboatOS additionally retains explicit severe risks and unknowns rather than averaging them away.
- [NASA Common Cause Failures Dominate and Defeat Redundancy](https://ntrs.nasa.gov/citations/20240013667): redundant branches only provide reliability benefit to the extent failures are independent. Adopt dependency reasoning and common-cause analysis; no invented failure rates.
- [NASA single failure tolerance guidance](https://swehb.nasa.gov/spaces/SWEHBVD/pages/167805124/HR-31%2B-%2BSingle%2BFailure%2BTolerance): hazard-driven consideration of fault tolerance and dissimilar alternatives. Inspiration only, not spacecraft standards imposed on yachts.
- [NASA emergency and abnormal checklist design](https://human-factors.arc.nasa.gov/publications/Burian_EAChecklist_Design.pdf): checklist access, time criticality, layout, stress and workload. [Back to basics: checklists in aviation and healthcare](https://pmc.ncbi.nlm.nih.gov/articles/PMC4484042/) on training and time-critical actions; [cognitive systems approach to cockpit emergencies](https://www.sciencedirect.com/science/article/abs/pii/S0925753516301199) on interruptions and non-linear procedure use.
- [World Sailing Offshore Special Regulations](https://www.sailing.org/inside-world-sailing/rules-regulations/offshore-special-regulations/) and [Offshore Personal Survival](https://www.sailing.org/inside-world-sailing/activities-services/technical-offshore/technical-services/technical-and-offshore-safety/offshore-safety/offshore-personal-survival/): offshore racing equipment and training references, not universally mandatory for cruising. Verify applicable edition/category/flag/local requirements separately.
- [RYA passage planning](https://www.rya.org.uk/water-safety/passage-planning-and-navigation/passage-planning/); [UK domestic safety management guidance](https://www.gov.uk/government/publications/domestic-safety-management-dsm-code-msis-29/domestic-safety-management-code-for-the-safe-operation-of-ships-and-for-pollution-prevention): maritime planning and drills; commercial guidance is an analogy, not a claim of applicability.
- [IMO COLREG](https://www.imo.org/en/about/conventions/pages/colreg.aspx): proper lookout remains mandatory.

Reference discovery was targeted, not a legal review or exhaustive engineering standards assessment. Verify sources and applicable procedures before implementation. Aviation does not guarantee time to consult a checklist; some immediate actions must be trained in advance, not delayed by a screen. A boat may have no time, power, hands or visibility to use software in an emergency.

## 3. Mission-specific risk assessment (VRAT)

Mission profile: route/legs, duration range, distance to suitable verified alternatives, environmental exposures, forecast uncertainty/horizon, assistance/repair availability and delay (unknown if unverified), crew count/competence/readiness, operational capabilities, planned resources/reserves, constraints, external pressures, emergency arrangements and applicable requirements. Profile presets (day/coastal, overnight, remote/offshore/ocean) prompt review; no universal thresholds based on distance alone. User-approved mission requirements define required function, minimum endurance, recovery options, verification freshness and dependencies. Separate legal/equipment requirements from owner preferences; no waiver of law. Example: manual steering fallback may be feasible on short coastal leg with crew and reachable shelter but unsustainable solo mid-ocean. Unknown assistance time cannot be treated as quick rescue. Proper lookout independent of automatic steering.

Workflow: establish mission and hazards; assess initial severity/likelihood/exposure and uncertainty; identify barriers and evidence; assign mitigations and verify completion; reassess residual risk; show blockers, alternatives and decisions; capture skipper review; monitor changes and re-review. Record plan revision, evidence, date and expiry. Major changed route, weather, crew, fault, barrier expiry or resource forecast invalidates relevant review; not every small fluctuation. No app go/no-go certification.

Proposed categorical dimensions: severity (minor, significant, major, catastrophic; defined per outcome), likelihood (unlikely, possible, likely, unknown; context/evidence based, not invented frequencies), exposure and recovery horizon (short/extended/unknown with actual time range when supported), barrier effectiveness/verification and confidence (evidenced, limited, disputed/unknown). Risk matrix configurable and reviewed; qualitative bands routine/review/elevated/critical/unknown with explicit hard conditions. Catastrophic outcome plus unverified critical barrier always surfaced for review, not averaged or dismissed; unknown likelihood not zero. Risk estimates are ordinal, do not multiply ordinal scales as probabilities. Quantitative modelling only with credible data and explicit dependency/correlation assumptions.

VRAT output: prioritized individual risks, catastrophic/single-point findings, required vs available/unknown capabilities, evidence gaps, action owner, due time, residual risk, alternatives (delay, change route, add crew, verify/repair, reduce exposure) and record of skipper decision. Hard constraints not silently relaxed; explicit decision rationale and expiry. Distinct from certified equipment list or dispatch authority.

## 4. Hazard catalogue and bow-tie analysis

Maintain a reusable library of undesirable outcomes (not just device faults). Each entry maps threats, initiating causes, preventive barriers, top event, consequence pathways, recovery barriers, escalation factors and associated QRH/drill. Distinguish prevention (reduce likelihood), detection (early evidence), control (limit escalation), recovery (limit consequence). Barrier types: engineering, operational, human/training, independent emergency equipment. A barrier is effective only in stated context and evidence, not because listed.

| Top outcome | Threats / failure modes (illustrative) | Preventive and recovery planning questions |
| --- | --- | --- |
| Loss of steering capability | Electrical loss, pilot/drive/sensor, rudder/steering failure, excessive load | Independent supplies and steering principles? Shared rudder? Tested emergency steering, crew workload, recovery endurance? |
| Loss of electrical power | Bank/BMS, distribution, charging, fire/flood, depleted reserve | Verified isolated emergency power paths? Critical load endurance? Independent distress equipment? |
| Collision / grounding | Lookout, traffic, visibility, navigation/sensor failure, plan drift | Independent navigation/lookout, chart coverage, conservative route and alternatives, early review |
| Water ingress | Hull/fittings, damage, hose, pump/power loss | Inspection, verified means of detection and independent pumping, damage-control training, assistance plan |
| Fire / smoke / electrical fault | Overload, battery, engine/galley, wiring | Qualified inspection, suitable detection/extinguishing equipment, access, trained response |
| Person overboard | Deck exposure, falls, fatigue, tether misuse | Personal safety equipment and reviewed recovery/drills; solo prevention priority |
| Skipper/crew incapacitation | Injury, illness, exhaustion | Training, accessible instructions, independent distress, shore plan, realistic crew capability |
| Rig or propulsion loss | Gear failure, overload, fuel contamination | Inspections, spares, verified alternatives, recovery and repair plan |
| Critical resource depletion | Consumption higher than forecast, generation loss, tank issue | Separate reserves, accurate inventory, uncertainty and contingency |
| Loss of communications / navigation | Shared power/antenna/network, water ingress, device loss | Independent distress and navigation backups, planned check-ins, offline references |
| Severe weather / unsafe arrival | Forecast change, exposure, timing, options disappear | Review deadlines, alternative shelter, crew and resource margins |
| Loss of SailboatOS | Pi, LAN, display, storage, clock | Physical/independent fallback, printed QRH, no safety dependence |

Actual hazards, mitigation applicability and emergency procedure content must be reviewed against the specific yacht. Catalogue is not a complete safety inventory or operating instructions.

Bow-tie example (loss of automatic steering):
Threats: primary pilot fault, backup unavailable, common battery/BMS or bus failure, shared sensor or rudder failure -> preventive barriers: verified maintenance, independent power path or dissimilar steering, resource planning and checked dependencies -> top event: no supported automatic steering -> consequences: manual workload, changed route feasibility, reduced options, exposure -> recovery barriers: tested fallback, trained crew, reviewed alternate plan and communication readiness. No automatic steering authority. Human lookout remains mandatory even when pilots function.

## 5. Capability resilience and common-cause analysis

Reuse Twin typed dependency graph, not separate equipment list. Distinguish component presence, functional state, coverage, verification, capacity, endurance and recovery/switchover feasibility. Redundancy requires complete functioning chains in the mission environment; a backup may have shared upstream dependencies, latent faults, inaccessible location, limited endurance, incompatible load, environmental limitations or a crew-demanding transition.

Failure analysis techniques:
- FMEA (failure modes and effects analysis): component -> failure mode -> local effect -> system effect -> mission consequence -> detection/barrier/recovery/evidence. Prioritize consequence, not only component criticality.
- Fault tree analysis: start at capability loss; evaluate AND/OR failure events and common dependencies; enumerate minimal cut sets within configured depth/cardinality/work budget. Unknown topology yields incomplete analysis, not proof of tolerance.
- Common-cause/group analysis: power/bus, sensor/network, steering mechanics, flooding/fire compartment, lightning, maintenance/calibration, software versions, human dependency, environmental suitability. Shared support and common cause differ; both considered.
- N-1 test: remove one specified asset/dependency at a time in isolated scenario; identify capability paths lost. A pass means modelled faults covered within assumptions, never proof of seaworthiness.
- Recovery analysis: remaining capacity/endurance, required tools/skills, access, switchover time/effort, verification date, time until assistance; compare against mission exposure. No automatic switch or intentional live failure injection.
- Sensitivity and cascading failure simulation: hypothesize related faults and barrier unavailability. Enumerating all combinations is not feasible; bounded search and explicit omissions.

HR38 example: two recorded pilots, EV-200 via Axiom and Geonav/Cetrek, separately recorded 20 A and 30 A circuits, but actual upstream power paths and mechanical independence unverified. House bank recorded 400 Ah nominal LiFePO4, separate starter/thruster AGM; do not assume they can supply pilot or navigation. Four modules do not guarantee independent bank/BMS/distribution. Dedicated pilot current measurement planned, no live source established. Need qualified as-built review of supply, fuse/isolator/BMS topology, charging, sensors, drives, steering mechanism, environmental separation, usable capacity and fallback procedure. Quantum radar independent on its own Wi-Fi link; Twin cannot observe radar status/targets. Do not prescribe wiring or reconnect batteries. Potential design alternatives for review: isolated independently powered essential-load path, separately protected portable navigation/distress equipment, dissimilar mechanical steering such as suitable windvane, verified emergency steering and spares, crew or mission change. Suitability and installation require competent review; no purchases implied.

The [dedicated autopilot power proposal](../research/autopilot-power-redundancy.md) expands this HR38 example into alternative power architectures, charger/source failure cases, recovery endurance and commissioning checks. Treat a common dedicated battery/BMS as a potential single cut set; qualified survey and tested complete fallback paths remain necessary.

Example simplified logical model (not HR38 confirmed wiring): steering capability = shared rudder AND (primary path OR backup path OR suitable independent mechanical path). Each electric path requires power, sensor/controller/drive and steering connection. If both electric paths share house power, {house power} is a single cut set for those electric paths. If every path shares rudder, {rudder} remains a cut set. Adding independent power can eliminate one shared vulnerability but not shared mechanics. A windvane may share rudder or have auxiliary rudder depending design; do not assume functionality in all winds. Manual steering and emergency steering are separate capabilities with human availability and endurance limitations. Lack of telemetry is not confirmed failure.

Common-cause quantitative illustration only: independent branch conditional failure 1% each => 0.01% joint if independent; a hypothetical shared failure probability of 2% yields 0.02 + 0.98*0.0001 = 2.0098% overall under those specified assumptions. These invented demonstration numbers are not marine failure probabilities. Default qualitative analysis.

## 6. Mitigation and barrier lifecycle

Each mitigation: hazard/outcome, threat or consequence addressed, prevention/detection/recovery category, intended effect, applicability/limits, prerequisites, owner, due date/review deadline, expected evidence, verification method, responsible reviewer, status (proposed, accepted, planned, implemented-unverified, verified, ineffective, expired, withdrawn), verification date/expiry, residual risks, procedure/drill links, config/mission revision. Distinguish completed task from verified effective barrier. A purchase or installation is not proof of capability. Mitigation evidence can be a reviewed survey, documented inspection, approved drill, manufacturer statement within scope or qualified observation. Record constraints and unresolved issues. Reopen on refit, failure, expiry or changed mission.

First Mate creates contextual preparation/verification tasks from approved mitigation plan; links status but cannot self-certify or alter risk policy. Prefer avoiding exposure (delay/change route/add crew) before relying on fragile barriers. Record residual risk after action, not optimistic assumed completion. Review critical missing barriers before offshore leg; show alternatives and escalate review to skipper without lockout or safety certification. Link planned and recurring maintenance and spare inventories.

## 7. Dynamic risk accumulation and decision deadlines

Risk changes over time. Maintain risk ledger of open defects, degraded capabilities, consumed reserves, increasing environmental exposure, reduced alternatives, overdue maintenance, crew demands and uncertainty. Separate slow trends (days/seasons), voyage changes (hours/days) and immediate concerns (seconds/minutes via existing alarms/Watchkeeper). Each entry has state, evidence, first/last observed, trend, time horizon, affected capabilities and barrier links. Stale data is uncertainty, not confirmed worsening or improvement.

Illustrative cascade: primary charging source degraded -> lower forecast reserve -> pilot electrical endurance uncertain -> alternative shelter becomes less accessible -> greater manual steering/workload exposure -> reduced recovery options. Another: a secondary pilot untested + unresolved charging fault + declining solar forecast + extended passage + single crew; each alone may seem manageable, combined they undermine mission resilience. Show relationships and triggers, not arbitrary additive risk points. Correlated observations deduplicated by hazard/event lineage; no double-counting same fault through multiple sensors.

Use deterministic reviewed interaction rules and graph paths. Example rule: confirmed degraded charging AND forecast reserve below owner planning margin (within supported horizon) AND intended leg depends on electric steering => review resource/steering resilience and alternatives. If input missing, state conditional/unassessed and seek evidence; never infer physical fault. Project reserve ranges, alternative viability windows and loss of options; show estimate uncertainty and review-by time, not guaranteed last safe moment. Recompute from actual fix and latest supported forecast; no destination ETA beyond covered stage. Track leading indicators such as single fallback remaining, unverified backup, diminishing reserve, increased workload and increasing time to assistance. Preserve independent alarm rules.

Risk trend visualization: stable/improving/worsening/unknown per hazard, evidence age, open barriers, affected mission requirements, critical changes since last review. No single global risk percentage or safety green light. Material changes emit evidence-linked risk findings through the shared decision/attention policy for First Mate briefs and timeline; risk owns validity and barrier status, shared attention owns deduplication and presentation. No new emergency alarm system. Decisions: review current mission, change destination, postpone, verify/repair, adjust resource plan or seek assistance as appropriate; human chooses.

## 8. Emergency preparedness and yacht QRH

Create a yacht-specific Quick Reference Handbook (QRH), available in paper/laminated form and on independently powered offline devices. Separate normal SOP, abnormal procedures and emergency procedures. Standardized trained initial actions for time-critical emergencies (only from approved authoritative sources and competent review), followed by short checklists when circumstances permit. Software must not delay immediate action, independent distress communication, lookout or primary control. Never imply every emergency allows checklist time.

Procedure categories to author and validate:
- person overboard (crew or solo limitations), skipper incapacitation;
- water ingress/flooding, fire/smoke, electrical loss and battery issue;
- primary steering loss, complete steering loss, propulsion/rig failure;
- collision/grounding, severe weather, anchor dragging;
- navigation/communications loss, medical emergency, abandon vessel;
- simultaneous failures, loss of SailboatOS/power and access to independent emergency equipment.

These are catalogue headings, not actual emergency instructions. Actual procedures must use equipment manuals, recognized maritime guidance, yacht-specific verification, drills and competent review (marine electrician, instructor, medical/rescue guidance as applicable). Preserve original authoritative text or permitted summaries, source/revision, equipment applicability and reviewer. No AI inventing actions, wiring instructions, switch sequences, distress decisions, medical protocols, or unsafe shortcuts. No automated distress transmission. Preserve ordinary VHF/DSC, EPIRB/PLB and independent equipment; call for assistance without app delay where appropriate.

Procedure model: stable ID, category, symptom/trigger, applicability/config version, approved initial actions/reference, prerequisites and contraindications, step IDs, short action text and expected confirmation, decision branches (explicit yes/no/unknown), warnings, stop/escalation conditions, source section, equipment/location reference, fallback paper reference, owner/competent reviewer, approval/expiry, revision hash. Do not display draft as executable procedure. If no approved applicable procedure, say so and show authoritative reference/independent distress information, not synthetic checklist. Never hide all procedures because telemetry is missing; manual lookup and explicit applicability verification remain possible.

## 9. Emergency cognitive assistance

Design for stress, poor light, wet hands, motion, noise, limited attention, no internet and partial equipment failure. One-tap Emergency entry; category list, manual search and relevant candidate cards from deterministic evidence. Clearly distinguish symptoms from confirmed diagnosis. Manual activation independent of sensor data. A sensor alert may suggest reviewing a procedure but must not auto-select ambiguous diagnosis or begin actions. No app interaction prerequisite for immediate response.

UI hierarchy: approved immediate action reference prominent, then active step, expected confirmation, next/previous, branch, skip with reason, cannot complete, pause/resume, help/communications panel, full checklist overview. Large controls, high contrast, no long prose, consistent terminology, readable day/night; avoid mandatory fine motor typing. No modal that blocks independent alarms or essential information. Keep warnings adjacent to relevant step. Never auto-check physical action based on inference; explicit user confirmation or not applicable. Sensor observations may support verification, never silently complete. Resume highlights last confirmed step and interrupted/unverified step; prompt re-check if circumstances changed. No forced linear flow when approved procedure provides branches or user needs independent action.

Handle concurrent incidents: maintain separate procedure sessions, preserve state, show competing hazards and conflicting steps; use only reviewed cross-procedure priorities/incompatibilities, do not merge procedures dynamically or invent action order. Allow direct switching and manual interruption. Focus mode defers only nonessential First Mate notices, never independent alarms/distress info. Avoid alarm fixation: concise position/crew/primary control and other known urgent concerns available without screen clutter. No always-on voice; optional read-aloud of exact approved text after testing, manual confirmation, never sole interface. Device offline/cache failure -> clearly marked fallback to printed handbook/independent resources.

Emergency info packet: vessel ID, MMSI/call sign if verified, current or last verified coordinates + time/source, nature of distress entered by user, crew count, relevant equipment and owner-approved contact/medical info, recent track if appropriate. Distinguish last known from current. Provide copy/readout and print card; no invented data, automatic sending or delay to distress call. Privacy scoped. Any actual communications wording reviewed against authoritative local procedures.

## 10. Training, rehearsal, drills and preparedness

Link hazards and mitigations to required familiarization and approved drills. Record date, crew, scenario, equipment/config revision, conditions, outcome, gaps, reviewer, expiry/review interval, follow-up tasks. Examples: emergency steering familiarization, independent navigation/power reference, crew recovery procedures, distress equipment familiarization, first aid training and offline QRH access. Actual drills planned and supervised appropriately; no live distress activation or deliberate loss of critical vessel capability in unsafe conditions. Simulate with isolated fixtures and tabletop exercises; never trigger alarms/control or transmit emergency messages. Training mode unmistakable, separate records and UI. No claim crew is competent simply from clicking steps.

Create emergency preparedness dashboard: critical procedure coverage, revision matches, printed copy confirmed, independent device access, fallback evidence and training gaps. Compare mission requirements. No global readiness score. Review after maintenance/refit, crew change, failed drill, incident or expiry. Training and near-miss data local and nonpunitive.

## 11. Incident learning and operational debt

Event timeline: preconditions, observations/alarms, skipper decisions, procedural step confirmations, interruption and recovery, assistance, resolution and post-event review. User can enter later without distracting during emergency; recorder links may expire, preserve explicit gaps. Record facts vs hypotheses, barriers that worked/failed/unknown, corrective actions, reviewer and verification. Use incident replay for debrief, never infer cause from sequence alone. Update risk catalogue, mitigations and procedures via reviewed revision. No automatic relaxation of limits after successful passage. Track repeated deferrals, minor defects and aging fallbacks as operational debt; recognize combined mission impact rather than punishing user. Do not share sensitive incident/crew details without approval.

## 12. Architecture and data contracts

```mermaid
flowchart TD
  T[Yacht Digital Twin: assets, dependencies, evidence] --> R[Risk / resilience analysis]
  V[Voyage: mission, route, alternatives, forecast] --> R
  H[Owner/crew: readiness and verified barriers] --> R
  W[Watchkeeper: developing concerns] --> R
  R --> F[First Mate: review and mitigation tasks]
  R --> Q[Risk register and mission review]
  P[Reviewed QRH library] --> E[Emergency procedure viewer]
  T --> E
  Q --> E
  E --> J[Local incident/drill journal]
  F --> J
  J --> L[Reviewed safety learning]
  A[Independent alarm engine] --> UI[Independent alarm channel]
```

Arrows are data flows only. Risk engine does not own route calculations, sensor freshness rules, equipment facts, alarm thresholds or task engine. First Mate owns intent, tasks and operational briefs; Twin owns graph/evidence/capability assessments; Voyage owns candidate route analysis; Watchkeeper owns traffic advisory; RREI owns hazard/barrier register, mission assessment, dependency failure scenarios and approved procedure/session contracts. Reuse the [shared architecture](../../ARCHITECTURE.md#shared-intelligence-architecture--22-december-2026) and [decision/attention policy](watchkeeper-human-interface.md) for proposal identity, revision, presentation and delivery. Domain owners validate/withdraw their own findings; task completion never certifies a barrier. Crew and sensitive records separate. Offline emergency viewer must work even when risk service, Twin, recorder or AI unavailable. Cache approved immutable QRH with hash/version, include local static export and physical copies; missing context never blocks manual access. Do not expose private content on unauthenticated LAN or public internet. No cloud dependency.

Illustrative TypeScript (not final API):
```ts
type RiskBand = "routine" | "review" | "elevated" | "critical" | "unknown";
type BarrierState = "proposed" | "accepted" | "planned" |
  "implemented-unverified" | "verified" | "ineffective" | "expired" | "withdrawn";
interface MissionRequirement {
  id: string; missionRevision: string; capabilityId: string;
  required: boolean; context: string; enduranceHours?: number;
  evidenceIds: string[]; rationale: string;
}
interface HazardAssessment {
  id: string; missionRevision: string; configRevision: string;
  outcome: string; severity: "minor" | "significant" | "major" | "catastrophic";
  likelihood: "unlikely" | "possible" | "likely" | "unknown";
  band: RiskBand; barrierIds: string[]; capabilityIds: string[];
  evidenceIds: string[]; unknowns: string[]; assumptions: string[];
  residualBand?: RiskBand; evaluatedAt: number; reviewBy?: number;
  ruleVersion: string;
}
interface Barrier {
  id: string; hazardId: string; kind: "prevent" | "detect" | "control" | "recover";
  state: BarrierState; ownerId?: string; evidenceIds: string[];
  verifiedAt?: number; expiresAt?: number; procedureIds: string[];
  limitations: string[]; configRevision: string;
}
interface ProcedureRevision {
  id: string; revision: string; status: "draft" | "approved" | "retired";
  applicableConfigRevision: string; sourceIds: string[];
  reviewEvidenceIds: string[]; contentHash: string;
  steps: ReadonlyArray<ApprovedStep>;
}
interface ProcedureSession {
  id: string; procedureId: string; revision: string; mode: "drill" | "incident";
  currentStepId?: string; confirmations: ReadonlyArray<StepConfirmation>;
  status: "active" | "paused" | "completed" | "abandoned";
}
```
ApprovedStep/StepConfirmation are proposed typed records, not defined implementation types. Use Zod validation, explicit timestamps, stable IDs, event provenance and schema version. Immutable reviewed content; transitions idempotent and journaled; detect revision conflicts and expired evidence. Mission-specific policy version and review record separate from actual decision. No arbitrary rule eval. Deterministic reducers with injected time; graph cut sets bounded by explicit budget; test incomplete result handling. Preserve observed vs estimated vs hypothetical origin. Existing recorder not duplicated. Local overlay/JSON or SQLite when justified; independent backup/restore and privacy controls. Export approved QRH with readable layout, version, date, checksum and clear draft watermark when not approved; paper copies replaced on revision. No physical commands, automated alarm acknowledgement, distress send or unreviewed AI procedure editing.

## 13. MVP and roadmap

Prioritize early design and manual tools because preparedness does not require sensors or AI. Preserve current bench readiness through May 2027, onboard survey June 2027 earliest, current lean delivery; owner selects new scope and capacity after current integration.

| Milestone | Deliverable / gate |
| --- | --- |
| RREI 0.1 | Manual mission profiles, hazard register, reviewed risk rubric, barrier checklist, residual risk and decision record; starter hazard catalogue (not approved procedures); laptop/offline |
| 0.2 | Twin dependency/capability integration, bounded single/common-failure scenarios, unknown evidence, First Mate mitigation tasks |
| 0.3 | Approved QRH library/viewer, printable and independent offline copies, resumable sessions, drill mode, review workflow; actual procedure approval gate |
| 0.4 | Dynamic risk ledger, interaction rules, operational debt, reserve/alternative review deadlines, Voyage/Watchkeeper adapters |
| 0.5 | Incident replay, barrier effectiveness review, training records and learning; supervised field evidence |
| 1.0 | Integrated risk and resilience companion with validated mission/context coverage and offline emergency availability |

Recommended first vertical slice: manual coastal vs offshore mission, loss of automatic steering and electrical supply outcomes, hypothetical shared-power graph, evidence gaps and mitigation review tasks. Design a QRH template and independently reviewed example before any emergency runtime, as a separate owner-selected slice rather than a mandatory parallel stream. Do not wait for full Digital Twin, LLM or hardware. Proposed modules packages/risk-resilience, packages/procedure-library (pure), apps/web/src/risk-* and qrh-*; coordinate shared surfaces via AGENTS.md. Existing alarms remain unchanged.

## 14. Acceptance and assurance

| ID | Scenario | Expected |
| --- | --- | --- |
| RR-01 | Same yacht, short vs remote mission | Different justified requirements/exposure, no generic certification |
| RR-02 | Critical hazard amid low risks | Remains visible, no averaging |
| RR-03 | Unknown likelihood/barrier | Explicit unknown and verification request |
| RR-04 | Two pilots sharing bank | Shared cut set identified in hypothetical graph |
| RR-05 | Independent power but shared rudder | Residual shared vulnerability |
| RR-06 | Backup untested/limited endurance | Not confirmed sufficient |
| RR-07 | Missing telemetry | Unobserved, not failed |
| RR-08 | Incomplete graph/cycle/budget | Bounded incomplete result, no false N-1 pass |
| RR-09 | Mitigation purchased/completed | Unverified until evidence reviewed |
| RR-10 | Refit/expired verification | Barrier re-review and revision |
| RR-11 | Combined charging/weather/workload issue | Linked risk review and uncertainty |
| RR-12 | Duplicate events | No double-counting |
| RR-13 | Forecast/ETA stale | Withdraw unsupported decision deadline |
| RR-14 | Manual emergency activation offline | Approved applicable references accessible |
| RR-15 | No approved procedure | No generated sequence, clear independent fallback |
| RR-16 | Time-critical event | No UI gate before independent action/assistance |
| RR-17 | Interrupted/blocked step | Resume with re-verification, no auto-completion |
| RR-18 | Concurrent emergency sessions | Preserve both, show reviewed conflicts; no invented ordering |
| RR-19 | First Mate focus mode | Independent alarms unchanged |
| RR-20 | Loss of Pi/house bank/network | Independently available paper/approved device references verified in drill |
| RR-21 | Wrong configuration or retired revision | Explicit applicability issue, manual reference remains accessible |
| RR-22 | Drill mode | Isolated data, no actual distress/control/alarms |
| RR-23 | Untrusted document/LLM | Cannot authorize or generate approved actions |
| RR-24 | Last known position stale | Timestamp and source explicit, no false current position |
| RR-25 | Journal full/restart | Procedure accessible, report recording loss, alarms independent |
| RR-26 | Incident review | Facts/hypotheses distinct, corrective actions reviewed |
| RR-27 | Skipper accepts residual risk | Record rationale/expiry; no waiver or safe declaration |
| RR-28 | Second boat/crew | No HR38 assumptions hardcoded |

Validate with scenario replay, qualified procedure review, usability under simulated stress (no unsafe live emergency), offline/power-failure access, human factors walkthroughs with novice crew, supervised drills and existing commissioning. Measure time to locate correct approved procedure, steps omitted/incorrectly marked, resumption errors, task conflicts, nuisance advisories, mitigation evidence completion, critical unknown visibility, risk review effort and independent alarm/access reliability. Establish baseline; no claims of reduced accident rate from software testing. Keep hazard log for RREI itself (wrong procedure, overtrust, distraction, stale evidence, power loss, accidental transmission, privacy), review before operational deployment.

## 15. Open decisions and long-term vision

Owner to select first mission profile and risk rubric, critical capability requirements, competent reviewers, approved procedure sources, emergency copy/access strategy, drill schedules, data retention and implementation ownership. Confirm HR38 electrical/steering topology on boat before evaluating redundancy. Do not infer independence from separate breakers. Long-term: continuous yacht safety case per mission, traceable barriers, explicit common causes and recovery options, preparedness and emergency rehearsal, disciplined assistance, reviewed learning. RREI remains useful even with no AI and no vessel control. The system's failure must not itself become a critical common-mode dependency.
