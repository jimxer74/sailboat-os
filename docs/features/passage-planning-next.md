# Plan — next-generation passage planning

30 December 2026 · Owner-approved product direction. Builds on the [collaborative passage exploration](../ux/scenarios/collaborative-passage-exploration.md), [weather-window awareness](../ux/scenarios/weather-window-awareness.md), [cruising intent](../ux/scenarios/cruising-intent.md) and [map architecture](map-architecture-proposal.md). The screen designs are proposals to explore in actual UI, not prescribed layouts. Existing [SAFETY](../../SAFETY.md) applies.

## Purpose

Plan is the activity of planning an upcoming passage, not primarily a checklist or preparation dashboard and not a physical state. A skipper may plan several days ahead while still at anchor or at a marina. The capability is the next-generation successor to v0.1 weather routing and voyage planning. Reuse its analytical strengths selectively, not its wizard, fixed sequence, detailed default results screens or legacy runtime. The product should help the crew decide where, when and how to sail, including whether to wait, consider a shorter passage or explore a different destination. The owner selects **Stay, Plan and Sail** as the only three primary views. Plan replaces Departure; Sail replaces Underway and includes approach and arrival as subordinate activities.

## One coherent cruising experience

| View/activity | Main decision |
| --- | --- |
| **Stay** | Moored at anchor, on a mooring ball or in a marina. What matters now and what opportunities are developing? |
| **Plan** | Planning and exploring next passage opportunities. Where, when and how might we sail? |
| **Sail** | Currently in an active passage. How is it developing, what options remain and what needs attention before arrival? |

Approach and arrival preparation are part of Sail, not separate primary views. Sail includes motoring and mixed propulsion on an active passage; it does not imply sails are set. Returning to Stay is a separately reported physical transition, not automatic passage completion. No mandatory linear sequence or page-driven physical transition.

Discover → explore → compare → decide → prepare → depart is a mental process, not a mandatory wizard. Enter or leave planning at any point; preserve work. A quiet opportunity on Stay can open the same planning workspace without copying data or requiring a selected departure. Direct entry supports exploration with no existing opportunity. The cruising goal is in Settings, not a persistent header item; a candidate may be explicitly related to it. Do not infer a destination or bearing from goal text.

**Separate view, physical state and authority.** Opening Plan or changing planning inputs must not report that the yacht left the anchorage/marina, alter actual equipment/monitoring, reset an alarm or create an active navigational plan. Maintain explicit reported physical state, tactical departure intention, strategic intent, tentative alternatives, skipper-selected preparation option, confirmed commitment and actual voyage lifecycle as different concepts. Current simulator code has historically coupled page choice to reported context; correct that coupling narrowly where it conflicts with planning, preserve replay and do not silently migrate actual reports. #136 (Stay consolidation) must be reconciled before changing view navigation. Unknown actual state remains unknown, even when Stay offers an anchor-oriented display default. Independent warnings/alerts and necessary controls remain accessible.

## User needs

- Explore possible destinations or regions before committing to a particular route. An exact endpoint is useful for a calculation, not a prerequisite to opening the workspace.
- Explore departure times over the available forecast horizon; compare materially different timing, destination and route/propulsion assumptions. Waiting and doing nothing are legitimate alternatives.
- Understand the expected passage as an experience: duration and arrival interval, time sailing/motoring, sustained points of sail, wind/gusts, wave height/period/relative direction, prolonged unfavorable exposure, maneuver effort and uncertainty.
- See resource implications (including waiting, actual forecast-dependent energy when qualified, water, fuel and explicitly qualified replenishment options), arrival daylight preference, relevant crew/vessel constraints, and unresolved matters.
- Revisit assumptions quickly; preserve comparable alternatives and explain what changed because of forecast revision versus changed route, preferences or inputs. Do not pressure the skipper to depart or rank destinations from a strategic text goal.

## Progressive disclosure

1. **Glance:** current passage idea or exploration state, concise opportunities over the coming days, material differences and known limitations; calm no-candidate state with an obvious way to begin. Show no fabricated suggestions. Material hazards, broken limits and critical unknowns stay visible.
2. **Explore:** easy direct changes to departure timing, candidate destination and assumptions. Compare a small number of alternatives including waiting; use the existing window timeline and shared qualified resource results. Map/elapsed-time view shows the passage trajectory, not a chartplotter. Do not require a separate wizard. The existing map viewer and local coverage service are reusable; display geography does not authorize land intersection, depth or route clearance. Until geometry is qualified use a non-geographical timeline rather than invent a route.
3. **Analyze:** route geometry and forecast encounter segments, polar/sail configuration basis, wind angles, gusts, relative waves, currents and model comparisons, source times, uncertainty and coverage. Keep deeper analysis accessible on demand, not mandatory on the main page.

