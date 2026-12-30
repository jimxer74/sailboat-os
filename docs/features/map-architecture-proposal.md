# Next-generation map architecture — assessment and proposal

30 December 2026 · ChatGPT architecture assessment for owner review. **Proposed, not an accepted production architecture.** Owner's direction: SailboatOS is an intelligence companion rather than a sophisticated chartplotter; manual regional chart-pack installation is undesirable; useful geographical coverage should extend automatically when connectivity and onboard resources permit. [MAP-01 #121](https://github.com/jimxer74/sailboat-os/issues/121) is the independent feasibility study, not production implementation. Its report is reserved at `docs/architecture/map-feasibility.md`; this document preserves the original architecture proposal separately.

## 1. Product boundary

| Existing application/equipment | Primary strength |
| --- | --- |
| Navionics | Detailed nautical chart interpretation and conventional navigation/planning |
| Raymarine Axiom, Quantum and AIS | Operational navigation and independent marine equipment |
| Windy / PredictWind | Weather exploration and forecast comparison |
| Navily | Destination knowledge, anchorage reviews and marina information |
| SailboatOS | Yacht-specific contextual understanding, implications, anticipation, opportunity comparison and preparation |

SailboatOS should visualize qualified intelligence in geographical context, not compete on nautical chart detail. It must not replace charts, radar, AIS, lookout, skipper judgement or independent alarms. No automatic route activation, chartplotter/autopilot control or radar interception. Follow [SAFETY](../../SAFETY.md).

Three distinct needs:
- Local operational picture: position, reported anchor and measured swing, track, nearby AIS, wind, scale and geographical shelter context (not a holding, safe water or shelter guarantee).
- Passage/opportunity exploration: candidate routes, forecast encounter conditions, alternatives, constraints, timing and qualified replenishment options.
- Strategic overview: broad cruising regions and relationships between possible future stops. An intent is not a waypoint, and a conceptual direction is not a route.

## 2. Existing implementation and reuse assessment

Repository examined at `1b10a7fdd164fd609a2446fc3289854b7f382bac`. Owner reports SVG interactive mapping was occasionally unresponsive; MapLibre became the v0.1 default. No independent rendering benchmark was performed in this assessment.

- [v0.1 MapLibre migration](voyage-wizard-maplibre-migration.md): main interactive planner and realtime map use a shared MapLibre host; standalone SVG planner/demo retired, small SVG results illustrations remain.
- [Shared host](../../apps/web/src/sail-map-host.ts): worker, PMTiles protocol, styles, lifecycle, resize and overlay hooks are reuse candidates. [Package manifest](../../apps/web/package.json) pins MapLibre GL 6.21.0 and PMTiles 4.5.0 at the inspected revision. Verify actual installed versions before experiments.
- [Chart packs](chart-packs.md): named region PMTiles archives, catalog, inbox/zip and explicit download/install workflow; checksum validation, staged promotion, local serving and coverage hints. Heavy geography generation is offboard. Preserve useful validation, lifecycle and storage ideas, not the pack-manager experience.
- [Pack coverage helpers](../../apps/web/src/sail-map-packs.ts): bounding-box intersection is a rough coverage indication, not proof every tile or zoom is present. Dateline handling is explicitly incomplete.
- [Next SVG scenes](../../apps/next/src/scene.ts) and [scenario schema](../../apps/next/src/scenario.ts): bounded north-up operational illustrations based on supplied fictional local geometry; no real map service. Preserve their low complexity and truthful unknowns.
- v0.1 display chart coverage is separate from route engine coastline/land-check coverage. Installing a display pack never extends route qualification. Preserve this distinction and expose conflict/unknown when relevant.

