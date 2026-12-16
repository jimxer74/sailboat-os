/**
 * MapLibre step-1 passage overlays: hold-add, markers, preview / route lines, fit.
 * Does not edit the frozen SVG map modules.
 */
import * as maplibregl from "maplibre-gl";
import type { Feature, FeatureCollection, LineString, Point as GeoJsonPoint } from "geojson";
import type { Point } from "./ionian-forecast";
import { roleOf } from "./voyage-wizard-model";
import { HOLD_MS, MOVE_TOLERANCE, type RouteDraw } from "./voyage-wizard-map";
import { emptyFeatureCollection } from "./sail-map-geo";
import { sailMapTheme } from "./sail-map-theme";

const ROUTE_SOURCE = "wz-ml-route";
const PREVIEW_SOURCE = "wz-ml-preview";
const TURNS_SOURCE = "wz-ml-turns";
const ROUTE_LAYER = "wz-ml-route-line";
const PREVIEW_LAYER = "wz-ml-preview-line";
const TURNS_LAYER = "wz-ml-turns-circle";

export type MlConflict = { index: number; choices: Point[] };

export type MlMapHooks = {
  add(point: Point, how: "hold" | "keyboard"): void;
  remove(index: number): void;
  announce(text: string): void;
  /** Optional: tap a nearby-choice marker on the map. */
  pickChoice?(point: Point, letter: string): void;
};

export type MlMapState = {
  points: () => readonly Point[];
  route: () => RouteDraw | undefined;
  conflict: () => MlConflict | undefined;
};

export type MlMapDeps = {
  holdMs?: number;
  moveTolerance?: number;
  timers?: { set(fn: () => void, ms: number): unknown; clear(id: unknown): void };
  vibrate?: (ms: number) => void;
  night?: () => boolean;
};

/** Lon/lat line for preview (user pins) or corridor geometry. */
export function lineFromPoints(points: readonly Point[]): FeatureCollection {
  if (points.length < 2) return emptyFeatureCollection();
  const coordinates = points.map(p => [p.longitude, p.latitude] as [number, number]);
  const feature: Feature<LineString> = {
    type: "Feature",
    properties: {},
    geometry: { type: "LineString", coordinates },
  };
  return { type: "FeatureCollection", features: [feature] };
}

export function pointsToFeatureCollection(points: readonly Point[]): FeatureCollection {
  const features: Feature<GeoJsonPoint>[] = points.map(p => ({
    type: "Feature",
    properties: {},
    geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
  }));
  return { type: "FeatureCollection", features };
}

export function boundsFromPoints(points: readonly Point[]): [[number, number], [number, number]] | undefined {
  const valid = points.filter(p => Number.isFinite(p.latitude + p.longitude));
  if (!valid.length) return undefined;
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const p of valid) {
    west = Math.min(west, p.longitude);
    east = Math.max(east, p.longitude);
    south = Math.min(south, p.latitude);
    north = Math.max(north, p.latitude);
  }
  if (west === east) { west -= 0.02; east += 0.02; }
  if (south === north) { south -= 0.02; north += 0.02; }
  return [[west, south], [east, north]];
}

export function holdCancelledByMove(dx: number, dy: number, tolerance = MOVE_TOLERANCE): boolean {
  return Math.hypot(dx, dy) > tolerance;
}

function setGeoJSON(map: maplibregl.Map, id: string, data: FeatureCollection): void {
  const source = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  source?.setData(data);
}

function ensureLineLayers(map: maplibregl.Map, night: boolean): void {
  const theme = sailMapTheme(night);
  if (!map.getSource(PREVIEW_SOURCE)) {
    map.addSource(PREVIEW_SOURCE, { type: "geojson", data: emptyFeatureCollection() });
  }
  if (!map.getSource(ROUTE_SOURCE)) {
    map.addSource(ROUTE_SOURCE, { type: "geojson", data: emptyFeatureCollection() });
  }
  if (!map.getSource(TURNS_SOURCE)) {
    map.addSource(TURNS_SOURCE, { type: "geojson", data: emptyFeatureCollection() });
  }
  if (!map.getLayer(PREVIEW_LAYER)) {
    map.addLayer({
      id: PREVIEW_LAYER,
      type: "line",
      source: PREVIEW_SOURCE,
      paint: {
        "line-color": theme.route,
        "line-width": 2,
        "line-dasharray": [2, 2],
        "line-opacity": 0.9,
      },
    });
  }
  if (!map.getLayer(ROUTE_LAYER)) {
    map.addLayer({
      id: ROUTE_LAYER,
      type: "line",
      source: ROUTE_SOURCE,
      paint: {
        "line-color": theme.route,
        "line-width": 4,
        "line-opacity": 1,
      },
    });
  }
  if (!map.getLayer(TURNS_LAYER)) {
    map.addLayer({
      id: TURNS_LAYER,
      type: "circle",
      source: TURNS_SOURCE,
      paint: {
        "circle-radius": 5,
        "circle-color": theme.background,
        "circle-stroke-width": 2,
        "circle-stroke-color": theme.route,
      },
    });
  } else {
    map.setPaintProperty(ROUTE_LAYER, "line-color", theme.route);
    map.setPaintProperty(PREVIEW_LAYER, "line-color", theme.route);
    map.setPaintProperty(TURNS_LAYER, "circle-stroke-color", theme.route);
  }
}

