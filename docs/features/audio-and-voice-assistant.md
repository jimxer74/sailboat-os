# Audible alarms and conversational voice assistant

29 December 2026 — Target design, with browser alarm audio and independent local tone slice E05-A (#79) merged. No actual current owner or onboard output qualification established here. Documentation only.

Related: [Intelligent First Mate](intelligent-first-mate-design.md), [Operational Intelligence](operational-intelligence.md), [Risk, Resilience and Emergency Intelligence](risk-resilience-emergency-intelligence.md), [Watchkeeper](INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md), [Watchkeeper human interface and attention management](watchkeeper-human-interface.md).

## Purpose
Enable hands-free interaction with SailboatOS from the cockpit or cabin, reduce screen dependence and deliver timely audible warnings. Support short-handed sailing without replacing a proper lookout, certified equipment or skipper judgment.

## Current implementation versus target

Historical browser baseline at reviewed revision [0105287](https://github.com/jimxer74/sailboat-os/tree/0105287bbd96b801d4d84a606e6e3c385f2598a9), [alarm-sound.ts](../../apps/web/src/alarm-sound.ts) implements an optional browser sound/vibration path: disabled initially, requires a user gesture to unlock audio, and announces newly seen unacknowledged alarm IDs once per episode. The app calls it during rendering. It is a useful convenience feature, not evidence of a reliable independent local audible alarm system; browser lifecycle, output health, priority/escalation and audibility still need verification. The local deterministic alarm evaluation service remains independent. Basic spoken advisories, conversational voice and the target audio-priority path below are not established by this implementation. See [engineering backlog E05/E07/E12](../engineering-reconciliation-backlog.md). Existing source/tests were inspected, not executed or verified on Windows for this reconciliation.

**Current source update:** #79 adds local computer alarm tones without a browser. Preserve this independent path in both UIs; verify output availability, actual audibility, failure and fallback. Spoken advisories and conversational mode remain later slices; no LLM required for tones.

This document owns audio delivery, speech and privacy requirements; the human-interface specification owns decision timeline, proposal lifecycle and attention policy. Use the same structured advisory records, urgency and validity across both; no duplicate notification engine.

## Functional requirements
- Audible deterministic alarms: distinct severity tones and short fixed spoken messages sourced from validated alarm events, e.g. "Collision risk alarm — check traffic" or "Battery voltage low". Preserve visual alarms and independent certified equipment.
- Spoken AI content: optionally read LLM answers, voyage/weather briefs, equipment summaries, contextual advisories and reviewed checklist steps aloud. Clearly distinguish AI advice from authoritative alarm messages.
- Conversational voice mode: push-to-talk initially, microphone input, local speech-to-text, contextual local LLM and text-to-speech. Support follow-up questions, interruption, replay and visible text transcript. Optional wake word or hands-free conversation later after noise and accidental activation testing; no continuous listening by default.
- Example queries: "What is the wind doing over the next six hours?", "Why did our ETA change?", "What AIS traffic should I review?", "How much battery capacity remains?", "What preparations are outstanding?" Responses use available validated onboard services, timestamps, units and explicit uncertainty; do not invent missing observations.
- Configurable speech language, volume and routine announcement preferences; distinct alarm priority, acknowledgement and escalation policies. Cockpit/cabin output and headset support subject to hardware qualification. Critical alarm delivery cannot depend on a headset or be silenced by conversational settings.

## Architecture and safety
Two logical paths: independent deterministic alarm events → priority audio dispatcher → local tone/fixed phrase output; microphone → STT → read-only context adapter → LLM → TTS → advisory/conversational audio queue. Deterministic structured advisory events may also feed short spoken templates without any LLM. The priority output design must preserve independent alarm tone delivery even if the advisory queue or its dispatcher fails. Alarm audio preempts or ducks routine speech; routine speech resumes only when appropriate. LLM/STT/TTS failure must not block deterministic tone delivery. Preserve visual alarm and existing equipment independently; detect and indicate audio device failure, disconnection and unavailable output. No automatic acknowledgement from speech, no voice control of vessel equipment, no autonomous maneuvers, distress transmissions or improvised emergency procedures. Explicit UI confirmation for any future non-safety task changes. Never treat silence as evidence of safety.

Offline-first local operation on the onboard computer; optional internet services only under separate explicit authorization. Use a replaceable STT/TTS/model adapter; hardware and model choices remain open. Local microphone processing by default, no raw audio retention by default; optional transcript retention under user control. Prioritize alarm processing and bound compute, memory and latency so voice cannot starve navigation or alarm services.

## Incremental delivery (future)
1. Small vertical slice: deterministic alarm tones, fixed spoken alarm messages, priority/preemption, test playback and device health in existing app.
2. With the early Watchkeeper decision timeline, add deterministic short spoken advisories and touch/text fallback, linked to proposal ID/revision, validity and urgency. Cancel expired speech, preempt routine audio for alarms; no full LLM prerequisite. Add optional local TTS for grounded AI answers and briefs when available.
3. Push-to-talk conversational local STT/LLM/TTS using read-only vessel and planning context; support multi-turn questions.
4. Evaluate hands-free activation, remote cockpit audio and multilingual support after field validation.

## Acceptance and validation
Use deterministic event replay and supervised tests in existing Windows development environment before onboard qualification. Verify alarm output when LLM is slow, crashed or speaking, concurrent alarms and device failure; confirm visual alarm independence, priority and acknowledgement behavior. Verify offline questions and responses, source freshness and missing-data handling, interruption, privacy settings and no vessel writes. Test intelligibility under wind, engine and wave noise, microphone feedback, false activation, gloves, power consumption, resource contention, and measured end-to-end latency. Establish hardware-specific acceptance thresholds before operational activation. Voice is supplementary and not a substitute for lookout or certified alarms.

Status: browser convenience audio and E05-A local independent tones are merged. Verification, dependable device/fallback coverage, early spoken advisories and conversational mode remain engineering backlog items. No new development authorized by this specification. Preserve existing integration and regression-fix priorities.