Use existing component language, quiet suggestion line, compact controls, optional movable components, and narrow-screen usability. Preparation concerns belong to the selected option, not the primary structure of the page. Detailed checklists and emergency procedures are separate future capabilities.

## Comparison semantics

Illustrative questions: does an earlier start improve sailing or daylight arrival; does a shorter leg preserve resources and future opportunities; what is the cost of waiting; does a fuel stop entail an unpleasant detour? Compare actual derived evidence, not hardcoded qualitative outcomes. Keep safety/operating limits, personal preferences and conditional estimates separate. No opaque universal score. Explain tradeoffs, including a viable alternative that is slower but more comfortable. Do not claim that a forecast or hourly sampled window establishes a continuous safe departure interval. Existing colors describe qualified assessed criteria only. A rough motoring estimate from wind preference is not a validated performance model; expose its basis and limits until replaced by qualified routing/polar outputs. A known limit breach survives incomplete data. Forecast expiry withdraws current suitability, not the skipper's historical choice.

## Reuse architecture

| v0.1 asset | Next-version direction |
| --- | --- |
| [Planner](../../apps/web/src/voyage-planner.ts), [weather engine](../../apps/web/src/voyage-weather-engine.ts) | Inspect bounded route generation and encounter calculations; isolate small deterministic contracts, preserve separate geographic eligibility/land checking. |
| [Polar](../../apps/web/src/voyage-polar.ts), [comfort](../../apps/web/src/voyage-comfort.ts), sail configurations | Qualified conditional vessel performance/experience, not measured HR38 calibration. Preserve units, assumptions, unsupported conditions. |
| [Departure comparisons](../../apps/web/src/voyage-window.ts), [weather cache](weather-cache-and-quota-management.md) | Reuse forecast coverage, provenance, revision and compatible cache semantics; live provider access only when separately qualified/authorized. |
| [Map and animation](map-architecture-proposal.md), [weather visualization](animated-voyage-weather-visualization.md) | Minimal reusable MapLibre context and optional deeper time-dependent overlays, not a second charting system. |
| [Passage lifecycle](voyage-lifecycle-management.md) | Reuse explicit plan revisions and continuity later when moving into actual Sail; no automatic activation. |

Existing next-version WINDOW-01/02/03, passage reserves, selected preparation report (#134), goal store and offline map service (#135) are starting points, not disposable prototypes. Use actual deterministic results and shared source/time-qualified evidence. Initially work with isolated simulation/fixtures. No requirement for LLM, generalized optimizer or knowledge graph. A future First Mate may collaboratively propose alternatives and call these same deterministic tools, never manufacture facts or commit a passage.

## Incremental delivery

- **PLAN-01:** make Plan a planning workspace even without a selected time. Enter from Stay or directly, preserve physical state, inspect and adjust candidate/time assumptions, compare two supplied coherent alternatives without mandatory wizard. Reuse #134 selected preparation view as optional detail. One real UI slice, no new route generator required.
- **PLAN-02:** selectively reuse a small v0.1 deterministic routing/performance path behind a new-version planning input/output contract. First bounded offline route/forecast fixture; compare actual calculated outputs for alternative times/routes, explicitly separate route coverage and display geometry. Preserve legacy app. Connect the verified slice into PLAN-01 rather than build disconnected engines indefinitely.
- **PLAN-03:** integrate richer trajectory and map exploration; actual encounter-derived duration, propulsion, resource implications, arrival daylight and uncertainty where qualified. Add only the next useful capability; map provider/coverage acquisition remains separately gated.
- **PLAN-04:** support multiple tentative destinations and revision continuity, optional arrival/replenishment and later opportunity tradeoffs. Explicit skipper decision and preparation; then separately qualified lifecycle handoff to Sail. Flexible AI-assisted sparring and discovery later.

These are a proposed sequence, not a multi-stage governance gate. Parallel work only with nonoverlapping file scopes. Prefer useful working slices and owner UI trials over porting every v0.1 feature. Existing independent safety readiness remains protected.

## Acceptance and boundaries

First evaluate in normal Windows next app with coherent fictional scenarios: direct planning entry while at anchor, opening a suggested opportunity, comparison of earlier/later or alternate candidate choices, expiry/revision, waiting, missing evidence, return to Stay and preserved anchor state and messages. No actual departure, plan activation, route push, equipment change, clearance, unattended safety claim or real-goal completion. Preserve simulation isolation, deterministic replay, local settings, phone layout and existing qualified data. Test meaningful transitions and numerical correctness; keep lean CI and Grok independent review. Actual boat performance, routing/land coverage, provider permissions, Pi/phone performance and operational commissioning require separate qualification. Owner approves this product direction, not a particular routing algorithm, finished UI or operational release.
