# PLAN-04A · Offline Ionian geometry experiment

Development only. **No navigation clearance.** This uses real coastline geometry and invented weather, polar and current. An allowed edge means only that this model found no intersection with the buffered extract. It says nothing about depth, shoals, obstructions, exclusion zones, traffic, approaches, vessel performance or actual safety. No manoeuvre delays or comfort model. No UI, operational ETA, route export or activation.

## Reproduce from the repository root

```sh
node --import tsx --test apps/next/test/passage-geography.test.ts
node --import tsx --input-type=module -e "import {studyExample} from './apps/next/src/passage-geography/example.ts'; import {explore} from './apps/next/src/passage-geography/index.ts'; for (const revised of [false,true]) { const r=await explore(studyExample(revised)); console.log(r.coverage,r.endpoints,r.search.status,r.vintage); console.table(r.samples.map(s=>({path:s.pathId,start:s.departure,...s.estimate,limits:s.limits.join(', '),unknown:s.unknown.join(', ')}))) }"
```

The example checks 29 directed edges. Both endpoints pass the model and the direct segment intersects mapped land. Three two-leg alternatives remain. With the synthetic north wind, the shortest timed sample covers 10.93 NM in 136 minutes sailing with an above-limit gust. Under the east-wind revision the same geometry needs 110 modeled motor minutes. The longer 16.24 NM alternative then takes 196 minutes sailing without that gust breach. These calculations are for comparing methods only.

## Land evidence

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), modified database under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep attribution, licence and access to the modified database with any redistribution. This code reads the existing [Ionian database](../../../web/src/voyage-ionian-land.ts) directly. No additional land data is packaged. See [source notes](../../../../docs/voyage-demo.md), [generator](../../../../scripts/voyage-ionian.mjs) and [coverage index](../../../web/src/voyage-coast-index.ts).

- Source is the split WGS84 OSM land polygon snapshot dated 13 December 2026 15:00 UTC. Verified local `data/land-polygons-split-4326-20261214.zip` SHA-256 `59d3c0484ce5d5efae805d4b79a50076634e7858f77e351d2cec0c6ee1a63d52`. The archive is unnecessary at runtime. The generator assigns every record intersecting 14–24°E and 35–41.5°N to one Ionian module. It retains complete rings rounded to 0.00001° (roughly a metre of coordinate precision, without a surveyed accuracy guarantee).
- The study box is 20.02–20.34°E, 39.10–39.36°N, inside one source degree cell and away from split boundaries. A local streaming audit checked 878,795 source records, independently encoded the applicable parts at the generator precision and matched all 213 intersecting rings including duplicates against the module. No unmatched rings. All 18,794 vertices are retained. Treat each ring as solid, conservatively including holes. No clipping, tile stitching, display data or world fallback.
- The lazy read checks the exact exported string length and SHA-256 `f3f260a2b7428c3b871dba3cc9dd9a089dcb4e9884fd923614808e12a775144d` before decoding and caching frozen rings. Unavailable Web Crypto, failed import, corrupt content or incompatible identity leaves edges unknown. The source module must exist at build time. For fault tests pass null or an in-memory string as the second argument to explore. No alternate URL or automatic acquisition.

## Geometry and handoff

Use `explore(study)` with explicit longitude/latitude pairs, west/south/east/north corridor, dataset ID, margin in metres and geometry revision. Change revision with any geometry, dataset or margin change. Unsupported regions, dateline crossings and endpoints outside the corridor are rejected. No snapping. Local metres use WGS84 prime vertical and meridional radii at 39.23°N, 20.18°E with longitude scaled by cosine latitude. Straight lines in this affine projection define the experiment. Scale variation within the box is below 0.5%. Expand the requested 0–2,000 m margin by 0.5% plus 2 m for encoding precision. Both endpoints must lie in the inset coverage rectangle, which also covers the complete straight segment and its margin by convexity.

Adapted the perpendicular lane construction from voyage-corridor.ts and inclusive segment, containment and minimum-distance checks from voyage-coast.ts. No v0.1 global search or coastline imports beyond the Ionian data module. One direct edge and up to sixteen midpoint offsets at 1.5 km increments give at most 33 edges. Narrow passages and multi-turn alternatives can be missed. The existing searchPaths cap of 12 paths still applies. Display search truncation independently of coverage issues and sample failures.

Resolve each search.paths entry through ordered edge IDs in edges for original WGS84 geometry. Use geographic(step.start) and geographic(step.end) for timed subsegments. Keep coverage.credit visible. The existing engine handles performance, timed exposure and limits. It uses its isolated fictional corridor contract internally. No existing scenario or Plan choice is changed.

## Weather and cost

The four local playback-v1 cache entries provided retrieval timestamps without verified model issue times. The legacy routing benchmark used uniform invented weather. Neither qualified as recorded forecast evidence here. The example uses explicit synthetic FROM directions in degrees, knots, metres and seconds, a declared zero current and a fictional motor fallback. Each edge ID binds its exact ordered endpoints. The invented field is uniform over the entire edge for its stated half-open interval. No interpolation, extrapolation or spatial borrowing. A southern edge receives the higher gust and wave when either endpoint falls south of 39.19°N. The supplied snapshot is checked at its own assessment time. Keep unmet coverage, known breaches and partial traces together.

Windows Node 24.12.0 with tsx, first exploration 190 ms including lazy loading and verification. After ten warmups, 100 calls measured 26.8 ms median and 28.1 ms p95. All 116 direct comparisons with v0.1 touchesLand agreed across four margins. Timings exclude rendering and device qualification. Keep computation off per-frame rendering. Recorded weather, other regions, independent coastline accuracy and physical device testing remain unqualified.
