# SailboatOS — Proactive Weather Intelligence and Weather Watchkeeping

**29 December 2026 alignment:** WC-01–05 and the simulated active-passage manual forecast check are merged source; this broader continuous weather-watch design remains proposed. Reuse the shared weather service and plan revisions, including saved comparison/coverage semantics; no new acquisition or polling authority. First contextual slices should support a qualified location/stay outlook or material-change review, with explicit intent and evidence validity. Keep forecast vintages separate from observations and simulation truth; no absence of warning interpreted as safety. Design for analytical corroboration and direct evidence access in the clean-slate contextual UI while retaining existing planner/tools. Use ROADMAP and [simulation](simulation-and-validation.md) for selected slices.

**Shared acquisition/cache dependency (28 December 2026):** [Weather caching and quota management](weather-cache-and-quota-management.md) defines WC-01–05, persistent validated snapshots, compatible cell reuse, provenance and quota controls. Reuse this foundation for forecast history/location watch; no independent weather downloader or automatic polling authorization.

**Route watch integration:** [Voyage Lifecycle Management](voyage-lifecycle-management.md) supplies the confirmed active route/revision and remaining intent, or explicitly selected future passage. Weather changes can trigger proposed reassessment, never implicit activation or route replacement. Location watch remains available without an active passage.

**Date:** 18 December 2026  
**Status:** Proposed product and functional design; not implemented or operationally validated.  
**Scope:** Cross-cutting capability across Voyage, First Mate, Watchkeeper, Engineer and Cruising Companion.  
**Authority:** [Product vision](../../VISION.md), [roadmap](../../ROADMAP.md), [agent coordination](../../AGENTS.md). No new delivery dates, agent ownership or vessel-control authority.

## 1. Owner insight and product objective

The skipper's weather workload persists throughout cruising: underway, at anchor, in a marina and while ashore. Repeatedly examining weather apps, local forecasts and warnings for the next few hours, days or weeks consumes mental energy, even when the yacht is stationary. Weather changes are particularly demanding; thunderstorms are especially troublesome because they can develop unexpectedly and offer little preparation time.

The central problem is not a lack of forecasts but the effort of continuously gathering, comparing and interpreting them, noticing significant changes and deciding when preparation or a change of plan is warranted. SailboatOS should provide persistent, contextual weather awareness rather than another weather dashboard. The system should reduce avoidable monitoring effort while the skipper retains decisions, independent weather awareness, seamanship and proper lookout.

**Product promise:** Tell the skipper what has changed, why it matters to this yacht and its intentions, when it may matter, what options or preparations deserve review, and how uncertain or incomplete the evidence is. Do not equate quiet notifications with safe conditions.

## 2. Functional scope and operating contexts

| Context | Questions to answer |
| --- | --- |
| At anchor | Will a wind shift, gusts, swell, tide or storm make this location less suitable? When should alternatives be reviewed? |
| Marina / moored | Will changing wind exposure, surge or water level warrant checking moorings, fenders or shore arrangements? |
| Ashore | Has weather or vessel status materially changed? Is remote monitoring still connected? Is returning to the yacht worth considering? |
| Underway | Have forecast conditions along the planned track changed? Are preparation, sail plan or route alternatives worth reviewing? |
| Departure planning | Has a preferred weather window improved, moved, shortened or disappeared? |
| Long-term cruising | Which potential destinations and windows deserve further investigation, and what is too uncertain to plan yet? |
| Overnight | What expected deterioration or emerging hazard needs attention, without implying that alerts replace lookout or supervision? |

Monitoring should work without an active voyage. Start with skipper-confirmed location/context and standing intentions; later suggest context using verified vessel evidence. Distinguish current location, candidate anchorage, destination, route corridor and hypothetical scenarios.

## 3. Time horizons

| Horizon (indicative) | Focus |
| --- | --- |
| Now to 2 h | Observed convection, lightning, squalls, gusts and rapid changes |
| 2–12 h | Fronts, wind shifts, anchorage exposure, preparation lead times |
| 12–48 h | Overnight outlook, departure/arrival and tactical alternatives |
| 2–7 days | Weather windows, entire passage conditions and opportunity loss |
| 7–14+ days | Broad patterns, ensemble spread and low-confidence strategic planning |

Use actual source coverage and validity rather than promising every horizon. Schedule updates within source cadence, connectivity, licensing and energy constraints. Adaptive polling should increase when supported and useful, not imply continuous fresh observations. Long-range deterministic forecasts do not justify precise commitments.

