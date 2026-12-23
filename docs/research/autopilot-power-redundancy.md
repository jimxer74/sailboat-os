# Independent autopilot power and steering resilience — HR38

23 December 2026 · Owner-proposed electrical resilience concept. Design research and roadmap entry only; not an installation drawing, equipment order, change to the boat configuration or authorization to perform electrical work. Read alongside [existing electrical inventory](../electrical.md), [HR38 input inventory](../hr38-inputs-inventory.md), [autopilot load monitor](../features/autopilot-load-monitor.md), [Digital Twin](../features/yacht-digital-twin-design.md), [Risk, Resilience and Emergency Intelligence](../features/risk-resilience-emergency-intelligence.md) and [SAFETY.md](../../SAFETY.md).

## 1. Owner proposal and objective

Add a separate nominal 12.8 V, 100 Ah LiFePO4 battery dedicated to the two autopilots. Keep its discharge supply independent of the house bank and ordinary house loads. Charge it through a dedicated DC–DC charger with either the house bank (solar/wind-supported) or the starter/alternator system while the engine is running as the selectable source. The objective is to retain automatic steering capability when a main house supply or charging failure occurs, reduce short-handed crew workload and support recovery planning.

The existing records identify a 400 Ah nominal house LiFePO4 bank (four 100 Ah Renogy modules), 700 W solar, Rutland wind generation, Volvo Penta D2-75 and reported 115 A alternator, Renogy 60 A house DC–DC charger reported set to 30 A, and separate Raymarine EV-200 and Geonav/Cetrek circuits (20 A and 30 A respectively in the approximate drawing). Actual as-built wiring, alternator output, starter capacity, charger settings and steering equipment remain to be surveyed. The owner referred to the newer pilot as EV2 in discussion; this design assumes the recorded EV-200 system with EV-1 and ACU-200, not a confirmed EV-2 sensor or different drive. Verify labels.

Two autopilots sharing one dedicated battery, BMS, main fuse, switch or return conductor are not two independent steering power paths. Dedicated supply improves independence from house loads, but can introduce another common point of failure. Assess full steering capability, not just device count.

## 2. Candidate architectures

| Option | Normal operation | Resilience and trade-off |
| --- | --- | --- |
| A — owner baseline | Both pilots on separately protected branches of a dedicated 100 Ah battery | Independent of house supply while dedicated bank is healthy; loss of that battery/BMS or its common distribution can disable both. Not full power redundancy. |
| B — preferred simple starting option | Raymarine on dedicated bank; Cetrek on separately protected house supply | Diversity without extra source switching. House failure leaves Raymarine only if all of its dependencies survive; dedicated-bank failure leaves Cetrek only if independently functional. |
| C — more flexible alternative | Each pilot has separately protected selectable dedicated/house supply with appropriate manual transfer arrangement | Can retain either working pilot after loss of one bank, provided actual fault isolation and support dependencies are verified. More wiring, switching errors and backfeed risks. |
| D — further independent capability | Suitable dissimilar mechanical steering and verified emergency/manual steering | May mitigate loss of both electrical paths. Shares rudder/mechanics in some designs; no claim of suitability until surveyed. |

Prefer B for minimum complexity unless survey justifies C. Owner's original A remains a valid candidate if accepted residual risk and a tested independent fallback are sufficient. No final topology selection. Do not automatically parallel batteries or use a make-before-break battery selector. Any source transfer must be independently protected and appropriately rated, interlocked or break-before-make as applicable, with a reviewed safe transfer procedure accounting for loss of pilot power and human control. Do not transfer a live engaged pilot as an improvised test.

Logical option B (not wiring):

```mermaid
flowchart TD
  H[Existing house bank] --> C[Protected selectable charging input]
  S[Starter / alternator system] --> C
  C --> D[Dedicated isolated DC–DC charger candidate]
  D --> B[Dedicated 100 Ah LiFePO4 bank]
  B --> P[Independent protected Raymarine supply]
  H --> Q[Independent protected Cetrek supply]
  P --> R[Raymarine complete steering capability]
  Q --> T[Cetrek complete steering capability]
  R --> U[Human-supervised steering]
  T --> U
```

Arrows show conceptual power/capability dependencies, not conductor connections. Negatives, fuses, disconnects, shunts, network supply and other support dependencies intentionally omitted. A qualified marine electrician must design these from as-built topology. Do not feed an uncontrolled alternator output directly to lithium, disconnect a loaded alternator from its required battery, bypass BMS or defeat protective bonding. Galvanically isolated DC–DC conversion is not proof of galvanic separation of complete autopilot installations; CAN, control interfaces, signal returns, chassis bonding, shunts and shared mechanical equipment must be included. Verify both positive and negative paths and fault isolation without unintended return currents or backfeed.

## 3. Charging and energy management

