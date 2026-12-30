# MAP-02 · Offline geographic viewer

Development only. **Not for navigation.** Missing detail, generalized boundaries and apparently empty areas cannot establish open water, clearance, shelter, land intersection or depth. There is no boat position, routing, tracking, live service or acquisition.

## Windows walkthrough

1. From the repository root on the branch containing #127, with the usual dependencies installed, run `npm run next`. Leave an existing server alone if port 5180 is occupied. Open [the map entry](http://127.0.0.1:5180/map.html) in the same build. No internet is required. The simulation and controls remain separate.
2. Drag, pinch or use +/−. The map stays north-up. **World** returns to the broad view. **Ionian** focuses on the region. Without detail the interactive camera stops at zoom 6. The underlying Natural Earth scale is 1:110 million regardless of magnification. On portrait screens pan east/west for the full world. The interactive projection excludes the poles.
3. Choose **Open local detail** and select the existing `data/charts/ionian/base.pmtiles` from the Windows checkout. No archive is included in Git. The map focuses near Lefkada with place labels drawn in system fonts. The new corner-bracket control fits the dashed archive extent. At this scale only the coarse layer may be visible. Use **Ionian** again for the detailed view.
4. The footer identifies the rendered source at the center, its actual tile zoom when available, and camera zoom separately. Regional cells use stronger blue and lighter land. Drag beyond coverage, try **World**, then **Close detail** and reopen. Only this tab holds the selection. Reload to clear it. A missing WebGL2 context or rendering failure leaves a static SVG overview. Reload to retry.

## Pinned inputs

- [Natural Earth land](https://www.naturalearthdata.com/downloads/110m-physical-vectors/) is [public domain](https://www.naturalearthdata.com/about/terms-of-use/). The [one-time source ZIP](https://naturalearth.s3.amazonaws.com/110m_physical/ne_110m_land.zip) had SHA-256 `1926c621afd6ac67c3f36639bb1236134a48d82226dc675d3e3df53d02d2a3de`. The archive's VERSION file says **4.1.0**, while the listing said 4.0.0. Use the digest. From the WGS84 polygon shapefile, keep record and part order, round lon/lat to three decimal places, remove consecutive duplicates, keep closed rings of at least four points and reverse winding for GeoJSON. Store just the MultiPolygon coordinates in compact JSON with one trailing LF. The result has 127 polygons and 5,132 points. The test pins the transformed digest.
- The only accepted regional file is the **19,923,106-byte** Ionian archive built 10 December 2026, SHA-256 `8e3c8c3b500fcc4c26a159f22f47657458e7509440ad6d6994882e68478f8639`, checked against the local manifest. PMTiles v3, MVT, [Protomaps Basemap](https://docs.protomaps.com/basemaps/downloads) 4.15.2, OSM replication timestamp 2026-12-09T04:00Z, 19.4–21.3°E and 38–39.6°N. The metadata and manifest identify the source family and date, not an independently authenticated upstream build. Local inspection only. No redistribution of this archive or automatic updates. © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). [Offline notices](../../apps/next/public/map/NOTICE.txt).
- Files are size-checked before reading and hashed before decoding. The verified bytes back an in-memory FileSource. This costs a full-file read and temporary copies. No URLs, directory enumeration, persistent cache or file writes. Only wholly enclosed cells at z8–14 are eligible. Some lower zooms have no fully enclosed cells. Nonempty tile payloads get a display-only square MVT mask with the payload zoom as ID, followed visually by the archive's earth layer and selected place names. Missing or zero-length tiles leave the overview visible. There is no verified-empty-ocean flag. The dashed envelope does not promise complete coverage. Abrupt seams are possible where coarse and detailed geography meet.

## Verification and limits

Run `npm run test:next`, `npm run typecheck:next` and `npm run build:next`. The dedicated tests check page policy, local imports and assets, bounds, missing payloads and corrupt files. The simulator CSP is unchanged. The map adds only same-origin workers, with connections still prohibited. MapLibre GL JS 6.21.0 loads on the map entry only. PMTiles JS 4.5.0 is bundled there. No remote glyphs, styles or fonts.

Windows headless Chrome 159, DPR 1, built app on loopback. Browser network audit from a fresh page through simulated offline mode, local selection, zoom, fit, drag, close/reopen and forced WebGL loss recorded only `/map.html`, hashed map JS/CSS, viewer JS and the MapLibre worker. To repeat, preserve the Network log from navigation, switch offline after local assets load, follow the walkthrough and check origins and console. A separate launch with WebGL disabled showed the static outline. This requires a running local app, not an offline page cache.

| Viewport | Navigation to first world locator | File selection to z10 status | + button to z11.3 camera readout |
|---|---:|---:|---:|
| 1200 × 760 | 648 ms | 165 ms | 515 ms |
| 390 × 800 | 626 ms | 192 ms | 515 ms |

Individual DOM timings including default zoom animation, not frame latency or device guarantees. One canvas remained through reopening and none after forced context loss. The lazy GL bundle triggers Vite's size warning. Real mobile devices, Pi serving, shared caching and automatic regional extension remain untested and out of scope.