| Renderer | Advantages | Limitations and proposed use |
| --- | --- | --- |
| SVG | Simple inspectable graphics, bounded scenes | Do not render huge coast geometry or rebuild many DOM features during pan/zoom; retain small anchor/weather pictures |
| Canvas | Efficient custom drawings | Developing projections, gestures, labels and hit-testing ourselves increases maintenance; use specialized overlays/fallback only as justified |
| Leaflet + raster tiles | Mature simple 2D interaction | Fixed tile styling, larger raster transfers at some scales and fewer vector styling options; credible fallback candidate |
| MapLibre + vector tiles | Browser GPU rendering, smooth interaction, dynamic vector styles and GeoJSON overlays | WebGL, worker, memory and device requirements; preferred interactive renderer subject to bench and hardware qualification |

**Proposed decision:** retain MapLibre for interactive geography; keep lightweight SVG/Canvas for limited operational pictures. Renderer and acquisition architecture are independent decisions. Do not equate keeping MapLibre with keeping manual chart packs. Do not instantiate a full map for each weather card.

## 3. Logical architecture

```text
Contextual UI (Stay / Plan / Sail)
   |-- bounded schematic (SVG / Canvas)
   +-- shared movable interactive Map component (MapLibre, 2D)
           |-- domain-owned display overlays
           |     qualified yacht state, AIS, tracks, forecast,
           |     candidate passages, intent-related opportunities
           +-- local map source / style / coverage metadata
                   |
                   v
           Raspberry Pi shared map service
           |-- protected global overview
           |-- versioned persistent regional/local geography
           |-- coverage index, pinned areas and storage accounting
           +-- policy-controlled acquisition worker
                       |
                       v
              approved archive/tile distribution source

Independent domain calculations and route/land-check authority
are NOT supplied by or controlled by the display cache.
```

Serve local data to all connected browsers; render interactively on the client rather than generating screen images on the Pi. Keep style, sprites/fonts/glyphs and other necessary resources available locally for complete offline behavior. Use a single shared style and small host interface (mount/unmount/resize, focus/extent, zoom, night theme, overlay updates and explicit coverage). Lazy mount expensive interactive maps; suspend when hidden, release resources on destruction; update only changed data and cap rendering/overlay complexity. Prefer one interactive instance per visible exploration surface, not many simultaneous mini-maps.

Keep geographical presentation contracts small: positions/geometry (explicit WGS84 lon/lat or documented local metric reference), feature ID/type, observed vs estimated vs candidate provenance, observation/forecast validity, quality and coverage. Domain logic owns quantities, alarm state, route qualification, forecast encounter times and relevance; map merely displays them. Map failures must not suppress messages or alter any function. Keep sim and live overlays isolated; no live position or real geography inferred from fictional scenario coordinates. Calculate distance and safety-related geometry in qualified domain functions, not screen pixels or naive Web Mercator distances.

## 4. Visual and interaction design

Neutral gray land, muted water, legible coastline/islands, selected place names and useful major roads near destinations. Light/night palettes. No terrain, extruded buildings, dense irrelevant POIs, marine soundings or mandatory nautical-chart layers. A scale, north indication, clear source/coverage status and compact non-navigation identity remain necessary. Reserve color for qualified wind/wave ramps, selected routes, severity and meaningful opportunities. No green safe-water implication.