## 4. Forecast evolution and meaningful change

Persist immutable forecast runs (or compact comparable samples) rather than silently replacing previous values. Retain provider, model, issue time if available, retrieval time, validity interval, geography, variables, units, ensemble member and quality. Unknown model issue time remains unknown. Compare the same valid time and geographical location or consistently sampled route across runs; do not confuse passage of time, changing model grids or yacht movement with forecast revision.

Detect significant changes in mean wind, gusts, direction (circular difference), wave height, period and direction, precipitation, pressure, official warnings and window feasibility. Track repeated deterioration, disagreement among models, forecast/observed residuals, threshold crossings and changes in decision deadlines. Use configurable deterministic thresholds, hysteresis, deduplication and explicit withdrawal. Do not extrapolate a trend as certainty or combine incomparable runs.

Illustration: successive forecasts of tomorrow evening's gusts rise from 17 to 39 kn. A useful advisory describes the +22 kn revision, changed exposure and uncertainty, rather than merely showing 39 kn. Values are examples, not defaults or observed conditions.

## 5. Thunderstorm and squall watch

Treat convection as its own high-value research and validation stream, separate from ordinary wind forecast monitoring. Investigate short-range nowcasting using meteorological radar, lightning observations, satellite imagery, official warnings and available instability/shear forecasts (CAPE, CIN, wind shear). Onboard pressure, wind and optional future cameras may contribute local evidence but cannot establish absence of danger. No provider, API access, geographical coverage or forecast accuracy is assumed.

Candidate processing: ingest time-stamped observations; validate age and coverage; associate cells across frames; estimate motion and growth with uncertainty; detect new development and nearby lightning; intersect uncertain storm exposure with current position or route; issue bounded evidence-based advisories. Cell splits, merges, changes of direction, gust fronts, outflows and local initiation limit simple extrapolation. Lightning and wind threats can extend outside radar precipitation. Do not infer safety from no echoes or no lightning detections.

Illustrative advisory: developing cell southwest of anchorage, observed 24 NM away, possible exposure in 40–70 min, high track uncertainty. Present evidence time, coverage, relevant official warnings and a link to the reviewed vessel preparation checklist. These numbers are fictional and not validated estimates. The system must not invent an arrival time when evidence is insufficient or imply a guaranteed preparation interval.

The current HR38 Raymarine Quantum Wi-Fi-only connection to Axiom is independent: never join, intercept or bridge it. It is not a supported weather or marine radar feed for SailboatOS. Meteorological radar refers to external weather observations, not the yacht radar. No offline storm tracking is promised.

## 6. Anchorage weather guardian

Complement, never replace, the existing independent anchor watch. Evaluate candidate exposure using verified or explicitly assumed shelter by wind direction, fetch, swell, wave period, tide/depth, swinging room, seabed information, chain scope and nearby hazards. Use the Digital Twin and user-confirmed anchoring details when available. Model confidence must reflect resolution of coastline, depth and shelter data; absence of chart hazards is not proof of safe anchoring.

Consider both current conditions and future changes. A sheltered anchorage under northerly wind may become exposed following a southerly shift. Relocation feasibility should consider preparation duration, daylight, travel time, crew and resource availability, route/weather coverage, arrival conditions and conservative uncertainty. Show a review deadline or a range when supportable, not an instruction to relocate or assurance that relocation is possible. Keep reactive anchor alarms independent of forecasts, external data, AI and guardian service.

## 7. Marina and shore leave

Provide explicitly enabled berth/anchor monitoring and optional remote notification. Combine forecast changes with available position, anchor watch, power, battery and bilge status through existing verified adapters. A remote message must distinguish forecast risk from actual vessel alarms, identify telemetry age, and report unknown vessel state when connectivity is lost.

Remote delivery is optional and separately designed: owner-approved recipients, minimal disclosed position/status, encrypted authenticated channel, delivery state and expiry, explicit opt-in and revocation. No remote control, automatic distress transmission or guarantee of remote coverage. Consider communication and energy costs; local operation must remain independent. Do not present an undelivered or stale notification as acknowledged or resolved.

## 8. Standing weather-window discovery

Allow the skipper to declare an intention (destination or candidates, date range, crew preferences, comfort and hard constraints, acceptable motoring, daylight arrival). Reuse the Voyage Intelligence engine and validated contracts rather than duplicate routing. Re-evaluate candidate departure times and alternatives as weather runs arrive, only within supported forecast and route coverage. Consider actual yacht performance where calibrated; label assumptions elsewhere.

