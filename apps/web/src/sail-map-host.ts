/**
 * Shared MapLibre bootstrap for the realtime Map page and voyage planning maps.
 * Does not own boat/AIS or planner gestures — callers add overlays.
 */
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Protocol } from "pmtiles";
import { coastRingsToGeoJSON, emptyFeatureCollection } from "./sail-map-geo";
import { sailMapTheme, type SailMapTheme } from "./sail-map-theme";

export { coastRingsToGeoJSON, emptyFeatureCollection } from "./sail-map-geo";

export type ChartPack = {
  id: string;
  name: string;
  bbox: number[];
  maxzoom: number;
  layers: string[];
  attribution: string;
  files: Record<string, string>;
};

export type SailMapHostOpts = {
  center?: [number, number];
  zoom?: number;
  night?: boolean;
  /** Insert pack / coast layers before this layer id when present. */
  beforeId?: string;
  attributionControl?: boolean | maplibregl.AttributionControlOptions;
};

export type SailMapHost = {
  map: maplibregl.Map;
  canvas: HTMLElement;
  destroy(): void;
  resize(): void;
  setNight(night: boolean): void;
  theme(): SailMapTheme;
};

let protocolReady = false;

export function ensureMapProtocol(): void {
  if (protocolReady) return;
  maplibregl.setWorkerUrl(workerUrl);
  const protocol = new Protocol();
  maplibregl.addProtocol("pmtiles", protocol.tile);
  protocolReady = true;
}

export function emptyMapStyle(night: boolean): maplibregl.StyleSpecification {
  const theme = sailMapTheme(night);
  return {
    version: 8,
    sources: {},
    layers: [{
      id: "background",
      type: "background",
      paint: { "background-color": theme.background },
    }],
  };
}

export function applyChartTheme(map: maplibregl.Map, night: boolean): void {
  const theme = sailMapTheme(night);
  const set = (id: string, prop: "fill-color" | "line-color" | "text-color" | "background-color", value: string) => {
    if (map.getLayer(id)) map.setPaintProperty(id, prop, value);
  };
  set("background", "background-color", theme.background);
  set("land", "fill-color", theme.land);
  // Inland water only (ocean is the background). Layer may be absent on older mounts.
  set("water", "fill-color", theme.water);
  set("roads", "line-color", theme.roads);
  set("contours", "line-color", theme.contours);
  set("contour-labels", "text-color", theme.contourLabels);
  if (map.getLayer("engine-coast")) {
    map.setPaintProperty("engine-coast", "fill-color", theme.engineCoast);
    map.setPaintProperty("engine-coast", "fill-opacity", theme.engineCoastOpacity);
  }
}

function fillLayer(id: string, source: string, sourceLayer: string, color: string): maplibregl.LayerSpecification {
  return { id, type: "fill", source, "source-layer": sourceLayer, paint: { "fill-color": color } };
}

function lineLayer(id: string, source: string, sourceLayer: string, color: string, width: number): maplibregl.LayerSpecification {
  return { id, type: "line", source, "source-layer": sourceLayer, paint: { "line-color": color, "line-width": width } };
}

/**
 * Create a MapLibre map in `container`. Caller owns chrome (tools, notices).
 */
export function createSailMap(container: HTMLElement, opts: SailMapHostOpts = {}): SailMapHost {
  ensureMapProtocol();
  let night = !!opts.night;
  const map = new maplibregl.Map({
    container,
    style: emptyMapStyle(night),
    center: opts.center ?? [20.74, 38.933],
    zoom: opts.zoom ?? 13,
    attributionControl: opts.attributionControl === false
      ? false
      : (opts.attributionControl === true ? {} : (opts.attributionControl ?? {})),
    fadeDuration: 0,
    pitchWithRotate: false,
    canvasContextAttributes: { failIfMajorPerformanceCaveat: false, preserveDrawingBuffer: true, antialias: false },
  });
  return {
    map,
    canvas: container,
    destroy() { map.remove(); },
    resize() { map.resize(); },
    setNight(next: boolean) {
      if (next === night) return;
      night = next;
      applyChartTheme(map, night);
    },
    theme: () => sailMapTheme(night),
  };
}

export type PackAttachResult = {
  packs: ChartPack[];
  usable: ChartPack[];
  note: string;
};

