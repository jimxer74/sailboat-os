# PLAN-04A · Offline Ionian geometry experiment

## PLAN-04B · Scenario projection

Use SIM → Import with [ionian-study.json](../../scenarios/ionian-study.json). Step from 05:00 UTC in 15-minute increments. At 05:15 the study is entered without weather. At 05:30 the north-wind snapshot yields three alternatives around a blocked direct edge. At 05:45 the synthetic east wind changes the shortest option from 136 minutes sailing to 110 minutes motoring. At 06:00 estimates expire even though the earlier issue is still valid. The simulation UI handles import and playback only. Run `node --import tsx --test apps/next/test/passage-geography-projection.test.ts` to check the calculated results before the Plan display integration.

The optional `geographicStudy` is exclusive with both fixed passage and fictional graph input. It has one entered set of geometry, margin, model, criteria and supply assumptions. Change their revisions with changes to those inputs. The ordered synthetic forecasts use explicit issue, receipt and expiry times. Each interval's segmentId is the canonical JSON string of two ordered longitude/latitude pairs from candidates. Only exact generated edge matches supply weather. No nearest-edge matching. The simulator's fictional anchorage has no role in the study coordinates.

### Plan and Inspect handoff

Use the existing Evidence and ResourceRules. Keep the synchronous fictional result separate. Accept `RouteProjection | StudyProjection` for shared comparison fields and narrow on method before mapping. Use short display labels for geographic paths because their edge IDs encode coordinates. Keep explicit choices by sample ID within the scenario, re-resolve them after revision, and clear the displayed overlay when invalidating a request.

```ts
import { projectStudy, studyOverlay, type StudyProjection } from "./passage-geography/projection.js";

let pending: AbortController | undefined;
function invalidate() {
  pending?.abort();
  pending = undefined;
  // Stop playback and clear the displayed geometry here.
}
async function refresh(evidence: Evidence, rules: ResourceRules, selected: string) {
  invalidate();
  const request = pending = new AbortController();
  try {
    const view: StudyProjection | null = await projectStudy(evidence, rules, request);
    if (pending !== request) return;
    const overlay = view && studyOverlay(view, selected);
    // Render currentTanks and assessment reasons even when overlay is null.
  } catch (error) {
    if (!request.signal.aborted) throw error;
  }
}
```

Invalidate on rewind, reset, scenario/clock or selection changes and exit, including when a new request has the same clock time. Abort discards superseded work around the shared verified asset load. It cannot interrupt synchronous calculation. Scrubbing can reuse one completed view. The optional asset override accepts null only for missing-asset tests.

An overlay has at most two original edges and 24 timed steps. Its coordinates use OGC:CRS84 (WGS84 longitude then latitude in degrees). Use startWgs84 and endWgs84 for each step. Local metre fields remain on the full comparison only. An absent, incomplete or expired estimate has no overlay. Keep partial traces, search truncation, missing weather fields, synthetic basis, geographic coverage and ODbL attribution visible. Position is modeled only. Neither display geometry nor this test establishes navigational clearance.

Windows Node 24.12.0 with tsx, six-sample projection from entered Evidence including reserves, first call 513 ms with lazy verification. After ten warmups, 100 calls measured 30.4 ms median and 46.5 ms p95. No rendering included. Plain HTTP over a phone LAN can lack Web Crypto, leaving coastline verification unavailable. No digest bypass or persistent cache. A failed cached verification requires a fresh page after the environment is corrected. Phone performance, verified real forecast issue times and actual weather coverage remain unqualified.

Development only. **No navigation clearance.** This uses real coastline geometry and invented weather, polar and current. An allowed edge means only that this model found no intersection with the buffered extract. It says nothing about depth, shoals, obstructions, exclusion zones, traffic, approaches, vessel performance or actual safety. No manoeuvre delays or comfort model. No UI, operational ETA, route export or activation.

## Reproduce from the repository root

```sh
node --import tsx --test apps/next/test/passage-geography.test.ts
node --import tsx --input-type=module -e "import {studyExample} from './apps/next/src/passage-geography/example.ts'; import {explore} from './apps/next/src/passage-geography/index.ts'; for (const revised of [false,true]) { const r=await explore(studyExample(revised)); console.log(r.coverage,r.endpoints,r.search.status,r.vintage); console.table(r.samples.map(s=>({path:s.pathId,start:s.departure,...s.estimate,limits:s.limits.join(', '),unknown:s.unknown.join(', ')}))) }"
```

