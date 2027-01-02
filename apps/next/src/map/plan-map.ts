/**
 * The map in Plan. Everything on it is in the page already: the bundled world outline, and the checked coastline that
 * the routes are worked out on, which is handed to it. It opens no connection, and it reports nothing but a tap and what
 * is in view.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import { Marker, type GeoJSONSource } from "maplibre-gl";
import { HOLD_MOVE_PX } from "../hold.js";
import { partsOf } from "./clip.js";
import type { Bounds, Hooks, LandCell, Mark, ReadCell, ReadNames, PlanMap, Place } from "./embed.js";
import land from "./land.json";
import { createMap } from "./renderer.js";

const LOAD_MS = 10_000;
/** The world outline is up to tens of kilometres off. Closer than this it would only mislead, so nothing is drawn instead. */
const ROUGH_ZOOM = 9;
/** From here the detailed coastline is large enough to see, and few enough cells are in sight. */
const NEAR_ZOOM = 7.5;
/** In sight at once, the nearest to the middle first, and drawn at once. */
const MAX_ASKED = 40, MAX_DRAWN = 70;
/** Not while the map is still moving. */
const SETTLE_MS = 150;
const AGAIN_MS = 30_000;
const ROAD_ZOOM = 9.5;
const MAX_LABELS = 30;
/** A mouse is steady, so the map follows it almost at once. A finger is not. */
const MOUSE_MOVE_PX = 3;
/** Points of a coastline at a time, so that a detailed one never holds up the map. */
const SLICE = 20_000;