Rank feasible options transparently. Show why a window improved or deteriorated, whether it shifted or shortened, and which constraints caused the change. Assess opportunity loss: postponement could remove a favorable window and create a longer wait. Distinguish candidate suitability from a probability of safety. Hard limits cannot be offset by comfort or convenience scores. Missing weather coverage cannot count as passed constraints. Skipper decides departure; no automatic route export or steering.

## 9. Attention management and UX

Use the [shared decision timeline and attention policy](watchkeeper-human-interface.md) rather than a separate notification manager. Weather owns forecast/change evidence, source severity and eligibility/withdrawal; shared attention owns presentation, deduplication and reminders. Default to a concise daily outlook plus material-change advisories; allow on-demand review and context-specific settings. Distinguish information, awareness, advisory and urgent weather warning from independent deterministic alarms. Retain source severity for official warnings. Quiet modes and coalescing must never delay or suppress independent alarms. Acknowledgement is not resolution. Re-alert on significant escalation or explicitly configured review policy; show expiry and withdrawal with rationale.

Each advisory should provide: change versus previous assessment; affected location/activity and expected exposure interval; evidence source/age/coverage; why it matters; options or approved preparation reference; confidence/assumptions; next review time when supported. Use plain deterministic fallback if optional AI is unavailable. Avoid claiming all clear; show a separate monitoring-health state.

Suggested UX: unified weather watch home card, change timeline, next weather window, anchorage exposure outlook, official warnings and a clear last successful update/coverage indicator. Use accessible presentation, not color alone. Design for a brief glance and minimal interaction, including night mode and skipper-controlled notification routing.

## 10. Architecture and data contracts

Reuse existing [weather source research](../weather-data-sources.md), [current Voyage implementation and weather paths](voyage-implementation-status.md), [First Mate](intelligent-first-mate-design.md), [Yacht Digital Twin](yacht-digital-twin-design.md) and [Risk, Resilience and Emergency Intelligence](risk-resilience-emergency-intelligence.md).

```mermaid
flowchart TD
  F[External forecast and warning adapters] --> Q[Weather quality and provenance]
  OBS[Weather observations and verified Signal K inputs] --> Q
  Q --> H[Versioned weather history and cache]
  H --> W[Deterministic change and exposure evaluation]
  T[Digital Twin and confirmed context] --> W
  W --> V[Voyage Intelligence: window evaluation]
  W --> R[Risk Intelligence and anchorage assessment]
  W --> D[Shared decision and attention policy]
  V --> D
  R --> D
  W --> FM[First Mate intent and tasks]
  FM --> D
  D --> UI[Shared timeline / contextual briefs / approved delivery]
  SK[Signal K] --> AL[Independent local alarms]
```

