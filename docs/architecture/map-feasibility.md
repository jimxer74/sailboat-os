# MAP-01 · Context maps and offline coverage

**Decision proposed for #121, against main `bcc1b21`.** Keep the existing SVG for bounded anchor and weather scenes. For exploring geography, trial **one lazy 2D MapLibre view per client** backed by a permanent coarse world outline and locally served, immutable regional PMTiles. Start with a read-only offline trial. Defer automated acquisition, SQLite and provider selection until the measurements and rights checks below pass.

The map supplies context. A visible coastline, an apparently empty tile or an overlaid candidate says nothing about navigability, land intersection, depth or clearance. Never route against display geometry or send a route to equipment. Leave chart work, detailed weather inspection and local cruising guides to their specialist tools.

## Renderer evidence

Windows laptop, Node 24.12.0, headless Chrome 159, Intel UHD via ANGLE/D3D11, 800 × 480 CSS pixels, DPR 1. Installed MapLibre GL JS 6.21.0 and PMTiles JS 4.5.0. No new dependency. Three mount/move/remove passes in one page per mode. Each cell lists the three runs.

| Synthetic scene | Startup ms | Median / p95 update ms each pass | Main JS heap MiB before removal |
|---|---:|---:|---:|
| SVG group transform | 157 / 33 / 33 | 17 / 17 | 1.1 / 1.3 / 1.4 |
| MapLibre GeoJSON | 533 / 124 / 125 | 17 / 17 | 8.9 / 10.6 / 12.6 |
| WebGL disabled → SVG | 258 / 33 / 33 | 17 / 17 | 3.7 / 4.3 / 4.6 |

[Bench and synthetic scene](../../tools/map-feasibility/bench.mjs) use only loopback assets. Each pass has an 801-point coast profile, 401 track points, a route and 30 AIS dots. Startup runs from mount through two animation frames, including initial GL module import and map idle, excluding browser launch. Each of 60 steps pans up to 60 px and scales from 1× to 1.7×. Timings end at GL render events or SVG animation callbacks, rounded to ms. This measures callback cadence, **not** screen presentation latency. All removals left zero host children. Heap rose between passes, with no forced collection. This does not establish a leak or memory ceiling. CPU utilization, worker/GPU memory, labels, archive I/O, touch latency, Pi and mobile performance remain unmeasured.

**Interpretation.** SVG wins for the current [local metre scene](../../apps/next/src/scene.ts) with redundant text. The GL startup cost buys geographic projection, tile selection, label placement and interaction for a full map. Canvas plus raster would avoid WebGL but needs a second tile pipeline, baked labels at multiple densities and custom picking. Do not build that fallback yet. On unsupported WebGL2, retain the bounded schematic and textual distances/bearings only where independently supplied. On context loss suspend rendering, retain camera and accessible lists, attempt one clean remount and otherwise stay in fallback. Only initialization failure was exercised.

Reuse [host patterns](../../apps/web/src/sail-map-host.ts) for local workers, one-time PMTiles registration if serving ranges, resize and removal. Reuse [byte-range handling](../../scripts/serve.mjs) and manifest validation ideas from [chart packs](../features/chart-packs.md). Leave the [Voyage planner](../features/voyage-wizard-maplibre-migration.md), pack manager, catalog, inbox, engine-coast overlay and service state alone. Avoid its all-packs attachment and preserved drawing buffer. Mount only when visible, update separate track/AIS/route sources without rebuilding land, coalesce changes, detach listeners and remove on final close. Keep north-up, neutral water background, land fill and sparse relevant names with locally licensed fonts. Check the existing host's water polygon tearing case. Omit contours, buildings, terrain, seamarks and remote glyphs. Hiding layers alone saves no archive bytes.

## Data and distribution gates

