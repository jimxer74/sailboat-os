# Intelligent Watchkeeper

**Active passage context (28 December 2026):** [Voyage Lifecycle Management](voyage-lifecycle-management.md) defines the shared saved-plan and explicit activation bridge. Watchkeeper consumes confirmed route, plan/execution revision, progress, planned constraints and quality to propose review actions. Invalidate outdated route-related decisions; independent alarms and no-active operation remain intact. #85 implements the initial read-only simulated browser-local passage context; shared persistence and qualified broader integration remain.

**Feature specification · 13 December 2026, status reconciled 22 December 2026 · Browser-based observer and advisory prototype in main; no steering authority or onboard validation**

Watchkeeper Intelligence is one of the five pillars in the [canonical SailboatOS vision](../../VISION.md). Voyage Intelligence asks where and when to sail. Vessel Intelligence asks how this particular boat is performing. Watchkeeper asks **what is changing around us, what might matter next, and why should the skipper look now?**

The primary use case is short-handed offshore sailing, including night watches. The immediate aim is to help a person on watch connect changes across instruments. Preserve the existing specialist Watchkeeper and use its qualified findings in the clean-slate contextual companion. The [current roadmap](../../ROADMAP.md) governs sequencing; do not reduce lookout or duplicate domain logic.

## Current implementation status — 22 December 2026

**29 Dec update:** #72/#73 validity/wording, #74/#75 upcoming timeline and reported action, #79 independent local tones, #80 measured wind alarms, #85 passage context merged. Remaining: actual UI and audio verification, shared persistent decision history, qualified forecast-driven assessments, broader alarm coverage and optional voice. The following 22 Dec snapshot is historical, not remaining task instructions. See [current residuals](../engineering-reconciliation-backlog.md).

