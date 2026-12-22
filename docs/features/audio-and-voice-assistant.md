# Audible alarms and conversational voice assistant

22 December 2026 — Proposed future feature; documentation only, not implementation authorization.

Related: [Intelligent First Mate](intelligent-first-mate-design.md), [Operational Intelligence](operational-intelligence.md), [Risk, Resilience and Emergency Intelligence](risk-resilience-emergency-intelligence.md), [Watchkeeper](INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md).

## Purpose
Enable hands-free interaction with SailboatOS from the cockpit or cabin, reduce screen dependence and deliver timely audible warnings. Support short-handed sailing without replacing a proper lookout, certified equipment or skipper judgment.

## Functional requirements
- Audible deterministic alarms: distinct severity tones and short fixed spoken messages sourced from validated alarm events, e.g. "Collision risk alarm — check traffic" or "Battery voltage low". Preserve visual alarms and independent certified equipment.
- Spoken AI content: optionally read LLM answers, voyage/weather briefs, equipment summaries, contextual advisories and reviewed checklist steps aloud. Clearly distinguish AI advice from authoritative alarm messages.
- Conversational voice mode: push-to-talk initially, microphone input, local speech-to-text, contextual local LLM and text-to-speech. Support follow-up questions, interruption, replay and visible text transcript. Optional wake word or hands-free conversation later after noise and accidental activation testing; no continuous listening by default.
- Example queries: "What is the wind doing over the next six hours?", "Why did our ETA change?", "What AIS traffic should I review?", "How much battery capacity remains?", "What preparations are outstanding?" Responses use available validated onboard services, timestamps, units and explicit uncertainty; do not invent missing observations.
- Configurable speech language, volume and routine announcement preferences; distinct alarm priority, acknowledgement and escalation policies. Cockpit/cabin output and headset support subject to hardware qualification. Critical alarm delivery cannot depend on a headset or be silenced by conversational settings.

## Architecture and safety
Separate independent deterministic alarm event service -> priority audio dispatcher -> local tone/fixed phrase output from microphone -> STT -> read-only context adapter -> LLM -> TTS -> routine audio queue. Alarm audio preempts or ducks routine speech; routine speech resumes only when appropriate. LLM/STT/TTS failure must not block deterministic tone delivery. Preserve visual alarm and existing equipment independently; detect and indicate audio device failure, disconnection and unavailable output. No automatic acknowledgement from speech, no voice control of vessel equipment, no autonomous maneuvers, distress transmissions or improvised emergency procedures. Explicit UI confirmation for any future non-safety task changes. Never treat silence as evidence of safety.

Offline-first local operation on the onboard computer; optional internet services only under separate explicit authorization. Use a replaceable STT/TTS/model adapter; hardware and model choices remain open. Local microphone processing by default, no raw audio retention by default; optional transcript retention under user control. Prioritize alarm processing and bound compute, memory and latency so voice cannot starve navigation or alarm services.

## Incremental delivery (future)
1. Small vertical slice: deterministic alarm tones, fixed spoken alarm messages, priority/preemption, test playback and device health in existing app.
2. Read aloud existing AI answers and briefs using local TTS, with interruption and text fallback.
3. Push-to-talk conversational local STT/LLM/TTS using read-only vessel and planning context; support multi-turn questions.
4. Evaluate hands-free activation, remote cockpit audio and multilingual support after field validation.

## Acceptance and validation
Use deterministic event replay and supervised tests in existing Windows development environment before onboard qualification. Verify alarm output when LLM is slow, crashed or speaking, concurrent alarms and device failure; confirm visual alarm independence, priority and acknowledgement behavior. Verify offline questions and responses, source freshness and missing-data handling, interruption, privacy settings and no vessel writes. Test intelligibility under wind, engine and wave noise, microphone feedback, false activation, gloves, power consumption, resource contention, and measured end-to-end latency. Establish hardware-specific acceptance thresholds before operational activation. Voice is supplementary and not a substitute for lookout or certified alarms.

Status: future backlog; no new development authorized by this specification. Preserve existing integration and regression-fix priorities.
