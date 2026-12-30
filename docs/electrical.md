# HR38 electrical layout (approximate)

Based on the owner's rough hand-made diagram, dated 2026-12-10. The owner marked that diagram **not 100% accurate, indicative only**. Figures below are approximate. Anything the diagram leaves unclear is marked unverified. Nothing has been bought.

**Proposed future change (23 December 2026):** [Independent autopilot power and steering resilience](research/autopilot-power-redundancy.md) explores a dedicated 100 Ah LiFePO4 bank, selectable DC–DC charging and alternative independent pilot supply paths. This is not the present electrical layout; no installation or battery selection authorized. Survey and qualified electrical design are required.

## Batteries

- House: 400 Ah LiFePO4, four Renogy 12 V 100 Ah batteries with Bluetooth. Main switches F-150A and F-200A, plus a separate F-200A switch for the inverter.
- Starter battery and bow-thruster battery: Optima BlueTop AGM, each separate.
- Victron SmartShunt: measures the house bank and the starter battery separately, the house-bank current through the shunt and the starter battery voltage on its auxiliary input.

## Charging

- Solar: two 350 W panels, each on a Victron SmartSolar MPPT 100/20, fused F-50 ANL and F-60 ANL to a 140 A busbar.
- Wind: Rutland 1200 wind generator with its own MPPT/regulator (fuse per diagram in the F-60 ANL area; unverified).
- Starter to house: Renogy DC-DC charger, 60 A, with F-90 ANL on the starter side and F-75 ANL on the house side.
- Engine alternator: Volvo Penta D2-75. The charge path is not shown on the diagram (unverified).

## Distribution

- A 200 A busbar feeds F-100 ANL, then a 90 A feed to a distribution block:
  - Watermaker, 30 A, via an isolator switch.
  - Bilge: a 2200 GPH, 12 A pump and a second pump, each with a switch panel, plus a float switch (20 A / 10 A circuits). Whether the second pump is a bilge pump or a shower sump is unverified.
  - Raymarine EV-200 autopilot, 20 A, via an isolator.
  - Geonav/Cetrek autopilot, 30 A, via an isolator.
- A 200 A busbar feeds a 100 A F-100 ANL, then an isolator, then a 50 A DC breaker panel:
  - AIS 3 A, VHF 10 A, radar 5 A, MFD + SeaTalk 7 A + 5 A, wind 5 A, log 5 A, depth 5 A, a 16 A socket, plus further circuits. The diagram is cut off, so the rest of this panel is unverified.
- The old DC panel is on a 50 A feed.

## Battery current

The SmartShunt current is `electrical.batteries.house.current`, in amperes. On a battery, Signal K uses a positive value for charging and a negative value for discharging. The app shows that sign as charging or discharging and does not flip it.

The four Renogy batteries have their own paths: `electrical.batteries.renogy1.current` through `renogy4`. Signal K battery ids cannot contain a hyphen, so the ids are `renogy1` to `renogy4`. Nothing publishes those yet. A later `bt-sensors-plugin-sk` Renogy battery class is the intended source. This repository does not include that plugin or any Bluetooth code. A missing path stays "not available" and is not estimated from the shunt. The home playback publishes a simulated split, marked simulated in the Signal K metadata, so the list can be tried ashore.

**Owner reuse direction (30 December 2026):** retain the Signal K foundation and per-battery Renogy interface bindings for the next version. Qualify actual Bluetooth/plugin compatibility and live publishing separately; existing paths and simulated values do not establish device support. See [two-mode energy spec](ux/scenarios/anchor-weather-energy.md#signal-k-and-renogy-reuse) and [DATA-01 #97](https://github.com/jimxer74/sailboat-os/issues/97). No change to the installed electrical system or live access authorized.

## Implications for Sailboat OS (observe and advise only)

- Victron MPPTs: readable over Victron BLE instant readout. The Rutland regulator and the Renogy DC-DC charger likely publish no data (not qualified). The SmartShunt reports net battery current, not gross charging-source output. Subtracting solar from the net shunt current cannot identify wind or DC-DC production without independently qualified load and other-source measurements. Keep unmeasured contributions unknown; infer aggregate balance only on a complete, time-aligned and consistently defined measurement boundary.
- Bilge: sense the "pump running" signal and the float switch, read-only, to alert on long or frequent cycles. Never switch a pump automatically.
- Autopilots (EV-200, Cetrek): display only, never commanded.
- Pi and HAT power: a dedicated small fused circuit from the 50 A DC panel through a 12 V to 5 V converter, or a HAT with a 12 V input.
- Open questions: exact Rutland regulator wiring, the alternator charge path, what the remaining DC panel circuits are, and whether the second pump is a bilge pump or a shower sump.
