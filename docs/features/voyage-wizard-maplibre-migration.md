# Voyage planning → MapLibre

**Support policy · updated 29 December 2026 · [#37](https://github.com/jimxer74/sailboat-os/issues/37)**

Use MapLibre (`#voyage/maplibre`) for Voyage planning. The standalone SVG planner (`#voyage/new`) and demo (`#voyage/demo`) are retired as entry points; both bookmarks redirect to MapLibre (#81). The SVG results map used by MapLibre remains supported. All planning tools remain advisory only.

**Current implementation status (29 December 2026):** [Voyage implementation status](voyage-implementation-status.md) supersedes the earlier parallel-delivery instructions below. The normal application loads the MapLibre planner, with a restricted Windows playback weather path where authorized. Legacy entry points retired in #81; only demonstrated residual E06 work remains. Preserve current MapLibre when building the separate contextual UI. Follow [AGENTS.md](../../AGENTS.md) for current ownership and delivery; no separate Preview is required.

## Historical migration plan

Status: **Phase 2–3 MapLibre planner complete (parallel).** Date: 2026-12-16. Owner: Grok Build (planning UX). Engine routing stays Codex-owned and unchanged. SVG `#voyage/new` remains until cutover.

## 1. Goal

- Replace the custom SVG maps in voyage planning with **MapLibre**, matching the realtime Map page’s architecture and interaction quality.
- Keep the **current** voyage planner (`#voyage/new`) **fully working and untouched** during the build.
- Ship a **parallel** MapLibre planner until verified, then cut over and sunset the SVG maps.
- **Consolidate look and feel** between the realtime Map page and voyage planning maps.
- Keep the voyage planner’s **gray land / cool sea** visual language (not the Map page’s current cream land / blue-green water), and bring the realtime map onto the same shared palette.

## 2. Non-goals

- No change to corridor search, `planPassage`, weather download, comfort scoring, or land-check geometry.
- No chartplotter / autopilot push.
- No requirement to finish sunset in the first implementation PR — cutover is explicit.

## 3. Parallel product surface (freeze the old)

| Surface | Route / id | Role during migration |
| --- | --- | --- |
| **Current (frozen)** | `#voyage/new` · `VOYAGE_WIZARD_PAGE` | Production planner. **Do not edit** map modules for migration work except critical bugfixes. |
| **New (MapLibre)** | `#voyage/maplibre` · e.g. `VOYAGE_WIZARD_ML_PAGE` | Parallel planner for build and sea trials. Launcher label e.g. “Voyage planner (MapLibre)”. |
| **Demo bench** | `#voyage/demo` | Untouched. |

**Rule:** Migration code lives in **new files** (`voyage-wizard-ml-*.ts`, shared `sail-map-host.ts`, theme tokens). Reuse pure helpers from existing wizard modules (settings, results summarisers, comfort) by **import**, not by rewriting the SVG map.

After acceptance: point `#voyage/new` at the MapLibre shell (or rename), remove SVG map modules, drop the parallel route.

## 4. Architecture

```
┌─────────────────────────────────────────────────────────┐
│  Shared: sail-map-host (+ theme tokens)                 │
│  MapLibre instance, packs protocol, chrome, fullscreen  │
│  Day palette: gray land / cool water (planner look)     │
└───────────────┬─────────────────────┬───────────────────┘
                │                     │
    ┌───────────▼──────────┐  ┌───────▼────────────────────┐
    │ Realtime Map page    │  │ Voyage planner (MapLibre)  │
    │ boat, AIS, follow    │  │ pins, routes, long-press   │
    │ (map-view.ts uses    │  │ chart packs (trial: no     │
    │  shared host+theme)  │  │ engine-coast overlay)      │
    └──────────────────────┘  └────────────────────────────┘

Engine (unchanged): corridor / coastline() / planPassage / compareDepartures
```

### 4.1 Shared map host (new)

Extract a thin host from today’s `map-view.ts` patterns:

- Create / destroy MapLibre map, worker, PMTiles protocol
- Resize, fullscreen, north-up, zoom tools
- Base style + pack layers
- **Shared paint theme** (see §5)
- Hooks for overlays: GeoJSON sources the caller owns

Realtime Map keeps follow / AIS / boat markers. Planner host adds planning overlays only.

### 4.2 Land display (trial: MapLibre only)

Routing still uses Codex `coastline()` / `touchesLand` for validation.  
MapLibre chart packs are a **different** dataset — pins may disagree with engine land until conflict UI is wired.

**Current trial (2026-12-16):** planner MapLibre shell draws **no engine-coast overlay** — chart packs (PMTiles) only, same interaction path as the Map page. `setEngineCoast` remains in `sail-map-host` if we need it later.

**Trade-off:** smoother pan/zoom; land WYSIWYG vs routing is not guaranteed. Conflict / nearby-point UI must stay explicit.

### 4.3 Planner MapLibre modules (new files)

| Module | Responsibility |
| --- | --- |
| `voyage-wizard-ml-view.ts` | Parallel shell: steps 1–3, wires shared host; can re-export or thin-wrap existing step 2/3 logic |
| `voyage-wizard-ml-map.ts` | Step 1: MapLibre map, long-press add, markers, conflict choices, preview line, fit |
| `voyage-wizard-ml-options-map.ts` | Step 3: multi-option tracks, select, colour modes, fullscreen |
| `sail-map-theme.ts` | Shared day/night (and planning) paint tokens |
| `sail-map-host.ts` | Shared MapLibre bootstrap |

Existing `voyage-wizard-map.ts` / `voyage-wizard-options-map.ts` stay frozen until sunset.

### 4.4 Reuse without forking business logic

Prefer importing:

- `voyage-wizard-settings.ts` / settings view (or mount same step 2)
- `voyage-wizard-results.ts`, compare, comfort score, advisory summary
- Corridor / schedule / window engines as today

Duplicate **only** view wiring that is inseparable from the SVG map today. Avoid a second copy of scheduling.

## 5. Look and feel consolidation

### 5.1 Target day palette (planner gray)

Derived from current wizard CSS (app dark shell + gray land):

| Role | Approx token | Notes |
| --- | --- | --- |
| Water / background | cool dark teal-gray (from `--bg` family) | Replace Map page cream `#d5e4ec` / land `#efe6d2` |
| Land fill | `color-mix(muted 52%, bg)` equivalent solid | Match `.wz-land` |
| Route / selected | `--sail` | Same as today |
| Secondary tracks | `--muted`, dashed | Step 3 |
| Tools chrome | frosted `--bg` panels, `--line` borders | Align tool button size 44px |

Night: keep a distinct night set, but **same structure** for Map page and planner (one `sail-map-theme`).

### 5.2 Chrome alignment

Shared where possible:

- Tool cluster (zoom, fit/recenter, full screen)
- “Not for navigation” notice placement
- Attribution / pack note style
- Fullscreen behaviour (API + CSS fallback already used by wizard)

Planner-specific: hold hint, conflict buttons, option numbers — stay planner-only.

### 5.3 Realtime Map page during migration

Phase the Map page onto `sail-map-theme` so both surfaces converge **before** SVG sunset. Until then, Map page may look “more planner-gray”; that is intentional per product direction.

## 6. Interaction design (planner on MapLibre)

| Action | Behaviour |
| --- | --- |
| Pan / pinch / wheel | MapLibre native handlers |
| Long-press add point | Custom: start timer only if movement &lt; tolerance; cancel on `dragstart` |
| Tap marker | Popover remove / options (as today) |
| Land conflict | Keep explicit nearby choices; do not auto-move pin |
| Step 3 select | Tap track or number → same `onSelect` contract |
| Colour modes | GeoJSON line segments with existing mix colour classes mapped to paint properties |
| Keyboard | Keep crosshair or MapLibre keyboard; must remain accessible |

**Risk control:** one integration test matrix for “hold vs pan” on touch and mouse before cutover.

## 7. Phased delivery

### Phase 0 — Design lock (this doc)

- Agree parallel route id, theme direction, engine-coast overlay.
- No production cutover.

### Phase 1 — Shared host + theme

- Add `sail-map-host.ts` + `sail-map-theme.ts`.
- Optionally retarget realtime Map page paints to shared tokens (visual consolidation starts here).
- No planner behaviour change yet.

### Phase 2 — Parallel planner shell + step 1 map

- `#voyage/maplibre` launcher entry.
- Step 1 MapLibre map: points, hold-add, conflict UI, preview, fit, fullscreen.
- MapLibre chart packs only (trial); no engine-coast overlay.
- Steps 2–3 can temporarily reuse existing non-map UI or show “map WIP” for step 3.

### Phase 3 — Step 3 options map + compare parity

- Multi-track overlay, selection, colour modes, comfort/details unchanged.
- Feature parity checklist vs `#voyage/new`.

### Phase 4 — Sea trial + cutover

- Side-by-side checklist (below).
- Point `#voyage/new` to MapLibre implementation (or redirect hash).
- Remove SVG map modules and parallel route.
- Update `voyage-wizard.md` / handover.

## 8. Acceptance (cutover gate)

- [ ] Pan/zoom feel comparable to Map page on phone and desktop.
- [ ] Long-press still adds a point; drag never adds; no stuck gestures after pack load.
- [ ] Land conflict: pin unchanged until explicit choice; choices match engine `nearbyPoints`.
- [ ] Land conflict UI remains explicit when chart land ≠ engine land.
- [ ] Step 3: two+ options, select by tap, colour modes, compare table still works.
- [ ] No pack installed: planner usable (water background + clear “no chart” note).
- [ ] Fullscreen works (API or CSS fallback).
- [ ] `#voyage/new` (old) still green until cutover; migration PRs do not modify frozen SVG map files.
- [ ] Typecheck + focused tests; document any browser-only checks.

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| Chart land ≠ engine land | Explicit conflict UI; overlay optional if trial fails |
| Gesture fight (hold vs drag) | Delay hold; cancel on MapLibre `dragstart` / movement |
| Linkedom cannot run MapLibre | Keep pure helpers unit-tested; thin browser checks for host |
| Theme churn on Map page | Shared tokens; review night + day once |
| Double maintenance during parallel | Strict freeze on SVG maps; short calendar for phases 2–4 |
| `main.ts` shared surface | Minimal additive hash/launcher only; ask Jani if large |

## 10. File / ownership boundaries

- **Grok Build:** new ML modules, shared host/theme, parallel page wiring, docs, UI tests.
- **Codex:** no engine change required for v1. Optional later: export coast rings as GeoJSON helper — only if shared conversion is cleaner in corridor; otherwise UI converts `[lon,lat][][]` → GeoJSON locally.
- **Do not edit during build:** `voyage-wizard-map.ts`, `voyage-wizard-options-map.ts` (freeze).

## 11. Decisions (Jani, 2026-12-16)

1. **Parallel route id:** `#voyage/maplibre` (`VOYAGE_WIZARD_ML_PAGE`).
2. **Map page theme timing:** apply the shared gray palette in **Phase 1** (with the shared host), so realtime Map and planner converge early.
3. **Packs / land:** trial **MapLibre chart only** (no engine-coast overlay). Revisit if pin-vs-engine land mismatch is painful.
4. **Cutover:** **soft redirect** — after acceptance, `#voyage/new` redirects to the MapLibre planner for a transition period; keep a way back to the SVG planner until sunset is confirmed, then remove SVG maps and the parallel id.

## 12. Phase 1 checklist (2026-12-16)

- [x] `sail-map-theme.ts` — gray day / night tokens
- [x] `sail-map-host.ts` — protocol, empty style, packs, engine-coast GeoJSON
- [x] Realtime `map-view.ts` paints retargeted to shared theme
- [x] `#voyage/maplibre` shell (`voyage-wizard-ml-view.ts`) + launcher / hash wiring
- [x] Trial: drop engine-coast overlay — MapLibre packs only
- [x] Low-zoom water fill removed (ocean = background)
- [x] Chart pack download / coverage notes → [chart-packs.md](chart-packs.md)
- [x] Phase 2 start: hold-add + preview line + markers on `#voyage/maplibre` (Ionian pack)
- [x] Corridor create route + land conflict / nearby choices on MapLibre
- [x] Full steps 1–3 on `#voyage/maplibre` (settings + results reuse)
- [x] Step 1 MapLibre; **step 3 uses SVG options map** (numbers / colour / select) until ML options map is solid
- [x] `ResultsDeps.createOptionsMap` injection kept for a later ML options retry
- [ ] Browser smoke: full passage → weather → options/compare on device
- [ ] Soft redirect cutover (Phase 4) — **not done**; both planners stay
- Next: sea trial checklist; pack multi-region later per chart-packs.md
