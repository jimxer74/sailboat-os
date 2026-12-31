# MAP-03 · Offline geographic viewer

Development only. **Not for navigation.** Missing detail, generalized boundaries and apparently empty areas cannot establish open water, clearance, shelter, land intersection or depth. There is no boat position, routing, tracking, live service or acquisition.

## Windows walkthrough

1. From the repository root on the branch containing #133, with the usual dependencies installed, run `npm run next`. Leave an existing server alone if port 5180 is occupied. Open [the map entry](http://127.0.0.1:5180/map.html) in the same build. No internet is required. The simulation and controls remain separate.
2. Drag, pinch or use +/−. The map stays north-up. **World** returns to the broad view. **Ionian** focuses on the region. Without detail the interactive camera stops at zoom 6. The underlying Natural Earth scale is 1:110 million regardless of magnification. On portrait screens pan east/west for the full world. The interactive projection excludes the poles.
3. With the verified archive present, the viewer opens near Lefkada automatically. Open a second browser to verify that both show Ionian detail. Try the corner-bracket control to fit the dashed extent, then **Ionian** to return to detail.
4. The footer identifies the rendered source at the center, its actual tile zoom and camera zoom separately. Regional cells use stronger blue and lighter land. Try **World**, **Close detail** and **Open detail**. After a failed read use **Retry detail** once the host is reachable again. Missing WebGL2 or rendering failure leaves a static SVG overview. Reload to retry.

## Local access

The default remains loopback. Only on a trusted isolated bench LAN, the existing explicit `npm run phone -w @sailboat/next` command binds all interfaces on 5182. Open `http://<host IPv4>:5182/map.html` on a second device. This is plain HTTP without authentication. Anyone with network access can read the app and reconstruct the archive from ranges. Same-origin browser checks do not protect against other LAN clients or network tampering. Keep vessel connections disconnected. Do not expose this port publicly.

On the first map request the host verifies only `data/charts/ionian/base.pmtiles` under the main checkout, including for linked worktrees. It retains one verified snapshot or an unavailable result until restart. A file change cannot replace bytes during a session. Restart after correcting a missing or invalid file. No archive in Git, uploads, downloads from providers or chart writes.

- GET `/map-source/v1/coverage` reports the overview and either a pinned detail descriptor or null.
- GET `/map-source/v1/ionian/<sha256>` requires the quoted digest in If-Match and one closed byte range up to 512 KiB. At most 32 responses can be outstanding per server. The viewer checks the version, range, size and ETag. Only the host verifies the full digest.

## Pinned inputs

