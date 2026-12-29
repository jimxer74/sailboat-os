# UX-ANCHOR-01–04 — Life at anchor

Exploratory · Fictional fixture, Ithaca, no operational assessment. All numerical values are invented. Reference: [context lab](../reference-designs/context-lab.html). The intended behavior is more important than exact styling; agree the reference before implementation.

| ID | Situation | Decision | Primary experience | Evidence on demand |
| --- | --- | --- | --- | --- |
| 01 Quiet morning | At anchor, no departure planned; forecast light, valid example evidence | None required | Brief calm outlook, optional explore action, no false clearance | forecast 7 kn / gust 12 kn, retrieval age, anchor monitoring limits |
| 02 Opportunity | At anchor, flexible intentions; tomorrow morning improves | Explore or ignore | Opportunity secondary, no pressure or commitment | 11 kn / gust 18 kn, change explanation; destination feasibility not assessed |
| 03 Deterioration | At anchor, no departure; forecast shifts and gusts rise 19→32 kn | Review exposure; stay or explore alternatives | Concern dominant, evening time, potential increased exposure, shelter unknown visible | 21 kn / gust 32 kn; earlier forecast, simulated source and time |
| 04 Degraded evidence | At anchor, forecast unavailable/stale | Decide how to obtain independent current weather | Cannot assess weather; no reassuring or opportunity claim | missing evidence, no values, last successful retrieval if available |

## Sequence
09:00 quiet. 11:00 newer forecast changes exposure → one concern appears, not an alarm invented by UX. Skipper opens supporting details, closes them without losing concern. Explore alternatives → mission editor with current anchorage retained, preferred timing/duration and priority; no calculation or departure commitment. Cancel/back → original concern intact. In future, selected plan → preparations → explicit departure → underway; this initial lab illustrates those projections separately, does not implement lifecycle transitions.

## Minimum information
Known physical context, current intention if any, relevant change and time, potential consequence, uncertainty (shelter not assessed), next meaningful choice. Routine numbers optional; detailed forecast, source, times and missingness available behind evidence. Do not claim safe anchorage or replace lookout/anchor watch. No fictional values when weather missing.

## Acceptance examples
1. Normal scenario: no urgent banner, no mandatory action. Skipper can explore or ignore.
2. Opportunity: distinct from a review concern; no auto activation; editor preserves departure context.
3. Deterioration: prominent concern even when details collapsed; 19→32 kn available in evidence, shelter unknown at primary level. No unqualified instruction to relocate.
4. Degraded: missing values displayed as unavailable; no green status, no fictional forecast, no false reassurance.
5. Change scenario: clear old fixture detail/mission state; no obsolete headline or action. On return from mission exploration within same scenario, concern remains.
6. Physical context selection shows how moored, preparing, underway, approaching experiences differ; lab switcher only, not a proposed user-operated state machine.
7. No requests, storage, boat controls, background activity or real alerts. Works offline as a standalone reference. Review mobile and desktop with keyboard and touch; note deviations.
