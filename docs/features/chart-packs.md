# Chart packs — coverage, build, and download

Status: **v0.1 chart-pack reference** (2026-12-16). Earlier agent assignment superseded; reuse selectively when the new experience needs it. ROADMAP sets current priorities.
Related: [voyage-wizard-maplibre-migration.md](voyage-wizard-maplibre-migration.md), README “Chart packs”.

## Today

| Piece | Behaviour |
| --- | --- |
| Storage | `data/charts/<name>/` (boat `charts.directory`). Not in git. |
| Inbox | `data/charts/inbox/` — drop a pack folder or `name.zip`, then **Install from inbox** in the Charts panel. |
| Artifacts | `data/charts/artifacts/<id>.zip` served at `/charts/artifacts/…` (same-origin Download; no external host required). |
| Build | `tools/charts/build-pack.sh <name> <bbox> <maxzoom>` on a fat machine: Protomaps extract + Geofabrik seamarks + EMODnet contours → `.pmtiles` + `manifest.json`. |
| Serve | `/charts` (installed), `/charts/catalog`, `/charts/inbox`, `POST /charts/install` (inbox or download). |
| Runtime | Map page and `#voyage/maplibre` attach **all usable installed packs**; viewport toggles visibility; catalog tips name missing regions. |
| UI | **Charts** button on the Map page and MapLibre planner opens the pack manager. |
| Catalog | `tools/charts/catalog.json` — region id, bbox, ~MB, licence; `downloadUrl` empty until artifacts are published. |
| Rights | Not a navigation chart. Attribution / licence on the manifest. |

## Goals

- Extend or add **named region packs** without rebuilding the whole planet on the boat.
- Stay **local-first**: installed packs work offline; download is optional and explicit.
- Respect **metered uplinks** (Starlink): size visible, confirm before pull, cancelable.
- Keep chart packs **separate** from Codex engine coastline / `touchesLand` (different datasets).

## Non-goals (for now)

- Live tile streaming as the primary chart path.
- On-boat GDAL / tippecanoe / full pack build.
- Treating PMTiles as navigationally authoritative.
- Auto-sync that silently fills the disk.

## Install model

### Drop folder (works today)

1. On the boat PC, create or use `data/charts/inbox/`.
2. Copy either:
   - `inbox/<id>/` with `manifest.json` + `.pmtiles` files, or
   - `inbox/<id>.zip` whose contents include a `manifest.json` (at root or one level down).
3. Open **Charts** in the app → **Install from inbox**.
4. Valid packs are staged, validated, then renamed into `data/charts/<id>/`. Failures do not leave a half-mounted pack. Successful sources move to `inbox/.done/`.

### Catalog download (when URL is set)

`POST /charts/install` with `{ "action": "download", "id": "sicily" }` looks up `downloadUrl` + `sha256` in the shore catalog, streams NDJSON progress, verifies the zip digest when `sha256` is set, then installs. The UI confirms with the approximate MB before starting. Cancel aborts the fetch when possible.

Until `downloadUrl` is published, the panel shows “No URL yet — use inbox drop”.

Publish checklist for a pack zip:

1. Build the region with `tools/charts/build-pack.sh` (manifest now includes per-file `sha256`).
2. Package onto the boat (local Download):  
   `npm run charts:package -- data/charts/<id> --out data/charts/artifacts`  
   Copy `sha256` / `approxMb` from `<id>.catalog.json` into `tools/charts/catalog.json` (downloadUrl is already `/charts/artifacts/<id>.zip`).
3. Optional remote host: upload the zip elsewhere and set an `https://…` `downloadUrl` instead.
4. Boat install: Charts → **Download**, or drop the zip into `data/charts/inbox/`.

### Engine land stays separate

Installing PMTiles does **not** extend Codex land / corridor coverage.

## API

| Method | Path | Role |
| --- | --- | --- |
| GET | `/charts` | Installed packs (skips `inbox`, `.staging`, `.done`). |
| GET | `/charts/catalog` | Shore catalog JSON. |
| GET | `/charts/inbox` | Pending inbox items. |
| POST | `/charts/install` | `{ action: "inbox" \| "download", id?, replace? }`. |

## Client modules

| Module | Role |
| --- | --- |
| `sail-map-packs.ts` | Bbox math, namespaced ids, coverage notes, catalog fetch. |
| `sail-map-packs-ui.ts` | Charts manager dialog. |
| `sail-map-host.ts` | Attach / visibility / theme. |
| `scripts/charts-install.mjs` | Inbox list, validate, stage-promote, download. |

## Implementation order

1. Multi-pack by bbox — done.
2. Catalog contract + shore JSON — done.
3. Coverage chrome with catalog tips — done.
4. Map page parity — done.
5. Install from inbox (+ download when URL set) — done.
6. Pack manager UI — done.
7. Checksums, offline banner, download progress (NDJSON) — done.
8. Shore `package-pack` helper (zip + digests + catalog snippet) — done.
9. Same-origin `/charts/artifacts` Download path — done.
10. Region prepare pipeline (`tools/regions/`) — first cut for Greece/Aegean; see [region-extend.md](region-extend.md).
11. Optional remote CDN host for metered shore prep — later.
12. Shore/CI bbox build automation — later.

## Acceptance sketch

- [x] Helpers: bbox intersect, namespaced source/layer ids, coverage note.
- [x] Two+ installed packs can mount with distinct layer ids; visibility follows viewport.
- [x] `/charts/catalog` returns the shore list (empty `downloadUrl` until published).
- [x] Outside coverage chrome names available catalog packs and ~MB.
- [x] Map page uses the same multi-pack attach path.
- [x] Inbox install validates then promotes; failed packs are not left as installed.
- [x] Explicit Charts UI; download confirms size; no auto-download.
- [x] Offline: catalog/download clearly unavailable while installed packs still listed when `/charts` works.
- [x] Checksum verification for catalog zips and optional manifest file digests.
- [x] Download progress (bytes / %) over NDJSON.
- [x] Attribution + “Never use for navigation” in Charts panel and map chrome.
- [x] Shore package helper stamps digests and emits catalog snippet.
- [x] Catalog uses `/charts/artifacts/<id>.zip`; Download stages local zips with checksum when set.
- [ ] Fill `sha256` after packaging each region into `data/charts/artifacts/`.

## Decision log

| Date | Note |
| --- | --- |
| 2026-12-16 | Prefer region packs + shore build + explicit boat download. |
| 2026-12-16 | Phase 1: multi-pack attach + catalog JSON + coverage helpers. |
| 2026-12-16 | Catalog tips + map-view multi-pack parity. |
| 2026-12-16 | Phase 2: inbox install API + Charts manager UI; download gated on catalog URL. |
| 2026-12-16 | Checksums (`catalog.sha256` + optional manifest file digests), NDJSON progress, offline catalog banner. |
| 2026-12-16 | `tools/charts/package-pack.mjs` + `npm run charts:package`; build-pack writes file digests; Charts on options map. |
| 2026-12-16 | Local artifacts dir + relative catalog URLs; Download skips HTTP when the zip is on disk. |