Map is a stable independently movable component under [configurable contextual layouts](../ux/DESIGN-PHILOSOPHY.md#configurable-contextual-layouts-owner-direction-30-december-2026). Small glance view can expand into interactive pan/zoom. Do not create another layout system. General settings belong in Settings; component-specific controls stay on the component. Preserve latest owner rule: pages are views, alerts/warnings remain visible irrespective of page or map arrangement.

| Context | Typical overlays (when qualified) |
| --- | --- |
| Stay — at anchor | Yacht, anchor circle, track, nearby AIS, wind; independent anchor controls remain accessible |
| Stay — at a marina or on a mooring ball | Position, local geography and relevant replenishment information |
| Plan | Candidate passages, departure timing/weather, alternative comparison and preparation |
| Sail | Track, progress, nearby traffic, upcoming conditions; destination surroundings and arrival-related concerns during approach, not chart guidance |
| Strategic exploration | Broad goal regions, supported candidate relationships and weather opportunities |

Use simple static overlays initially. [Animated weather concept](animated-voyage-weather-visualization.md) is optional later, scoped to selected route/time with static fallback; never continuously animate all components. Coastal wave values are not an in-bay sea-state model. Reuse existing [weather-window experience](../ux/scenarios/weather-window-awareness.md) and [cruising intent](../ux/scenarios/cruising-intent.md); no geographical inference from a free-text objective. Goal entry is in Settings, not a permanent header line (owner change in #118).

## 5. Progressive automatic coverage, not user-managed chart packs

Three levels of data:
1. **Permanent worldwide overview:** protected, bundled/install-time low-resolution coastline/land/water and major names; usable offline on first start. Generalized coastlines omit hazards and small islands; never zoom them into an apparently detailed chart.
2. **Regional context:** medium-resolution coastal/cruising area and explicitly considered passage corridors, acquired incrementally where useful.
3. **Local detail:** higher-resolution geometry around current yacht, intended stops and areas actively explored, subject to resource and source policy.

Priority: immediate surroundings; nearby region; explicit candidate corridors; candidate destinations; strategic region overview; other explored areas as space permits. Use qualified current position, debounced viewport and explicit candidate geometry. Do not download the entire Mediterranean simply because the owner enters an Ionian goal. Never send live position/route to an external provider silently; tile requests disclose area, so explain and configure this in acquisition policy.

When connectivity returns: determine missing coverage by zoom/version, check source permission, connection policy, byte allowance, free space and system load; queue only eligible data, acquire and verify, atomically make available. Retry/resume with backoff and cancellation, not repeated unbounded requests. Deduplicate work across clients. Retain valid previous coverage if acquisition is interrupted. Stop/evict optional map data before compromising independent alarm/recorder/Signal K storage or bandwidth.

Owner configures once rather than confirming each named region:
- Automatic coverage off/on, initially opt-in to a qualified source and policy; unmetered connections only as proposed default. Unknown/metered connections do not silently become unmetered. Optional explicit byte budget for other connections, manual-only mode, pause/stop.
- Small storage/transfer budget and visible current use, automatic acquisition state, errors and coverage; optional Keep this area offline and release protection. Protect current useful area and world fallback; indicate if pinned data exhausts available budget.
- No manual zip, area packs or catalog selection required in ordinary use. Existing v0.1 behavior unchanged. Automatic acquisition may internally manage chunks/archives without exposing their names.

## 6. Data sources and distribution rights

Preliminary public-documentation check 30 December 2026. Data licensing and access/service permissions are separate.

| Candidate | Proposed use and qualification |
| --- | --- |
| [Natural Earth](https://www.naturalearthdata.com/) / [terms](https://www.naturalearthdata.com/about/terms-of-use/) | Public-domain generalized geography; very compact world fallback. Not suitable for local navigation or collision/land clearance. |
| [Protomaps basemap](https://docs.protomaps.com/basemaps/downloads) | OSM-derived vector geography in PMTiles; ODbL Produced Work attribution/obligations. Strong candidate for prebuilt overview/detail, not an authorized production distribution source by default. |
| [OSM land polygons](https://osmdata.openstreetmap.de/data/land-polygons.html) | Possible separately qualified analytical input; verify version, accuracy and license. Never infer route engine coverage from display data. |
| OpenSeaMap / EMODnet | Optional later investigation only if concrete user need; not required for initial simple map. No provider or license approval implied. |
| Commercial marine charts | Leave detailed nautical navigation to existing dedicated tools; no copying proprietary chart data. |

[Protomaps getting started](https://docs.protomaps.com/guide/getting-started) illustrates a roughly 60 MB global z0–6 extract; [downloads](https://docs.protomaps.com/basemaps/downloads) describes a roughly 120 GB planet z0–15 archive. These are documented examples, not current measured SailboatOS asset sizes; the global archive is not appropriate onboard. [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli) supports selective extracts. The provider discourages hotlinking to downloads; source URLs may change. Qualify allowed automated extraction/distribution/redistribution and attribution before enabling acquisition.

The official OSM [raster tile policy](https://operations.osmfoundation.org/policies/tiles/) and [vector tile policy](https://operations.osmfoundation.org/policies/vector/) restrict bulk/offline prefetching. Do not use these public services as an unlimited automatic offline cache. Prefer prebuilt open-data distribution or a provider explicitly allowing the intended caching/prefetching. Evaluate self-hosted object storage only if necessary; no paid service or large download approved. Record dataset/license/version, attribution, source URL/terms, schema compatibility and verified integrity per asset. Preserve attribution offline.

## 7. Storage and service options

| Option | Benefits | Tradeoffs |
| --- | --- | --- |
| Auto-managed PMTiles extracts | Reuses existing archive technology, compact immutable files, simple staged validation and protected fallback | Coarse eviction, overlaps and replacement overhead; bounded extract jobs/version handling |
| Persistent vector tile cache (SQLite or equivalent) | Incremental per-tile acquisition, precise coverage/dedup/eviction | More cache/index and transactional/service work; source request permissions and schema consistency essential |

Longer-term preference: shared persistent tile cache with stable local version-aware XYZ interface such as `/maps/tiles/{dataset-version}/{z}/{x}/{y}`, not an upstream proxy that fetches arbitrary URLs. A local PMTiles source/adapter is fine behind that interface. Keep PMTiles for baseline, distribution and optional protected regions. [PMTiles concepts](https://docs.protomaps.com/pmtiles/) explains range requests and whole-file rewrite requirements; archives are not in-place mutable tile databases. First implementation may simply auto-manage small PMTiles extracts if MAP-01 demonstrates lower complexity. Do not build both storage systems prematurely.

Coverage index distinguishes actual valid tile/confirmed empty tile, unknown/missing tile, stale/version-incompatible tile and lower-resolution substitute. Don't turn missing/error into empty ocean or overzoom coarse data without indicating detail limitations. Handle dateline/poles where applicable to projection, clipped extents, schema changes and duplicate/overlap consistently. Local serving must work even when acquisition process unavailable. Validate sizes, hashes/source manifests where available, paths, format/schema and bounded decompression; stage+atomic publish, cleanup interrupted temporary data, avoid filling disk during updates. Reserve space for both old/new copies and metadata. One low-priority acquisition worker initially. No heavy planet processing, GDAL or tippecanoe on the Pi.

## 8. Provisional resource budget (not measured)

At latitude 38 degrees, approximate square tile width at zoom z is 40075 km × cos(38 degrees) / 2^z. For a bounding square of side 2 × radius_NM × 1.852 km, rough tile count through maxzoom is (side / width)^2 × 4/3. At 25 KB compressed per tile, illustrative rounded sizes are:

| Bounding radius | Max zoom | Approximate tile count | Approx. payload |
| --- | ---: | ---: | ---: |
| 50 NM | 12 | 770 | 19 MB |
| 5 NM | 14 | 123 | 3 MB |
| 10 NM | 15 | 1,970 | 49 MB |
| 25 NM | 14 | 3,070 | 77 MB |
| 25 NM | 15 | 12,300 | 307 MB |

These are coarse area-based estimates, NOT exact tile counts or transfer forecasts. Tile alignment, small-area minimum counts, empty ocean, feature density, archive dedup, latitude, requests and overhead change results; measure actual datasets and include styles, indexes, update staging and filesystem allocation. Each additional zoom approximately quadruples dense coverage.

| Initial engineering proposal | Value to validate |
| --- | --- |
| Permanent world data | ~60 MB z0–6 reference, or smaller Natural Earth fallback |
| Detailed cache target / initial total map cap | 1 GB / 2 GB |
| Optional SSD expanded budget | 5–10 GB, only if available headroom allows |
| Regional coverage | ~50 NM, z10–12 |
| Local detail | ~5–10 NM, z14–15 |
| Background acquisition | One concurrent job, bounded bytes and retry |
| Network policy | Opt-in automatic acquisition on permitted unmetered network |

Validate Pi model, actual RAM/storage, disk I/O, thermal/power behavior and other workloads. SSD preferable for a shared recorder/cache if supported; no purchase implied. Budgeting is total map footprint including permanent assets, protected data and staging, not just tile payload; keep separate configurable minimum free space for core functions. Do not claim any default fits the actual Pi until measured.

## 9. Offline/degraded and safety behavior

| Situation | Expected behavior |
| --- | --- |
| Detailed data cached | Render locally without contacting provider |
| Only regional/world data | Render lower resolution with explicit coverage limitation |
| No valid geography | Schematic/unknown geography, qualified position/track if available; no assumed water |
| Position stale/missing | Mark last known and age or unknown; no invented boat location |
| WebGL failure | Lightweight schematic/text fallback, independent warnings intact |
| Acquisition interrupted/full disk | Preserve prior usable coverage; stop optional jobs; report reason |
| Reconnect | Resume eligible jobs according to policy, not unconditional fetch |
| Display and routing geography disagree | Show limitation/conflict; no route clearance from display |

Offline coverage is distinct from forecast/data freshness, route validity and operational monitoring status. Never use visual absence of land/traffic as clearance. Independent alarms, recorder and qualified domain calculations operate without map/internet/GPU and cannot be acknowledged/paused by changing a map. No external service dependency for existing critical behavior.

## 10. Delivery and qualification proposal

| Slice | Usable outcome |
| --- | --- |
| MAP-01 — [#121](https://github.com/jimxer74/sailboat-os/issues/121) | Bounded feasibility: renderer, data sources/rights, resource measurements or explicit gaps, archive vs cache |
| MAP-02 | Minimal shared interactive map and offline global overview; small vertical UI/service slice based on feasibility |
| MAP-03 | Local version-aware coverage and policy-controlled automatic acquisition using an approved source; storage/failure tests |
| MAP-04 | Movable contextual map at anchor/marina with qualified overlays and fallback, without duplicate operational controls |
| MAP-05 | Passage/strategic opportunity and weather/traffic overlays, selectively reuse existing v0.1 capabilities |
| MAP-06 | Pi and actual phone/tablet qualification alongside Signal K/recorder/independent alarms, before authorized onboard use |

The ordering can be simplified after MAP-01 (e.g. combine minimal serving and rendering in one usable slice). No large platform project. Benchmark same representative coast/track/route/AIS overlays: startup, frame responsiveness/pan/zoom, memory, CPU, repeated mount/unmount/context switch, offline and WebGL loss. Exercise actual cache hit/miss/empty semantics, interruption, corruption, stale/changed version, quota, metered/unknown network, duplicate requests and low disk. Measure server vs browser separately. Windows dev evidence is not Pi or real phone qualification. Set hardware acceptance targets from observed workload and owner needs rather than inventing performance results.

## 11. Decision status

Recommendation: minimal 2D MapLibre plus bounded SVG/Canvas pictures; permanent coarse world coverage with automatic incremental regional/local detail; shared local serving on Pi; no named manual packs in normal next-version UI. Existing v0.1 remains intact. Open decisions: authorized distribution source and conditions, initial archive/cache implementation, global fallback selection, actual storage/transfer sizes and device performance. This document contains architecture analysis, proposed defaults and estimates, not measured feasibility, approved provider access or production authorization. MAP-01 will supply independent evidence; preserve its report separately and reconcile before implementation. No new dependencies, dataset downloads, runtime changes, hardware purchase, automatic acquisition activation or vessel deployment authorized by this document.

Primary technical references: [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/), [PMTiles format concepts](https://docs.protomaps.com/pmtiles/), [Protomaps downloads](https://docs.protomaps.com/basemaps/downloads), [extract example](https://docs.protomaps.com/guide/getting-started), [Natural Earth terms](https://www.naturalearthdata.com/about/terms-of-use/), [OSM raster policy](https://operations.osmfoundation.org/policies/tiles/), [OSM vector policy](https://operations.osmfoundation.org/policies/vector/). Recheck exact terms before implementation.
