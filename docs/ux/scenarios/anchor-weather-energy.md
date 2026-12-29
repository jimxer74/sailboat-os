# UX-02.1 — Life at anchor: weather, shelter, opportunities and energy

2026-12-29 · Exploratory, owner input from UX discussion. No implementation approval. Companion reference: [interactive outlook](../reference-designs/anchor-outlook.html). Extends [at-anchor scenarios](at-anchor.md), does not replace them.

## Design intent
The skipper wants to know what today, tomorrow and the next few days feel like; how long the current location is likely to remain protected; what sailing opportunities are developing (including direction and timing); and how energy reserves will last. Weather is both a concern and an opportunity and affects generation and consumption. Solar is the primary at-anchor energy source in the owner's operating context. A sunny day can still be a day to conserve energy when low production is expected later. Do not organize these as disconnected dashboards.

A quiet anchorage home should be concise and useful even without a voyage intention. The primary view is an outlook, not an instrument panel or compulsory checklist. A materially changing condition or reserve constraint becomes a prominent decision. If the owner selects an opportunity, retain location and preferences and pass a draft time window/direction to Voyage, without implying a route exists or activating a passage. Keep routine values and charts optional, independent alarms visible through their existing path.

## Primary hierarchy (hypothesis)
1. Compact context: at anchor, location, current intent, forecast freshness/critical gaps.
2. Three-day weather strip (extend to 5 days when useful): recognizable sun/cloud/rain icons, temperature optionally, wind direction/range, wave height or qualitative conditions. Show material gusts, rain/storm warnings, wind shifts or exposure change directly when relevant; avoid daily averages that hide hazardous hours. Waves outside the bay are not local anchorage wave estimates. Tap day → hourly weather and evidence, not a new dashboard.
3. Anchorage outlook: expected shelter interval or unknown, first material change, direction and review timeframe. Never a safe-until certificate. Show observed/forecast distinction and whether protection is skipper-entered, chart-derived proxy or unassessed. If incomplete, explicitly state limitation instead of a green bar.
4. Sailing opportunity: only contextual, optional, bounded direction/time and why; no invented destinations, routes or feasible passage claims. Select → draft exploration, retain context; back returns to same outlook. Suppress optional opportunities when critical evidence missing or an urgent concern competes.
5. Energy outlook: current usable house reserve, expected net direction, low-production days, reserve crossing or uncertainty, one practical adjustment with effect. A forecast is conditional on staying, the chosen usage pattern and charging assumptions; not a reason to remain in an exposed anchorage.
6. On demand: hourly weather, wind gusts/direction, waves/period/direction, forecast provenance and change history; shelter evidence; solar generation/consumption/SoC trajectory and scenario assumptions; route exploration. Material risks and unknowns stay primary.

## Energy decision model
Separate measured SoC, usable capacity, physical/BMS limits, skipper planning reserve, forecast generation and estimated consumption. Start with a simple deterministic energy balance in Wh/kWh, not nominal Ah without voltage. Account for solar irradiance/cloud cover/daylight, orientation/shading, installed array, MPPT/system losses, observed production and weather uncertainty; optional wind/engine/shore charging only when evidence and operating intent support it. Baseline loads: refrigeration, instruments/anchor watch, pumps, lighting, network and essential loads. Discretionary examples: induction hob, inverter loads, watermaker, charging devices. Distinguish DC and AC (inverter losses included), power limits vs energy, actual load vs planned use. Never propose disabling safety-critical loads, assume cooking alternatives exist, or automatically control equipment. User can correct estimates and model assumptions, choose a reserve and explore options without committing. A low-energy recommendation must remain subordinate to immediate safety and anchorage concerns.

Use future cumulative balance rather than instantaneous SoC. Compute reserve crossing using time-resolved forecast for real implementations, distinguish early warning, end-of-day estimates, uncertain forecast, missing data, full-bank clipping and unmodeled load. Report range/scenarios rather than false precision; no unsupported "N days remaining." Do not equate 40% example reserve with verified battery limit. If present energy evidence or weather unavailable, distinguish current measured state from unassessed future, do not manufacture a consumption allowance. Preserve physical energy bounds and equipment protections.