House-fed DC–DC charging makes use of existing solar/wind generation; it consumes house energy and is not an independent energy source when the house bank has failed. Protect the house reserve and avoid circular charging paths. Starter/alternator-fed DC–DC charging can replenish the dedicated bank if the house bank is unavailable and engine system healthy. Enable starter-fed charging only when engine-running and source voltage/charging conditions are verified; protect restart reserve. No automatic source paralleling, uncontrolled cross-feed or starter depletion. Candidate source selection is manual or appropriately engineered hardware interlocking, not SailboatOS control. Dedicated solar is a possible further resilience option if justified, not required.

A 15–20 A output charger (e.g. Victron Orion-Tr Smart Isolated 12/12-18 A as a product-family candidate) was proposed in discussion. Exact charger model, battery chemistry profile, BMS permitted charging/discharging currents, cold-charge inhibition, thermal derating, input/output isolation, reverse-current behaviour, remote enable and engine-running interlock require review against current manuals. Do not assume one remote-enable setting works correctly for both house and starter sources. Charger input current can exceed output current due to voltage ratio and losses. Assess combined current demand with the existing house DC–DC and all engine loads against alternator continuous hot output and idle output, not the nominal 115 A rating. Verify overcurrent and interruption behaviour; charger failure must not disconnect a healthy pilot battery or defeat either independent source. Manufacturer and competent installer must approve charge profile, source changeover and protection.

At a nominal 18 A output and no pilot load, replenishing 80 Ah would take at least 4.4 h idealized; charging losses, taper, thermal limits and concurrent pilot consumption increase time. At 7.5 A pilot load, ideal net charge would be 10.5 A while the charger delivers 18 A; if the charger is derated below load the battery still discharges. No guaranteed recovery time.

## 4. Capacity and endurance

Nominal battery energy 100 Ah × 12.8 V = 1.28 kWh. With an illustrative 20% planning reserve, full-charge nominal available capacity is 80 Ah (~1.024 kWh). Endurance to planning reserve = usable Ah divided by measured average total current for the complete powered path (including required sensors, controller, drive, clutch, network and standby loads). At fractional state of charge, available capacity is measured effective capacity × max(0, SOC − reserve fraction), not nominal capacity regardless of SOC. Reserve is a planning choice, not BMS cutoff or a guaranteed safety margin.

| Average complete-path demand | Consumption per 24 h | Endurance with 80 Ah available, no charge |
| --- | --- | --- |
| 1 A | 24 Ah | 80 h |
| 2 A | 48 Ah | 40 h |
| 3 A | 72 Ah | 26.7 h |
| 5 A | 120 Ah | 16 h |
| 7.5 A (illustrative calculator scenario) | 180 Ah | 10.7 h |
| 8 A | 192 Ah | 10 h |

