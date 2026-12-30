# Experience philosophy and anti-patterns

**29 Dec owner direction:** develop a clean-slate next-version contextual UI with its own simulation. Preserve v0.1 as a reference and source of reusable code; no legacy integration or parity requirement. The skipper retains dedicated marine instruments. UI-led slices are supported by this philosophy, qualified data and current feature contracts. Prefer calibrated analytical corroboration over agreement, then optional discovery as evidence matures. Use varied realistic [simulation](../features/simulation-and-validation.md) and later real sailing feedback. These principles do not prescribe a final screen or authorize implementation.

2026-12-28 · Owner direction recorded; detailed design hypotheses exploratory.

## North star
Given the present situation of this yacht and its crew, what is the most useful thing SailboatOS can do for the skipper right now? Success means less cognitive workload and better-informed decisions, not more data on screen. Design for an experienced but busy, sometimes tired, short-handed skipper; preserve their freedom to investigate evidence and exercise seamanship.

## Principles
1. Context before features. Physical state, intentions, environment, yacht capabilities and crew determine relevant viewpoints. **Stay, Plan and Sail** are the only primary views (owner direction, 30 December 2026): Stay for anchor/mooring ball/marina, Plan for exploring next passages, Sail for active passage including approach. Choosing a view does not change physical state, start a plan or activate a passage. See the [context model](CONTEXT-MODEL.md#stay-plan-and-sail--primary-viewpoints-owner-direction-30-december-2026).
2. Decision before data. For each primary item identify the decision, why it matters, time to review, options and minimum evidence. If no decision is needed, do not manufacture one.
3. Simplicity by default, depth on demand. Level 1 = situation, material concerns and choices. Level 2 = supporting evidence, comparison, time and location. Level 3 = underlying weather, provenance, coverage, polars, scenarios and diagnostics. All material hazards, limitations and critical unknowns remain visible at level 1; critical alerts never depend on expanding a panel.
4. Contextual continuity. Plan, prepare, depart, follow, adapt, arrive and learn are connected activities, not a mandatory wizard. A saved plan is not active intent. Skipper-confirmed intention survives navigation/reload where supported; proposals never overwrite it.
5. Anticipate responsibly. Present relevant changes and preparation deadlines based on qualified evidence. Silence is not safety. Forecasts are not observations. Degraded monitoring must be evident.
6. Reuse known context, allow correction. Don't repeatedly ask for boat data or standing preferences. Hard constraints, preferences and assumptions are distinct. Never silently weaken constraints or infer consent.
7. One coherent experience. Voyage, First Mate, Watchkeeper, Engineer and Cruising Companion are collaborating capabilities, not necessarily separate home screens. Preserve direct access to familiar instruments, alarms and specialist views. Independent alarms always remain independent.
8. Calm, stable, accessible. Keep navigation predictable; avoid reordering under a finger, unexpected focus loss, flashing, dense cards, automatic scroll or animation that hides data. Provide day/night, phone, touch and keyboard considerations.

## Shared visual semantics and progressive comparison detail (30 December 2026)

Owner-approved: retain compact comparison summaries in Plan and expand a row in place for both alternatives together; show time-weighted distributions with hours and percentages, unknown coverage and material limits. See the [detailed Plan specification](../features/passage-planning-next.md#expandable-comparison-details-owner-approved-30-december-2026). Deeper synchronized passage inspection remains a subordinate view within Plan.

Wind speed and wave height use one canonical numeric mapping per quantity across Stay, Plan and Sail, including cards, comparison distributions, legends and future map/trajectory overlays. Reuse the current next-version [weather ramps](../../apps/next/src/ramp.ts), not the categorical CSS palette of v0.1. Bins have shared explicit ranges and documented representative values for their ramp-derived swatches; continuous values use the same ramp. Separate physical magnitude, categorical direction/propulsion, crew limit status and notification/warning/alert semantics. Unknown is grey/patterned, never assumed zero or favourable. Labels, units and accessible text accompany colour. Preserve the existing visual language; any broader palette redesign requires owner review.

## Configurable contextual layouts (owner direction, 30 December 2026)

Context determines the recommended information and available capabilities; the skipper determines how the individual components are arranged. A fixed default cannot establish in advance which combinations work best in actual sailing. Preserve the useful v0.1 layout customization capability in the clean-slate UI, enabling iterative real-world evaluation without repeated code changes. Use stable component identity and separate presentation preferences from evidence, decisions, monitoring and function state. Avoid tightly coupling components to fixed positions. Explicit layout editing must not cause unexpected rearrangement during normal use.

First deliver movable/reorderable components, persistent preferences by context, responsive reflow and a restore-default action in the actual at-anchor page. Preserve existing settings and state while moving components. Inspect the [v0.1 layout package](../../packages/layout) and editing experience for selective reuse; no legacy migration or required parity. Sizing, optional component selection and device-specific profiles can follow as useful. Critical alerts, critical unknowns and monitoring status must remain visible and necessary controls accessible independently of arrangement; layout changes must never affect alarm execution or acknowledgement. Preserve simulation isolation. Keep the existing visual/component language and prefer a simple editor over a general dashboard builder.

**Priority:** high; [UI-LAYOUT-01 (#94)](https://github.com/jimxer74/sailboat-os/issues/94) is the next preferred UI slice after the current resource UI (#91) is integrated, before broad expansion of contextual pages. This records the owner-approved feature and priority, not an instruction to interrupt active work or dispatch automatically.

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
For each agreed scenario preserve: narrative, context/evidence fixture, sequence and copy, visible hierarchy, interaction outcomes, negative states, reference revision, and acceptance examples. Agent may adapt implementation internals but not silently change approved information architecture, semantics or workflow. Explain any meaningful visual or behavioral deviation. Owner tries the result in the working next-version UI in the normal Windows environment. No additional review bureaucracy.

## Discovery before feature selection (owner direction, 2026-12-29)
Anecdotes, scenario narratives and prototypes reveal shared concepts, evidence, data dependencies, relationships and opportunities for intelligence. Agreement that a scenario is useful for exploration is not approval of a feature, specific UI, architecture or coding task. A later explicit product decision selects what to implement; the handoff rule above applies only to a slice agreed for implementation. Do not turn each anecdote into a feature, fixed decision rule or permanent panel. Explore AI-assisted flexible synthesis of interconnected concerns, opportunities and intentions as a hypothesis, while preserving deterministic evidence, critical calculations, constraints, independent alarms and explicit skipper authority. Different useful suggestions may be valid with the same evidence; no suggestion may be appropriate. See [integrated anchor exploration](scenarios/anchor-synthesis.md).