export function mountPlanMap(host: HTMLElement, first: Bounds, readCell: ReadCell, readNames: ReadNames, { tapped, moved, viewed, failed }: Hooks): PlanMap {
  const probe = document.createElement("span");
  probe.hidden = true;
  host.after(probe);
  // The page's own greys, as the browser works them out for a light or a dark screen.
  const grey = (name: string) => {
    probe.style.color = `var(--${name})`;
    return getComputedStyle(probe).color;
  };
  const [west, south, east, north] = first;
  const boxOf = ([west, south, east, north]: Bounds) => [[west, south], [east, south], [east, north], [west, north], [west, south]];
  const shape = (coordinates: number[][][][]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "MultiPolygon" as const, coordinates } });
  const lines = (ways: readonly (readonly Place[])[]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "MultiLineString" as const, coordinates: ways.map((places) => places.map(([x, y]) => [x, y])) } });
  const none = { type: "FeatureCollection" as const, features: [] };
  const map = createMap({
    container: host, bounds: [west, south, east, north], fitBoundsOptions: { padding: 24 }, minZoom: 1.5, maxZoom: 15, renderWorldCopies: true, doubleClickZoom: false, clickTolerance: matchMedia("(pointer: fine)").matches ? MOUSE_MOVE_PX : HOLD_MOVE_PX,
    style: {
      version: 8,
      sources: {
        world: { type: "geojson", data: shape(land as number[][][][]), maxzoom: 5 },
        known: { type: "geojson", data: none },
        coast: { type: "geojson", data: none, maxzoom: 14, tolerance: 0.2 },
        shore: { type: "geojson", data: none, maxzoom: 14, tolerance: 0.2 },
        roads: { type: "geojson", data: none, maxzoom: 13 },
        route: { type: "geojson", data: lines([]) },
        other: { type: "geojson", data: lines([]) },
        track: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
        fan: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      },
      layers: [
        { id: "beyond", type: "background" },
        { id: "world", type: "fill", source: "world", maxzoom: ROUGH_ZOOM, paint: { "fill-opacity": 0.5 } },
        { id: "known", type: "fill", source: "known", minzoom: NEAR_ZOOM, paint: { "fill-antialias": false } },
        { id: "coast", type: "fill", source: "coast", minzoom: NEAR_ZOOM, paint: { "fill-antialias": false } },
        { id: "shore", type: "line", source: "shore", minzoom: NEAR_ZOOM, paint: { "line-width": 0.8 } },
        { id: "roads", type: "line", source: "roads", minzoom: ROAD_ZOOM, layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-width": 1.2, "line-opacity": 0.45 } },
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
  /** By cell: on the map, asked for, or when it could not be read. */
  const cells = new Map<string, LandCell | AbortController | number>();
  const isDrawn = (cell: LandCell | AbortController | number | undefined): cell is LandCell => typeof cell === "object" && "rings" in cell;
  let settling: ReturnType<typeof setTimeout> | undefined;
  const keyAt = ({ lng, lat }: { lng: number; lat: number }) => `${Math.floor(lng)}_${Math.floor(lat)}`;
  const remove = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    clearTimeout(settling);
    clearTimeout(drawing);
    for (const cell of cells.values()) if (cell instanceof AbortController) cell.abort();
    asking.abort();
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
    map.setPaintProperty("shore", "line-color", grey("soft"));
    map.setPaintProperty("roads", "line-color", grey("soft"));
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
  /** By cell, as the coastline, which they are only drawn on. Null while they are asked for. */
  const named = new Map<string, Awaited<ReturnType<ReadNames>> | null>();
  const asking = new AbortController();
  const labels = new Map<string, Marker>();
  const onLand = () => [...named].flatMap(([key, found]) => (found && isDrawn(cells.get(key)) ? [found] : []));
  /** The largest places first, and none over another. They stay where they are until the map has moved. */
  const label = () => {
    const [width, height] = [host.clientWidth, host.clientHeight], zoom = map.getZoom();
    const taken: { x: number; y: number; half: number }[] = [], wanted = new Map<string, Place>(), said = new Set<string>();
    // Small places only when there is room for them.
    const least = zoom < 8.5 ? 6 : zoom < 10 ? 3 : zoom < 11 ? 1 : 0;
    if (near()) for (const [lon, lat, name, rank] of onLand().flatMap(({ names }) => names).filter((place) => place[3] >= least).sort((a, b) => b[3] - a[3] || (a[2] < b[2] ? -1 : 1))) {
      const { x, y } = map.project([lon, lat]), half = name.length * 3.6 + 6;
      if (said.has(name) || x < half || x > width - half || y < 12 || y > height - 30 || taken.some((other) => Math.abs(other.x - x) < other.half + half && Math.abs(other.y - y) < 20)) continue;
      taken.push({ x, y, half });
      said.add(name);
      wanted.set(`${name} ${lon} ${lat}`, [lon, lat]);
      if (wanted.size >= MAX_LABELS) break;
    }
    for (const [key, marker] of labels) if (!wanted.has(key)) { marker.remove(); labels.delete(key); }
    for (const [key, place] of wanted) if (!labels.has(key)) {
      const element = document.createElement("span");
      element.className = "map-name";
      element.textContent = key.split(" ").slice(0, -2).join(" ");
      labels.set(key, new Marker({ element }).setLngLat([...place]).addTo(map));
    }
  };
  const near = () => map.getZoom() >= NEAR_ZOOM;
  const look = () => {
    const [view, centre] = [map.getBounds(), map.getCenter().wrap()];
    const seen = ([west, south, east, north]: Bounds) => view.getWest() < east && view.getEast() > west && view.getSouth() < north && view.getNorth() > south;
    const middle = cells.get(keyAt(centre));
    viewed({
      coast: near() && [...cells.values()].some((cell) => isDrawn(cell) && seen(cell.area)),
      middle: near() && isDrawn(middle) && within([centre.lng, centre.lat], middle.area) ? "coast" : near() && middle instanceof AbortController ? "reading" : map.getZoom() < ROUGH_ZOOM && !near() ? "outline" : typeof middle === "number" ? "unread" : "unknown",
      nearest: map.getZoom() >= map.getMaxZoom() - 0.01, farthest: map.getZoom() <= map.getMinZoom() + 0.01,
      names: labels.size > 0 || (map.getZoom() >= ROAD_ZOOM && onLand().some(({ roads }) => roads.length > 0)),
    });
  };
  const source = (id: string) => map.getSource<GeoJSONSource>(id)!;
  /** What is on the map of a cell, by source, to take it off again. */
  const pieces = new Map<string, { known: number[]; coast: number[]; shore: number[]; roads: number[] }>();
  let pieceId = 0;
  const erase = (key: string) => {
    const there = pieces.get(key);
    pieces.delete(key);
    for (const [id, remove] of Object.entries(there ?? {})) if (remove.length) void source(id).updateData({ remove });
  };
  const drawRoads = () => {
    for (const [key, there] of pieces) {
      const roads = isDrawn(cells.get(key)) && !there.roads.length ? named.get(key)?.roads : null;
      if (roads?.length) { there.roads.push(++pieceId); void source("roads").updateData({ add: [{ id: pieceId, ...lines(roads) }] }); }
    }
  };
  /** Only what is new is drawn, a slice at a time, and not while the map is moving. */
  const waiting: { key: string; request: AbortController; cell: LandCell }[] = [];
  let drawing: ReturnType<typeof setTimeout> | undefined, busy = false;
  const drawSoon = () => { clearTimeout(drawing); drawing = setTimeout(() => void drawNext(), 0); };
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const still = async () => { while (!gone && map.isMoving()) await new Promise<void>((resolve) => setTimeout(resolve, SETTLE_MS)); };
  const drawNext = async () => {
    if (busy || gone) return;
    busy = true;
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const { key, request, cell } = next;
      const there = { known: [] as number[], coast: [] as number[], shore: [] as number[], roads: [] as number[] };
      const wanted = () => !gone && cells.get(key) === request;
      if (!wanted()) continue;
      pieces.set(key, there);
      const sent: Promise<void>[] = [];
      for (let from = 0; from < cell.rings.length && wanted();) {
        await still();
        if (!wanted()) break;
        let until = from, points = 0;
        while (until < cell.rings.length && points < SLICE) points += cell.rings[until++]!.length;
        const { rings, shores } = partsOf({ area: cell.area, rings: cell.rings.slice(from, until) });
        from = until;
        if (rings.length) { there.coast.push(++pieceId); sent.push(source("coast").updateData({ add: [{ id: pieceId, ...shape(rings.map((ring) => [ring.map(([x, y]) => [x, y])])) }] })); }
        await pause();
        if (!wanted()) break;
        if (shores.length) { there.shore.push(++pieceId); sent.push(source("shore").updateData({ add: [{ id: pieceId, ...lines(shores) }] })); }
        await pause();
      }
      // Water is only known when all the land in it is there.
      const all = await Promise.all(sent).then(() => true, () => false);
      if (!all || !wanted()) {
        if (gone) return;
        erase(key);
        if (wanted()) cells.set(key, Date.now());
        continue;
      }
      there.known.push(++pieceId);
      void source("known").updateData({ add: [{ id: pieceId, ...shape([[boxOf(cell.area)]]) }] });
      cells.set(key, { area: cell.area, rings: [] });
      const view = map.getBounds();
      for (const [old, kept] of cells) {
        if ([...cells.values()].filter(isDrawn).length <= MAX_DRAWN) break;
        const [west, south, east, north] = isDrawn(kept) ? kept.area : [0, 0, 0, 0];
        if (isDrawn(kept) && !(view.getWest() < east && view.getEast() > west && view.getSouth() < north && view.getNorth() > south)) { cells.delete(old); erase(old); }
      }
    }
    busy = false;
    if (gone) return;
    drawRoads();
    label();
    look();
  };
  const ask = () => {
    if (gone) return;
    const [view, { lng, lat }] = [map.getBounds(), map.getCenter().wrap()];
    const shift = map.getCenter().lng - lng;
    const wanted: { key: string; x: number; y: number; away: number }[] = [];
    if (near()) for (let y = Math.floor(view.getSouth()); y < view.getNorth(); y += 1) for (let x = Math.floor(view.getWest() - shift); x < view.getEast() - shift; x += 1)
      wanted.push({ key: `${x}_${y}`, x, y, away: Math.hypot(x + 0.5 - lng, y + 0.5 - lat) });
    wanted.sort((a, b) => a.away - b.away).splice(MAX_ASKED);
    const keys = new Set(wanted.map(({ key }) => key));
    for (const [key, cell] of cells) if (cell instanceof AbortController && !keys.has(key)) { cell.abort(); cells.delete(key); }
    for (const { key, x, y } of wanted) {
      if (!named.has(key)) {
        named.set(key, null);
        void readNames(x, y, asking.signal).then((found) => {
          if (gone) return;
          named.set(key, found);
          for (const old of named.keys()) { if (named.size <= MAX_DRAWN) break; if (!keys.has(old)) named.delete(old); }
          if (found.names.length || found.roads.length) drawSoon();
        });
      }
      const there = cells.get(key);
      if (there !== undefined && !(typeof there === "number" && Date.now() - there > AGAIN_MS)) continue;
      const request = new AbortController();
      cells.set(key, request);
      void readCell(x, y, request.signal).then((cell) => {
        if (gone || cells.get(key) !== request) return;
        if (cell) waiting.push({ key, request, cell });
        else cells.set(key, Date.now());
        drawSoon();
      });
    }
    label();
    look();
  };
  const settle = () => { look(); clearTimeout(settling); settling = setTimeout(ask, SETTLE_MS); };
  const loaded = new Promise<void>((resolve) => map.once("load", () => {
    clearTimeout(timer);
    paint();
    resolve();
    ask();
  }));
  // Before it has loaded there is nothing to draw on.
  const settled = () => { if (map.isStyleLoaded() || cells.size) settle(); };
  map.on("moveend", settled);
  map.on("resize", settled);
  map.on("error", fail);
  map.on("webglcontextlost", fail);
  map.on("movestart", moved);
  // Only when the finger or the mouse has not moved, so not after dragging or pinching.
  map.on("click", ({ lngLat }) => { const { lng, lat } = lngLat.wrap(); tapped([lng, lat]); });

  const markers = new Map<string, Marker>();
  return {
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
      map.fitBounds([left, bottom, right, top], { padding: { top: 60, bottom: 60, left: 60, right: 70 }, maxZoom: 13, duration: 0 });
    },
    zoom: (by) => void map.zoomTo(map.getZoom() + by, { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200 }),
    camera: () => ({ centre: map.getCenter().toArray(), zoom: map.getZoom() }),
    look: ({ centre, zoom }) => void map.jumpTo({ center: [...centre], zoom }),
  };
}
