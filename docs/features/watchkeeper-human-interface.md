# Intelligent Watchkeeper — human interface and attention management

**Passage-aware decisions:** consume the [shared active passage contract](voyage-lifecycle-management.md). Bind route-related decision validity to execution, confirmed plan revision and evidence revision; display progress, upcoming reviews and degraded/no-active state. Acknowledgement does not activate or alter route intent.

**Design specification · 22 December 2026 · Owner-endorsed concept, especially decision timeline and voice interaction.** Not implementation approval, onboard validation or a change to the advisory-only safety boundary.

Companion to the [three-layer Intelligent Watchkeeper specification](INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md), [First Mate](intelligent-first-mate-design.md), [Proactive Weather Intelligence](proactive-weather-intelligence.md), [Risk and Emergency Intelligence](risk-resilience-emergency-intelligence.md) and [SAFETY.md](../../SAFETY.md).

**29 Dec alignment:** #74/#75 session-local upcoming list and reported action, #85 simulated passage context, #79 independent tones merged. Existing Watchkeeper stays accessible; the new contextual companion may reuse qualified findings and timeline components without adopting this screen layout. One shared attention/decision policy, direct specialist evidence and unchanged independent alarm path. The sections below specify target behavior, not a mandatory default screen or new agent assignment.

## 1. Purpose and interaction philosophy

Move from a data-centric instrument dashboard to an attention-centric, decision-centric interface. A competent human first mate does not continuously read instruments aloud: they call attention to meaningful developments, anticipate problems, suggest timely options, explain their evidence and answer questions. SailboatOS should support the human in this manner without pretending to provide a complete watch.

The interface must reduce the effort required to discover, interpret and correlate information, while preserving the skipper's independent ability to assess the situation. Conventional instruments, chart/traffic views and raw evidence remain immediately accessible. Silence, no active alarms and no known pending decisions never mean the surroundings are safe.

Three independent/complementary incident-prevention layers remain:
- Deterministic threshold alarms: independent audible and visual delivery; always operational regardless of the attention manager, AI, forecast availability or user preferences.
- Predictive intelligence: anticipates developments and proposes preventive decisions; no current execution authority.
- Human watchkeeper: independently assesses, accepts/modifies/rejects and manually executes chosen actions, then verifies the outcome. Acknowledgement or acceptance is not execution or permission to steer.

## 2. Primary interface: a watch brief and decision timeline

Default screen answers: What is happening? What is likely to happen next? What requires my attention? By when? Keep a compact, stable current-state summary, active alarms, coverage/data quality, the highest-priority unresolved decision and a forward-looking timeline. Avoid a composite green all-clear indicator. Show missing radar/visual coverage and degraded feeds even on an otherwise quiet watch. Use a dark-adapted, high-contrast, large-touch-target layout, accessible labels and urgency cues that do not depend on colour.

### Decision timeline (central interaction surface)

The timeline is an actionable outlook, not an alarm history or a dump of forecast samples. Organize upcoming decisions and relevant events by their decision window, urgency, dependencies and operational phase. Separate an event's expected occurrence from the time by which the skipper should review or act. Surface short decision windows and competing demands first; show a configurable horizon (e.g. next six hours) and allow a longer passage outlook. Preserve stable ordering and item identity across refreshes; explain material changes. Show local time and date with a clear time-zone basis; avoid ambiguous overnight times and distinguish estimates from deadlines.

Illustrative offshore timeline (synthetic data, not operational advice):

| Review window | Upcoming decision or event | Why it matters |
| --- | --- | --- |
| Review now / developing encounter | Assess AIS contact using lookout and independent instruments | Projected relative motion merits attention; missing radar coverage remains explicit |
| Before sunset | Consider sail configuration and possible reefing | Forecast wind increase after dark; daylight preparation opportunity |
| Approx. three hours | Reassess thunderstorm outlook | Forecast timing and coverage uncertain |
| Approx. six hours | Review overnight energy reserves | Expected demand may reduce available reserve |

An urgent issue must not be hidden because another timeline item comes first. Display unresolved higher-priority concerns persistently; separate active alarms from advisory items, and provide access to past decisions and superseded proposals. Correlate related nonurgent issues and suggest a practical preparation window, without hiding competing constraints or bundling independent alarms.

### Decision card and lifecycle

A proposal is a structured object, not just generated prose. Minimum fields: stable ID and revision; originating service; type and severity; affected hazard/operational objective; current observations with source/time/quality; predicted development and uncertainty; suggested action or explicit request for human review; alternatives and rejected options where available; expected benefit and secondary risks; decision window, issue time, validity and expiry; evidence references and coverage gaps; required independent checks; acknowledgement/decision/action/outcome history.

