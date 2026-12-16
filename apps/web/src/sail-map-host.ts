/**
 * Shared MapLibre bootstrap for the realtime Map page and voyage planning maps.
 * Does not own boat/AIS or planner gestures — callers add overlays.
 */
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Protocol } from "pmtiles";
import { coastRingsToGeoJSON, emptyFeatureCollection } from "./sail-map-geo";
import {
  bboxIntersects, coverageForBbox, isUsablePack, normalizeBbox, packIdToken, packLayerIds, packSourceIds,
  usablePacks,
  type ChartPackInfo, type LonLatBbox,
} from "./sail-map-packs";
import { sailMapTheme, type SailMapTheme } from "./sail-map-theme";

export { coastRingsToGeoJSON, emptyFeatureCollection } from "./sail-map-geo";
export {
  bboxIntersects, coverageForBbox, coverageNoteWithCatalog, fetchChartCatalog, fetchChartCatalogStatus,
  missingCatalogForBbox, normalizeBbox, packsCoveringPoint, packsIntersectingBbox, packIdToken, packLayerIds,
  packSourceIds, usablePacks,
  type ChartCoverage, type ChartPackCatalog, type ChartPackCatalogEntry, type ChartPackInfo, type LonLatBbox,
} from "./sail-map-packs";

/** @deprecated Prefer ChartPackInfo — same shape from `/charts`. */
export type ChartPack = ChartPackInfo;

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
  // Legacy single-pack ids + namespaced multi-pack ids (chart-<id>-land, …).
  for (const layer of map.getStyle()?.layers ?? []) {
    const id = layer.id;
    if (id === "land" || id.endsWith("-land")) set(id, "fill-color", theme.land);
    else if (id === "water" || id.endsWith("-water")) set(id, "fill-color", theme.water);
    else if (id === "roads" || id.endsWith("-roads")) set(id, "line-color", theme.roads);
    else if (id === "contours" || (id.startsWith("chart-") && id.endsWith("-contours") && !id.includes("label")))
      set(id, "line-color", theme.contours);
    else if (id === "contour-labels" || id.endsWith("-contour-labels")) set(id, "text-color", theme.contourLabels);
  }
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
  packs: ChartPackInfo[];
  usable: ChartPackInfo[];
  /** Packs that were successfully mounted (sources + layers). */
  attached: ChartPackInfo[];
  note: string;
};

export type AttachChartPacksOpts = {
  beforeId?: string;
  origin?: string;
  /** If set, only attach packs intersecting this view (still discover all). */
  viewBbox?: LonLatBbox;
  fetchImpl?: typeof fetch;
};

/** Fetch `/charts` and attach every usable pack (namespaced sources/layers). */
export async function attachChartPacks(
  map: maplibregl.Map,
  night: boolean,
  opts: AttachChartPacksOpts = {},
): Promise<PackAttachResult> {
  let packs: ChartPackInfo[] = [];
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl("/charts");
    if (response.ok) packs = (await response.json()) as ChartPackInfo[];
  } catch {
    packs = [];
  }
  if (!Array.isArray(packs)) packs = [];
  const usable = usablePacks(packs);
  if (!usable.length) {
    return { packs, usable, attached: [], note: "No chart pack installed" };
  }
  const toAttach = opts.viewBbox
    ? usable.filter(p => {
      const b = normalizeBbox(p.bbox);
      return b ? bboxIntersects(b, opts.viewBbox!) : false;
    })
    : usable;
  // If the filter emptied the list (e.g. outside all bboxes), still attach all so
  // panning into coverage works without remount; visibility can be toggled later.
  const mount = toAttach.length ? toAttach : usable;
  const origin = opts.origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  const theme = sailMapTheme(night);
  const before = opts.beforeId;
  const attached: ChartPackInfo[] = [];
  const errors: string[] = [];

  for (const pack of mount) {
    try {
      attachOnePack(map, pack, { origin, night, theme, before });
      attached.push(pack);
    } catch (error) {
      errors.push(pack.id + ": " + (error instanceof Error ? error.message : "error"));
    }
  }

  if (!attached.length) {
    return {
      packs,
      usable,
      attached: [],
      note: "Chart pack failed to open. " + (errors[0] ?? "error"),
    };
  }

  const note = attached.map(p => p.attribution || p.name).join(" · ");
  return {
    packs,
    usable,
    attached,
    note: errors.length ? note + " · some packs failed" : note,
  };
}

function attachOnePack(
  map: maplibregl.Map,
  pack: ChartPackInfo,
  ctx: {
    origin: string;
    night: boolean;
    theme: SailMapTheme;
    before?: string;
  },
): void {
  if (!isUsablePack(pack)) return;
  const sources = packSourceIds(pack.id);
  const layers = packLayerIds(pack.id);
  const url = (file: string) => `pmtiles://${ctx.origin}/charts/${pack.id}/${file}`;
  const add = (layer: maplibregl.LayerSpecification) => {
    if (map.getLayer(layer.id)) return;
    if (ctx.before && map.getLayer(ctx.before)) map.addLayer(layer, ctx.before);
    else map.addLayer(layer);
  };
  const addSource = (id: string, file: string) => {
    if (map.getSource(id)) return;
    map.addSource(id, { type: "vector", url: url(file) });
  };

  if (pack.files.base) {
    addSource(sources.base, pack.files.base);
    // Ocean = style background. Never fill the full OMT `water` source-layer —
    // at mid/low zoom those polygons tear into large triangles over land.
    add(fillLayer(layers.land, sources.base, "earth", ctx.theme.land));
    add(lineLayer(layers.roads, sources.base, "roads", ctx.theme.roads, 1));
  }
  if (pack.files.contours) {
    addSource(sources.contours, pack.files.contours);
    add(lineLayer(layers.contours, sources.contours, "contours", ctx.theme.contours, 1.2));
    add({
      id: layers.contourLabels,
      type: "symbol",
      source: sources.contours,
      "source-layer": "contours",
      layout: { "symbol-placement": "line", "text-field": ["to-string", ["get", "elevation"]], "text-size": 11 },
      paint: { "text-color": ctx.theme.contourLabels },
    });
  }
  if (pack.files.seamarks) {
    addSource(sources.seamarks, pack.files.seamarks);
    add({
      id: layers.seamarks,
      type: "circle",
      source: sources.seamarks,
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
        "circle-stroke-color": ctx.night ? "#2a0c0c" : "#fff",
      },
    });
  }
}

/** Current map viewport as [west, south, east, north]. */
export function mapViewportBbox(map: maplibregl.Map): LonLatBbox {
  const b = map.getBounds();
  return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
}

/**
 * Show packs that intersect `view`, hide other attached pack layers.
 * Call from map `moveend` for extended multi-region coverage UX.
 */
export function setAttachedPackVisibility(
  map: maplibregl.Map,
  packs: ChartPackInfo[],
  view: LonLatBbox,
): ReturnType<typeof coverageForBbox> {
  const coverage = coverageForBbox(packs, view);
  const coveringIds = new Set(coverage.covering.map(p => p.id));
  for (const pack of usablePacks(packs)) {
    // When outside all packs, leave layers visible so the last region still shows at the edge;
    // chrome note already says "Outside installed chart coverage".
    const show = coverage.covered ? coveringIds.has(pack.id) : true;
    const prefix = `chart-${packIdToken(pack.id)}-`;
    for (const layer of map.getStyle()?.layers ?? []) {
      if (!layer.id.startsWith(prefix)) continue;
      map.setLayoutProperty(layer.id, "visibility", show ? "visible" : "none");
    }
  }
  return coverage;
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
