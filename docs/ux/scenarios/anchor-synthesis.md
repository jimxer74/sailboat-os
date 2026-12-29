# UX-02.5 — Integrated life at anchor: contextual intelligence exploration

2026-12-29 · Exploratory. Owner agrees to consolidate the anchor experience and explicitly clarifies that anecdotes and use cases are discovery probes, not a feature list or automatic backlog. Do not select technical architecture prematurely. Explore whether AI can flexibly orchestrate interconnected concerns, opportunities and intentions over trustworthy deterministic evidence. This document and [integrated reference](../reference-designs/anchor-synthesis.html) are design experiments, not production requirements or an AI implementation.

## What the examples teach us
The previous experiments expose reusable concepts, not six separate products:
- Weather and energy: future conditions can change the consequences of today's choices even when present measurements are normal.
- Cruising intent: broad, persistent, flexible objectives give local opportunities meaning.
- Water and fuel: resource autonomy depends on future usage, availability of replenishment and arrival feasibility; fuel also depends on the route and motoring strategy.
- Dinner ashore: an enjoyable activity can also address a developing resource concern. Other equally valid activities or choices may do so.
- Anchorage protection and crew activity: whether an option is worth exploring depends on place, time, access, evidence and constraints; leaving the yacht unattended cannot be certified by a favorable forecast.
- An opportunity is not a commitment; concerns, opportunities, intentions and consequences can coexist, reinforce or compete.

The same relationships may produce novel suggestions not anticipated in a design scenario. They might also produce no suggestion. Do not implement one rule per anecdote, one widget per topic, or a bespoke restaurant recommender merely because the example exists.

## Logical knowledge landscape (not a technical schema)
| Shared concept | What we need to understand | Illustrative relationships |
| --- | --- | --- |
| Context | yacht location/physical state, time, crew and activities, capabilities | determines relevance and practical constraints |
| Intention | strategic aim, tentative tactical ideas, everyday interests, confirmed passage | gives meaning to an option; different levels persist independently |
| Evidence | measured, reported, predicted, listed, confirmed, unknown, freshness and scope | supports or limits a claim; does not become true when summarized |
| Resources | usable quantities, consumption, reserve, generation, replenishment | activities and routes change future balances |
| Environment | forecast/observed conditions, geography, shelter and changes | affects sailing, access, solar and exposure |
| Place / service / capability | location, service type, accessibility, availability evidence | enables replenishment or leisure if qualified |
| Concern | present or developing adverse implication or material unknown | may constrain alternatives; independent alarms are separate |
| Opportunity | favorable possibility, potential benefits and tradeoffs | can serve multiple intentions or address concerns |
| Alternative / consequence | what-if action, time horizon, effect and assumptions | compare action, waiting and doing nothing |

Example chains: cloud/irradiance → solar output → projected energy reserve → relevance of discretionary cooking choices. Weather + boat performance + geography → candidate sailing window; cruising intent + candidate destination + qualified services + expected arrival reserves → relevance of exploring a replenishment stop. Crew intention + shore access + forecast + shelter evidence → conditions for considering an activity. These are conceptual dependencies; no prescribed database, graph, API, model, event bus or new service.

## Candidate design hypothesis: constrained flexible synthesis
The owner wants to explore AI as a potentially non-deterministic orchestrator. Separate two kinds of responsibility without selecting the final architecture:
- Trustworthy foundation: source identity, data values, time, relationships and assumptions; deterministic critical calculations, qualified feasibility checks, operating constraints, resource arithmetic, explicit state transitions, independent alarms. Deterministic does not mean forecasts are certain or missing data are known.
- Flexible synthesis: interpret expressed intentions, discover associations, formulate one or several useful candidate opportunities, decide which ordinary information merits attention, explain tradeoffs and ask for missing details when necessary. Different useful suggestions or wording can be valid for the same context. AI may be a candidate for this role, not a mandatory implementation choice.
- Boundary: synthesis cannot invent facts, assert unqualified feasibility, weaken limits, suppress/delay material concerns or alarms, silently change user preferences/confirmed plans, execute actions, or override the skipper. Any new consequential numerical or route claim requires qualified evidence/calculation; unsupported ideas remain hypotheses to explore. Preserve distinction between proposed, assessed, confirmed and executed. Known material limitations remain visible. If synthesis is unavailable or unhelpful, essential status, deterministic warnings, specialist evidence and manual planning remain accessible.

Compare simple deterministic selection, AI-assisted synthesis and hybrids later against representative contexts. No model selection, prompt contract, orchestration algorithm, feature backlog, live provider, operational notification or authority change is approved here. The lab demonstrates possible presentations using authored examples, not an actual LLM or evaluation of AI performance.

## Integrated fictional context
Anchored near an unnamed town, no departure committed, flexible aim towards Ionian; crew might enjoy dinner ashore but has not committed. Today sunny; two lower-solar days follow. Hypothetical later wind shift may affect shelter tomorrow evening; actual local protection and shore/return access not established. Water 105 L, 30 L/day, 30 L reserve → 2.5 days to reserve (1.875 days in 40 L/day sensitivity). Diesel 45 L, planning reserve 15 L, 2.5 L/h baseline or 3.5 L/h higher burn → 12 / 8.6 engine hours to reserve at those operating points, not remaining calendar days. Possible eastbound window tomorrow afternoon; route, actual progress, arrival and fuel/water access unassessed. Current example energy 80%; see UX-02.1 energy fixture. One additional induction dinner today uses 0.6 kWh; avoiding it yields day-3 central 53% vs 41%, lower-solar 45% vs 33%, excluding other activity energy. All values fictional, not vessel measurements. No real location, chart, venue or operational recommendation.

## UX exploration
One compact, stable home experience. Keep context, concise weather, material review needs and relevant evidence gaps visible. Optional suggestions can combine multiple domains without adding separate permanent cards. Access raw/supporting evidence independently of synthesis. Try alternative authored presentations of the same situation:
A. Focus on an evening ashore as an optional way to preserve energy, with a separate visible tomorrow shelter/resource review.
B. Focus on exploring tomorrow's eastbound window with a possible fuel/water stop, and mention discretionary energy in the supporting outlook.
C. A quiet/no-extra-suggestion view when the user has not asked for opportunities or when nothing useful can be supported. Material concerns remain visible.
These are examples, not outputs to match verbatim or mandatory ranking. No proposed option is a safe passage, safe unattended anchorage, verified marina service or restaurant booking. Change context to deteriorating shelter or missing forecast; unsupported opportunities must not continue as if current. Change crew preference to cooking aboard; a fixed dinner recommendation should not persist. Keep decisions reversible; exploration does not commit anything.

## Learning questions and review
- Does the primary view feel like a useful briefing, or another dashboard?
- Can the skipper identify what needs attention without reading the whole evidence base? Does the optional suggestion feel relevant and proportionate?
- What minimum facts, relationships and qualified analyses would be needed to support new combinations? Which are unavailable or unnecessary?
- Can multiple sensible suggestions be accepted with the same facts, without allowing material omissions, unsupported claims or changes in authority?
- What should remain visible with no synthesis, missing data or conflicting intentions? Which communication should be passive vs proactive?
- Which reusable capabilities emerge repeatedly across operational states? Only then decide whether a product feature, UX pattern, data foundation or technical experiment is justified.

Use scenarios to test outcomes and boundaries, not exact optional wording. For a future approved implementation, evaluate traceability, constraint adherence, graceful abstention, relevance, cognitive load, stable interactions and actual app experience. Do not treat this reference as approved production behavior. Continue exploring other operational states and revisit the common concepts before architectural commitment.
