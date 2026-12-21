/**
 * MapLibre step-3 options map: multi-track, select, colour modes.
 * Same handle as SVG `wizardOptionsMap` — injected via ResultsDeps.createOptionsMap.
 */
import * as maplibregl from "maplibre-gl";
import type { Feature, FeatureCollection, LineString } from "geojson";
import type { Point } from "./ionian-forecast";
import { bindMapFullscreen } from "./voyage-wizard-map";
import {
  attachChartPacks, coverageNoteWithCatalog, createSailMap, fetchChartCatalog,
  mapViewportBbox, missingCatalogForBbox, setAttachedPackVisibility,
  type ChartPackCatalogEntry, type ChartPackInfo, type SailMapHost,
} from "./sail-map-host";
import { openChartPacksPanel } from "./sail-map-packs-ui";
import { emptyFeatureCollection } from "./sail-map-geo";
import { sailMapTheme } from "./sail-map-theme";
import { boundsFromPoints } from "./voyage-wizard-ml-map";
import type {
  OptionTrack, OptionsMapDeps, OptionsMapHandle, TrackColoring,
} from "./voyage-wizard-options-map";
import type { WaveHeightMark, WindBarbMark } from "./voyage-wizard-results";

const TRACKS_SOURCE = "wz-ml-opt-tracks";
const SEGS_SOURCE = "wz-ml-opt-segs";
const TRACKS_LAYER = "wz-ml-opt-tracks-line";
const TRACKS_HIT = "wz-ml-opt-tracks-hit";
const SEGS_LAYER = "wz-ml-opt-segs-line";

const MIX_COLORS: Record<string, string> = {
  "wz-mix-red": "#c23b2e",
  "wz-mix-green": "#2a8f5c",
  "wz-mix-yellow": "#d4a017",
  "wz-mix-blue": "#2a6cb0",
  "wz-mix-orange": "#d97706",
  "wz-mix-violet": "#5b2c6f",
  "wz-mix-gray": "#6b7280",
};

function mixColor(cls: string): string {
  return MIX_COLORS[cls] ?? "#93aebb";
}

function tracksToGeoJSON(tracks: OptionTrack[]): FeatureCollection {
  const features: Feature<LineString>[] = [];
  for (const t of tracks) {
    if (t.positions.length < 2) continue;
    features.push({
      type: "Feature",
      properties: { id: t.id, selected: t.selected ? 1 : 0 },
      geometry: {
        type: "LineString",
        coordinates: t.positions.map(p => [p.longitude, p.latitude]),
      },
    });
  }
  return { type: "FeatureCollection", features };
}

function coloringToGeoJSON(coloring: TrackColoring | undefined): FeatureCollection {
  if (!coloring?.segments.length) return emptyFeatureCollection();
  const features: Feature<LineString>[] = coloring.segments.map(seg => ({
    type: "Feature",
    properties: {
      color: seg.emphasis ? "#e8a317" : mixColor(seg.cls),
      width: seg.emphasis ? 7 : 4,
      label: seg.label,
    },
    geometry: {
      type: "LineString",
      coordinates: [
        [seg.from.longitude, seg.from.latitude],
        [seg.to.longitude, seg.to.latitude],
      ],
    },
  }));
  return { type: "FeatureCollection", features };
}

function labelEl(doc: Document, n: number, selected: boolean, label: string): HTMLElement {
  const el = doc.createElement("button");
  el.type = "button";
  el.className = "wz-ml-opt-label" + (selected ? " wz-selected" : "");
  el.setAttribute("aria-pressed", String(selected));
  el.setAttribute("aria-label", "Option " + n + ". " + label);
  el.textContent = String(n);
  return el;
}

function endEl(doc: Document, letter: string): HTMLElement {
  const el = doc.createElement("div");
  el.className = "wz-ml-opt-end";
  el.textContent = letter;
  return el;
}

function turnEl(doc: Document, kind: "Tack" | "Gybe"): HTMLElement {
  const el = doc.createElement("div");
  el.className = "wz-ml-opt-turn";
  el.title = kind;
  el.textContent = kind === "Tack" ? "T" : "G";
  return el;
}

