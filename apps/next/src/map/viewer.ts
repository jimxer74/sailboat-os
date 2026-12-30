import { Map, Marker, ScaleControl, addProtocol, removeProtocol, setWorkerUrl } from "maplibre-gl";
import worker from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { cell, extent, withCoverage } from "./archive.js";
import { openShared } from "./shared.js";

const get = (id: string) => document.getElementById(id)!;
const button = (id: string) => get(id) as HTMLButtonElement;
const detailLayers = ["extent", "names", "coast", "regional", "coverage"];
const scheme = "localmap";

export function mount(host: HTMLElement, land: number[][][][], failed: () => void) {
  setWorkerUrl(worker);
  const map = new Map({
    container: host, center: [0,20], zoom: 0, minZoom: 0, maxZoom: 14,
    attributionControl: false, dragRotate: false, pitchWithRotate: false, maxPitch: 0,
    fadeDuration: 0, renderWorldCopies: false,
    style: {
      version: 8,
      sources: { world: { type: "geojson", data: {
        type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: land },
      }, maxzoom: 5 } },
      layers: [
        { id: "sea", type: "background", paint: { "background-color": "#b9dbe5" } },
        { id: "land", source: "world", type: "fill", paint: { "fill-color": "#edead8", "fill-outline-color": "#95aaa5" } },
      ],
    },
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new ScaleControl({ unit: "metric", maxWidth: 100 }), "bottom-left");
  let notice = "";
  let generation = 0;
  const status = get("status");
  const events = new AbortController();
  const options = { signal: events.signal };
  const labels: Marker[] = [];
  let active = false;
  let disposed = false;
  let busy = false;

  function clearLabels() {
    for (const label of labels.splice(0)) label.remove();
  }
  function mark(text: string, point: [number,number], kind: string) {
    const node = document.createElement(kind === "locator" ? "button" : "span");
    node.textContent = text;
    node.className = kind;
    if (kind === "locator") node.onclick = fitIonian;
    labels.push(new Marker({ element: node }).setLngLat(point).addTo(map));
  }
  function places() {
    clearLabels();
    if (map.getZoom() < 5) {
      if (host.clientWidth > 640) {
        mark("Pacific Ocean", [-145, 0], "ocean");
        mark("Atlantic Ocean", [-34, 20], "ocean");
        mark("Indian Ocean", [78, -21], "ocean");
      }
      mark("Ionian Sea", [20.35,38.8], "locator");
    } else if (active) {
      const points: { x:number; y:number }[] = [];
      const names = new Set<string>();
      const features = map.querySourceFeatures("detail", { sourceLayer: "places" });
      for (const f of features.sort((a,b) => (b.properties.population ?? 0) - (a.properties.population ?? 0))) {
        if (f.geometry.type !== "Point") continue;
        const name = f.properties["name:en"] || f.properties.name;
        if (typeof name !== "string" || name.length > 26 || names.has(name)) continue;
        const coords = f.geometry.coordinates as [number,number];
        const p = map.project(coords);
        if (p.x < 55 || p.x > host.clientWidth - 60 || p.y < 38 || p.y > host.clientHeight - 55 ||
            points.some(q => Math.abs(q.x-p.x) < 140 && Math.abs(q.y-p.y) < 45)) continue;
        if (!map.queryRenderedFeatures(p, { layers:["coverage"] }).length) continue;
        points.push(p);
        names.add(name);
        mark(name, coords, "place");
        if (labels.length >= 24) break;
      }
    }
  }

  function fitWorld() {
    map.fitBounds([-179,-58,179,79], { duration:0, padding:12 });
  }
  function fitIonian() {
    // At full-region fit a small screen may not reach even the first complete
    // tile. Open over Lefkada with room for coastline and surrounding water.
    if (active) map.jumpTo({ center:[20.65,38.8], zoom:10.3 });
    else map.fitBounds(extent, { duration:0, padding:30 });
  }
  function describe() {
    const zoom = map.getZoom();
    const p = map.project(map.getCenter());
    const tile = active && map.queryRenderedFeatures(p,{ layers:["coverage"] })[0];
    get("resolution").textContent = tile ? "Ionian detail · z" + tile.id : "World overview · 1:110m";
    get("zoom").textContent = "Zoom " + zoom.toFixed(1);
    button("minus").disabled = zoom < 0.01;
    button("plus").disabled = zoom >= 14;
    button("world").setAttribute("aria-pressed", String(zoom < 5));
    const { lng, lat } = map.getCenter();
    const within = lng >= extent[0] && lng <= extent[2] && lat >= extent[1] && lat <= extent[3];
    button("ionian").setAttribute("aria-pressed", String(within && zoom >= 5));
    if (!busy) status.textContent = notice || (tile || zoom < 5 ? "" : active
      ? within && zoom < 9 ? "Archive extent only. Zoom in for available detail." : "No regional detail at center. Showing the coarse world outline."
      : "Coarse outline only. Open detail for the Ionian region.");
  }

  function detach() {
    if (!active) return;
    active = false;
    clearLabels();
    for (const id of detailLayers) map.removeLayer(id);
    map.removeSource("detail");
    map.removeSource("bounds");
    removeProtocol(scheme);
    get("osm").hidden = get("fit").hidden = true;
    button("open").textContent = "Open detail";
    map.setMaxZoom(6);
    fitWorld();
  }
  function unavailable() {
    if (disposed) return;
    detach();
    status.textContent = notice = "Ionian detail unavailable. Showing the coarse world outline.";
    button("open").textContent = "Retry detail";
  }
  async function load() {
    const current = ++generation;
    notice = "";
    busy = true;
    button("open").disabled = true;
    status.textContent = "Checking the Ionian archive…";
    try {
      const archive = await openShared();
      if (disposed) return;
      addProtocol(scheme, async (request, controller) => {
        const xyz = cell(request.url);
        if (!xyz) return { data:new ArrayBuffer(0) };
        try {
          const tile = await archive.getZxy(...xyz, controller.signal);
          return { data:withCoverage(tile?.data, xyz[0]) };
        } catch {
          if (!controller.signal.aborted && active && current === generation) unavailable();
          return { data:new ArrayBuffer(0) };
        }
      });
      map.addSource("detail", { type:"vector", tiles:["localmap://ionian/{z}/{x}/{y}"], bounds:extent, minzoom:8, maxzoom:14 });
      map.addLayer({ id:"coverage", type:"fill", source:"detail", "source-layer":"coverage",
        paint:{ "fill-color":"#92cbdc", "fill-antialias":false } });
      map.addLayer({ id:"regional", type:"fill", source:"detail", "source-layer":"earth", paint:{ "fill-color":"#fff7dd" } });
      map.addLayer({ id:"coast", type:"line", source:"detail", "source-layer":"earth", paint:{ "line-color":"#678e87","line-width":1 } });
      map.addLayer({ id:"names", type:"circle", source:"detail", "source-layer":"places", paint:{ "circle-opacity":0 } });
      const [w,s,e,n] = extent;
      map.addSource("bounds", { type:"geojson", data:{ type:"Feature", properties:{},
        geometry:{ type:"LineString", coordinates:[[w,s],[w,n],[e,n],[e,s],[w,s]] } } });
      map.addLayer({ id:"extent", type:"line", source:"bounds", minzoom:5,
        paint:{ "line-color":"#246579", "line-width":2, "line-dasharray":[4,3] } });
      active = true;
      map.setMaxZoom(14);
      get("osm").hidden = get("fit").hidden = false;
      button("open").textContent = "Close detail";
      status.textContent = "";
      fitIonian();
    } catch {
      unavailable();
    } finally {
      busy = false;
      button("open").disabled = disposed;
    }
  }

  map.once("load", () => {
    map.setMaxZoom(6);
    get("tools").hidden = false;
    for (const id of ["open","world","ionian"]) button(id).disabled = false;
    fitWorld();
    describe();
    void load();
  });
  map.on("idle", () => { describe(); places(); });
  map.on("moveend", describe);
  map.on("webglcontextlost", () => queueMicrotask(failed));
  map.on("error", () => { if (!disposed) queueMicrotask(failed); });
  button("open").addEventListener("click", () => active ? detach() : void load(), options);
  button("world").addEventListener("click", fitWorld, options);
  button("ionian").addEventListener("click", fitIonian, options);
  button("fit").addEventListener("click", () => map.fitBounds(extent, { duration:0, padding:48 }), options);
  button("plus").addEventListener("click", () => map.zoomIn(), options);
  button("minus").addEventListener("click", () => map.zoomOut(), options);
  return () => {
    disposed = true;
    events.abort();
    clearLabels();
    map.remove();
    removeProtocol(scheme);
  };
}