These are arithmetic scenarios, not measurements on the HR38. At 7.5 A, nominal 150 Ah and 200 Ah batteries with the same 20% reserve give 16 and 21.3 h respectively. Choose capacity against desired recovery window, actual demand distribution and effective capacity/temperature/aging, not one average. Consider peak load and BMS trip limits separately from stored energy. The [Raymarine ACU-200](https://www.raymarine.com/en-gb/our-products/boat-autopilots/autopilot-acu/acu-200) published maximum continuous drive current is 15 A; this is neither total branch current nor mean consumption. Confirm drive type, clutch, stall/inrush and manufacturer protection limits. Measure demand for both pilots separately under representative permitted conditions, including sail balance, steering settings and sea state; no deliberate hazardous trials. Measure complete-path consumption and reserve during transitions; qualify failure scenarios dockside first.

## 5. Full capability dependencies and failure analysis

Raymarine EV-200 depends on ACU-200, EV-1, drive/clutch, rudder reference where required, SeaTalkng power and a working user control interface. Current records say control from Axiom. Dedicated ACU power alone is insufficient if house failure removes the backbone, EV-1 or control interface. ACU-200 supports backbone power; verify manufacturer's network power arrangements and switch configuration before any changes. Avoid unintended multiple backbone power feeds and assess CAN connections to other equipment. A standalone Raymarine p70s control head is an interesting candidate if absent, to reduce dependence on Axiom, but requires compatible network, power and verified operation. It is not authorized by this concept and does not change current control boundaries. Cetrek make/model, compass, controller, rudder feedback, actuator/clutch and mechanics must be surveyed; do not assume independence. Manual steering and emergency steering remain essential.

| Failure | Candidate mitigation / residual dependency |
| --- | --- |
| House BMS, main fuse, distribution or cable failure | Dedicated Raymarine path may survive, only if sensors, network, control head, returns and actuator power remain available. |
| Dedicated BMS, fuse or main isolation failure | Cetrek on house under B, or verified manual alternate supply under C; A loses both. |
| Charger or charging-source failure | Stored dedicated energy remains, provided charger fails isolated; finite endurance. |
| Starter/alternator failure | House solar/wind route remains if healthy; preserve restart capability. |
| Raymarine processor/sensor/drive failure | Verified independent Cetrek path, if compatible conditions and human transfer. |
| Axiom or SeaTalkng failure | Independent control head may mitigate Axiom failure, not complete network failure; Cetrek only if independent. |
| Shared negative, fuse, bus, actuator, rudder linkage, fire/flooding | Electrical battery duplication does not necessarily mitigate; identify common cut sets and physical segregation. |
| Both electric pilots unavailable | Tested manual/emergency or suitable dissimilar steering, with crew endurance and mission limits. |

Do not infer operational availability from a charged battery or no alarm. Each branch requires evidence of power delivery, essential dependencies and safe manual use. Map common-cause failures (including maintenance errors, saltwater, short circuits, lightning, BMS incompatibility) in Twin and RREI before relying on redundancy offshore.

## 6. SailboatOS observation and advisory design

Use an additional dedicated-bank battery monitor (e.g. suitable Victron SmartShunt in battery mode) to measure net charge/discharge, voltage and SOC; do not confuse it with the already planned EV-200 feed shunt in DC energy meter mode. Net battery current does not equal autopilot demand when charging; measure relevant branch loads or separately qualified charge flows. Preserve the existing planned overload-alarm input and sign/freshness assumptions until actual feed verified. Add per-pilot supply status, source-selection status where independently observed or human-confirmed, charger status/source, effective capacity, estimated time to planning reserve and data quality. Distinguish observed, estimated and unknown; BLE failure means observation gap, not confirmed power failure.

Candidate Signal K paths, subject to plugin/instance verification: electrical.batteries.apbank.voltage, .current, .capacity.stateOfCharge (ratio); existing electrical.dcload.autopilot.current remains the separate planned Raymarine load measurement. Any Cetrek load path or charger mapping must be verified; no schema/default or alarm change today. All readings local, read-only. Independent alarms must not depend on Twin, UI, AI, charging management or Watchkeeper. Potential reserve monitoring thresholds require separate deterministic rule review and approval; no new thresholds authorized.

Twin: versioned assets and dependency graph including BMS, fuse, switch, source, charger, return, sensor/controller/drive, network and actual verified fallback. Assess capability as available/degraded/unavailable/unknown with evidence. Voyage: forecast remaining steering energy and reserve range using route, wind, sea state and sail plan; distinguish independent sources from shared energy. Watchkeeper: preventive review proposals before reserve is reached (e.g. assess sail balance, recharge plan, fallback and passage alternatives), with uncertainty, decision window and human execution. First Mate: preparedness tasks and verified handover; Risk Intelligence: failure combinations, residual risk and mission recovery windows. No automatic charging-source switch, battery control, autopilot command, mode change or steering. Human controls equipment independently.

## 7. Proposed roadmap — AP-R01 to AP-R04

| ID | Priority / window | Small outcome |
| --- | --- | --- |
| AP-R01 | High-value physical resilience study, pre-season planning; no interruption of current software integration | Survey actual steering dependencies and power/charging topology, including exact pilot/drive, fuse and cable layout, network power and control head; establish required recovery endurance and measured demand plan. |
| AP-R02 | Before approved installation / June 2027 earliest vessel survey | Qualified marine electrical design comparing A/B/C, capacity, BMS, protection, source isolation, charger load and failure modes; obtain quotes only when separately requested. Owner selects design and authorizes any expenditure and installation. |
| AP-R03 | Supervised commissioning after design approval | Verify as-built diagrams, battery/charging/protection, complete Raymarine and Cetrek functionality, safe human transfer/fallback and independent navigation. Competent review, controlled dockside tests and separately approved underway evidence; do not defeat protections or force faults in unsafe conditions. Record results and unresolved dependencies. |
| AP-R04 | Incremental future software slice | Read-only dedicated-bank and pilot-load history, dependency and reserve assessment/replay, then evidence-linked timeline advisories. Reuse E04/E05, E09/E10 and Risk/Twin contracts; no new control. |

Physical steering resilience has higher safety relevance for offshore preparation than optional camera/AI expansion. This prioritizes survey/design and approved physical readiness, not a new parallel software task. Current #49 integration, existing engineering sequence, May stabilization and June-earliest commissioning unchanged. No operational readiness, budget, wiring or procurement approval follows from this document. Do not delay core stabilization for optional hardware work.

## Evidence and open decisions

Source inventory and existing load-monitor design were checked against current repository. Product/charger candidates and numerical estimates carry forward the discussion; no new product verification, on-boat measurements, installation, electrical test or runtime validation occurred. Obtain current manuals, exact serial/model details, qualified marine electrician's protection/grounding/charging review and owner decision before final BOM or wiring. Follow existing safety and release requirements. 
