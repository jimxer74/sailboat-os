# Autopilot load and weather helm monitor

**Design and analysis core · 13 December 2026 · Pure module with replay tests. Monitoring and advice only. Nothing is sent to the autopilot.**

Goal: notice when the boat is overpressed, meaning sustained weather helm from too much canvas or a poor sail plan, and tell the skipper in time, with options that use the HR38's actual sails. Example of the intended advisory:

> Overpressed: weather helm averaging 12° over 10 min, pilot drawing 6.1 A, heel 24° to leeward. Consider: reef the main to R1.

Status:

| Part | State |
| --- | --- |
| Analysis core `apps/web/src/helm-load.ts` and tests | Built. |
| Bench scenarios `apps/web/src/helm-load-scenarios.ts` | Built. |
| Pilot current sensor | **Not installed.** A second SmartShunt is planned and is recorded as `planned` in the boat file. Recommendation below. |
| Deterministic overload alarm `autopilot-overload` in `services/alarm-engine/` | **Built, off by default.** It needs the shunt and its path. See [the alarm](#deterministic-alarm-autopilot-overload). |
| Boat file `hr38.json` | **Updated** with the known equipment, see [Boat file](#boat-file). |
| Signal K feed into the monitor, Watchkeeper view | **Not built.** Left for the Watchkeeper owner, see [Integration](#integration-not-done). |
| Autopilot control (SAI-38) | Parked and untouched. This feature only reads. |

## Terms

**Weather helm** here is the rudder angle that turns the boat *away* from the wind to hold course. It is positive when the boat wants to round up. With the wind from starboard, a rudder to port is weather helm. The sign follows the wind side, so a tack flips it correctly. Negative values are lee helm and never raise an advisory.

Signal K conventions used (checked against the specification):

- `steering.rudderAngle`: radians, **positive is rudder to starboard**. [steering.json](https://github.com/SignalK/specification/blob/master/schemas/groups/steering.json)
- `environment.wind.angleApparent`: radians, positive is wind from starboard. This is the path in the HR38 boat file.
- `navigation.attitude` roll: radians, **positive is a list to starboard**. [navigation.json](https://github.com/SignalK/specification/blob/master/schemas/groups/navigation.json)
- `steering.autopilot.state`: one of `auto`, `standby`, `alarm`, `noDrift`, `wind`, `depthContour`, `route`, `directControl`. [steering.json](https://github.com/SignalK/specification/blob/master/schemas/groups/steering.json)

## Inputs

| Signal | Signal K path | Unit | Needed | Where it comes from |
| --- | --- | --- | --- | --- |
| Rudder angle | `steering.rudderAngle` | rad | **Yes** | EV-200 rudder reference sensor, shown on the Axiom, so it is on SeaTalk NG. Reaches Signal K through the MacArthur HAT, which is **not yet installed** (bench uses playback). |
| Apparent wind angle | `environment.wind.angleApparent` | rad | **Yes** | Wind instrument via the same bus. Signs the helm and picks the tack. |
| Autopilot state | `steering.autopilot.state` | string | **Yes** (or opt in to assume engaged) | **Open question.** Nothing in this repository reads it, see below. |
| Autopilot supply current | `electrical.dcload.autopilot.current` | A | Corroborates | New shunt, below. |
| Heel | `navigation.attitude` roll | rad | Optional | Whether the EV-1 publishes attitude on the bus is **unverified**. |
| True and apparent wind speed | `environment.wind.speedTrue`, `speedApparent` | m/s | For baselines | Boat file already maps both. |
| Sail plan | skipper-confirmed `SailState` | | **Yes** | Existing Watchkeeper selector. |

Every input arrives with a quality of `valid`, `stale`, `missing`, `invalid` or `estimated`. Missing is never turned into 0.

**Related future resilience study:** [Independent autopilot power](../research/autopilot-power-redundancy.md) proposes a separate battery monitor for net bank SOC/current, distinct from the existing planned EV-200 branch DC energy meter. Charging can mask pilot load in net battery current. Preserve the existing overload input and thresholds; no sensor or wiring changes are authorized by the proposal.

## Sensor recommendation

The pilot's supply current is not measured today. Options for a 12 V circuit that the boat file puts on a 20 A feed from the 90 A distribution. Raymarine lists the ACU-200 at a **maximum continuous drive current of 15 A at supply voltage**, 300 mA standby draw from the main supply, and drive clutch output up to 2 A ([ACU-200 page](https://www.raymarine.com/en-gb/our-products/boat-autopilots/autopilot-acu/acu-200)). Peaks, such as motor start or stall, will be higher.

### The drive unit: owner-reported, unconfirmed

Jani believes the HR38's EV-200 uses a **Raymarine Type 1 linear drive**. He has not confirmed it from the label, so the boat file marks it `owner-reported-unconfirmed` and everything below inherits that. Check the drive's label or the Raymarine part number (M81130 is the 12 V Type 1) in spring 2027 and update `equipment.autopilot.drive.confirmation` to `confirmed`.

| Figure | Value | Source |
| --- | --- | --- |
| Type 1 linear drive, 12 V, typical average power | **18 to 36 W**, so about **1.5 to 3 A** at 12 V | [Raymarine linear drive installation guide](https://rowlandsmarine.co.uk/content/raymarine-mechanical-linear-drive-M81130-M81131-M81132-M81133-M81134-installation-guide.pdf) |
| Type 1 maximum current | **3 A** as listed by a dealer | [SVB product page](https://svb24.com/en/raymarine-electromechanical-linear-drive-for-autopilots-type-1-12-v.html) |
| ACU-200 standby draw | about 0.3 A | [ACU-200 page](https://www.raymarine.com/en-gb/our-products/boat-autopilots/autopilot-acu/acu-200) |
| ACU-200 drive clutch output | up to 2 A | same |
| ACU-200 maximum continuous drive current | 15 A | same |
| Drive peak or stall current | **not published** | none found |

The 15 A is the course computer's output rating, about five times what the drive normally draws, so it is not a useful threshold for this boat. It stays as the **upper bound** of anything the alarm accepts. The highest published figures add up to about 5.3 A (3 A drive, 0.3 A standby, 2 A clutch), which is the envelope the thresholds are built on. The dealer's 3 A and Raymarine's 36 W at 12 V are the same figure.

| | A. Second Victron SmartShunt IP65, DC energy meter mode | B. INA228 plus external shunt on the Pi's I2C | C. Hall-effect current sensor and ADC |
| --- | --- | --- | --- |
| Signal K route | Existing `signalk-victron-ble` plugin over Bluetooth | No maintained plugin found. Custom plugin, or ESP32 with SensESP | No maintained plugin found. Custom |
| Measurement | 300 A model: current resolution ±0.01 A, accuracy ±0.4 %, offset under 10 mA, supply 6.5–70 V, under 1 mA draw | 20-bit, ±1 µV max offset, 0.05 % max gain error, 85 V common-mode, shunt range ±163.84 mV or ±40.96 mV | Not researched. Offset drift matters when standby is 0.3 A |
| Sources | [Victron technical data](https://www.victronenergy.com/media/pg/SmartShunt_IP65/en/technical-data.html) | [TI INA228](https://www.ti.com/product/INA228) | none |
| Pros | Potted, IP65, no code, same plugin as the planned house SmartShunt and MPPT readout, supported meter modes | Cheap, fast sampling, can see peaks | Cheap |
| Cons | Bluetooth range is affected by the shunt, cabling and hull, per Victron. Sampling cadence over Bluetooth is **unverified**. Needs a VictronConnect setup. | The only Signal K INA plugin found is `signalk-raspberry-pi-ina219` 0.0.14, last updated July 2022, an INA219 limited to ±3.2 A, so unusable here. A non-isolated sensor shares ground with the Pi and the non-isolated MacArthur HAT CAN port. | Same plugin gap, plus accuracy |
| Verdict | **Recommended** | Possible later for peak or stall detection | Not recommended |

Links: [plugin README](https://github.com/stefanor/signalk-victron-ble), [plugin changelog](https://github.com/stefanor/signalk-victron-ble/blob/main/NEWS.md), [plugin source](https://github.com/stefanor/signalk-victron-ble/blob/main/plugin.py), [victron_ble DC energy meter parser](https://github.com/keshavdv/victron-ble/blob/main/victron_ble/devices/dc_energy_meter.py), [signalk-raspberry-pi-ina219 on npm](https://www.npmjs.com/package/signalk-raspberry-pi-ina219), [SensESP](https://github.com/SignalK/SensESP). I did not verify whether SensESP has an INA228 driver.

### Recommendation: SmartShunt IP65 300 A as a DC energy meter on the EV-200 feed

Why: it is a specified, potted instrument with ±0.01 A resolution, it needs no code, and the plugin that Sailboat OS already plans to use for the house SmartShunt supports it. The plugin changelog says "Support smart shunts in DC energy meter modes" from version 0.1.6. The 300 A size is the smallest in the IP65 range and has the lowest stated offset, under 10 mA, which matters because the pilot's standby draw is only about 0.3 A. The shunt is oversized for a 20 A circuit, but its resolution is still ±0.01 A. No price is quoted here, because I did not verify one.

**Where it goes.** In the **negative** leg of the EV-200 feed, between the ACU-200's negative and the boat's negative bus, so that all of the ACU's current passes through it. Wire it as Victron's DC-meter example shows ([installation, section 3.7](https://www.victronenergy.com/media/pg/SmartShunt_IP65/en/installation.html); the diagram does not come through as text, so follow it on paper). Power the shunt's Vbatt lead (6.5–70 V, 1 A fuse in the lead) from a positive that stays live when the pilot is isolated, for example the distribution block upstream of the pilot isolator. Then isolating the pilot reads a real 0.00 A and not a dropout. In VictronConnect, set Misc → Monitor mode to **DC energy meter** and choose the application ([configuration, section 4.5](https://www.victronenergy.com/media/pg/SmartShunt_IP65/en/configuration.html)). Enable Instant Readout and copy the MAC address and advertisement key into the plugin, with a Signal K id of `autopilot`.

**Signal K path.** The plugin maps the DC-meter application types Generic load, Electric drive, Fridge, Water pump, Bilge pump, DC system and Water heater to `electrical.dcload.<id>.current`, `.voltage` and `.power`. Its source comment says `dcload` is not in the Signal K specification but is consistent across Victron plugins. So the path is **`electrical.dcload.autopilot.current`**, in amperes. This differs from the repository's existing `electrical.batteries.<id>.current` convention on purpose: a battery path would make this meter look like a battery to the app and to the alarm engine.

**Sample rate.** The monitor works on 2 and 10 minute windows and weights samples by time, so any rate from one sample every 5 s to 1 Hz is fine. The module expects at least one sample per 15 s (`maxGapMs`) before it treats the data as a gap. A future deterministic overload rule needs a 30 s average, so at least one sample per 5 s. I could not verify the shunt's advertisement interval. **Measure it on the bench before relying on it.**

**Commissioning checks** (spring 2027, on the boat):

1. Pilot isolated: current reads 0.00 A. Pilot on, standby: about 0.3 A is expected from Raymarine's figure, so check it is plausible.
2. Compare with a DC clamp meter at idle and while the wheel is moved, in case some return current bypasses the shunt through the SeaTalk NG ground.
3. Check the sign the shunt reports for a load. The monitor uses the magnitude by default (`currentUseMagnitude`), because the sign was not verified.
4. Record current against rudder movement for a day under way. That produces the first real baseline.
5. **Rudder sign:** turn the wheel to starboard and check `steering.rudderAngle` goes positive. If it does not, set `rudderSign: -1`.

## Detection design

The module is a pure reducer. `stepHelmLoad(state, { nowMs, sail, sample? })` returns the next state and an assessment. A call with no sample is a clock tick, so stale data shows up when nothing arrives.

### What counts as a sample

A sample's weather helm is used only when **all** of these hold, and otherwise it is left out, never counted as zero:

- Rudder and apparent wind angle are valid or estimated.
- The autopilot is engaged (`auto`, `wind`, `route`, `noDrift`, `depthContour`) and has been for at least 60 s (`pilotSettleMs`).
- The apparent wind angle is between 20° and 165°, so there is a windward side.
- It is more than 90 s since the wind last changed side (`tackSettleMs`). Tack and gybe transients are ignored.

Weather helm is `-windSide × rudderSign × rudderAngle`, in degrees. Heel to leeward is `-windSide × roll`. Current is the magnitude of the supply current. History is cleared whenever the skipper-confirmed sail plan changes, because a different plan is a different boat for balance.

### Windows, gust filtering, thresholds

Time-weighted means over 2 min and 10 min, plus the share of the 10 min that was at or above the threshold. A level is **supported** when all three hold:

1. 10 min mean ≥ threshold,
2. at least 50 % of the 10 min was at or above the threshold (this is what stops gusts),
3. 2 min mean ≥ 75 % of the threshold (the condition is still going on).

At least 5 min of usable helm data is needed in the window, or the result is "not assessed: insufficient history". Gaps over 15 s are not filled in.

**Starting-point defaults.** These are *conservative placeholders*, not measured on the HR38 and not published limits. They are labelled as such in the code.

| Signal | Watch | Advisory | Strong | Role |
| --- | --- | --- | --- | --- |
| Weather helm, 10 min mean | 6° | 9° | 13° | Sets the level |
| Pilot current, 10 min mean | elevated at 3.5 A | | | Corroborates only. From the Type 1 figures (owner-reported, unconfirmed), above the 1.8 to 3.3 A normal range, until measured |
| Heel to leeward, 10 min mean | elevated at 20° | | | Corroborates only |

**Learned baseline per sail plan.** The cell is the sail plan, the apparent-wind band (upwind under 70°, reach 70–125°, downwind beyond) and a wind-speed bin of 5 kn. While the monitor is at *balanced* in a cell, it records a 2 min mean every 2 min, up to 60 windows. After 10 windows (20 min of balanced sailing) the cell is *learned*. Then:

- helm threshold = 90th percentile of the cell + (default level − 3°), kept between 60 % and 140 % of the default,
- current and heel "elevated" = cell 90th percentile + 1.0 A or + 5°, clamped the same way. The current baseline default is 1.5 A.

Learning is protected against creep: nothing is recorded while any level is raised, and a window is skipped if it is above 75 % of the watch threshold or more than 1° above the cell's learned 90th percentile. A problem is therefore never learned as normal, and a learned threshold can move only within the clamp. `exportBaselines()` returns plain JSON for the caller to persist, and `createHelmLoadMonitor({ baselines })` restores it. The module itself writes nothing.

### Levels, raise delay, hysteresis

| Level | Meaning | Shown |
| --- | --- | --- |
| balanced | Helm is within this plan's normal range | Quiet line |
| watch | Helm loading up | Headline plus "if it persists" next step. No options yet |
| advisory | Overpressed | Headline, evidence, up to 5 options |
| strong | Heavily overpressed | Same, with firmer wording |

- **Promotion:** a watch becomes an advisory when both pilot current and heel are valid and elevated. Current or heel alone never raises the level, and a missing one cannot promote.
- **Raise delay:** a level must stay supported for 2 min before it shows.
- **Clearing:** a level drops only after it has been below 80 % of its threshold for 3 min.
- **Input lost:** any not-assessed condition resets the level at once and it must be earned again, as the Watchkeeper observer does.

### Not assessed, never guessed

The assessment says "not assessed" with a code for each of: no data for 20 s (`data-stale`, the shared stream limit), rudder or wind angle missing, stale or invalid, pilot in standby or in alarm or direct control, pilot state missing, stale or invalid, pilot just engaged, motoring, or too little history. **Standby suppresses.** An unknown pilot state is not assumed to be engaged unless `allowUnknownPilotState` is switched on, and then confidence drops 20 points and says why.

### Confidence

In whole points from 100: no usable current −25 (the assessment then says it rests on rudder angle and heel alone), no heel −5, default thresholds in use −15, sail plan unknown or engine running −20, estimated input −10, assumed pilot state −20, less than 80 % window coverage −10, and rudder evidence that the pilot current does not corroborate −10. 80 or more is high, 55 or more is medium, below that is low. Low confidence limits the level to *watch*. Missing current therefore still gives an advisory from rudder and heel, at stated lower confidence, as required.

### Suggested options

Ordered cheapest and most reversible first, and the main before the headsails, grounded in the HR38 inventory (main R1/R2/R3, genoa, staysail, drifter, poled-out headsails):

1. Drifter up: take it down. It is the light-air sail.
2. **Drop the mainsheet traveller to leeward.** The HR38 has a mainsheet traveller (Jani, 13 December 2026). It spills the main's wind and cuts heel and weather helm while keeping the sail's shape. It is offered only on upwind and reaching bands with the main up, and the caveat says to trim it back after the gust. Then, if the traveller is already down, ease the mainsheet. A boat file without a traveller gets plain "ease the mainsheet" instead (`suggestHelmOptions(..., rig)`).
3. Reef the main to the next reef (full → R1 → R2 → R3). At R3 it says there is no deeper reef.
4. Reduce the genoa, with a warning when the main is still full: **reducing only the genoa with a full main moves the centre of effort aft and can make weather helm worse**, so it follows the reef. At strong, change a reefed genoa down to the staysail, or drop the genoa and keep the staysail.
5. Downwind with a pole: reduce the poled headsail area.
6. Bear away 5 to 10° if the route and traffic allow. This is a course change and it states that nothing is sent to the autopilot. The skipper changes the target on the Axiom.

Every output also lists checks that can mimic weather helm: sail plan entered wrongly, reversed rudder sensor or offset, seaway and autopilot settings raising the current.

### Output contract

Each assessment carries `advisory: true`, `deterministic: false` and `reviewOnly: true`, so a view can keep it visually apart from deterministic alarms. It holds the level, the un-capped and raw levels, confidence with points and notes, evidence numbers (2 min and 10 min means, share above threshold, thresholds and whether they are default or learned, current and heel, wind), the quality and age of every source, the data age, the sail plan, baseline status, options, a headline, and not-assessed reasons.

## Deterministic alarm: `autopilot-overload`

**Weather helm stays advisory.** It depends on judgement about the sail plan, it develops over minutes, and a wrong call costs a reef, not a hull. The Watchkeeper is the right home.

**A sustained high autopilot current has a deterministic alarm**, which Jani asked for on 13 December 2026. It is a hardware condition, not a sailing opinion. A pilot that is stalling, hunting hard against a failing steering gear or overloaded can overheat or drop out, and a pilot that drops out at night leaves the boat to round up. The Watchkeeper is advisory and depends on the UI. The alarm engine does not.

### Behaviour

- **Input:** the Signal K path `signalk.paths.autopilotCurrent` in the boat file (HR38: `electrical.dcload.autopilot.current`), amperes. The magnitude is used by default (`useMagnitude`), because the shunt's sign is not verified.
- **Smoothing:** a 30 s time-weighted mean (`meanWindowS`, 5 to 300 s). A motor start does not trip it.
- **Warning:** the mean at or above **6 A** for **5 min**. **Alarm:** at or above **10 A** for **60 s**.
- **Clear:** the mean below 90 % of the limit (`clearRatio`) for 60 s. An alarm that eases into the warning band steps down to a warning after the same time. The band between 90 % and 100 % of a limit holds the alarm without chatter.
- **Off by default.** `enabled` is false until Jani sets it. It is also disabled when the boat file has no `autopilotCurrent` path, and it reports `awaiting-data` and raises nothing until a reading has ever arrived.
- **Data quality, explicit.** Status `state` is one of `disabled`, `not-configured`, `awaiting-data`, `valid`, `stale`, `missing`, `invalid`, `insufficient`. Only `valid` can raise or clear. A missing value is never turned into 0 A and a reading dated in the future is invalid.
- **Hold on stale.** A stale (older than `staleAfterS`, 15 s), missing or invalid reading **holds** a raised alarm, never clears it, raises nothing new, and the message says "cannot re-check" with the last mean. `insufficient` (under half of the 30 s window covered, for example just after data returns) also holds.
- **Independence.** The rule reads one path and its own config file. It imports nothing from the web app, Watchkeeper, the helm monitor, a network or a model, and a test scans the source for that. Notification uses the existing local and ntfy notifiers, with acknowledgement and episodes like the other rules.

### Why 6 A and 10 A

Drive 1.5 to 3 A, plus 0.3 A standby, plus up to 2 A clutch is about 5.3 A at the very top of the published range. **6 A** is just above that, and only a sustained 5 min mean there says something is working harder than a Type 1 drive should. **10 A** is about twice that envelope and below the ACU-200's 15 A limit, so it fires well before the course computer is at its rating. The schema rejects a limit above 15 A. These are **derived from a drive that Jani has not confirmed, and the real stall current is unpublished**, so treat them as conservative placeholders and revisit them with the first real recording from the shunt. If the drive turns out to be a different unit, change the numbers through the config file below.

### Configuration and API

Thresholds live in a runtime JSON file, like the AWA and AIS alarms, not in the boat file. The supervisor sets `AUTOPILOT_OVERLOAD_CONFIG_FILE` to `autopilot-overload.json` in the data directory (defaults when absent or corrupt). Example:

```json
{ "enabled": true, "warnA": 6, "alarmA": 10, "warnForS": 300, "alarmForS": 60,
  "meanWindowS": 30, "clearRatio": 0.9, "clearAfterS": 60, "staleAfterS": 15, "useMagnitude": true }
```

- `GET /api/autopilot-overload`: the config. `PUT /api/autopilot-overload`: validate (alarm above warning, both at most 15 A), save atomically and apply live. `GET /api/autopilot-overload/status`: state, mean, latest, age, coverage, severity and held. The config is also in `GET /api/state` as `autopilotOverload`.
- **There is no settings screen yet.** Edit the file or call the API. The existing config view is built per rule, and I did not add one for this rule. The alarm appears in the same alarm banner and list as the others.
- To enable it: fit the second SmartShunt in DC-meter mode (above), confirm the path appears in Signal K, then set `enabled` to true.

A second candidate, **rudder at its stop for more than a minute**, would indicate loss of steering control. It needs the rudder travel limits for the HR38 and is only mentioned, not designed.

## Boat file

`packages/boat-config/boats/hr38.json` and its schema were updated on 13 December 2026 with facts Jani stated, and nothing more. Fixed: "no wind instrument" (now a SeaTalk wind instrument, make and model unrecorded) and "autopilot not recorded as fitted".

- **Autopilot:** Raymarine EV-200 with ACU-200 and EV-1 sensor core, rudder reference fitted (rudder angle shows on the Axiom), drive Type 1 linear marked `owner-reported-unconfirmed`, controlled from the Axiom with no p70s, on a 20 A circuit; the planned SmartShunt IP65 300 A on its feed, status `planned`; the second autopilot (Geonav/Cetrek) on a 30 A circuit.
- **Rig:** mainsail with 3 reefs, genoa, staysail, drifter, mainsheet traveller, headsails can be poled out.
- **Electronics:** Axiom 7, Raymarine Quantum radar over Wi-Fi only, AIS, VHF, SeaTalk wind, log and depth.
- **Power:** 4 × Renogy 12 V 100 Ah LiFePO4 with Bluetooth (400 Ah) and a Victron SmartShunt; Optima BluTop AGM starter and bow-thruster batteries with an isolator; Renogy 12 V 60 A DC-DC charger set to 30 A; 2 × 350 W solar on two Victron 100/20 MPPTs; Rutland 1200 wind generator; Volvo Penta D2-75 with the 115 A alternator; watermaker, inverter and bow thruster.
- **Safety:** two lifejackets with AIS MOB beacons.
- **New path:** `signalk.paths.autopilotCurrent`, optional, no default, so another boat file without the shunt keeps the alarm disabled.

Not invented: no battery capacities for the Optimas, no wind instrument model, no radar or MPPT firmware, nothing about the Geonav/Cetrek beyond its circuit.

## Integration (not done)

Left alone on purpose, because another worker is editing the Watchkeeper view and its docs:

1. A small adapter that, once a second, reads the Signal K readings with their ages, builds a `HelmSample` (`classifyNumber` derives the quality) and calls `stepHelmLoad` with the confirmed sail state.
2. Show the assessment in the Watchkeeper as an advisory card. It must look different from deterministic alarms.
3. Persist `exportBaselines()` beside the boat config.
4. The boat file is now up to date, so these paths can be bound, see [Boat file](#boat-file). The Watchkeeper concern machinery (concern kinds, labels, observer state) lives in files that were just redesigned by someone else, so a helm card would need a new concern kind in several of them. I judged that not low-risk and **did not wire it**.
5. Optionally: a "helm feels balanced" skipper confirmation as an extra baseline source.

## Files

| Path | Role |
| --- | --- |
| `apps/web/src/helm-load.ts` | The analysis core: `stepHelmLoad`, `createHelmLoadMonitor`, `suggestHelmOptions`, `weatherHelmDeg`, quality helpers, baselines. |
| `apps/web/src/helm-load-scenarios.ts` | Deterministic simulated bench scenarios and `runHelmScenario`. |
| `apps/web/test/helm-load.test.ts` | Behaviour tests. |
| `apps/web/test/helm-load-scenarios.test.ts` | Scenario replay tests. |
| `services/alarm-engine/src/autopilot-overload.ts`, `autopilot-overload-config.ts` | The deterministic rule and its config. |
| `services/alarm-engine/test/autopilot-overload.test.ts` | Rule, config, runner, API and isolation tests. |
| `services/alarm-engine/src/{engine,runner,server,index}.ts`, `scripts/supervisor.mjs` | Wiring: alarm id, runner, API, env file. |
| `packages/boat-config/{src/schema.ts,boats/hr38.json,test/hr38.test.ts}` | Equipment facts and the `autopilotCurrent` path. |

The helm module imports only types from `watchkeeper-advisory` and `watchkeeper-observer`.

Test coverage: balanced helm gives nothing, sustained helm gives an advisory with evidence and a raise delay, gusts alone do not trigger, stale, missing or invalid rudder is not assessed and closes the level, a missing current lowers confidence and is never 0, standby suppresses, a tack flips the windward sign and the mean holds across it, post-tack transients are ignored, a sail change restarts history, motoring and unknown plans, hysteresis, promotion, lee helm, learned baselines and the creep guard, options and reef order, purity and replay equality, and bad input.

## Open questions

1. **How rudder angle reaches Signal K.** The Axiom shows it, so it should be PGN 127245 on SeaTalk NG, but the repository has no live bus ingestion yet (MacArthur HAT deferred, bench uses playback). The sign convention needs the dock check above.
2. **Autopilot state.** Nothing here supplies `steering.autopilot.state`. The parked read-only autopilot phase or a PGN mapping would. I did not verify which gateway or plugin would provide it. Until then, the monitor is "not assessed" unless `allowUnknownPilotState` is enabled.
3. **Heel.** Whether the EV-1 publishes attitude on the bus is unverified. The EV-1 page lists a 3-axis accelerometer and gyro, but not what it transmits.
4. **Which EV-200 drive** the HR38 has. Jani believes it is a Raymarine Type 1 linear drive. **Unconfirmed**, and the Type 1's peak and stall current is not published. Read the drive label in spring 2027.
5. **Shunt details to verify on the bench:** Bluetooth advertisement interval (the alarm needs a reading at least every 15 s, and a 30 s mean wants one every few seconds), the sign for a load, and Bluetooth range from the Pi through the hull.
6. **Alarm thresholds** (6 A and 10 A) are derived from published typical figures. Adjust after the first real recording.
7. **Watchkeeper card** for the helm advisory is not wired.
