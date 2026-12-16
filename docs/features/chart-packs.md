# Chart packs — coverage, build, and download (design notes)

Status: **design only** (2026-12-16). Owner: Grok Build (planning UX / Map). Not started as implementation.
Related: [voyage-wizard-maplibre-migration.md](voyage-wizard-maplibre-migration.md), README “Chart packs”.

## Today

| Piece | Behaviour |
| --- | --- |
| Storage | `data/charts/<name>/` (boat `charts.directory`). Not in git. |
| Build | `tools/charts/build-pack.sh <name> <bbox> <maxzoom>` on a fat machine: Protomaps extract + Geofabrik seamarks + EMODnet contours → `.pmtiles` + `manifest.json`. |
| Serve | Local server `/charts` (discover) + Range GETs for PMTiles. |
| Runtime | Map page and `#voyage/maplibre` attach the **first** usable pack. |
| Rights | Not a navigation chart. Attribution / licence on the manifest. |

This is enough for a fixed Ionian sea trial. It does not cover “next week we sail to Sicily.”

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

## Recommended model

### 1. Region packs, not one world file

Keep named bbox packs (`ionian`, `sicily`, …) with manifest `bbox`, `maxzoom`, approximate size, build date, attribution.

**Runtime change (later):** attach **all packs that intersect the current viewport** (or a union), not only the first pack.

### 2. Split build vs install

| Where | What |
| --- | --- |
| Shore / CI | Run `build-pack.sh` (or equivalent) → publish zip/artifact with checksum. |
| Boat PC | Download → verify → unpack into `data/charts/<id>/` → refresh `/charts`. No GIS toolchain required. |

### 3. Catalog + explicit download

- Small catalog (static JSON or `/charts/catalog`): region id, name, bbox, ~MB, licence, URL.
- UI: “Coverage for this view” → missing packs → **Download** with progress / cancel.
- Never auto-download on metered links without an explicit confirm.

### 4. Coverage UX on the map

When the view leaves installed bboxes:

- Clear “no chart here” treatment (hatch / note — not a fake coastline).
- Name the pack that would cover the view and its size.
- One-tap path to get that pack when online.

Planning / routing can still run; chart is context only.

### 5. Engine land stays separate

New sailing areas need:

1. A **MapLibre chart pack** (look / pan / zoom), and  
2. Codex **coast / land** coverage for routing checks.

Do not imply that installing PMTiles fixes land conflicts or corridor search.

## Suggested implementation order

1. **Multi-pack by bbox** — discover all packs, add sources/layers for packs intersecting the view (or load all installed; start simple).
2. **Install from zip/URL** — server endpoint or documented drop folder + “Rescan charts”; checksum in manifest.
3. **In-app catalog + download UI** — progress, cancel, disk note.
4. **Shore/CI bbox build** — keep as tooling; optional “request this bbox” later, never required on-boat.

## Acceptance sketch (when built)

- [ ] Two installed packs; map shows the correct one when panning between regions.
- [ ] Gap outside all bboxes is obvious; download affordance names the right pack and size.
- [ ] Offline: installed packs still paint; catalog/download disabled or clearly unavailable.
- [ ] Failed / partial download does not leave a half-mounted broken pack as “installed.”
- [ ] Attribution visible; “Never use for navigation” unchanged.

## Decision log

| Date | Note |
| --- | --- |
| 2026-12-16 | Documented after MapLibre packs-only trial. Prefer region packs + shore build + explicit boat download. Route drawing on Ionian proceeds with the **current** installed pack; pack UX is parallel work. |
