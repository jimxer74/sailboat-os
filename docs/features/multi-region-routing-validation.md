# Multi-region voyage routing validation

**Planning decision · 14 December 2026**

Use the Mediterranean, Baltic and Atlantic as permanent test regions. Keep the Ionian Sea as the primary development area. Run the same engine against contrasting environments to expose assumptions that work only in one geography. This document proposes future work. No new data coverage or ocean routing capability is implied.

## Starting point

The [current planner](../voyage-demo.md) uses detailed Ionian coastline, coarser worldwide land, a local projection, up to 300 NM of combined direct distance and up to five UTC dates. Forecast coverage can end earlier. The [reviewed Ionian suite](ionian-routing-benchmark-results.md) covers 16 cases in both directions. Its history includes the Lefkada channel detour and the effect of changing shore margins.

All work before boat access in June 2027 uses bench simulation, recorded data and explicit forecast downloads. Supervised onboard evaluation is a later milestone. Mapped geometry alone cannot establish navigability. Record independent evidence separately for shoreline, depth, clearance, restrictions and time-dependent access. Leave unsupported checks visibly unknown.

## Regional test catalogue

The named pairs describe candidate scenarios. Each needs exact, reviewed test points before it becomes a benchmark. They are not sailing instructions.

| Region | Candidate passages | What to test |
|---|---|---|
| Mediterranean | Preveza–Corfu, Lefkada–Meganisi, Corfu–Paxos | Coastal detours, narrow openings, harbour approaches, island alternatives and margin sensitivity |
| Mediterranean | Greece–Sicily, Greece–Croatia | Longer passages, departure timing, comfort and changes between coastal and open water |
| Baltic | Turku–Nauvo, Nauvo–Korppoo, Turku–Mariehamn | Dense islands, small rocks, fairway choices, depth coverage, narrow channels and search cost |
| Baltic | Hanko–Turku, Helsinki–Tallinn, Mariehamn–Stockholm | Coastal approaches, open crossings and transitions between archipelagos |
| Atlantic | Lagos–Madeira, Lisbon–Madeira, Madeira–Tenerife | Great-circle distance, offshore alternatives, departure windows and island approaches |
| Atlantic | Canary Islands–Cape Verde, Cape Verde–Barbados | Multi-day weather systems, current effects, forecast uncertainty, motor use, crew endurance and replanning |
| Synthetic | Adjustable channel, blocked bay, shifting weather front, data gap | Known solutions, impossible constraints, boundary conditions and missing evidence |

## Proposed benchmark targets

Count one scenario once, regardless of direction, repetitions or assertions. Include the existing Ionian cases in the Mediterranean total. Record planned and unsupported scenarios separately from executable results.

| Environment | Initial cases | Extended cases |
|---|---:|---:|
| Mediterranean | 50 | 200 |
| Baltic | 30 | 150 |
| Atlantic | 20 | 100 |
| Synthetic | 30 | 100 |
| **Total** | **130** | **550** |

## How to verify each change

1. **Freeze the inputs.** Store a case ID, region, exact coordinates, waypoint order, UTC window, vessel model, margin, limits, data versions, licence and expected outcome with supporting evidence. Start with the Ionian 5 kn uniform-weather control. Add timestamped weather and current replays. Keep regression runs offline and live checks separate.
2. **Test both directions where meaningful.** Repeat identical requests, perturb points near boundaries and vary margins. Directional weather and currents may legitimately produce different outcomes. Keep some cases out of algorithm tuning and report their results separately.
3. **Check every candidate.** Independently verify endpoint and waypoint order, segment crossings and clearance, continuous times, distance, deadline, weather limits and missing-data handling. Include expected rejections. An exhausted search does not prove a passage impossible.
4. **Report by region and scenario type.** Separate successful routes, correct rejections, unexpected failures, incorrect acceptances and unavailable coverage. Measure success among supported cases expected to route. Show the unsupported count beside it. A correct refusal at the 300 NM limit does not count as a successful Atlantic crossing.
5. **Compare route quality.** Record distance against a great-circle lower bound through required points, excessive turns, backtracking, geographic diversity, duration, exposure and motor hours. Compare against a reviewed feasible reference where available. A straight line across land is only a lower bound. Investigate large changes before setting thresholds.
6. **Measure performance.** Record cold and warm runs, median and 95th-percentile time, peak memory, device, software version and search budget. Report Windows and Raspberry Pi separately. Establish device budgets from measurements.
7. **Preserve history.** Run the supported suite after significant engine changes. Treat new hard-constraint violations and unexpected classifications as failures. Review changes in data and expected outcomes explicitly, retain the previous baseline and document the reason for each accepted change.

## Routing methods to evaluate

| Candidate | Evaluation question |
|---|---|
| Adaptive A* | Can local refinement retain narrow mapped openings while respecting margins and bounded computation? |
| Regional multi-objective search | Can the planner produce geographically distinct paths and compare timing, comfort and motor use under identical constraints? |
| Isochrone weather routing | Does expanding reachable positions at successive times improve offshore outcomes enough to justify the extra computation? |

Compare methods against the same inputs before deciding how to combine them. The intended user experience is one request from departure to arrival. A future Turku–Madeira test should exercise automatic transitions between archipelago, regional and ocean searches. Carry UTC time, vessel state, cumulative exposure, motor use and data quality across every transition. Recheck the joined route. Beyond forecast coverage, distinguish uncertainty and the need to replan from forecast-backed results.

## Development order

1. Define the shared case format, offline runner and regional report. Reproduce the existing Ionian outcomes before expanding.
2. Evaluate and package detailed Baltic and Atlantic coastal data, documenting coverage, provenance, redistribution terms and offline storage costs.
3. Establish initial regional baselines. Include unsupported long passages and missing data in the coverage report.
4. Research bathymetry, draught, under-keel clearance, fairways, exclusions, bridges and canal access. Document data gaps and licensing before integration.
5. Use Turku and Åland to improve archipelago search, then rerun the Mediterranean and synthetic controls.
6. Evaluate ocean-scale geometry, isochrones, multi-day departure selection, forecast horizons and rolling replanning against Atlantic cases.
7. Test combined routing across regional boundaries, including resource use and continuity of constraints.
8. Add AI explanations and recommendations grounded in evaluated alternatives. Keep deterministic checks authoritative and the skipper in control.

Codex owns the engine, benchmark framework and evidence records. Grok Build owns [planner usability and presentation](voyage-planning-ui-handover.md). Coordinate any new result fields through the existing handover.