The example checks 29 directed edges. Both endpoints pass the model and the direct segment intersects mapped land. Three two-leg alternatives remain. With the synthetic north wind, the shortest timed sample covers 10.93 NM in 136 minutes sailing with an above-limit gust. Under the east-wind revision the same geometry needs 110 modeled motor minutes. The longer 16.24 NM alternative then takes 196 minutes sailing without that gust breach. These calculations are for comparing methods only.

## Coverage: frames and cells (#237)

There are no regions in the code. `frameFor(points)` gives one flat map in metres for a whole route.

- **Ionian frame**: when all points are at least 800 m inside 20.02–20.34°E, 39.10–39.36°N. Bundled text, dataset `osm-ionian-2026-12-13-1500-1e5`, unchanged results. Entered studies and practice scenarios use it.
- **Any other frame**: the box of the points with room for every way that is looked at. Dataset `osm-land-2026-12-13-1500-1e5`, WGS84 scale at its middle latitude. Refused (null) when the scale is off by more than 2% at an edge, above 30 cells, beyond 66° latitude, or at the dateline.
- **Cells** (land.ts): one degree each, whole outlines from the split land polygons (SHA-256 `59d3c048…63d52`), ODbL. Header with snapshot, place, count and digest, checked by the server on every read and again by the page. A cell without land is known to have none. A missing cell is `unknown`, never water, and is part of the route revision.
- **Land check**: margin × (1 + scale error) + 2 m + the distance between a straight line on this map and on the map that is seen. Pieces overlap by 0.0005° in the source, so there is no gap at a seam. A hole counts as land. An islet that the 1 m rounding would collapse is a box around it.
- **Ways**: straight, or one turn on lanes of 1.5–3 km. When none is clear, around.ts proposes a way on a grid that is more cautious than the land check, and every part must then pass the land check itself. It can miss a narrow channel. At most 12 parts.

None of this is clearance: depth, rocks, bridges, traffic and restricted waters are not in the data.

## Geometry and handoff

Use `explore(study)` with explicit longitude/latitude pairs, west/south/east/north corridor, dataset ID, margin in metres and geometry revision. Change revision with any geometry, dataset or margin change. Unsupported regions, dateline crossings and endpoints outside the corridor are rejected. No snapping. Local metres use WGS84 prime vertical and meridional radii at 39.23°N, 20.18°E with longitude scaled by cosine latitude. Straight lines in this affine projection define the experiment. Scale variation within the box is below 0.5%. Expand the requested 0–2,000 m margin by 0.5% plus 2 m for encoding precision. Both endpoints must lie in the inset coverage rectangle, which also covers the complete straight segment and its margin by convexity.

Adapted the perpendicular lane construction from voyage-corridor.ts and inclusive segment, containment and minimum-distance checks from voyage-coast.ts. No v0.1 global search or coastline imports beyond the Ionian data module. One direct edge and up to sixteen midpoint offsets at 1.5 km increments give at most 33 edges. Narrow passages and multi-turn alternatives can be missed. The existing searchPaths cap of 12 paths still applies. Display search truncation independently of coverage issues and sample failures.

Resolve each search.paths entry through ordered edge IDs in edges for original WGS84 geometry. Use geographic(step.start) and geographic(step.end) for timed subsegments. Keep coverage.credit visible. The existing engine handles performance, timed exposure and limits. It uses its isolated fictional corridor contract internally. No existing scenario or Plan choice is changed.

## Weather and cost

The four local playback-v1 cache entries provided retrieval timestamps without verified model issue times. The legacy routing benchmark used uniform invented weather. Neither qualified as recorded forecast evidence here. The example uses explicit synthetic FROM directions in degrees, knots, metres and seconds, a declared zero current and a fictional motor fallback. Each edge ID binds its exact ordered endpoints. The invented field is uniform over the entire edge for its stated half-open interval. No interpolation, extrapolation or spatial borrowing. A southern edge receives the higher gust and wave when either endpoint falls south of 39.19°N. The supplied snapshot is checked at its own assessment time. Keep unmet coverage, known breaches and partial traces together.

Windows Node 24.12.0 with tsx, first exploration 190 ms including lazy loading and verification. After ten warmups, 100 calls measured 26.8 ms median and 28.1 ms p95. All 116 direct comparisons with v0.1 touchesLand agreed across four margins. Timings exclude rendering and device qualification. Keep computation off per-frame rendering. Recorded weather, other regions, independent coastline accuracy and physical device testing remain unqualified.
