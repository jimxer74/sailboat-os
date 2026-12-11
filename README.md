# Sailboat OS

Sailboat OS is an open, boat-agnostic layer on top of [Signal K](https://signalk.org). It turns the realtime data a boat already has into a phone and tablet app: instruments, alarms, and later some advice. The first boat is a 1980 Hallberg-Rassy 38, ashore in Greece until spring. Everything in this repository runs at home, on a fake boat, with no hardware.

The core does not know that hull. A boat is a JSON file. v0 ships the file for the HR38 and the pieces that have to exist before anything else is worth building: a config schema, a Signal K playback, an alarm engine, and an installable web app.

License: to be decided

## Principles

- **Observe and advise only.** The software does not steer, engage the autopilot, start the engine, run the windlass, run the bilge pump, or move a seacock. Screens are read-only. Setting an anchor watch records a position. Acknowledging an alarm marks that alarm. Neither one is a command to the boat.
- **Alarms are local.** Rules run on the boat, against Signal K. They do not call the internet, a cloud, or a language model. An uplink (Starlink Mini, a phone hotspot, marina Wi-Fi) only carries an alert outward, for example as an ntfy POST over a Tailscale or WireGuard tunnel. If the uplink is down, the alarm still exists on board and the outward copy waits in a queue.
- **Signal K is the bus.** The Pi runs OpenPlotter and Signal K. SeaTalk NG (NMEA 2000) comes in through a MacArthur HAT. Victron devices come in over Bluetooth with `signalk-victron-ble`. Phones are clients of Signal K and of a small HTTP API. They are not a second bus.
- **The boat is a config file.** Paths, thresholds, and the equipment list live in JSON. Another boat is another file, not a fork.
- **Open protocols, no product lock.** NMEA 2000, NMEA 0183, and Signal K. No accounts, no license server, no telemetry, no paywall.
- **It has to work with no internet.** The app is a PWA. On the boat's Wi-Fi it talks to the Pi. The shell is cached so it still opens when the phone has no route to the wider internet.
- **It has to be testable ashore.** `npm run local` plays a log through a real Signal K server, with no Docker. `docker compose up --build` does the same thing in containers. The HR38 does not need to be in the water, or even in the country.

## Architecture

On board, the Raspberry Pi 4 is the only computer this system adds. Signal K holds the live model. The alarm engine subscribes to it. Phones open the PWA.

```mermaid
flowchart LR
  subgraph boat [On board]
    backbone[SeaTalk NG]
    hat[MacArthur HAT]
    ble[Victron BLE]
    sk[Signal K]
    alarms[Alarm engine]
    backbone --> hat --> sk
    ble --> sk
    sk --> alarms
  end
  phone[PWA]
  sk --> phone
  alarms --> phone
  alarms --> uplink[ntfy when a tunnel is up]
```

At home the same processes run in Docker. A multiplexed log stands in for the backbone. Details, including how the anchor circle is computed, are in [docs/architecture.md](docs/architecture.md). A separate computer for a local language model, if one is added later, is discussed in [docs/local-llm-hardware.md](docs/local-llm-hardware.md). Temperature sensors for the HR38 are sketched in [docs/temperature-sensing.md](docs/temperature-sensing.md). The approximate electrical layout is in [docs/electrical.md](docs/electrical.md). The logbook (v1) is in [docs/logbook.md](docs/logbook.md). A parked note on Raymarine EV-200 visibility, and optional manual remote control, is in [docs/autopilot-control.md](docs/autopilot-control.md). Nothing has been bought. Later work is listed in [ROADMAP.md](ROADMAP.md).

## The HR38, as recorded

`packages/boat-config/boats/hr38.json` is only the equipment that was written down:

- 400 Ah LiFePO4 house bank (four Renogy batteries) with a Victron SmartShunt. Bank current is the shunt; each Renogy current path is separate and stays empty until Bluetooth is added
- Optima BlueTop AGM starter battery, and a separate bow-thruster battery whose chemistry was not recorded
- two Victron MPPT 100/20
- Renogy 3000 W inverter
- 115 A alternator
- diesel tank of about 220 L, with a Racor 500 pre-filter
- Airmar DST810 depth, speed, and temperature
- Raymarine Axiom display
- Johnson 4000 manual bilge pump, plus an automatic bilge float switch
- Starlink Mini
- anchor rode of 50 m chain and 40 m rope
- one forward-deck PoE RTSP/ONVIF camera, planned, not installed

GPS and wind are unknown. AIS and radar are not fitted; the local playback still publishes a handful of simulated targets so the AIS list can be tried ashore. The autopilot is not present. v0 does not invent a receiver on the boat. The alarm engine still watches `navigation.position`, because a fix can arrive from the Axiom or from somewhere else without a dedicated GPS being on the list.

## Quickstart

Node.js 22 or newer runs the fake boat directly. Node 24 works. Docker is optional.

### Windows, macOS, or Linux, without Docker

On the Windows 11 PC, PowerShell is enough. The same two commands work in Git Bash, Terminal, or any other shell. Unpack the repo, then from its root:

```powershell
npm ci
npm run local
```

`npm ci` installs the Signal K server and the rest of the dependencies. That first install is the slow step. `npm run local` builds the app, plays `deploy/signalk/hr38.log`, arms the simulated anchor drop, and serves the phone UI.

Open [http://localhost:8080](http://localhost:8080). Ctrl+C stops every process. The startup log also prints the phone URL on the LAN. Keeping it running with the window closed, and installing it on a phone, is [docs/service.md](docs/service.md) and [docs/phone.md](docs/phone.md).

| Port | What it is |
| --- | --- |
| 8080 | The PWA. `/signalk` and `/api` are proxied here, same as the Docker nginx config. |
| 3000 | Signal K's own UI and data browser. |
| 8787 | The alarm engine. The app reaches it through `http://localhost:8080/api`. |
| 8789 | Notifier. Without a fetched ntfy binary this is the stub at [http://localhost:8789/inbox](http://localhost:8789/inbox). After `npm run ntfy:fetch` it is a local ntfy server. |
| 8443 | Optional HTTPS, after `npm run tls:create`. HTTP on 8080 stays up. |

`npm ci` may warn that an optional native module failed to build (serial port or Bluetooth). Those modules are for a real MacArthur HAT and Victron radio. The fake boat does not use them, and the install still succeeds.

The log is the same 160 second loop described below. The anchor watch is already armed on its drop point. The simulated boat and the five AIS targets sit just west of Preveza so the Ionian chart pack, if installed, shows coastline around them.

## Chart packs

The map widget draws offline PMTiles packs from `data/charts/` (the boat file's `charts.directory`). With no pack it still draws the boat, the track, AIS, and the anchor circle on a plain background and says "No chart pack installed". Packs are not in git.

`tools/charts/build-pack.sh` builds one pack. Prerequisites: `curl`, `python3`, GDAL (`gdal_contour`), `tippecanoe`, `osmium`, and the [pmtiles](https://github.com/protomaps/go-pmtiles) CLI. It does not download tiles from openstreetmap.org or OpenSeaMap. The base map is a bbox extract of a Protomaps daily build (`PMTILES_BUILD` overrides the URL). Seamarks are filtered from the Geofabrik Greece OSM extract (`OSM_PBF` overrides the file) on `seamark:type`. Depth contours come from the EMODnet Bathymetry 2024 DTM (CC BY 4.0), contoured with GDAL and packed with tippecanoe.

```bash
tools/charts/build-pack.sh ionian 19.4 38.0 21.3 39.6 14
```

Arguments are name, min longitude, min latitude, max longitude, max latitude, and max zoom. The result is `data/charts/<name>/` with `manifest.json` and the `.pmtiles` files. The local server answers HTTP Range requests, which PMTiles needs. Unzip a published pack so that `sailboat-os/data/charts/<name>/` exists, then restart `npm run local`.

### Docker

```bash
docker compose up --build
```

Then open:

- [http://localhost:8080](http://localhost:8080) — the PWA. Add it to the home screen from the browser if you want the installed shell.
- [http://localhost:3000](http://localhost:3000) — Signal K's own UI and data browser.
- [http://localhost:8789/inbox](http://localhost:8789/inbox) — alerts the ntfy stub accepted.

The first start pulls the Signal K image, which is large. `docker compose down` stops it.

The playback log lasts 160 seconds and then loops. The alarm engine arms an anchor watch on the log's drop point, so you do not have to tap "Set" to see a drag alarm. The banner on the page says the data is simulated. The header always shows house-bank charge, active alarms, position, and wind speed, in the same column as the page. It is not part of the layout. The pages come from a layout file. Manage, the grid icon in the header, opens editing directly. A normal page has no edit controls. The Alarms page stays in the nav until it is deleted. Recent alarms fold closed on this device only; active alarms stay visible. Simple widgets can change their Signal K path. Wind, Alarms, the chart, AIS targets, and Anchor watch are compound: they are placed as one unit and have no per-field bindings. The chart is observe-only and is not a navigation chart. Widgets stay read-only, and a bad layout file falls back to the built-in pages. Export and import use the same JSON. The Wind tab is a boat-up compass: apparent and true wind, heading when it exists, and speed and depth in the units from the boat file. The HR38 has no confirmed wind instrument, so a quiet bus shows `--` rather than a fake zero. The fake-boat log publishes a shifting breeze so the dial moves ashore.

| Seconds | What you should see |
| --- | --- |
| 0–25 | Quiet swing. No active alarms. House battery near 78%, starter near 12.7 V, depth near 6.5 m. |
| 25–45 | House battery alarm, state of charge 18%. |
| 45–65 | Starter voltage alarm, about 11.9 V. House battery recovers. |
| 65–85 | Bilge float alarm. |
| 85–115 | Still on the hook. Position, wind, depth, and the batteries keep updating every second. |
| 115–145 | The fix walks south of the drop. Anchor drag alarm. |
| 145–160 | Back inside the watch circle, then the log repeats. |

To hold the outward notifier and watch the queue, tell the stub to fail and then let it recover:

```bash
curl -X POST http://localhost:8789/control -d '{"online":false}' -H 'content-type: application/json'
curl -X POST http://localhost:8789/control -d '{"online":true}' -H 'content-type: application/json'
curl http://localhost:8789/inbox
```

Signal K's own NMEA sample (`samples/plaka.log` in the server image) is a different track, without the house bank or the bilge. Play that instead with:

```bash
docker compose -f docker-compose.yml -f docker-compose.sample.yml up --build
```

## Tests

```bash
npm ci
npm test
```

`npm test` validates the HR38 file, the alarm rules, the notifier queue, the HTTP API, and the playback log. GitHub Actions runs that, plus the TypeScript check and the PWA build, on every push.

Regenerate the log after changing the fake-boat timeline:

```bash
npm run generate:log
```

## Layout

| Path | What it is |
| --- | --- |
| `packages/boat-config` | Schema, validation, and `boats/hr38.json`. |
| `services/alarm-engine` | Signal K subscriber, rules, local and ntfy notifiers. |
| `services/fake-boat` | Generator for the multiplexed playback log. |
| `services/ntfy-stub` | ntfy-compatible endpoint that can be taken offline. |
| `apps/web` | Mobile-first PWA. |
| `scripts` | `npm run local`, the no-Docker process supervisor and the localhost proxy. |
| `deploy/signalk` | The log and the simulated drop point. |
| `docs/architecture.md` | Longer version of the diagram above. |
| `docs/local-llm-hardware.md` | Research note on a separate computer for a local language model. Nothing bought. |
| `docs/temperature-sensing.md` | Research note on BLE and 1-Wire temperatures for the HR38. Nothing bought. |
| `docs/electrical.md` | Approximate HR38 electrical layout from the owner's diagram. Indicative only. |
| `docs/logbook.md` | Logbook design, plus the v1 one-tap log. Local and append-only. |
| `docs/autopilot-control.md` | Parked research on EV-200 status and optional manual remote control. Not implemented. |

## Development without the full stack

The alarm engine and the PWA can run on the host against a Signal K already on port 3000:

```bash
npm ci
npm test
npm run dev:alarm
npm run dev:web
```

The web dev server proxies `/api` to port 8787 and `/signalk` to port 3000. Set `BOAT_CONFIG`, `SIGNALK_HTTP`, `NTFY_URL`, and `AUTO_ANCHOR_FILE` the same way Compose does if you want the fake-boat behavior.
