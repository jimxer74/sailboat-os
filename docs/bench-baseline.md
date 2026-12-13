# HR38 bench baseline

13 December 2026 · Windows · Node 24.12.0 · Signal K 2.38.0

The owner confirmed that only the Windows laptop is available. The Raspberry Pi is in transit and may arrive during the week of 14 December. No other hardware is available yet. Continue with simulated data on Windows. Check the Pi, storage and power supply together before scheduling its first boot.

Run the [quickstart](../README.md#quickstart) from the checkout tracking `jimxer74/sailboat-os` on GitHub. Use `git status -sb` and `git rev-parse HEAD` to record the branch, changes and revision before a trial. Record the device, configuration and observed results alongside it.

## What playback exercises

The [generator](../services/fake-boat/src/scenario.ts) produces the 160-second loop used by the local Signal K server. These are the 15 aliases from the [HR38 profile](../packages/boat-config/boats/hr38.json). The table records generator coverage. Actual onboard sources remain unverified.

| Profile aliases | Bench input | What to check on board |
| --- | --- | --- |
| position, sog, cog | RMC sentences and speed/course updates | GPS source, timestamps and loss of fix |
| depth, depthBelowSurface | DPT sentences and simulated surface depth | Reference point and configured offset |
| heading, stw | Simulated true heading and speed through water | Heading reference and water speed source |
| awa, aws, twaWater, tws | Simulated apparent and true wind | Angle reference, units and source of calculated wind |
| twaGround | No direct generator output | Determine availability independently of water-relative wind |
| houseSoc, starterVoltage | Simulated charge fraction and volts | Confirm bank identities, scaling and sensor availability |
| bilgeFloat | Simulated switch values | Confirm switch identity and actual reporting behaviour |

Playback also includes AIS contacts, individual battery currents, tank levels and temperatures. The simulation does not establish that the boat has those sensors. The radar link stays independent.

## Repeatable checks

On 13 December 2026 the Windows run passed all 145 tests, type checking and the production build. This included real Signal K playback with simulated data across the loop boundary. The original supervisor test hit a Windows directory lock during cleanup. The corrected test waits for both children to exit. The web build still warns about bundle size.

The dashboard and alarm service now check snapshot age on startup. The [alarm rules](architecture.md) describe their different expiry limits. Next, compare source timestamps with local receipt time on the continuous stream, including simulated replay and clock differences.

Use `npm ci` in a fresh checkout. Run `npm run typecheck`, `npm test` and `npm run build`. Allow several minutes for real-time playback. The suite starts its own temporary Signal K servers. See [dropout tests](dropout-tests.md) for individual checks.

For manual review, run `npm run local` and open the printed dashboard URL. Confirm simulated mode before using the demo. Watch the position and AIS contacts across a loop, check that the battery and bilge events clear, then compare the results with the [scenario expectations](../test/scenario.test.ts). Record manual results separately.

## Returning to an earlier build

1. Stop the foreground stack with Ctrl+C or stop the installed service following the [service guide](service.md). Keep a private backup of the current data directory and any custom boat file. Preserve local changes.
2. Use a separate clean checkout of the last verified revision. Install its locked dependencies and run the checks above. Start with disposable playback data.
3. Check compatibility before importing copies of layouts, logbook and wind alarm settings. Retain the originals. Avoid replaying an old notification queue. Keep TLS material private.
4. Verify startup, simulated readings, layout loading and logbook history before switching back. Stop the trial stack before starting another instance on the same ports.

This recovery procedure still needs a rehearsal with a disposable copy of the bench data.