- [Natural Earth land](https://www.naturalearthdata.com/downloads/110m-physical-vectors/) is [public domain](https://www.naturalearthdata.com/about/terms-of-use/). The [one-time source ZIP](https://naturalearth.s3.amazonaws.com/110m_physical/ne_110m_land.zip) had SHA-256 `1926c621afd6ac67c3f36639bb1236134a48d82226dc675d3e3df53d02d2a3de`. The archive's VERSION file says **4.1.0**, while the listing said 4.0.0. Use the digest. From the WGS84 polygon shapefile, keep record and part order, round lon/lat to three decimal places, remove consecutive duplicates, keep closed rings of at least four points and reverse winding for GeoJSON. Store just the MultiPolygon coordinates in compact JSON with one trailing LF. The result has 127 polygons and 5,132 points. The test pins the transformed digest.
- The only accepted regional file is the **19,923,106-byte** Ionian archive built 10 December 2026, SHA-256 `8e3c8c3b500fcc4c26a159f22f47657458e7509440ad6d6994882e68478f8639`, checked against the local manifest. PMTiles v3, MVT, [Protomaps Basemap](https://docs.protomaps.com/basemaps/downloads) 4.15.2, OSM replication timestamp 2026-12-09T04:00Z, 19.4–21.3°E and 38–39.6°N. The metadata and manifest identify the source family and date, not an independently authenticated upstream build. Local inspection only. No redistribution of this archive or automatic updates. © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). [Offline notices](../../apps/next/public/map/NOTICE.txt).
- Only wholly enclosed cells at z8–14 are eligible. Some lower zooms have no fully enclosed cells. Nonempty tile payloads get a display-only square MVT mask with the payload zoom as ID, followed visually by the archive's earth layer and selected place names. Missing or zero-length tiles leave the overview visible. There is no verified-empty-ocean flag. The dashed envelope does not promise complete coverage. Abrupt seams are possible where coarse and detailed geography meet.

## Verification and limits

Run `npm run test:next`, `npm run typecheck:next` and `npm run build:next`. The dedicated tests check page policy, local imports and assets, bounds, missing payloads and corrupt files. The simulator CSP is unchanged. Only the map adds same-origin workers and connections. The import and request checks limit viewer reads to the two local endpoints. MapLibre GL JS 6.21.0 remains lazy and triggers a bundle size warning. PMTiles JS 4.5.0 is bundled locally.

Windows headless Chrome, DPR 1, built Vite preview on temporary loopback port 54133 with external DNS blocked. The request log contained only map HTML, local assets, worker and the two endpoints. Two fresh profiles opened concurrently with the real archive. Navigation to the z10 center readout took 1,185 ms at 1200 × 760 and 964 ms at 390 × 800. Switching both offline and zooming triggered a failed read and interactive coarse fallback. Reconnecting and retrying restored detail. Forced context loss and a separate WebGL-disabled launch showed the static outline. Already loaded tiles can remain until a read fails. Initial page load still requires the host.

- In a separate sequential 1200 × 760 run with fresh browsers, cold host startup to detail from navigation took 2,953 ms and warm host took 1,133 ms. These are individual DOM timings with variable laptop load. Server launch time is excluded.
- During the concurrent exercise the Node host and test harness together went from 86.6 to 113.3 MB RSS and consumed 578 ms user and 234 ms system CPU, excluding browser and child processes. These are endpoint samples, not peak memory. Thirty subsequent 16 KiB loopback reads including body consumption measured 1.53 ms median and 2.93 ms p95.

Physical Wi-Fi, phone rendering and Pi serving remain unverified. On an authorized disconnected bench repeat with WAN off, two clients, then Wi-Fi loss and recovery. Record device and OS, cold and warm timings, CPU, peak RSS and range latency before considering other hardware. No automatic coverage extension.

## The map in Plan

Plan opens on a map made with the same MapLibre set-up (`src/map/renderer.ts`), in the simulation page itself. It needs no frame, no messages and no connection.

- **What it draws** is in the page already: the Natural Earth outline above, and the checked Paxos coastline that the routes are worked out on, 20.02–20.34°E and 39.10–39.36°N, cut at its dashed edge. Everywhere else the outline is shown only below zoom 9. Closer in there is plain grey, called not known, because the outline can be tens of kilometres off.
- **The Ionian archive is not used here.** Reading it would take `connect-src 'self'` on the simulation page, or a frame with messages. Neither is approved. The map page above still shows it.
- **The page policy** has one addition, `worker-src 'self'`, and `connect-src` stays `'none'`. A page cannot name its own address in its policy, so the local server also sends a header that allows only the one bundled MapLibre worker file, and gives that worker `default-src 'none'`, so it cannot connect or load anything. Another server that sends the built files without these headers would allow any script of the same origin as a worker, and would not limit what the worker may ask for. The development server (`vite`) has no page policy, as before.
- **When it cannot be shown**, without WebGL2, with a blocked worker or after a lost context, the still coastline takes its place. It can be tapped in the same way. A worker that is blocked says nothing, so that takes up to ten seconds.
- **Over plain Wi-Fi** a browser cannot check the coastline. The map then shows the world outline and says so, and no route is worked out.
- Checked in headless Chrome with software drawing. A real phone and a Pi have not been tried.