Arrows are data flows only. This is a proposed logical service, not a required fleet of microservices. Use small pure TypeScript evaluators and read-only adapters under [AGENTS.md](../../AGENTS.md). Reuse Voyage acquisition/cache and E08 forecast history; one owner-selected end-to-end task at a time, with focused independent review for material shared contracts. See the [shared architecture](../../ARCHITECTURE.md#shared-intelligence-architecture--22-december-2026). Preserve existing storage/cache contracts or extend additively. Keep the existing safety alarm engine independent.

Proposed entities:
- WeatherSnapshot: source/model/run ID, issue/retrieval time, valid times, geographic coverage, variables, units, uncertainty and provenance.
- WeatherObservation: timestamp, position or area, value, quality, coverage and source.
- WatchIntent: location/route revision, operational context, time horizon, confirmed constraints, optional review preferences.
- ChangeEvent: stable identity, compared snapshots, magnitude, thresholds, affected time/location, significance and limitations.
- WeatherAdvisory: context revision, evidence references, exposure interval if supportable, priority, recommended review, confidence limitations, expiry and lifecycle.
- MonitoringHealth: per-source age, coverage, last successful retrieval, expected cadence, errors, connectivity, delivery status.

Use UTC internally; display local time with zone. Normalize units and directional references; keep forecasts, observations, simulated fixtures and estimates distinct. Support deterministic replay, explicit clock injection, idempotent evaluation, bounded retention, atomic persistence and restart revalidation. AI may explain verified outputs or retrieve approved checklists; never invent forecasts, suppress warnings, perform critical calculations or improvise emergency procedures.

## 11. Offline and degraded operation

Full connectivity may support external forecasts, warnings, radar and lightning where available. Limited satellite bandwidth should favor compact prioritized updates, warnings and selected regional data over heavy imagery. Intermittent connectivity supports opportunistic updates and cached evaluation. Completely offline: local instruments, supported cached data and independent local alarms only; remote alerts and fresh external nowcasts unavailable.

Define source-specific freshness and coverage rules. An expired forecast cannot be presented as current; loss of position invalidates location-dependent evaluation; stale remote vessel state is unknown. Show data acquisition failure and missed updates, not a false calm status. No mandatory external dependency for core operations. Weather services must not block or degrade independent alarms through resource exhaustion. Preserve physical chartplotter and radar, official weather services and independent means of receiving maritime weather warnings.

## 12. Phased design priorities (not delivery commitments)

| Slice | Proposed capability | Gate |
| --- | --- | --- |
| W0 | Inventory existing weather contracts, caches and provenance | Reuse current Voyage status and E08; no duplicate implementation |
| W1 | Persistent comparable forecast snapshots, location watch, change evaluation, simple briefs | Bench replay, freshness, missing data, restart and offline tests |
| W2 | Standing departure intentions, window-change alerts, official warnings and basic exposure review | Validated voyage contracts, coverage and warning attribution |
| W3 | Meteorological radar/lightning nowcast prototype and improved anchorage context | Verified source availability, retrospective storm replay, missed/false alert assessment |
| W4 | Marina/shore leave notifications, bandwidth-aware offshore updates | Explicit opt-in, delivery/failure tests, energy and privacy review |
| W5 | Yacht-specific exposure/comfort models, optional AI explanations and personalization | Representative measured data, conservative review and operational validation |

Weather change monitoring and thunderstorm preparedness are high product priorities grounded in owner experience. Investigate source availability and archived storm fixtures early; no guarantee of successful nowcast skill. Protect foundation stabilization through May 2027 and June 2027 earliest onboard commissioning. New work requires owner selection and capacity after current integration, following the prioritized engineering backlog. MVP requires neither new hardware nor an LLM.

## 13. Acceptance scenarios and metrics

| ID | Scenario | Expected behaviour |
| --- | --- | --- |
| WX-01 | Same valid time, materially higher gust forecast | Evidence-linked change advisory |
| WX-02 | Wind direction crosses north (359 to 1 degrees) | Correct small circular difference |
| WX-03 | Mismatched or unknown model issue / coverage | Explicit comparability limitation |
| WX-04 | Stale weather, no connectivity | Degraded monitoring; no all-clear; local alarms continue |
| WX-05 | Restart or duplicate/out-of-order updates | Stable identities, correct revalidation, no duplicate nuisance |
| WX-06 | Forecast window moves earlier or vanishes | Explain change and affected constraints |
| WX-07 | New wind direction exposes anchorage | Conditional exposure review; no safety certification |
| WX-08 | New or intensifying storm, split/merge, missing radar frame | Evidence-limited advisory or unknown; no unjustified ETA |
| WX-09 | Official warning escalates | Preserve source severity and relevant context |
| WX-10 | GPS or telemetry lost while ashore | Unknown vessel position/status, not normal |
| WX-11 | Remote delivery fails | Explicit delivery state; independent local monitoring intact |
| WX-12 | Weather service / AI crash or storage exhaustion | Independent alarms unaffected; explicit service failure |
| WX-13 | Simulated forecast replay | Clearly distinguished from operational evidence |
| WX-14 | Missing route forecast horizon | No fabricated feasible window or final ETA |
| WX-15 | Advice conflicts with lookout or established procedures | No instruction compromising watch; approved reference only |

Measure manual weather-check frequency and time, time to recognize material changes, advisory usefulness, false/nuisance notices, missed events, warning lead-time distributions, monitoring coverage and uptime, forecast comparison error, data usage, power and skipper-reported workload. Record denominators and unknowns. Assess storm detection and timing against archived observations and later supervised trials; retrospective performance does not establish operational reliability. Do not claim reduced risk or workload until measured. Keep implementation, bench verification, dockside and underway validation distinct.

## 14. Open decisions

Regional provider and licensing choices, update budgets, alert thresholds, local storage retention, official warning sources, exposure model assumptions, remote delivery design, weather intent UX, owner-selected implementation scope, and verification criteria for storm nowcasting require further review. No feature or control path is authorized by this specification alone.

The long-term ambition is a calm, persistent operating companion that reduces the need to repeatedly interrogate multiple weather apps, identifies threats and opportunities early when evidence permits, and helps the skipper remain focused on decisions rather than information collection.