/** Fetch `/charts` and attach the first usable pack with shared theme colours. */
export async function attachChartPacks(
  map: maplibregl.Map,
  night: boolean,
  opts: { beforeId?: string; origin?: string } = {},
): Promise<PackAttachResult> {
  let packs: ChartPack[] = [];
  try {
    const response = await fetch("/charts");
    if (response.ok) packs = (await response.json()) as ChartPack[];
  } catch {
    packs = [];
  }
  if (!Array.isArray(packs)) packs = [];
  const usable = packs.filter(pack => pack.files.base || pack.files.contours || pack.files.seamarks);
  if (!usable.length) {
    return { packs, usable, note: "No chart pack installed" };
  }
  const pack = usable[0];
  const origin = opts.origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  const url = (file: string) => `pmtiles://${origin}/charts/${pack.id}/${file}`;
  const theme = sailMapTheme(night);
  const before = opts.beforeId;
  try {
    if (pack.files.base) map.addSource("base", { type: "vector", url: url(pack.files.base) });
    if (pack.files.contours) map.addSource("contours", { type: "vector", url: url(pack.files.contours) });
    if (pack.files.seamarks) map.addSource("seamarks", { type: "vector", url: url(pack.files.seamarks) });
  } catch (error) {
    return {
      packs,
      usable: [],
      note: "Chart pack failed to open. " + (error instanceof Error ? error.message : "error"),
    };
  }
  const add = (layer: maplibregl.LayerSpecification) => {
    if (before && map.getLayer(before)) map.addLayer(layer, before);
    else map.addLayer(layer);
  };
  if (pack.files.base) {
    // Ocean = style background. Never fill the full OMT `water` source-layer —
    // at mid/low zoom those polygons tear into large triangles over land.
    add(fillLayer("land", "base", "earth", theme.land));
    add(lineLayer("roads", "base", "roads", theme.roads, 1));
  }
  if (pack.files.contours) {
    add(lineLayer("contours", "contours", "contours", theme.contours, 1.2));
    add({
      id: "contour-labels",
      type: "symbol",
      source: "contours",
      "source-layer": "contours",
      layout: { "symbol-placement": "line", "text-field": ["to-string", ["get", "elevation"]], "text-size": 11 },
      paint: { "text-color": theme.contourLabels },
    });
  }
  if (pack.files.seamarks) {
    add({
      id: "seamarks",
      type: "circle",
      source: "seamarks",
      "source-layer": "seamarks",
      filter: ["!", ["in", ["get", "kind"], ["literal", ["light_minor", "light_major"]]]],
      paint: {
        "circle-radius": ["match", ["get", "kind"], "buoy_lateral", 3.2, "beacon_lateral", 3.2, "beacon_special_purpose", 3, 2.2],
        "circle-color": [
          "match", ["get", "kind"],
          "buoy_lateral", "#d64545",
          "beacon_lateral", "#1f8f4e",
          "beacon_special_purpose", "#e6c200",
          "harbour", "#8d7b5a",
          "anchorage", "#8d7b5a",
          "#9a8f78",
        ],
        "circle-opacity": 0.8,
        "circle-stroke-width": 0.6,
        "circle-stroke-color": night ? "#2a0c0c" : "#fff",
      },
    });
  }
  return {
    packs,
    usable,
    note: usable.map(p => p.attribution || p.name).join(" · "),
  };
}

const ENGINE_COAST_SOURCE = "engine-coast";
const ENGINE_COAST_LAYER = "engine-coast";

/** Ensure engine-coast source/layer exist; replace ring data. */
export function setEngineCoast(map: maplibregl.Map, rings: [number, number][][], night: boolean): void {
  const data = coastRingsToGeoJSON(rings);
  const theme = sailMapTheme(night);
  const source = map.getSource(ENGINE_COAST_SOURCE) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
  } else {
    map.addSource(ENGINE_COAST_SOURCE, { type: "geojson", data });
  }
  if (!map.getLayer(ENGINE_COAST_LAYER)) {
    map.addLayer({
      id: ENGINE_COAST_LAYER,
      type: "fill",
      source: ENGINE_COAST_SOURCE,
      paint: {
        "fill-color": theme.engineCoast,
        "fill-opacity": theme.engineCoastOpacity,
      },
    });
  } else {
    map.setPaintProperty(ENGINE_COAST_LAYER, "fill-color", theme.engineCoast);
    map.setPaintProperty(ENGINE_COAST_LAYER, "fill-opacity", theme.engineCoastOpacity);
  }
}