function markerElement(doc: Document, role: ReturnType<typeof roleOf>, conflict: boolean): HTMLElement {
  const el = doc.createElement("button");
  el.type = "button";
  el.className = "wz-ml-marker wz-" + role.kind + (conflict ? " wz-conflict" : "");
  el.setAttribute("aria-label", role.label + (conflict ? ", needs a new position" : "") + ". Activate for options.");
  el.textContent = role.letter;
  return el;
}

function choiceElement(doc: Document, letter: string): HTMLElement {
  const el = doc.createElement("button");
  el.type = "button";
  el.className = "wz-ml-choice";
  el.setAttribute("aria-label", "Nearby choice " + letter);
  el.textContent = letter;
  return el;
}

/**
 * Attach planning overlays and hold-to-add on an existing MapLibre map.
 * Call `redraw` after point/route changes; `destroy` removes markers and listeners.
 */
export function attachWizardMlMap(
  map: maplibregl.Map,
  state: MlMapState,
  hooks: MlMapHooks,
  deps: MlMapDeps = {},
) {
  const doc = map.getContainer().ownerDocument;
  const holdMs = deps.holdMs ?? HOLD_MS;
  const moveTol = deps.moveTolerance ?? MOVE_TOLERANCE;
  const timers = deps.timers ?? {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: id => clearTimeout(id as number),
  };
  const night = () => deps.night?.() ?? doc.documentElement.dataset.theme === "night";

  type MarkerHandle = { marker: maplibregl.Marker; kind: "pin" | "choice"; index: number };
  let markers: MarkerHandle[] = [];
  let holdTimer: unknown;
  let holdStart: { x: number; y: number; lngLat: maplibregl.LngLat } | undefined;
  let popover: HTMLElement | undefined;

  function clearHold() {
    if (holdTimer !== undefined) timers.clear(holdTimer);
    holdTimer = undefined;
    holdStart = undefined;
  }

  function closePopover(returnFocus = false) {
    const index = popover?.dataset.index;
    popover?.remove();
    popover = undefined;
    if (returnFocus && index != null) {
      const btn = markers.find(m => m.kind === "pin" && m.index === Number(index))?.marker.getElement();
      (btn as HTMLElement | undefined)?.focus?.();
    }
  }

  function openPopover(index: number) {
    closePopover();
    const points = state.points();
    if (index < 0 || index >= points.length) return;
    const role = roleOf(index, points.length);
    const el = markers.find(m => m.kind === "pin" && m.index === index)?.marker.getElement();
    if (!el) return;
    const box = el.getBoundingClientRect();
    const frame = map.getContainer().closest(".wz-map") ?? map.getContainer();
    const frameBox = frame.getBoundingClientRect();
    popover = doc.createElement("div");
    popover.className = "wz-popover";
    popover.dataset.index = String(index);
    popover.setAttribute("role", "dialog");
    popover.innerHTML =
      "<p><strong>" + role.label + "</strong></p>" +
      '<button type="button" class="wz-remove">Remove</button>' +
      '<button type="button" class="wz-dismiss">Close</button>';
    popover.style.left = Math.max(8, box.left - frameBox.left - 20) + "px";
    popover.style.top = Math.max(8, box.top - frameBox.top - 72) + "px";
    (frame as HTMLElement).append(popover);
    popover.querySelector(".wz-remove")!.addEventListener("click", () => {
      hooks.remove(index);
      closePopover();
    });
    popover.querySelector(".wz-dismiss")!.addEventListener("click", () => closePopover(true));
  }

  function syncMarkers() {
    const points = state.points();
    const conflict = state.conflict();
    for (const handle of markers) handle.marker.remove();
    markers = [];
    for (let i = 0; i < points.length; i++) {
      const role = roleOf(i, points.length);
      const el = markerElement(doc, role, conflict?.index === i);
      el.addEventListener("click", event => {
        event.stopPropagation();
        openPopover(i);
      });
      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([points[i].longitude, points[i].latitude])
        .addTo(map);
      markers.push({ marker, kind: "pin", index: i });
    }
    (conflict?.choices ?? []).forEach((p, i) => {
      const letter = String.fromCharCode(88 + i);
      const el = choiceElement(doc, letter);
      el.addEventListener("click", event => {
        event.stopPropagation();
        hooks.pickChoice?.(p, letter);
      });
      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([p.longitude, p.latitude])
        .addTo(map);
      markers.push({ marker, kind: "choice", index: i });
    });
  }

  function redraw() {
    ensureLineLayers(map, night());
    const route = state.route();
    const points = state.points();
    if (route?.geometry?.length) {
      setGeoJSON(map, ROUTE_SOURCE, lineFromPoints(route.geometry));
      setGeoJSON(map, PREVIEW_SOURCE, emptyFeatureCollection());
      setGeoJSON(map, TURNS_SOURCE, pointsToFeatureCollection(route.detours ?? []));
    } else {
      setGeoJSON(map, ROUTE_SOURCE, emptyFeatureCollection());
      setGeoJSON(map, PREVIEW_SOURCE, lineFromPoints(points));
      setGeoJSON(map, TURNS_SOURCE, emptyFeatureCollection());
    }
    syncMarkers();
    closePopover();
  }

  function fit() {
    const route = state.route();
    const conflict = state.conflict();
    const pts = [
      ...state.points(),
      ...(route?.geometry ?? []),
      ...(conflict?.choices ?? []),
    ];
    const bounds = boundsFromPoints(pts);
    if (!bounds) {
      map.jumpTo({ center: [20.2, 39.2], zoom: 8 });
      return;
    }
    map.fitBounds(bounds, { padding: 56, maxZoom: 12, duration: 0 });
  }

  function onPointerDown(e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) {
    if ("originalEvent" in e && e.originalEvent instanceof MouseEvent && e.originalEvent.button !== 0) return;
    const target = (e.originalEvent as Event).target as Element | null;
    if (target?.closest?.(".wz-ml-marker") || target?.closest?.(".wz-ml-choice") || target?.closest?.(".wz-popover")) return;
    clearHold();
    holdStart = { x: e.point.x, y: e.point.y, lngLat: e.lngLat };
    const start = holdStart;
    holdTimer = timers.set(() => {
      if (!holdStart || holdStart !== start) return;
      const point = { latitude: start.lngLat.lat, longitude: start.lngLat.lng };
      clearHold();
      try { deps.vibrate?.(12); } catch { /* optional */ }
      hooks.add(point, "hold");
    }, holdMs);
  }

  function onPointerMove(e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) {
    if (!holdStart) return;
    if (holdCancelledByMove(e.point.x - holdStart.x, e.point.y - holdStart.y, moveTol)) clearHold();
  }

  function onDragStart() {
    clearHold();
  }

  map.on("mousedown", onPointerDown);
  map.on("touchstart", onPointerDown);
  map.on("mousemove", onPointerMove);
  map.on("touchmove", onPointerMove);
  map.on("mouseup", clearHold);
  map.on("touchend", clearHold);
  map.on("dragstart", onDragStart);

  if (map.isStyleLoaded()) {
    ensureLineLayers(map, night());
    redraw();
  } else {
    map.once("load", () => {
      ensureLineLayers(map, night());
      redraw();
    });
  }

  return {
    redraw,
    fit,
    destroy() {
      clearHold();
      closePopover();
      map.off("mousedown", onPointerDown);
      map.off("touchstart", onPointerDown);
      map.off("mousemove", onPointerMove);
      map.off("touchmove", onPointerMove);
      map.off("mouseup", clearHold);
      map.off("touchend", clearHold);
      map.off("dragstart", onDragStart);
      for (const handle of markers) handle.marker.remove();
      markers = [];
      for (const id of [PREVIEW_LAYER, ROUTE_LAYER, TURNS_LAYER]) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      for (const id of [PREVIEW_SOURCE, ROUTE_SOURCE, TURNS_SOURCE]) {
        if (map.getSource(id)) map.removeSource(id);
      }
    },
  };
}

export type WizardMlMap = ReturnType<typeof attachWizardMlMap>;
