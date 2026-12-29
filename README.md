# Sailboat OS

**Current product direction:** [SailboatOS vision](VISION.md) · [Strategic roadmap](ROADMAP.md) · [Opportunity analysis](docs/strategic-opportunities.md). SailboatOS is a local-first intelligent operating companion for the entire sailing lifecycle, particularly short-handed and single-handed sailing. The five pillars are Voyage, Operational (First Mate), Watchkeeper, Vessel (Engineer), and Cruising & Shore Intelligence, connected by a vessel-specific digital twin. Existing technical descriptions below are retained; the observe-and-advise safety boundary is unchanged.

See the [development schedule](docs/DEVELOPMENT_PLAN.md) for current implementation maturity, prioritized remaining work, bench milestones through May 2027 and onboard work from June 2027 at the earliest. The [current roadmap](ROADMAP.md) governs sequencing: canonical documentation reconciliation, targeted reuse preparation, then clean-slate next-version contextual UI and richer [simulation](docs/features/simulation-and-validation.md), and incremental deterministic intelligence. See the [engineering backlog](docs/engineering-reconciliation-backlog.md) for merged work and real residuals. Use [AGENTS.md](AGENTS.md) for routine UI-led delivery; historical research is evidence, not an implementation queue. The existing v0.1 implementation remains as-is as a concept demonstrator and reusable codebase; no required legacy integration, migration or simulator hookup.

