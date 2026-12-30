# DATA-01 · Offline electrical replay

Use only permitted fixture data. No transport, connection, automatic source selection, hardware access or live mode. The enclosing replay supplies its own-vessel context, increasing session ID and receipt time in Unix ms. Feed frames in receipt order. Create a new adapter and increment the session on reconnect or seek. Drop the old instance.

```ts
const replay = electricalReplay('urn:fixture', 1)
replay.apply({ mode: 'simulation', session: 1, context: 'vessels.self',
  receivedAt: now, kind: 'snapshot', data: ownVesselTree })
replay.apply({ mode: 'simulation', session: 1, context: 'vessels.self',
  receivedAt: now, kind: 'delta', data: signalKDelta })
const evidence = replay.read(now)
```

Keep the simulation label, readings, reasons and boundary with the display projections. The three instruments use #96's percentage, A and V. Source readings use W. Use the adapter's qualified totals directly. Summing display rows or multiplying instruments again would bypass source and timing checks. Only the explicit `five-meter-fixture` topology asserts two MPPT outputs, wind, downstream DC-DC and shore are exhaustive, independent inputs at a common house DC boundary. An inactive meter must report zero. The default leaves totals unknown. Consumption is inferred as generation minus signed bank power. Negative demand flags inconsistency. No performance diagnosis or stored-energy estimate.

## Evidence audit

- Repository bindings in HR38, web catalog and fake-boat playback support the SmartShunt concept at `electrical.batteries.house.{voltage,current,capacity.stateOfCharge}` in V, signed A (charging positive) and ratio. No actual publisher, sign calibration or capacity verified here.
- `electrical.batteries.renogy1.current` through `renogy4.current` are bound simulated splits only. Never sum them with bank current. No verified per-pack SoC, voltage, cell, temperature or current protocol on this boat. The [candidate plugin](https://github.com/naugehyde/bt-sensors-plugin-sk) lists Renogy smart batteries via connected BLE/GATT on Linux and its [manifest](https://github.com/naugehyde/bt-sensors-plugin-sk/blob/master/package.json) declares ISC. Exact model, firmware, protocol, fields, units, sign, stable identities and dependency licensing still need qualification before selection. No plugin selected or installed.
- Recorder and quality rules recognize `electrical.solar.*.panelPower` in W. [Victron plugin mapping](https://github.com/stefanor/signalk-victron-ble/blob/main/plugin.py) distinguishes panel power from battery charging current and voltage. IDs mppt1 and mppt2 are fictional. Only matched battery-side A × V contributes to charging. The two installed SmartSolar 100/20 units and BLE instant readout capability do not establish active publishing.
- `electrical.fixture.{wind,dcDc,shore}.outputPower` in W are test-only meters. No verified live paths for these or the alternator. Never add upstream alternator output to DC-DC or infer unmeasured sources.

The allowlist defines SI units when metadata is absent. Conflicting metadata rejects the value. UTC ISO timestamps ending in Z are required. The shared quality rules use observation age (20 s battery and bus, 120 s panel). Receipt never supplies observation time. Source preference follows recorder $source, source string, then source.label. Supply stable distinct IDs when labels alone would alias publishers. Conflicts quarantine a path until a fresh session. Products require the same publisher and all operands within 1 s, including the full set for each balance. These tolerances and plausibility bounds are fixture assumptions.
