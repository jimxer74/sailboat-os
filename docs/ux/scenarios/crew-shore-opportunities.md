# UX-02.4 — Crew intentions and shore opportunities

2026-12-29 · Exploratory owner example. At anchor near a town with restaurants and bars; current battery reserve is adequate but several cloudy days are forecast; no weather-driven relocation currently identified. Dinner ashore might be enjoyable and avoid discretionary induction cooking today, preserving reserves for later. Extend [anchor weather and energy](anchor-weather-energy.md), [cruising intent](cruising-intent.md) and [freshwater autonomy](freshwater-autonomy.md). No actual restaurant search, booking, operational assessment or implementation authorization.

## Design intent
Support the experience of living and cruising, not merely operating the yacht. Combine crew interests and immediate intentions (dinner, town visit, swimming, hiking, rest) with weather, shelter, destination knowledge, resource forecasts and practical access. A positive opportunity can resolve an emerging resource concern without feeling like an austerity instruction. Eating aboard remains a valid choice. Do not optimize the crew's lifestyle around battery state alone.

## Context and decision
A crew may be at anchor with no passage planned, flexible strategic intent and a tentative evening ashore. Current energy can be adequate while future projected energy is limited; identify the consequence of a discretionary choice today. The proposition is conditional on staying in this anchorage, practical shore access and the crew's preference. A favorable forecast is not proof the yacht can be left unattended.

Relevant inputs:
- Crew: stated interests, planned activity/time, whether anyone remains aboard (unknown unless confirmed); do not infer fatigue, preferences or consent.
- Weather: current and forecast conditions for departure, activity and return, including wind shift, gusts, precipitation, daylight and material forecast changes.
- Anchorage: known exposure and uncertainty, skipper's assessment of holding, relevant local hazards, independent anchor watch availability/status, and communication coverage if ashore. Never claim unattended safety or that remote monitoring replaces supervision.
- Shore access: practical and permitted dinghy landing/transport, distance, return conditions, local restrictions; do not assume a nearby town is accessible just because it is close.
- Shore destination knowledge: nearby dining/other facilities, opening hours and source freshness, preferences, optional cost and access needs. Listed venue is not confirmed open or available; offline uncertainty stays visible.
- Resources: predicted solar, baseline and discretionary consumption, energy cost avoided by the alternative, any material additional tender fuel/charging/other resource use if supported. No assumption of onboard watermaker or that restaurant visit provides water/fuel replenishment.

## Primary experience
One optional, human-readable suggestion, only when context makes it relevant:
"An evening ashore? Enjoy dinner in the nearby town and save battery energy for the cloudy days ahead."
Secondary explanation: current batteries adequate; later generation expected to be low. Show material weather/shelter/shore-access unknowns next to the suggestion. Actions: explore shore options, inspect energy effect, dismiss/keep dinner aboard. Don't introduce a permanent restaurant panel or repeated prompts; no automatic booking, no change to passage or meal plan. If crew already selected an activity, support it rather than repeatedly proposing alternatives.

If anchorage exposure, return conditions, monitoring coverage or other material concerns warrant review, prioritize that concern over a leisure suggestion; if critical evidence missing, mark assessment incomplete and avoid saying the outing is suitable. The skipper independently decides whether leaving the boat is appropriate. Preserve independent alarms. Do not create operational notifications or new background weather acquisition from this design.

## Coherent fictional what-if
Reuse UX-02.1 energy fixture: 5.12 kWh usable example capacity, initial 80%, 40% planning reserve, baseline demand 1.4 kWh/day, solar 2.00/0.45/0.35 kWh/day (lower solar on later days 0.25/0.15). Assume one additional induction dinner today uses 0.60 kWh battery-side; no extra induction meals on days 2–3. Alternative dinner ashore avoids that 0.60 kWh before any additional activity energy, which is not modeled. Central day-3 projected battery 41% if cooking aboard vs 53% if avoiding the extra meal; lower-solar case 33% vs 45%. Difference about 12 percentage points, not a measured prediction. No claim that eating out is cheaper or always more efficient; other costs, travel and user preference matter. No real town, restaurant, access or weather evaluated.

## Storyboard and acceptance
1. At-anchor home shows brief forecast and resource implication; if shore access and relevant evidence support exploration, present one combined dining/energy opportunity without competing duplicate cards.
2. Tap "Why?" → compare cooking aboard vs ashore, see assumptions and uncertainty; essential loads unchanged. Tap "Explore ashore" → future destination/shore view, not a booked restaurant. Returning preserves anchor context.
3. Ample forecast energy or no crew interest → optional ordinary local activities or no suggestion, not a forced dinner recommendation. If user prefers cooking aboard, retain choice and update scenario only if appropriate.
4. Wind/return conditions deteriorate → show relevant review concern, suppress or withdraw unsupported leisure recommendation; do not infer that remaining at anchor is safe. Unknown weather or destination/access → no fabricated suitability or energy forecast.
5. Existing strategic intent and selected passage remain intact. Distinguish leisure activity from navigation commitment. No route, restaurant availability, pricing, shore safety or energy assessment is claimed from fictional fixture.

Design pattern: **lifestyle opportunity intelligence** — a crew-relevant enjoyable activity may simultaneously improve resource autonomy, exploit suitable weather and fit the cruising rhythm. Concerns, opportunities and intentions are correlated, not separate dashboards. Include this scenario in the future combined at-anchor experience prototype rather than creating another isolated production feature.