| Candidate | Permitted path and limits |
|---|---|
| Permanent overview | [Natural Earth terms](https://www.naturalearthdata.com/about/terms-of-use/) place their data in the public domain and permit modification and redistribution. Bundle a pinned, simplified [1:110m land layer](https://www.naturalearthdata.com/downloads/110m-physical-vectors/) with voluntary credit. The listing gives 68.07 KB for v4.0.0 download, not decoded size. Version the transformed copy with the app. Label it coarse even when enlarged. Small islands and inlets may disappear. A global low-zoom PMTiles alternative unifies styling but adds archive, license and availability dependencies. |
| Regional vectors | [Protomaps downloads](https://docs.protomaps.com/basemaps/downloads) describe the OSM-based basemap as an ODbL Produced Work, document partial downloads and discourage hotlinking. If approved, select a dated v4 [build](https://maps.protomaps.com/builds/) and [extract](https://docs.protomaps.com/pmtiles/cli) a bbox or polygon off-device with a maximum zoom. Retain the source URL, build ID, compatible schema/style, bounds, notices and output digest. Verify a full upstream file against its published hash if used. A partial cutout needs its own trusted digest. Daily builds have limited retention (past week plus latest per patch). Never depend on yesterday's URL surviving. |
| Serving and reuse | Distribute verified extracts from owner-controlled storage under the applicable notices, never proxy public tile servers. Show **© OpenStreetMap contributors · Protomaps** linked to [OSM copyright](https://www.openstreetmap.org/copyright) and the source, with offline license text and URLs. Follow [OSMF attribution guidance](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines). Before redistribution verify the exact artifact and notices, including whether changes create a derivative database with [ODbL share-alike and access obligations](https://opendatacommons.org/licenses/odbl/1-0/). Review fonts, styles, icons and renderer notices separately. |
| Excluded sources | Public OSM [raster](https://operations.osmfoundation.org/policies/tiles/) and [vector](https://operations.osmfoundation.org/policies/vector/) services prohibit bulk/offline prefetch. Open data rights do not grant server capacity. No recurring automated upstream access, bandwidth allowance, hosted API license or paid service assumed. |

Use an owner-approved release cadence, initially manual publication of dated snapshots. Client refresh checks a small version manifest only when permitted. Do not copy the dated URL or eight-way download setting in [the legacy builder](../../tools/charts/build-pack.sh). No upstream tiles were fetched in this study.

## Coverage without a pack manager

**One local contract.** The boat host owns files and a small coverage index. A client requests versioned tile coordinates and reads coverage status, attribution, source date and available zoom. A thin host resolver can select an archive and return a tile, or a versioned archive URL for a local range reader. Prefer a single tile endpoint for multiple shards, keeping file selection off phones. Keep the world outline in the client too. Losing the boat LAN leaves only the bundled overview and already available client data, even if the Pi holds detail.

- **First backend:** immutable [PMTiles](https://docs.protomaps.com/pmtiles/) shards aligned to a fixed grid with one owner per tile and zoom. Map need to shard IDs automatically. Simpler integrity checks, rollback and mostly sequential writes, at the cost of overfetch and replacement bytes. Use stable IDs keyed by release, layer, zoom band and cell. Merge duplicate requests across clients. Share lower zooms. Do not stack overlapping old and new maps.
- **Alternative:** SQLite keyed by release/layer/z/x/y permits fine corridor fetch, negative entries and incremental eviction. It adds transaction recovery, indexing, compaction, write amplification and potentially many requests. Reconsider only if measured shard waste warrants this and an authorized tile distribution endpoint exists.
- **Display states:** distinguish verified detail, dated/stale detail, coarser fallback and missing/error. Only a verified coverage manifest with explicit empty semantics can identify a valid empty tile. An absent archive entry, timeout, 404, corrupt range or unsupported schema is unknown by default. Keep coarse land visible under missing detail, mark gaps and show actual resolution/date. Never paint missing coverage as confirmed open water.
- **Need order:** protect global overview, then the current qualified yacht area and nearby coast, settled viewport, explicit candidate corridor and destination. Use coarse regional z10–12 and selective z14. Debounce panning, drop obsolete speculative work, cap look-ahead. Do not turn a free-text intent into coordinates or send tracks to an upstream vendor. Show coverage, bytes, protect/unprotect and pause controls instead of installation names.
- **Transfer policy proposal:** off until owner opts in to a permitted source and network. Default pause on metered, unknown or offline networks. Allow an explicit bounded one-off override. Start with one low-priority transfer, a 50 MB daily transfer ceiling including retries, and a user stop that cancels I/O. Resume only against the same immutable version and validator. Otherwise discard the partial. Back off on errors and respect server limits. Local reads stay available during pauses.
- **Consistency and failure:** stage to a temporary file, validate length, digest, archive structure, expected footprint and attribution, then atomically switch a versioned index for the requested area. Pin active readers to one release. Keep the previous good index through restart. Quarantine corrupt data, retry only within budget, and never advertise staged bytes. Evict least recently used unprotected, unreferenced detail first. If pinned data or free-space reserve prevents replacement, stop and explain. Shed map work before recorder, Signal K or alarms experience contention.

## Storage evidence and qualification

Local Windows `data/charts` manifests, Ionian dated 10 Dec 2026 and others 20 Dec. [Directory inspection](../../tools/map-feasibility/sizes.mjs) summed each compressed tile offset once per archive through each zoom. All z14 sums matched header tile-data lengths. Decimal MB, rounded, base only. These are local samples, not estimates of upstream range traffic or exact future extract sizes.

| Footprint (west,south → east,north) | ≤z10 payload | ≤z12 payload | ≤z14 payload | z14 file |
|---|---:|---:|---:|---:|
| Cyclades 24,36 → 26.6,38.2 | 1.39 | 3.99 | 13.94 | 13.97 |
| Crete 23.3,34.7 → 26.5,36.2 | 1.20 | 5.24 | 20.26 | 20.28 |
| Ionian 19.4,38 → 21.3,39.6 | 2.41 | 6.74 | 19.91 | 19.92 |
| Peloponnese 21,36.2 → 24.2,38.5 | 4.39 | 20.45 | 77.58 | 77.62 |
| Four files, no cross-file deduplication | 9.39 | 36.42 | 131.69 | 131.79 |

Budget examples before metadata and transfer overhead: Ionian plus Peloponnese z12 ≈ 27.19 MB. Four regions z12 with Ionian replaced by z14 ≈ 36.42 − 6.74 + 19.91 = 49.59 MB. All four z14 need about 264 MB for simultaneous old and new files. Coverage density varies too much to extrapolate by coastline length. A provisional 1–2 GB cache is a discussion ceiling, not a reservation. Count staging and rollback inside it. Require measured free space after the next write to exceed an independent OS and recorder reserve (size from observed recording growth, retention and recovery margin). No Pi free-space measurement exists here.

## Staging and decision

1. **MAP-02:** offline-only viewer with one approved local extract and coarse fallback. Test boundaries, omitted islands, local names, attribution, missing vs empty, offline start, context loss and camera recovery. Keep existing SVG cards. No acquisition.
2. **MAP-03:** test read-only versioned serving on the [planned Pi 4, 4 GB and 64 GB microSD](../../README.md) with one then two phones/tablets. Use isolated replay. Measure cold/warm first useful map, p95 interaction latency, dropped frames, heap/GPU growth over 20 remounts on each client, and Pi range latency, CPU, RSS, writes and free space. Compare recorder gaps, Signal K latency and independent alarm timing against a map-off baseline. Reject regressions. Exercise Wi-Fi loss, no WebGL, corrupt files, low disk, interrupted staging and reboot.
3. **MAP-04 only after owner selection:** qualify upstream rights, hosting cost, grid size, refresh age, storage reserve and network budgets. Trial stop/resume and protected eviction against a local test origin before enabling any automatic extension. Pick SQLite only with evidence of a meaningful advantage.

Reproduce from a checkout with existing dependencies and Chrome installed. The first command accepts an optional browser executable path. The second requires the local archives, which are excluded from Git.

```powershell
node tools/map-feasibility/bench.mjs
node tools/map-feasibility/sizes.mjs data/charts/aegean-cyclades/base.pmtiles data/charts/crete/base.pmtiles data/charts/ionian/base.pmtiles data/charts/peloponnese/base.pmtiles
```