States: proposed → acknowledged → accepted/modified/rejected/deferred → human-reported action (if any) → outcome assessed; expired, withdrawn and superseded are distinct terminal/revision states. Do not equate any UI interaction with execution. Revalidate at time of review and after material input change. Preserve previous revisions; withdraw invalid or unsupported advice promptly and explain why. Deferral is allowed for advisory items only within their validity/urgency; re-notify earlier if the deterministic assessment warrants it. No UI action disables independent alarms or authorizes vessel control.

## 3. Voice is a first-class interaction channel

The skipper's eyes and hands are often occupied. Give voice and the timeline equal standing: short spoken advisories link to the same decision object displayed on screen; the user can ask follow-up questions, hear an explanation, repeat a brief, request a reminder or ask about upcoming decisions. Do not require reading a dashboard to understand why attention is requested. Voice must complement rather than replace lookout, instruments and a visual fallback.

Illustrative dialogue:
> Watchkeeper: Wind is forecast to strengthen after sunset. Consider reviewing sail configuration while there is daylight.
>
> Skipper: How certain is that forecast?
>
> Watchkeeper: The available forecasts indicate strengthening, but disagree on timing and peak strength. Here are the sources and coverage limits.
>
> Skipper: Remind me in twenty minutes.
>
> Watchkeeper: Reminder set for the next review, subject to the proposal's validity; I will notify you earlier if urgency increases.

### Audio paths and controls

The [audio and voice assistant specification](audio-and-voice-assistant.md) owns detailed audio delivery, speech and privacy requirements. The existing browser beep/vibration is a convenience feature, not the independent audible alarm path specified below. Keep alarm output independent and use shared structured decision records for spoken advisories. See E05/E07/E12 in the [engineering backlog](../engineering-reconciliation-backlog.md).

- Hard alarms: deterministic priority, distinct sound and optionally fixed/template speech, independent of LLM, voice recognition and attention manager. Maintain a suitable local audible path and existing alarm behavior. Verify output devices, audibility and failure visibility; do not claim that a browser or Bluetooth speaker alone guarantees delivery. No advisory speech may mask a critical alarm.
- Advisory speech: concise, structured summaries (what changed, why it matters, review window, uncertainty where material), governed by deterministic urgency and expiration. Interrupt/stop stale speech and preempt noncritical narration for higher-priority events. Rate-limit and coalesce low-priority advisories only; preserve independent alarms.
- Conversational voice: optional local speech recognition, text-to-speech and grounded LLM using approved read-only services. Start with push-to-talk, explicit listening state and text/touch fallback. User may request repeat, more detail, slower speech or a noncritical reminder. Confirm ambiguous intents and important advisory state changes; never convert utterances into equipment commands, alarm suppression or an assumption of executed action.
- Operate offline for critical audio and basic deterministic briefings; optional LLM conversation may degrade gracefully. Clearly report unavailable microphones, speakers, speech or data. No default cloud upload, continuous recording or retention of private conversations. Evaluate wind, engine noise, accents, gloves, wet hands, VHF traffic, night use and accessibility. Never interfere with maritime communications. Spoken content must distinguish observed, forecast and simulated evidence and avoid inventing values.

Basic spoken advisories should accompany the early Watchkeeper UI slice, rather than waiting for a full local LLM stack. Full duplex conversational voice, wake-word activation, hardware choice and deployment topology are later options subject to practical evidence and approval.

## 4. Progressive disclosure and adaptive evidence

Four levels: (1) short actionable notice, (2) decision card with reason, timing and uncertainty, (3) context-specific visual evidence, (4) full source data, history, calculations and assumptions. Important limitations, urgency and independent checks belong at the first relevant level, not hidden under details. Keep controls and navigation stable; allow user to retain the chosen view, with a persistent alarm strip rather than unsolicited page takeovers.

| Situation | Suggested evidence presentation |
| --- | --- |
| Traffic encounter | Own/contact relative motion, CPA/TCPA trend, timestamps, wind and relevant chart constraints; independent lookout and navigation required |
| Wind/weather development | Forecast timeline, model disagreement/age, coverage, daylight and decision window |
| Energy concern | Measured state, projected loads/generation, reserve assumptions and uncertainty |
| Technical fault | Relevant equipment and dependencies, recent observations, approved procedure links |
| Emergency | Essential information and reviewed offline procedures; no improvised LLM emergency sequence |

Modes may adapt content for offshore passage, night watch, anchor, departure/arrival, emergency and handover. Human confirms mode when uncertain; no mode reduces hard alarm coverage. A handover summarizes recent changes, unresolved decisions and degraded capabilities. No automatic mode implies a vessel is unattended or safe to sleep.