Sailboat OS is an open, boat-agnostic layer on top of [Signal K](https://signalk.org). It turns the realtime data a boat already has into a phone and tablet app: instruments, alarms, and later some advice. The first boat is a 1980 Hallberg-Rassy 38, ashore in Greece until spring. The software in this repository still runs at home, on a fake boat. A small bench kit has been ordered; the MacArthur HAT is not part of that kit yet.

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

At home the same processes run in Docker. A multiplexed log stands in for the backbone. Details, including how the anchor circle is computed, are in [docs/architecture.md](docs/architecture.md). A separate computer for a local language model, if one is added later, is discussed in [docs/local-llm-hardware.md](docs/local-llm-hardware.md). Temperature sensors for the HR38 are sketched in [docs/temperature-sensing.md](docs/temperature-sensing.md). The approximate electrical layout is in [docs/electrical.md](docs/electrical.md). The logbook (v1) is in [docs/logbook.md](docs/logbook.md). A parked note on Raymarine EV-200 visibility, and optional manual remote control, is in [docs/autopilot-control.md](docs/autopilot-control.md). A parked note on man-overboard detection, and a possible later automatic stop, is in [docs/mob-detection.md](docs/mob-detection.md). A preliminary design for a Jetson Orin Nano Super and a forward camera that watches for floating hazards in daylight (concept only, not built; the Raymarine Quantum radar stays on its own Wi-Fi link to the Axiom) is in [docs/vision-and-jetson-concept.md](docs/vision-and-jetson-concept.md). The wider product concept, a whole-yacht, locally capable decision-support system whose first proposed application is Voyage Intelligence (comparing routes by performance, weather, crew, safety margins, arrival time, and energy, and showing the trade-offs), is in [docs/product-concept.md](docs/product-concept.md). The supported MapLibre planner and retained legacy comparison are described in [current Voyage implementation status](docs/features/voyage-implementation-status.md). Later work is listed in [ROADMAP.md](ROADMAP.md).

The bench kit ordered so far is a Raspberry Pi 4 (4 GB), a SanDisk High Endurance 64 GB microSD card, and a USB GPS. As of 13 December the Pi is in transit, see [docs/bench-baseline.md](docs/bench-baseline.md). The MacArthur HAT and the sensors stay deferred until a minimal proof works on the boat.

## The HR38, as recorded

`packages/boat-config/boats/hr38.json` is the equipment file the app loads. It has not been rewritten for every note below. Where this section and the file disagree, the file is what the alarms use. The electrical diagram in [docs/electrical.md](docs/electrical.md) is approximate: the owner marked it not 100% accurate, and anything it leaves unclear stays unverified.

- House bank: 400 Ah LiFePO4, four Renogy 12 V 100 Ah batteries with Bluetooth, and a Victron SmartShunt. The SmartShunt measures the house bank and the starter battery separately: the house-bank current through the shunt, and the starter battery voltage on its auxiliary input. The app has `electrical.batteries.renogy1.current` through `renogy4.current`. Those show "not available" until a Renogy Bluetooth plugin is added. They are not estimated from the shunt.
- Starter and bow thruster: separate Optima BlueTop marine AGM batteries. About 75 Ah each is an estimate and is not confirmed. They are isolated with a battery isolator and charged by the Volvo Penta D2-75's 115 A alternator. The diagram does not show the alternator's charge path.
- DC-DC: a Renogy 12 V 60 A charger between the starter and the house bank. It is currently set to 30 A. It has no Bluetooth and no data port.
- Charging: two 350 W solar panels, each on a Victron MPPT 100/20, and a Rutland 1200 wind generator with its own MPPT. The diagram's fuse for the Rutland is unverified.
- Autopilot: Raymarine EV-200, controlled from the Raymarine Axiom MFD, with no dedicated p70s, plus a Geonav/Cetrek backup. Sailboat OS does not command either. See [docs/autopilot-control.md](docs/autopilot-control.md). The boat file records the EV-200 as present: an ACU-200 course computer, an EV-1 sensor core, a rudder reference, and a Type 1 linear drive that the owner reported and has not confirmed.
- Instruments and nav, from that approximate diagram: the Raymarine Axiom 7 MFD, SeaTalk NG (NMEA 2000), and breaker positions for AIS, VHF, radar, wind, log, and depth. The radar is a Raymarine Quantum connected to the Axiom by Wi-Fi only. It is kept independent: Sailboat OS does not join, bridge, or intercept that Wi-Fi link, so radar targets do not reach Signal K. The Airmar DST810 is the recorded depth, speed, and temperature instrument. The panel is cut off on the diagram, so the rest of it is unverified. No separate GPS receiver is recorded on the boat; a fix may still arrive from the Axiom. The wind transducer model is not recorded. The home playback still publishes simulated AIS targets so the list can be tried ashore.
- Two lifejackets, each with an AIS personal locator beacon. The beacon models and their 972 MMSIs are not recorded yet. See [docs/mob-detection.md](docs/mob-detection.md).
- Other gear: owner reports no watermaker (29 Dec; boat JSON still conflicts, see [reconciliation](docs/engineering-reconciliation-backlog.md)); a 2200 GPH bilge pump and a second pump, each with a switch panel, plus a float switch (whether the second pump is a bilge pump or a shower sump is unverified); a Johnson 4000 manual bilge pump, which is what the boat file records; a Renogy 3000 W inverter; about 220 L of diesel with a Racor 500; a Starlink Mini; anchor rode of 50 m of chain and 40 m of rope; a forward-deck PoE camera, planned, not installed (see [docs/vision-and-jetson-concept.md](docs/vision-and-jetson-concept.md) for a possible camera-based floating-hazard aid, concept only).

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

Run `npm run sensors` in a second terminal to see which configured inputs are arriving, their sources and ages, and any clock differences. See the [bench guide](docs/bench-baseline.md#sensor-diagnostics) for an example.

The [time-series recorder](docs/features/time-series-recorder.md) runs as its own process and keeps a local history of selected Signal K paths, with gaps marked. Read it at `/api/history`, export it with `npm run recorder -- export`, and see its state in **Configure → Recorder health**. Set `SAILBOAT_RECORDER=off` to leave it out. It needs Node 24 (or 22.13+). The older one-off bench recorder, `npm run history`, is kept for reading old sessions ([history.md](docs/history.md)).

**Home → System health** shows whether each subsystem (position, heading, wind, depth, speed through water, AIS, steering, house electrical, starter, solar, pressure) and each process is working, and labels simulated data. The same report is at `/api/system-health`. See [data quality and system health](docs/features/data-quality-and-health.md).

Open **Home → Voyage planner (MapLibre)** (`#voyage/maplibre`) for the supported advisory passage planner, including real-weather alternatives where available. In the existing local Windows simulated playback service, the consent-based weather path supports user-initiated downloads and matching cached forecasts, with bounded two-day gusts where eligible. See [current Voyage implementation status](docs/features/voyage-implementation-status.md) for precise runtime conditions, limitations and verification still outstanding. The legacy [Voyage demo](docs/voyage-demo.md) remains available for simulated bench comparisons but is deprecated; no separate Preview or weather-test startup is required. Never use these prototypes for navigation.

| Port | What it is |
| --- | --- |
| 8080 | The PWA. `/signalk` and `/api` are proxied here, same as the Docker nginx config. |
| 3000 | Signal K's own UI and data browser. |
| 8787 | The alarm engine. The app reaches it through `http://localhost:8080/api`. |
| 8789 | Notifier. Without a fetched ntfy binary this is the stub at [http://localhost:8789/inbox](http://localhost:8789/inbox). After `npm run ntfy:fetch` it is a local ntfy server. |
| 8790 | The time-series recorder. The app reaches it through `/api/history` and `/api/recorder` on 8080. |
| 8443 | Optional HTTPS, after `npm run tls:create`. HTTP on 8080 stays up. |

`npm ci` may warn that an optional native module failed to build (serial port or Bluetooth). Those modules are for a real MacArthur HAT and Victron radio. The fake boat does not use them, and the install still succeeds.

The log is the same 160 second loop described below. The anchor watch is already armed on its drop point. The simulated boat and the five AIS targets sit just west of Preveza so the Ionian chart pack, if installed, shows coastline around them.

## Chart packs

The map widget draws offline PMTiles packs from `data/charts/` (the boat file's `charts.directory`). With no pack it still draws the boat, the track, AIS, and the anchor circle on a plain background and says "No chart pack installed". Packs are not in git.

`tools/charts/build-pack.sh` builds one pack. Prerequisites: `curl`, `python3`, GDAL (`gdal_contour`), `tippecanoe`, `osmium`, and the [pmtiles](https://github.com/protomaps/go-pmtiles) CLI. It does not download tiles from openstreetmap.org or OpenSeaMap. The base map is a bbox extract of a Protomaps daily build (`PMTILES_BUILD` overrides the URL). Seamarks are filtered from the Geofabrik Greece OSM extract (`OSM_PBF` overrides the file) on `seamark:type`. Depth contours come from the EMODnet Bathymetry 2024 DTM (CC BY 4.0), contoured with GDAL and packed with tippecanoe.

```bash
tools/charts/build-pack.sh ionian 19.4 38.0 21.3 39.6 14
```

Arguments are name, min longitude, min latitude, max longitude, max latitude, and max zoom. The result is `data/charts/<name>/` with `manifest.json` and the `.pmtiles` files. The local server answers HTTP Range requests, which PMTiles needs. To install a published pack without rebuilding: drop the folder or `name.zip` into `data/charts/inbox/`, open **Charts** on the Map (or MapLibre planner), and choose **Install from inbox**. To publish for in-app Download: `npm run charts:package -- data/charts/<name> --out data/charts/artifacts`, then copy `sha256` from the catalog snippet into `tools/charts/catalog.json` (URLs are already `/charts/artifacts/<name>.zip`). To extend a whole sailing area (charts + coast check + weather probe): `npm run region:prepare -- tools/regions/greece-aegean.json` and build packs with `tools/regions/build-charts.sh` on a GIS machine. See [docs/features/region-extend.md](docs/features/region-extend.md) and [chart-packs.md](docs/features/chart-packs.md).

### Docker

```bash
docker compose up --build
```

Then open:

- [http://localhost:8080](http://localhost:8080) — the PWA. Add it to the home screen from the browser if you want the installed shell.
- [http://localhost:3000](http://localhost:3000) — Signal K's own UI and data browser.
- [http://localhost:8789/inbox](http://localhost:8789/inbox) — alerts the ntfy stub accepted.

The first start pulls the Signal K image, which is large. `docker compose down` stops it.

The playback log lasts 160 seconds and then loops. The alarm engine arms an anchor watch on the log's drop point, so you do not have to tap "Set" to see a drag alarm. The fake-boat log publishes a shifting breeze and simulated AIS targets so the wind dial and the target list move ashore. A quiet bus still shows `--` rather than a fake zero.

The phone UI:

- Header: Home on the left, configurable numeric datapoints in the middle (the default is House %, Amps, SOG, and Depth), and Configure on the right. Manage, the layout icon, is only on layout pages. It is hidden on Home, Configure, and Log.
- Home is a grid of page tiles. There is no bottom page menu.
- When an alarm is active, the newest one is a banner under the header, with Acknowledge, and a link to Alarms when more than one is active.
- Configure holds the header datapoints (toggle and reorder, numbers only), alarm sound, night mode, the wind dial's AIS settings (on or off, and optional max CPA and TCPA), and boat and Signal K status.
- Wind is a boat-up compass with a thin bezel and an outer compass ring (N through NW, plus 30° marks) that rotates with heading. AIS targets sit on that rim as triangles aimed along each target's bearing, coloured by CPA and sized by speed. A separate card under the dial lists the selected target in columns that wrap to the width. HDG and COG are borderless at the top corners. SOG and STW are borderless at the bottom corners. The apparent-wind alarm is set from the dial.
- Log is logbook v1: one tap for a routine entry, an event, or a note, with a Signal K snapshot that includes house current and each Renogy current. An edit keeps the original and adds a revision. CSV export is on the page.

Pages still come from the layout file. Wind, Alarms, the chart, AIS targets, Anchor watch, and the house batteries are compound widgets: one unit, no per-field bindings. A simple widget binds to one Signal K path. The chart is observe-only and is not a navigation chart. Widgets stay read-only. A bad layout file falls back to the built-in pages. Export and import use the same JSON. Manage opens editing on a layout page. A normal page has no edit controls until then.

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
| `docs/mob-detection.md` | Parked research on AIS MOB detection and a possible later automatic stop. Not implemented. |
| `docs/vision-and-jetson-concept.md` | Preliminary design for a switched Jetson Orin Nano Super vision node and forward camera (floating-hazard look-out aid), beside the Pi 4 core. Concept only. Not implemented. |
| [Product concept](docs/product-concept.md) | Historical three-pillar concept and v0 baseline; the five-pillar [VISION.md](VISION.md) and current roadmap supersede its sequencing. |
| [Intelligent Watchkeeper](docs/features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) | Existing observer/advisory UI prototype, target prevention architecture and outstanding acceptance criteria. No steering authority or onboard validation. |
| [Weather data sources](docs/weather-data-sources.md) | Historical provider research; Open-Meteo point routing is implemented in part, broader gridded sources remain research. |
| [Voyage implementation status](docs/features/voyage-implementation-status.md) | Current supported planner, weather paths, experiment maturity, limitations and verification backlog. |
| [Anchorage and marina data sources](docs/anchorage-data-sources.md) | Research on anchorage and marina data sources (Navily terms, OpenStreetMap/OpenSeaMap, mivport, ActiveCaptain and others), with licences, offline suitability and a sourcing recommendation. Not implemented. |
| [Release and rollback](docs/release-and-rollback.md) | Reproducible install from a clean clone, playback on other ports, the 14 December 2026 test baseline, release tagging convention and rollback with the data files to keep. |
| [HR38 inputs inventory](docs/hr38-inputs-inventory.md) | Every boat input SailboatOS uses or plans to use, with Signal K path, expected source, status and how to confirm it at the spring 2027 survey. |
| [Time-series recorder](docs/features/time-series-recorder.md) | The local history of selected Signal K paths: design, schema, defaults, retention, power-loss handling, API, export and replay, open decisions. |
| [Data quality and system health](docs/features/data-quality-and-health.md) | Shared valid/estimated/stale/missing/invalid states and per-path rules, subsystem and process health, `GET /api/system-health` and the System health page. |
| [AGENTS.md](AGENTS.md) | Current lean delivery: one owner-selected end-to-end task, direct Windows integration and safety constraints; no fixed agent split. |

## Development without the full stack

The alarm engine and the PWA can run on the host against a Signal K already on port 3000:

```bash
npm ci
npm test
npm run dev:alarm
npm run dev:web
```

The web dev server proxies `/api` to port 8787 and `/signalk` to port 3000. Set `BOAT_CONFIG`, `SIGNALK_HTTP`, `NTFY_URL`, and `AUTO_ANCHOR_FILE` the same way Compose does if you want the fake-boat behavior.