/** MapLibre options map matching `OptionsMapHandle`. */
export function wizardMlOptionsMap(doc: Document, _deps: OptionsMapDeps): OptionsMapHandle {
  const frame = doc.createElement("div");
  frame.className = "wz-map wz-map-ml wz-options-map";
  frame.tabIndex = 0;
  frame.setAttribute("role", "group");
  frame.setAttribute("aria-label", "Route options map. Tap a numbered track to select it.");
  frame.innerHTML =
    '<div class="wz-ml-canvas map-canvas"></div>' +
    '<p class="wz-hint" aria-hidden="true"></p>' +
    '<div class="wz-tools">' +
    '<button type="button" class="wz-zoom-in" aria-label="Zoom in">+</button>' +
    '<button type="button" class="wz-zoom-out" aria-label="Zoom out">−</button>' +
    '<button type="button" class="wz-fit">Fit</button>' +
    '<button type="button" class="wz-packs">Charts</button>' +
    '<button type="button" class="wz-full" aria-pressed="false">Full</button>' +
    "</div>" +
    '<p class="wz-info"></p>';

  const canvas = frame.querySelector<HTMLElement>(".wz-ml-canvas")!;
  const hint = frame.querySelector<HTMLElement>(".wz-hint")!;
  const info = frame.querySelector<HTMLElement>(".wz-info")!;
  const fullBtn = frame.querySelector<HTMLButtonElement>(".wz-full")!;

  let host: SailMapHost | undefined;
  let tracks: OptionTrack[] = [];
  let coloring: TrackColoring | undefined;
  let windBarbs: WindBarbMark[] | undefined;
  let waveMarks: WaveHeightMark[] | undefined;
  let selectListener: ((id: string) => void) | undefined;
  let packNote = "Chart";
  let installedPacks: ChartPackInfo[] = [];
  let catalogEntries: ChartPackCatalogEntry[] = [];
  let packMoveBound = false;
  const overlayMarkers: maplibregl.Marker[] = [];
  let toolsBound = false;
  let pendingFit = false;
  let mounting = false;
  /** Packs finished (or failed) — overlay layers may be added on top. */
  let chartReady = false;
  let clickBound = false;

  function refreshPackCoverage() {
    if (!host) return;
    const view = mapViewportBbox(host.map);
    if (installedPacks.length) setAttachedPackVisibility(host.map, installedPacks, view);
    packNote = coverageNoteWithCatalog(installedPacks, catalogEntries, view);
    syncChrome();
  }

  function night() {
    return doc.documentElement.dataset.theme === "night";
  }

  function styleReady(): boolean {
    return !!host && host.map.isStyleLoaded() === true;
  }

  function overlaysReady(): boolean {
    return styleReady() && chartReady;
  }

  function setSource(id: string, data: FeatureCollection) {
    if (!overlaysReady()) return;
    const source = host!.map.getSource(id) as maplibregl.GeoJSONSource | undefined;
    source?.setData(data);
  }

  function raiseOverlayLayers() {
    if (!overlaysReady()) return;
    const map = host!.map;
    for (const id of [TRACKS_LAYER, TRACKS_HIT, SEGS_LAYER]) {
      if (map.getLayer(id)) map.moveLayer(id);
    }
  }

  function ensureLayers() {
    if (!overlaysReady()) return;
    const map = host!.map;
    const theme = sailMapTheme(night());
    if (!map.getSource(TRACKS_SOURCE)) {
      map.addSource(TRACKS_SOURCE, { type: "geojson", data: emptyFeatureCollection() });
    }
    if (!map.getSource(SEGS_SOURCE)) {
      map.addSource(SEGS_SOURCE, { type: "geojson", data: emptyFeatureCollection() });
    }
    if (!map.getLayer(TRACKS_LAYER)) {
      map.addLayer({
        id: TRACKS_LAYER,
        type: "line",
        source: TRACKS_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": [
            "case",
            ["==", ["get", "selected"], 1], theme.route,
            theme.routeMuted,
          ],
          "line-width": ["case", ["==", ["get", "selected"], 1], 5, 2.5],
          "line-opacity": [
            "case",
            ["==", ["get", "selected"], 1], 0.55,
            0.9,
          ],
        },
      });
    }
    // Wide invisible hit target so thin tracks are easy to tap.
    if (!map.getLayer(TRACKS_HIT)) {
      map.addLayer({
        id: TRACKS_HIT,
        type: "line",
        source: TRACKS_SOURCE,
        paint: {
          "line-color": "#000",
          "line-width": 18,
          "line-opacity": 0,
        },
      });
    }
    if (!map.getLayer(SEGS_LAYER)) {
      map.addLayer({
        id: SEGS_LAYER,
        type: "line",
        source: SEGS_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["get", "width"],
          "line-opacity": 1,
        },
      });
    }
    raiseOverlayLayers();
  }

  function clearOverlays() {
    for (const m of overlayMarkers) m.remove();
    overlayMarkers.length = 0;
  }

  function syncOverlays() {
    if (!overlaysReady()) return;
    clearOverlays();
    const drawable = tracks.filter(t => t.positions.length >= 2);
    const selected = tracks.find(t => t.selected);
    const colorSelected = !!(coloring?.segments.length && selected);

    drawable.forEach((t, i) => {
      const idx = Math.min(
        t.positions.length - 1,
        Math.floor((i + 1) * t.positions.length / (drawable.length + 1)),
      );
      const p = t.positions[idx];
      const el = labelEl(doc, i + 1, t.selected, t.label);
      el.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        selectListener?.(t.id);
      });
      overlayMarkers.push(
        new maplibregl.Marker({ element: el, anchor: "center", pitchAlignment: "viewport", rotationAlignment: "viewport" })
          .setLngLat([p.longitude, p.latitude])
          .addTo(host!.map),
      );
    });

    const ends = selected?.positions ?? drawable[0]?.positions;
    if (ends && ends.length >= 2) {
      for (const [p, letter] of [[ends[0], "A"], [ends[ends.length - 1], "B"]] as const) {
        overlayMarkers.push(
          new maplibregl.Marker({ element: endEl(doc, letter), anchor: "bottom" })
            .setLngLat([p.longitude, p.latitude])
            .addTo(host!.map),
        );
      }
    }

    if (colorSelected && coloring?.manoeuvres?.length) {
      for (const m of coloring.manoeuvres) {
        overlayMarkers.push(
          new maplibregl.Marker({ element: turnEl(doc, m.kind), anchor: "center" })
            .setLngLat([m.at.longitude, m.at.latitude])
            .addTo(host!.map),
        );
      }
    }
  }

  function syncChrome() {
    const drawable = tracks.filter(t => t.positions.length >= 2);
    const selected = tracks.find(t => t.selected);
    const colorSelected = !!(coloring?.segments.length && selected);
    const barbNote = windBarbs?.length ? " · wind arrows (SVG host only)" : "";
    const waveNote = waveMarks?.length ? " · wave arrows (SVG host only)" : "";
    hint.textContent = !drawable.length
      ? "No route geometry to show yet"
      : colorSelected
        ? selected!.label + " · " + coloring!.label + " on map" +
          (coloring!.manoeuvres?.length ? " · T tack · G gybe" : "") + barbNote + waveNote
        : selected
          ? selected.label + barbNote + waveNote + (drawable.length > 1 ? " · tap another number to compare" : "")
          : drawable.length + " options · tap a numbered track to choose";
    info.textContent = "North up · " + packNote + " · Never use for navigation";
  }

  function draw() {
    syncChrome();
    if (!overlaysReady()) return;
    try {
      ensureLayers();
      const selected = tracks.find(t => t.selected);
      const colorSelected = !!(coloring?.segments.length && selected);
      setSource(TRACKS_SOURCE, tracksToGeoJSON(tracks));
      setSource(SEGS_SOURCE, colorSelected ? coloringToGeoJSON(coloring) : emptyFeatureCollection());
      syncOverlays();
      raiseOverlayLayers();
    } catch {
      // Style may still be settling; mount completion will redraw.
    }
  }

  function fit() {
    if (!overlaysReady()) {
      pendingFit = true;
      return;
    }
    const points: Point[] = tracks.flatMap(t => t.positions);
    const bounds = boundsFromPoints(points);
    if (!bounds) {
      host!.map.jumpTo({ center: [20.2, 39.2], zoom: 8 });
      return;
    }
    try {
      host!.map.fitBounds(bounds, { padding: 56, maxZoom: 12, duration: 0 });
    } catch { /* ignore */ }
  }

  function onTrackClick(e: maplibregl.MapLayerMouseEvent) {
    const raw = e.features?.[0]?.properties?.id;
    if (raw == null) return;
    selectListener?.(String(raw));
  }

  function bindClicks(map: maplibregl.Map) {
    if (clickBound) return;
    clickBound = true;
    map.on("click", TRACKS_HIT, onTrackClick);
    map.on("click", TRACKS_LAYER, onTrackClick);
    map.on("mouseenter", TRACKS_HIT, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", TRACKS_HIT, () => { map.getCanvas().style.cursor = ""; });
  }

  function scheduleResize() {
    if (!host) return;
    host.resize();
    // Layout may not have settled the first time mapHost is un-hidden.
    const win = doc.defaultView;
    win?.requestAnimationFrame?.(() => {
      host?.resize();
      draw();
    });
  }

  function remount() {
    if (!frame.isConnected) return;
    if (host) {
      scheduleResize();
      return;
    }
    if (!tracks.some(t => t.positions.length >= 2)) {
      syncChrome();
      return;
    }
    if (mounting) return;
    mounting = true;
    chartReady = false;
    host = createSailMap(canvas, {
      center: [20.2, 39.2],
      zoom: 8,
      night: night(),
    });
    const map = host.map;
    map.once("load", () => {
      void (async () => {
        try {
          const [attached, catalog] = await Promise.all([
            attachChartPacks(map, night()),
            fetchChartCatalog(),
          ]);
          installedPacks = attached.usable;
          catalogEntries = catalog.packs;
          refreshPackCoverage();
          if (!packMoveBound) {
            packMoveBound = true;
            map.on("moveend", () => refreshPackCoverage());
          }
        } catch {
          packNote = "Chart pack unavailable";
        }
        chartReady = true;
        mounting = false;
        ensureLayers();
        bindClicks(map);
        scheduleResize();
        draw();
        if (pendingFit || tracks.some(t => t.positions.length >= 2)) {
          pendingFit = false;
          fit();
        }
      })();
    });

    if (!toolsBound) {
      toolsBound = true;
      frame.querySelector(".wz-zoom-in")!.addEventListener("click", () => host?.map.zoomIn());
      frame.querySelector(".wz-zoom-out")!.addEventListener("click", () => host?.map.zoomOut());
      frame.querySelector(".wz-fit")!.addEventListener("click", fit);
      frame.querySelector(".wz-packs")!.addEventListener("click", () => {
        openChartPacksPanel(doc, {
          viewMissing: () => host
            ? missingCatalogForBbox(catalogEntries, installedPacks, mapViewportBbox(host.map))
            : [],
          onInstalled: (packs) => {
            installedPacks = packs;
            if (!host) return;
            void attachChartPacks(host.map, night()).then(async (attached) => {
              installedPacks = attached.usable;
              catalogEntries = (await fetchChartCatalog()).packs;
              refreshPackCoverage();
            });
          },
        });
      });
      bindMapFullscreen(frame, fullBtn, () => scheduleResize());
    }
  }

  syncChrome();

  return {
    element: frame,
    remount,
    setTracks(next, refit = false) {
      const sameIds = tracks.length === next.length && tracks.every((t, i) => t.id === next[i]?.id);
      tracks = next.map(t => ({ ...t, positions: t.positions.map(p => ({ ...p })) }));
      const hasGeom = tracks.some(t => t.positions.length >= 2);
      if (!hasGeom) {
        clearOverlays();
        if (overlaysReady()) {
          setSource(TRACKS_SOURCE, emptyFeatureCollection());
          setSource(SEGS_SOURCE, emptyFeatureCollection());
        }
        syncChrome();
        return;
      }
      remount();
      draw();
      if (!sameIds || refit) {
        if (overlaysReady()) fit();
        else pendingFit = true;
      }
    },
    setColoring(next) {
      coloring = next
        ? {
          label: next.label,
          segments: next.segments.map(s => ({ ...s, from: { ...s.from }, to: { ...s.to } })),
          manoeuvres: next.manoeuvres?.map(m => ({ ...m, at: { ...m.at } })),
        }
        : undefined;
      draw();
    },
    setWindBarbs(next) {
      // Step 3 production path uses the SVG options map; overlays stored for API parity.
      windBarbs = next?.map(b => ({
        ...b,
        at: { ...b.at },
        courseDeg: b.courseDeg,
        fromDeg: b.fromDeg,
        towardDeg: b.towardDeg,
        color: b.color,
      }));
      syncChrome();
    },
    setWaveMarks(next) {
      waveMarks = next?.map(m => ({
        ...m,
        at: { ...m.at },
        courseDeg: m.courseDeg,
        fromDeg: m.fromDeg,
        towardDeg: m.towardDeg,
        color: m.color,
        periodS: m.periodS,
      }));
      syncChrome();
    },
    onSelect(listener) { selectListener = listener; },
    remeasure() {
      if (tracks.some(t => t.positions.length >= 2)) remount();
      scheduleResize();
    },
    fit,
    get tracks() { return tracks; },
    get coloring() { return coloring; },
    get windBarbs() { return windBarbs; },
    get waveMarks() { return waveMarks; },
  };
}
