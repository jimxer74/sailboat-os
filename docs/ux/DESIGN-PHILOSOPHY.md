# Experience philosophy and anti-patterns

2026-12-28 · Owner direction recorded; detailed design hypotheses exploratory.

## North star
Given the present situation of this yacht and its crew, what is the most useful thing SailboatOS can do for the skipper right now? Success means less cognitive workload and better-informed decisions, not more data on screen. Design for an experienced but busy, sometimes tired, short-handed skipper; preserve their freedom to investigate evidence and exercise seamanship.

## Principles
1. Context before features. Physical state, intentions, environment, yacht capabilities and crew determine relevant viewpoints. Do not equate opening Voyage with starting a new plan.
2. Decision before data. For each primary item identify the decision, why it matters, time to review, options and minimum evidence. If no decision is needed, do not manufacture one.
3. Simplicity by default, depth on demand. Level 1 = situation, material concerns and choices. Level 2 = supporting evidence, comparison, time and location. Level 3 = underlying weather, provenance, coverage, polars, scenarios and diagnostics. All material hazards, limitations and critical unknowns remain visible at level 1; critical alerts never depend on expanding a panel.
4. Contextual continuity. Plan, prepare, depart, follow, adapt, arrive and learn are connected activities, not a mandatory wizard. A saved plan is not active intent. Skipper-confirmed intention survives navigation/reload where supported; proposals never overwrite it.
5. Anticipate responsibly. Present relevant changes and preparation deadlines based on qualified evidence. Silence is not safety. Forecasts are not observations. Degraded monitoring must be evident.
6. Reuse known context, allow correction. Don't repeatedly ask for boat data or standing preferences. Hard constraints, preferences and assumptions are distinct. Never silently weaken constraints or infer consent.
7. One coherent experience. Voyage, First Mate, Watchkeeper, Engineer and Cruising Companion are collaborating capabilities, not necessarily separate home screens. Preserve direct access to familiar instruments, alarms and specialist views. Independent alarms always remain independent.
8. Calm, stable, accessible. Keep navigation predictable; avoid reordering under a finger, unexpected focus loss, flashing, dense cards, automatic scroll or animation that hides data. Provide day/night, phone, touch and keyboard considerations.

## Anti-patterns and acceptance
| Avoid | Instead |
| --- | --- |
| New panel per backend capability | Integrate relevant findings into the decision |
| Mandatory configuration each passage | Retained preferences, clear assumptions, minimal edits |
| Unqualified score, "safe", "all clear" | Explain evidence, tradeoffs, gaps and uncertainty |
| Repeated cards about one concern | Correlate and update a single concern without losing history |
| Missing as zero or a green status | Explicit unknown; explain practical consequence |
| Silent change of mission or route | Explicit skipper decision; preserve baseline |
| A full-screen technical weather dashboard as default | Decision summary; weather dashboard one deliberate action away |
| Prototype fixture treated as operational | Visible simulation label, no live connections |
| Passing CI treated as UX success | Actual experience and reference comparison |

## Handoff rule
For each agreed scenario preserve: narrative, context/evidence fixture, sequence and copy, visible hierarchy, interaction outcomes, negative states, reference revision, and acceptance examples. Agent may adapt implementation internals but not silently change approved information architecture, semantics or workflow. Explain any meaningful visual or behavioral deviation. Owner tries the result in the existing Windows app. No additional review bureaucracy.