Static source review at [0105287](https://github.com/jimxer74/sailboat-os/tree/0105287bbd96b801d4d84a606e6e3c385f2598a9): the normal app already exposes `#watchkeeper`; [main.ts](../../apps/web/src/main.ts) samples the browser-side bridge every two seconds (except standalone weather-test mode). [Observer](../../apps/web/src/watchkeeper-observer.ts), [advisory](../../apps/web/src/watchkeeper-advisory.ts), [view](../../apps/web/src/watchkeeper-view.ts) and [display-only actions](../../apps/web/src/watchkeeper-actions.ts) provide local traffic/wind assessments, manual context and sail-state inputs, replay, decision cards, accept/cancel/acknowledge/snooze, trend and in-memory history. Options are limited projections, not verified safe manoeuvres. No boat command is emitted by the current display-only executor. No forecast-driven sail-change proposals, persistent cross-domain decision timeline, conversational voice, or dependable independent audible delivery are established by this prototype. The independent alarm engine has partial rule coverage (see [engine.ts](../../services/alarm-engine/src/engine.ts)).

Outstanding: exact proposal-revision validity, accepted/snoozed-state escalation, expiring manual confirmations, qualified status/coverage and separate event/decision timing (E02–E03); additional alarms/audio (E04–E05); shared timeline and spoken advice (E07). See the [engineering backlog](../engineering-reconciliation-backlog.md). Tests exist for the observer, advisory and UI; this reconciliation did not execute them or verify the local Windows runtime or real vessel operation.

## Three-layer incident avoidance architecture — 22 December 2026

The following describes the target architecture, not a claim that every rule or preventive capability is implemented.

The primary objective is proactive incident prevention: help the human watchkeeper act early enough that hazardous alarm thresholds are reached less frequently, without weakening, delaying or suppressing independent alarms. All three layers operate concurrently.

1. **Independent deterministic alarm layer.** Local hard-threshold rules with configurable severity levels and escalation, including but not limited to AIS CPA/TCPA, wind shifts, wind speed and rapid increases, and other relevant vessel/environment conditions. Alarms remain operational independently of predictive intelligence, LLMs, forecast availability and proposal acknowledgement.
2. **Predictive and preventive intelligence layer.** Anticipate developing conditions using observations, trends, forecasts, vessel capability, sailing configuration and operational context. Evaluate feasible alternatives, action timing, uncertainty and secondary risks. Propose preventive actions before hard thresholds are reached where evidence supports them. Examples (non-exhaustive): propose reefing before darkness when stronger overnight winds are forecast; evaluate an illustrative temporary five-degree course change for an hour to increase separation from an AIS target, subject to complete encounter assessment, COLREGs, sea room, point of sail, other traffic and vessel constraints. The example is not a default manoeuvre or a safe-course rule; small alterations may be inappropriate. Reassess continuously, withdraw expired or invalid proposals, and withhold recommendations when required evidence is inadequate. No automatic execution in the current scope.
3. **Human watchkeeper layer.** Receive a timely, prioritised notification or decision proposal, independently assess the actual situation using lookout and instruments, accept, modify or reject the proposal, and manually execute any chosen action. The human is the final assessor, decision-maker and executor. Acknowledgement is not manoeuvre approval or execution. Observe subsequent outcomes and reassess; never presume action was taken or that an automatic return is safe.

Each proposal should explain the predicted development, evidence and freshness, recommended decision window, expected benefit, relevant constraints and uncertainties, alternatives and expiry. Distinguish advisory proposals from actual alarms; avoid unnecessary notifications and cognitive overload. Future supervised or autonomous autopilot execution is a separately authorised research direction only, with the existing safety and authority requirements unchanged. No relaxation of lookout duties or independent navigation equipment.

### Prevention-oriented verification

Use paired deterministic replay scenarios with and without preventive action, including forecast wind increase before nightfall, evolving traffic, conflicting constraints, unavailable or stale inputs, rejected/modified proposals and failure of the intelligence layer. Measure useful lead time, forecast/assessment accuracy, missed hazards, nuisance proposals, threshold crossings and exposure duration under stated assumptions, and proposal invalidation latency. Verify independent alarms still fire when required even if advice is ignored, incorrect or unavailable. A lower alarm count alone is not evidence of improved safety; distinguish genuinely prevented exposure from missed detection, suppressed alarms or scenario differences. No simulated improvement constitutes onboard safety validation.

## Human interface and attention management

The [human-interface design specification](watchkeeper-human-interface.md) defines the attention-centric watch brief, forward-looking decision timeline, voice-first interaction, progressive evidence disclosure and shared attention management policy. Timeline and basic spoken advisories are core early UX priorities; independent alarms and human assessment/execution remain unchanged. Validate the design in the normal Windows development app using replay before extending it.

## What the skipper would see

> **Illustrative playback · Attention required**  
> An AIS contact to starboard has a projected closest approach of 0.35 NM in 18 minutes if both tracks hold. Wind has risen from 17 to 23 knots and shifted 15°. Radar tracks are unavailable.  
> **What changed** — The wind shift puts the previously considered course near a possible gybe. The earlier suggestion has been withdrawn.  
> **Skipper review** — Check the contact and surrounding traffic on independent instruments and by lookout. Confirm the sail configuration. No course change has been sent.

These are synthetic values, not alert thresholds. Each assessment should show observation times, sources, assumptions, uncertainty, missing inputs and the reason for any revision. Keep a visible history when a suggestion expires or is withdrawn. Acknowledging a notice never approves a manoeuvre.

## Starting point on the HR38

The [AIS code](../../apps/web/src/ais.ts) and chart already present closest point of approach (CPA) and time to closest point of approach (TCPA). The wind dial, local alarms, [logbook](../logbook.md) and simulated Signal K playback provide a starting point. Displaying individual estimates does not establish a continuous watch or a validated collision assessment.

The Quantum radar connects independently to the Raymarine Axiom 7. No radar tracks reach the app today. Never join, bridge or intercept that Wi-Fi link. Radar data would require an approved, verified interface. EV-200 status and feedback remain unverified. The [daylight camera](../vision-and-jetson-concept.md) is planned and provides no present coverage. Keep the [manual remote-control study](../autopilot-control.md) separate.

## Proposed Watchkeeper Intelligence Engine

The target logical intelligence engine combines time-stamped evidence from four sources. The current browser-based bridge implements a subset; a separate service is not required unless measured needs justify it. Existing deterministic alarm evaluation remains independent.

| Input | What to assess | When evidence is incomplete |
| --- | --- | --- |
| Traffic | AIS and any approved radar tracks, relative motion, CPA/TCPA trends, traffic density and possible crossing, overtaking or head-on encounters | Show source coverage and conflicting tracks. Withhold estimates without adequate motion data. Never infer clear water from silence. |
| Environment | Wind shifts and gusts, waves, weather and visibility where known | Separate observations from forecasts. Mark expired forecasts and unknown visibility. |
| Sailing | Heading, course over ground, speed, sail plan, heel and performance against the vessel profile | Flag possible tacks, gybes, reefing needs or excessive heel. Ask for missing sail information. Never operate sails. |
| Vessel and navigation | Position, route context, chart constraints, lee shores, configured limits, sensor health and available pilot status | Identify unknown constraints. Withhold course suggestions if required evidence is missing or contradictory. |

Reassess on new observations and when inputs expire. Distinguish routine conditions, developing concerns and requests for immediate human review. Show degraded coverage separately at every level. For any proposed course, check the entire encounter, including other contacts, wind angle, sail handling, sea room, vessel limits and applicable navigation rules. Explain why alternatives were rejected. A larger projected CPA alone cannot establish that a course is suitable.

## Safety and authority

The [IMO overview of COLREGs](https://www.imo.org/en/about/conventions/pages/colreg.aspx) describes the continuous lookout obligation under Rule 5, risk assessment under Rule 7 and action under Rule 8. Review encounter-specific rules and restricted visibility as applicable. A small heading change may be inappropriate or hard for another vessel to recognise. The product must never imply that software fulfils lookout duties, authorises sleep underway or guarantees compliance.

Deterministic software owns track calculations, limits, alert decisions and invalidation. An optional language model may explain an assessment. It has no command permissions. Keep Watchkeeper notices distinct from local alarms. A lost feed must be visible even when the last assessment was routine.

Any future control research would require a separately approved change to the advisory-only product boundary. An independent deterministic supervisor would check permissions, input integrity, limits and expiry before any action through an approved interface. Require immediate manual override, independent feedback, interruption alerts and a validated fallback for each failure mode. Reassess the original course before considering a return. Never presume an automatic return is safe.

## Five proposed phases and acceptance criteria

The first three phases do not write to vessel equipment; local decision-state controls are permitted. The last two are research questions with no release commitment. Passing a phase does not grant permission to steer.

| Phase | Scope | Evidence required to finish |
| --- | --- | --- |
| 1. Evidence and replay | Define input quality and record local scenarios. | Replaying the same time-stamped fixture reproduces the same inputs and gaps. Simulated and observed records remain distinguishable. The [phase 1 design](watchkeeper-phase1.md) fixes the record, the two fixtures, and the replay checks. |
| 2. Electronic observer | Track contacts, own motion and wind. Record developing concerns. | Compare CPA/TCPA with independent reference cases. Verify stale tracks expire, source losses are visible and observer failure leaves alarms running. The [phase 2 design](watchkeeper-phase2.md) implements the observer, the independent CPA reference and these checks. |
| 3. Advisory watchkeeper | Combine hazards, explain options and request skipper review. | Replay the example above and a second-contact conflict. Verify invalid advice is withdrawn, missing constraints suppress recommendations and no command is emitted. Review outcomes with skippers. The [phase 3 design](watchkeeper-phase3.md) implements the advisory core, the conflict and withdrawal replays and subsequent panel wiring. Skipper review, corrective UI work and operational validation remain open. |
| 4. Supervised integration study | Study a bounded adjustment with fresh, explicit skipper approval for each proposal. | In isolation, demonstrate rejection of expired approvals, manual override, feedback checks and escalation on deviations. Require separate safety review and approval before any vessel trial. |
| 5. Bounded autonomy research | Investigate tightly limited pre-authorisation and continuous reassessment. | Require independent safety mechanisms, documented operating limits, fault testing, extensive supervised sea evidence and regulatory review. Leave disabled if any requirement is unresolved. Human lookout remains essential. |

## Evidence and implementation guidance

Start with the existing fake boat and recorded Signal K data. Where available, retain target histories, own heading and speed, wind changes, pilot corrections, manual course changes, sail and reefing events, and observed outcomes. Record source, units, observation and ingestion times, quality, configuration version and the reason each assessment changed. Distinguish reported actions from inferred ones. Set local retention and export rules before continuous recording. The v0 logbook records snapshots only.

Test diverging and converging tracks, parallel motion, a target changing course, conflicting sensors, stale own position, a wind shift, multiple contacts, poor visibility and loss of power or connectivity. Compare against independently reviewed scenarios. Report misses, false alerts, warning lead time, time to withdraw obsolete advice and performance by condition. Agree on tolerances before trials. Record limitations and rollback procedures.

For initial development, reuse the TypeScript and Signal K foundation. Keep calculations testable without the dashboard, internet or AI. Use read-only replay first, then compare assessments with a human watch during supervised observation. Do not add a command adapter, enable pilot writes or change alarm thresholds as part of this proposal.
