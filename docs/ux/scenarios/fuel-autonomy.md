# UX-02.3 extension — Fuel autonomy and resource-aware passage planning

2026-12-29 · Exploratory owner direction. Fuel is a top resource concern alongside freshwater and, in the owner's cruising experience, can be harder to replenish. Extend [freshwater autonomy](freshwater-autonomy.md), [cruising intent](cruising-intent.md) and [anchor outlook](anchor-weather-energy.md). No production implementation, new providers or equipment purchases authorized.

## Experience intent
Understand how much usable fuel remains, what it enables, how long it may last under different operating patterns, where reliable replenishment is available, and how to combine a refuel stop with a weather opportunity and strategic progress. Fuel is both a constraint on passage planning and an opportunity to use available capability when the skipper values schedule or flexibility. Unlike water, propulsion fuel demand is strongly dependent on the selected passage and sailing/motoring strategy. Low consumption while anchored is not evidence of sufficient cruising range.

## Primary experience
Keep the at-anchor home minimal. Show fuel when relevant: estimated remaining usable litres, engine endurance at stated operating point if qualified, material implications for intended passages, and a combined opportunity if one exists. If plentiful and no upcoming need, ordinary fuel details remain on demand. Example: "Fuel is becoming limiting for longer motoring legs. Tomorrow's eastbound weather window is worth exploring with a fuel stop." If water also needs replenishment, combine both services into the same candidate rather than competing cards. A fuel station listing does not establish access or a suitable passage. Where no qualified option exists, identify the gap and need to investigate alternatives; do not make a departure recommendation based solely on a resource concern.

## Fuel model and evidence
Track usable inventory per tank, unusable volume, measurement time/quality, refill and transfer events, reserve selected by skipper, and fuel type. Distinguish tank reading from inferred consumption; use calibrated sensor or manual records initially. Learn engine fuel burn against RPM/load and through-water speed when trustworthy observations exist; account for auxiliary diesel loads such as heating or generator if fitted. Treat adverse seas, fouling, maneuvering, wind/current and delays as uncertainties affecting burn or speed/elapsed time. Engine hours to planning reserve = max(0, usable litres minus reserve) divided by qualified burn rate at specified operating point. Distance is conditional on speed over ground and route assumptions, not a universal range. Missing or zero burn does not establish infinite endurance. Preserve emergency/manoeuvring reserve and uncertainty; planning reserve is not a guarantee or physical limit. Never recommend consuming an emergency reserve to meet a schedule. Do not silently disable engine availability or safety-related loads; no engine control.

## Destination knowledge
Search for actual fuel facilities (marine diesel, fuel berth, service quay, marina or other practical verified source), not just any marina. Retain fuel type, evidence/source date, hours/season, access restrictions, berth/depth/approach, payment and availability for the planned visit, and contact/confirmation where available. Distinguish unknown, listed and confirmed for intended visit, exactly as with freshwater. A marina may have water but no diesel. Offline cached evidence can become stale; label it. No assumption of available fuel, automatic booking, or invented facility. Compare local/earlier refill, replenishment as part of a strategic leg, or waiting if constraints permit; allow a detour or alternate destination when useful. Planned refills do not increase actual inventory until confirmed.

## Bidirectional integration with Voyage
Resource context informs candidate destination generation AND route evaluation. Each candidate estimates propulsion hours, consumption at relevant operating points, other diesel demand, waiting/arrival margin and fuel remaining at arrival before refuel; use a higher-burn/delay scenario where supported. Feasibility gates: navigation, weather/shelter, vessel/crew and engine availability, arrival, reserve and evidence. Unknown inputs stay unknown, never treated as sufficient. Use both actual inventory and planned consumption before any replenishment; confirmed accessible supply and hypothetical post-refill balance separate.
- Low usable fuel / uncertain supply: prioritize sailing-friendly windows, routes with low expected motoring, shorter feasible legs or earlier replenishment. A low-fuel preference is not a prohibition against needed engine use.
- Ample fuel / important schedule: if skipper prefers, compare a motor-sailing or motoring-assisted candidate that materially improves timing, comfort or exposure. Do not equate full tanks with permission to motor or a reason to burn fuel unnecessarily.
- Flexible cruising: favor enjoyable sailing and lower fuel use where appropriate, keep alternate objectives explicit.
- Fuel replenishment can alter optimal destination and staging location. Don't merely append a fuel stop after selecting the route.
- The skipper can review the temporary passage-specific tradeoff (sail-first, balanced, time-priority), its basis and estimated fuel/time effect, without re-entering permanent vessel data. Never silently change stored preferences, hard limits, confirmed plans or cruising intent. Existing independent alarms and explicit passage lifecycle remain unchanged.

## Fictional comparison for UX
At anchor: usable diesel 45 L, planning reserve 15 L; illustrative propulsion consumption 2.5 L/h, higher case 3.5 L/h, other loads assumed zero (explicitly fictional, not vessel measurements). Engine endurance to reserve 12 h central / 8.6 h higher burn. Next weather window and eastbound strategic direction are hypothetical; no real facility/route assessment.
| Candidate | Expected engine hours | Central arrival fuel | Higher burn arrival fuel | Example service evidence |
| --- | ---: | ---: | ---: | --- |
| Local dedicated refill | 2 | 40 L | 38 L | Listed diesel, access unconfirmed |
| Eastbound sail-first leg | 3 | 37.5 L | 34.5 L | Listed diesel + water, access unconfirmed |
| Faster motoring-assisted leg | 10 | 20 L | 10 L | Same hypothetical listed services, access unconfirmed |
At 45 L, the faster option's higher-burn case breaches reserve even before any additional delay. Surface that tradeoff and do not call it feasible. At 100 L usable, the same example leaves 75 / 65 L, allowing the skipper to consider whether time savings justify fuel use when route, weather and all other constraints permit. No specific ETA benefit established; compare only when routing can support it. No refill included in arrival fuel. Round display only.

## Acceptance examples
1. At anchor, normal fuel inventory does not demand attention; when fuel becomes limiting, combine fuel/water and weather opportunity with strategic goal. Listed service remains unconfirmed.
2. With same candidate route evidence and lower inventory, motoring-heavy option exposes reserve breach; sail-first or earlier refill becomes more relevant, without declaring any route safe.
3. Full tanks + time priority may increase relevance of motoring-assisted option; show marginal fuel and supported time benefit; safety and reserve gates remain.
4. Unknown burn/inventory/service produces explicit limitations; do not fabricate days, miles or marina availability. Missing forecast prevents unsupported directional opportunity.
5. Exploring does not alter current plan or preferences. Refill confirmation updates inventory; weather/route changes trigger reassessment, not automatic route activation.
6. Keep minimal primary experience and supporting fuel calculations/assumptions on demand; no standalone dashboard requirement. Reuse shared resource and opportunity model rather than creating duplicate fuel-specific planning stack.

Status: exploratory design addition; no new standalone prototype needed for this small extension yet. Include in future combined resource/opportunity reference and passage option comparison.
