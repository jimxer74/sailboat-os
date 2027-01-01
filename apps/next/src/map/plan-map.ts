/**
 * The map in Plan. Everything on it is in the page already: the bundled world outline, and the checked coastline that
 * the routes are worked out on. It opens no connection, and it reports nothing but a tap and what is in view.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import { Marker, type GeoJSONSource } from "maplibre-gl";
import { HOLD_MOVE_PX } from "../hold.js";
import { clip } from "./clip.js";
import type { Bounds, Coast, Hooks, Mark, PlanMap, Place } from "./embed.js";
import land from "./land.json";
import { createMap } from "./renderer.js";

const LOAD_MS = 10_000;
/** The world outline is up to tens of kilometres off. Closer than this it would only mislead, so nothing is drawn instead. */
const ROUGH_ZOOM = 9;
/** From here the detailed coastline is large enough to see. */
const FAR_ZOOM = 7;
/** From here the edges of the areas are there, so that one can be found from another. */
const EDGE_ZOOM = 4;

export function mountPlanMap(host: HTMLElement, areas: readonly Bounds[], { tapped, moved, viewed, failed }: Hooks): PlanMap {
  const probe = document.createElement("span");
  probe.hidden = true;
  host.after(probe);
  // The page's own greys, as the browser works them out for a light or a dark screen.
  const grey = (name: string) => {
    probe.style.color = `var(--${name})`;
    return getComputedStyle(probe).color;
  };
  const [west, south, east, north] = areas[0]!;
  const boxOf = ([west, south, east, north]: Bounds) => [[west, south], [east, south], [east, north], [west, north], [west, south]];
  const shape = (coordinates: number[][][][]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "MultiPolygon" as const, coordinates } });
  const lines = (ways: readonly (readonly Place[])[]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "MultiLineString" as const, coordinates: ways.map((places) => places.map(([x, y]) => [x, y])) } });
  const map = createMap({
    container: host, bounds: [west, south, east, north], fitBoundsOptions: { padding: 24 }, minZoom: 1.5, maxZoom: 15, renderWorldCopies: true, doubleClickZoom: false, clickTolerance: HOLD_MOVE_PX,
    style: {
      version: 8,
      sources: {
        world: { type: "geojson", data: shape(land as number[][][][]), maxzoom: 5 },
        areas: { type: "geojson", data: shape(areas.map((area) => [boxOf(area)])) },
        known: { type: "geojson", data: shape([]) },
        coast: { type: "geojson", data: shape([]), maxzoom: 14, tolerance: 0.2 },
        route: { type: "geojson", data: lines([]) },
        other: { type: "geojson", data: lines([]) },
        track: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
        fan: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      },
      layers: [
        { id: "beyond", type: "background" },
        { id: "world", type: "fill", source: "world", maxzoom: ROUGH_ZOOM, paint: { "fill-opacity": 0.5 } },
        { id: "known", type: "fill", source: "known", minzoom: FAR_ZOOM },
        { id: "coast", type: "fill", source: "coast", minzoom: FAR_ZOOM },
        { id: "edge", type: "line", source: "areas", minzoom: EDGE_ZOOM, paint: { "line-width": 1, "line-dasharray": [4, 3] } },
        { id: "fan", type: "fill", source: "fan", filter: ["!", ["get", "chosen"]], paint: { "fill-antialias": false, "fill-opacity": ["match", ["get", "level"], "good", 0.5, "less", 0.2, 0.4] } },
        { id: "fan-chosen", type: "line", source: "fan", filter: ["get", "chosen"], paint: { "line-width": 2 } },
        { id: "other", type: "line", source: "other", paint: { "line-width": 2, "line-dasharray": [3, 2] } },
        { id: "casing", type: "line", source: "route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-width": 6 } },
        { id: "route", type: "line", source: "route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-width": 3 } },
        { id: "track-casing", type: "line", source: "track", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-width": 8 } },
        { id: "track", type: "line", source: "track", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-width": 4.5 } },
      ],
    },
  }, "nautical");
  const canvas = map.getCanvas();
  canvas.setAttribute("aria-label", "Map, north up. Arrow keys move it, plus and minus zoom.");

  const within = ([lng, lat]: Place, [west, south, east, north]: Bounds) => lng >= west && lng <= east && lat >= south && lat <= north;
  let gone = false;
  /** On the map, and those that are there as soon as it has loaded. */
  let drawn: readonly Bounds[] = [], coming: readonly Bounds[] = [];
  const remove = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    dark.removeEventListener("change", paint);
    probe.remove();
    map.remove();
  };
  // Not from inside the map's own event, which still uses the map.
  const fail = () => queueMicrotask(() => {
    if (gone) return;
    remove();
    failed();
  });
  // A worker that is not allowed to start says nothing, so waiting has an end.
  const timer = setTimeout(fail, LOAD_MS);

  const paint = () => {
    map.setPaintProperty("beyond", "background-color", grey("line"));
    map.setPaintProperty("world", "fill-color", grey("soft"));
    map.setPaintProperty("known", "fill-color", grey("sea"));
    map.setPaintProperty("coast", "fill-color", grey("land"));
    map.setPaintProperty("coast", "fill-outline-color", grey("soft"));
    map.setPaintProperty("edge", "line-color", grey("soft"));
    map.setPaintProperty("fan", "fill-color", ["match", ["get", "level"], ["good", "less"], grey("active"), "over", grey("alert"), grey("soft")]);
    map.setPaintProperty("fan-chosen", "line-color", grey("ink"));
    map.setPaintProperty("other", "line-color", grey("soft"));
    map.setPaintProperty("casing", "line-color", grey("sea"));
    map.setPaintProperty("route", "line-color", grey("ink"));
    map.setPaintProperty("track-casing", "line-color", grey("sea"));
    map.setPaintProperty("track", "line-color", ["match", ["get", "mode"], "sail", grey("under-sail"), "assisted", grey("under-both"), "steadied", grey("under-steadied"), "motor", grey("under-motor"), grey("soft")]);
  };
  const dark = matchMedia("(prefers-color-scheme: dark)");
  dark.addEventListener("change", paint);
  const look = () => {
    const [view, { lng, lat }] = [map.getBounds(), map.getCenter()];
    const near = map.getZoom() >= FAR_ZOOM;
    const seen = ([west, south, east, north]: Bounds) => near && view.getWest() < east && view.getEast() > west && view.getSouth() < north && view.getNorth() > south;
    viewed({
      sight: areas.flatMap((area, index) => (seen(area) ? [index] : [])),
      coast: drawn.some(seen),
      middle: near && drawn.some((area) => within([lng, lat], area)) ? "coast" : map.getZoom() < ROUGH_ZOOM ? "outline" : "unknown",
      nearest: map.getZoom() >= map.getMaxZoom() - 0.01, farthest: map.getZoom() <= map.getMinZoom() + 0.01,
    });
  };
  const loaded = new Promise<void>((resolve) => map.once("load", () => {
    clearTimeout(timer);
    paint();
    resolve();
  }));
  map.on("moveend", look);
  map.on("resize", look);
  map.on("error", fail);
  map.on("webglcontextlost", fail);
  map.on("movestart", moved);
  // Only when the finger or the mouse has not moved, so not after dragging or pinching.
  map.on("click", ({ lngLat }) => { const { lng, lat } = lngLat.wrap(); tapped([lng, lat]); });

  const markers = new Map<string, Marker>();
  return {
    setCoasts(coasts: readonly Coast[]) {
      coming = coasts.map(({ area }) => area);
      void loaded.then(() => {
        if (gone) return;
        drawn = coasts.map(({ area }) => area);
        map.getSource<GeoJSONSource>("known")!.setData(shape(drawn.map((area) => [boxOf(area)])));
        map.getSource<GeoJSONSource>("coast")!.setData(shape(coasts.flatMap(({ area, rings }) => rings.map((ring) => clip(ring, area))).filter((ring) => ring.length).map((ring) => [ring.map(([x, y]) => [x, y])])));
        look();
      });
    },
    set(marks: Mark[]) {
      for (const [id, marker] of markers) if (!marks.some((mark) => mark.id === id)) {
        marker.remove();
        markers.delete(id);
      }
      for (const { id, element, place } of marks) {
        const marker = markers.get(id);
        if (marker?.getElement() === element) marker.setLngLat([...place]);
        else {
          marker?.remove();
          markers.set(id, new Marker({ element }).setLngLat([...place]).addTo(map));
        }
      }
    },
    setRoutes(routes, others) {
      void loaded.then(() => {
        if (gone) return;
        map.getSource<GeoJSONSource>("route")!.setData(lines(routes));
        map.getSource<GeoJSONSource>("other")!.setData(lines(others));
      });
    },
    setTrack(parts) {
      void loaded.then(() => {
        if (gone) return;
        map.getSource<GeoJSONSource>("track")!.setData({ type: "FeatureCollection", features: parts.map(({ mode, places }) => ({ type: "Feature", properties: { mode: mode ?? "unknown" }, geometry: { type: "LineString", coordinates: places.map(([x, y]) => [x, y]) } })) });
      });
    },
    setFan(parts) {
      void loaded.then(() => {
        if (gone) return;
        map.getSource<GeoJSONSource>("fan")!.setData({ type: "FeatureCollection", features: parts.map(({ level, chosen, ring }) => ({ type: "Feature", properties: { level, chosen }, geometry: { type: "Polygon", coordinates: [ring.map(([x, y]) => [x, y])] } })) });
      });
    },
    placeAt(x, y) {
      const { lng, lat } = map.unproject([x, y]).wrap();
      return [lng, lat];
    },
    reveal(place, covered) {
      const { y } = map.project([...place]);
      const by = y - Math.max(16, Math.min(y, host.clientHeight - covered));
      if (by) map.panBy([0, by], { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200 });
    },
    fit(places: readonly Place[]) {
      // It may have been out of sight until now, and then it still has its earlier size.
      map.resize();
      const range = (axis: 0 | 1) => [Math.min(...places.map((place) => place[axis])), Math.max(...places.map((place) => place[axis]))] as const;
      const [[left, right], [bottom, top]] = [range(0), range(1)];
      map.fitBounds([left, bottom, right, top], { padding: { top: 60, bottom: 60, left: 60, right: 70 }, maxZoom: coming.some((area) => places.every((place) => within(place, area))) ? 13 : FAR_ZOOM, duration: 0 });
    },
    zoom: (by) => void map.zoomTo(map.getZoom() + by, { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200 }),
    camera: () => ({ centre: map.getCenter().toArray(), zoom: map.getZoom() }),
    look: ({ centre, zoom }) => void map.jumpTo({ center: [...centre], zoom }),
  };
}