## 5. Shared Attention Management Engine

Treat attention management as a small shared application service or pure policy module first, not new infrastructure. This is the shared advisory-presentation responsibility for all pillars, not a Watchkeeper-only manager or a duplicate First Mate notification service. See the [cross-cutting architecture](../../ARCHITECTURE.md#shared-intelligence-architecture--22-december-2026). Domain evaluators retain evidence, eligibility and withdrawal authority; First Mate owns intent and task lifecycle; Risk owns barriers and approved procedures. Acknowledgement/acceptance is distinct from task completion and physical execution. Inputs from Voyage, Watchkeeper, Weather, Vessel and First Mate intelligence use structured situation/proposal contracts. The shared situational model exposes observed state, predicted developments, quality, risks and candidate decisions. The attention manager validates freshness, deduplicates related advisories, prioritizes by consequence/urgency and available action window, detects conflicts, schedules reminders, chooses channel and presentation, and records decisions/outcomes. It does not own critical alarm thresholds or calculate collision safety. LLM may summarize/explain grounded records, not invent urgency, deadlines, quantities or actions.

| Class | Default delivery |
| --- | --- |
| Routine | Silent update; visible on demand |
| Useful nonurgent | Next briefing |
| Upcoming decision | Timeline, optional scheduled advisory |
| Developing concern | Prompt spoken advisory and contextual visual card |
| Hard alarm / emergency | Independent deterministic alarm path and reviewed emergency reference |

Keep priority/validity/reminder rules testable, bounded and transparent. Stale data withdraws dependent proposals; contradictory/absent inputs are visible and never assumed safe. Rate limiting and correlation apply only to advisory delivery, not independent alarms. On service restart recover valid unresolved decisions or explicitly indicate loss; never replay an obsolete proposal as current. On failure, provide a visible degraded state and preserve instruments and alarms. No command adapters or equipment writes.

## 6. Original small vertical MVP — candidate reuse requirements

After current integration and verification and the E02–E03 Watchkeeper corrective work, select a single owner-approved end-to-end slice, using existing Watchkeeper observer/advisory cores, Signal K, fixtures, recorder and normal app delivery. No separate Preview, ZIP, new service stack or LLM purchase prerequisite. Start with current-state brief, stable timeline, expandable decision cards, deterministic spoken advisory and touch/text fallback. Use three reproducible simulated scenarios: developing AIS encounter, forecast wind increase after sunset, and competing weather/traffic/energy decisions. Existing test harness and simulated data only; operational boat connections and recipients disconnected. Do not authorize live gust/provider access or vessel release.

Compare conventional dashboard vs attention-centric UI with the same scenarios and counterbalanced order where practical. Measure time to understand and act, glance count/time, decision accuracy, missed information, false or nuisance interruptions, useful lead time, ability to reconstruct the situation independently, and perceived mental workload (e.g. short workload questionnaire). Establish evaluation thresholds before trials; document limitations, sample size and results rather than claiming improved safety from a demo.

Acceptance checks:
- Timeline distinguishes event time from decision time and correctly updates, expires and withdraws items; stale/missing data and conflicting decisions remain obvious.
- Human can locate evidence quickly, accept/modify/defer/reject proposals, record an action separately, and inspect reassessment/history without emitting any vessel command.
- Audio is intelligible in representative noise; stale messages are cancelled, urgent audio preempts advisory speech, loss of audio/voice is evident, touch fallback works. Hard alarms remain independent even if attention manager, AI, audio advisory or UI fails.
- No hidden independent alarm, false all-clear, fabricated value or unsupported action in any scenario; no reduction in safety-relevant information compared with the dashboard. Test no network, restart, duplicate events, competing notifications, microphone loss and invalid input. Record unresolved risks and test evidence.

Future phases: grounded questions and briefings via local conversational voice; richer cross-domain decision timelines; cockpit/phone wearable delivery only after reliability and privacy assessment; supervised real-world human-factors trials after separate approval. No current autonomous control.

## 7. Priority and open design questions

Owner highlighted timeline and voice as particularly valuable. Treat these as core Watchkeeper UX design priorities, not cosmetic extensions or a separate chatbot. Remaining work is selected through the current ROADMAP; do not repeat merged timeline slices. No roadmap date, task dispatch, hardware choice, provider access, implementation or release authorization is implied. Open questions include best audio endpoint and reliable cockpit audibility, how much information fits in a useful glance, reminder/urgency thresholds, and preference for push-to-talk versus other hands-free interaction. Resolve through small practical tests rather than large upfront architecture work.