## Fictional coherent reference fixture
Illustrative day labels only; not a real forecast for Ithaca. Skipper-described hypothetical shelter from W/NW; southern exposure not assessed. Today W 6–12 kn, 27°C sunny, offshore Hs 0.3 m; tomorrow W→SW 8–16 kn, 25°C increasing cloud, Hs 0.5 m, westerly afternoon before later shift; day 3 S 15–24 kn, 22°C rain/cloud, Hs 1.2 m. Hs values are offshore examples, not predicted at anchor. Potential shelter deterioration tomorrow evening; swell/holding/tide/obstructions unassessed. Opportunity eastbound tomorrow afternoon, only a directional screening idea, no route calculation. Gusts day 3 up to 30 kn (show in supporting view or summary if relevant). No departure selected.

Energy: example 5.12 kWh usable capacity, initial 80% (4.096 kWh), 40% planning reserve (2.048 kWh). Baseline 1.4 kWh/day including essential and routine loads, excludes optional cooking. Solar after losses 2.00, 0.45, 0.35 kWh/day. No other charging assumed. Each extra induction meal today costs 0.60 kWh battery-side; no additional induction on following days in this comparison. EOD recurrence clamp to [0,5.12] kWh, round display only. Base no meal EOD 92/73/53%; one meal 80/61/41%; two meals 68/50/29%. Lower solar case (0.25/0.15 instead of 0.45/0.35): day 3 45/33/21%. Not a statistical interval or exact SOC prediction. With one meal, central estimate just above reserve but lower-solar scenario below: little margin. Two meals central estimate falls below; conserving today improves flexibility. Show this is a conditional what-if, not an instruction to change cooking or reduce essential loads. If staying at anchor becomes unsuitable, reassess energy for new plan.

## Interaction storyboard
- Quiet breakfast: outlook, clear sheltered-through estimate with caveat, opportunity and energy outlook. No mandatory task.
- Tap tomorrow: reveal hourly wind shift and relevant waves/period/forecast source/age, then collapse.
- Tap energy: display predicted SoC trajectory and solar vs demand; switch 0/1/2 additional meals and lower-solar what-if, updated reserve margin. Default baseline/assumptions explicitly labeled; no persisted action.
- Tap eastbound window: draft time/direction retained, explore using Voyage later, no routes falsely presented.
- New forecast: revise outlook, consolidate linked change (shelter, opportunity, solar), preserve known limitations. If unavailable, no invented forecast, shelter or generation projection; measured current battery can remain separately labeled. Urgent independent alerts never hidden.

## Acceptance examples
- Default UI communicates today/tomorrow/day 3, shelter review, opportunity and energy implication without requiring detailed charts. Day strip should work on phone without horizontal scrolling.
- Offshore waves clearly distinguished from local shelter. Material uncertainty and forecast deterioration visible before expansion. No "safe until" guarantee.
- One/two/no extra meals update end-of-day trajectories and reserve implications consistently. Lower-solar sensitivity updates generation and outcome, not baseline demand. Show reserve and whether central vs sensitivity crosses it. No fabricated time-of-day crossing.
- Energy calculation conditional on staying; weather exposure cannot be overridden by favorable energy. Keep essential loads outside discretionary slider. No automatic action, network or data persistence.
- Degraded weather hides unsupported opportunity and forecast-derived energy outlook, not current example battery. Explain independent weather review.
- Progressive disclosure, back/close, keyboard and phone readability; preserve decision context. Exact wording/layout remains exploratory. Review user comprehension before adopting design.

## Strategic context extension (UX-02.2)
A persistent [cruising intent](cruising-intent.md) can make a favorable weather window particularly relevant to the broader cruising aim. The at-anchor view remains useful without it. Goal relevance never overrides shelter, safety, rest or evidence limitations. Opportunity exploration retains the goal and tentative direction/time without committing a passage.

## Crew activity extension (UX-02.4)
An optional [dinner ashore](crew-shore-opportunities.md) can avoid discretionary induction consumption ahead of cloudy days while supporting crew enjoyment. Show the conditional energy effect and practical/weather limitations, not a compulsory lifestyle recommendation. Keep essential loads unchanged.

## Local severe weather and response readiness (UX-05.3)
See [anchoring and changing exposure](anchoring-settlement-and-convective-risk.md). Prevailing weather and shelter outlook are not complete coverage of convective events; crew location, return options, adjacent yachts, monitoring/communication limitations and changing exposure affect the relevance of shore activities. No forecast or quiet alarm establishes unattended safety.
