import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Feature, FeatureCollection, GeoJsonProperties } from "geojson";
import { Protocol } from "pmtiles";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  formatBearing,
  formatKnots,
  formatNm,
  formatTcpa,
  type AisContact,
  type AisTrack,
} from "./ais";
import {
  aisForMap,
  circleRing,
  clampPrefs,
  mapUsesFullRow,
  positionStale,
  mapLiveUpdate,
  shouldReturnToFollow,
  vectorEnd,
  zoomForNauticalMiles,
  type MapPrefs,
} from "./map-logic";
import { readMapSettings, writeMapSettings } from "./map-settings";
import type { ScreenModel } from "./screen";
import { deviceClassForWidth } from "@sailboat/layout";

type Pack = {
  id: string;
  name: string;
  bbox: number[];
  maxzoom: number;
  layers: string[];
  attribution: string;
  files: Record<string, string>;
};

type Handle = {
  map: maplibregl.Map;
  boat: maplibregl.Marker;
  following: boolean;
  lastGestureAt: number;
  prefs: MapPrefs;
  packs: Pack[];
  lastBoatAt: number;
  lastAisAt: number;
  track: { longitude: number; latitude: number; at: number }[];
  selectedId: string | null;
  night: boolean;
  latest: { tracks: { id: string }[]; contacts: { id: string; latitude?: number; longitude?: number }[] } | null;
  /** False until the owner picks a zoom. Follow then opens at 2 nautical miles. */
  zoomChosen: boolean;
  aisMarkers: Map<string, maplibregl.Marker>;
  screen: ScreenModel | null;
  seenWidth: number;
  seenHeight: number;
};

const handles = new WeakMap<HTMLElement, Handle>();
let protocolReady = false;

function ensureProtocol(): void {
  if (protocolReady) return;
  maplibregl.setWorkerUrl(workerUrl);
  const protocol = new Protocol();
  maplibregl.addProtocol("pmtiles", protocol.tile);
  protocolReady = true;
}

export function mountMap(host: HTMLElement, model: ScreenModel): void {
  ensureProtocol();
  host.classList.add("sail-map");
  if (mapUsesFullRow(model.width)) host.dataset.fullRow = "true";
  host.replaceChildren();
  const canvas = document.createElement("div");
  canvas.className = "map-canvas";
  const notice = document.createElement("p");
  notice.className = "map-notice";
  notice.textContent = "Not for navigation";
  const packNote = document.createElement("p");
  packNote.className = "map-pack-note";
  packNote.textContent = "No chart pack installed";
  const stale = document.createElement("p");
  stale.className = "map-stale";
  stale.hidden = true;
  stale.textContent = "Position stale";
  const card = document.createElement("aside");
  card.className = "map-card";
  card.hidden = true;
  const tools = document.createElement("div");
  tools.className = "map-tools";
  tools.append(
    tool("recentre", "Recentre"),
    tool("orient", "North-up"),
    tool("z05", "0.5"),
    tool("z2", "2"),
    tool("z8", "8 NM"),
    tool("full", "Full screen"),
    tool("settings", "Settings"),
  );
  const form = document.createElement("form");
  form.className = "map-settings";
  form.hidden = true;
  form.innerHTML = `
    <label>Vector minutes <input name="vectorMinutes" type="number" min="1" max="30" step="1" /></label>
    <label>Boat down the screen <input name="followOffset" type="number" min="0.4" max="0.85" step="0.01" /></label>
    <label>Return to follow, seconds <input name="idleReturnS" type="number" min="5" max="300" step="1" /></label>
    <label>Track, hours <input name="trackHours" type="number" min="0.25" max="24" step="0.25" /></label>
    <p class="hint">These stay on this device. The map does not steer and does not set the anchor.</p>
  `;
  host.append(canvas, notice, packNote, stale, card, tools, form);

  const prefs = readMapSettings(deviceClassForWidth(model.width));
  fillSettings(form, prefs);
  const night = model.appNight;
  const map = new maplibregl.Map({
    container: canvas,
    style: baseStyle(night, []),
    center: [20.74, 38.933],
    zoom: 13,
    attributionControl: {},
    fadeDuration: 0,
    pitchWithRotate: false,
    canvasContextAttributes: { failIfMajorPerformanceCaveat: false, preserveDrawingBuffer: true, antialias: false },
  });
  const boatEl = document.createElement("div");
  boatEl.className = "map-boat";
  boatEl.title = "Own boat";
  const boat = new maplibregl.Marker({ element: boatEl, rotationAlignment: "map" }).setLngLat([20.74, 38.933]).addTo(map);
  const handle: Handle = {
    map,
    boat,
    following: true,
    lastGestureAt: 0,
    prefs,
    packs: [],
    lastBoatAt: 0,
    lastAisAt: 0,
    track: [],
    selectedId: null,
    latest: null,
    night,
    zoomChosen: false,
    aisMarkers: new Map(),
    screen: model,
    seenWidth: 0,
    seenHeight: 0,
  };
  handles.set(host, handle);
  host.addEventListener("fullscreenchange", () => map.resize());
  map.on("dragstart", () => {
    handle.map.stop();
    pauseFollow(handle);
  });
  map.on("rotatestart", (event) => {
    if (event.originalEvent) pauseFollow(handle);
  });
  map.on("zoomstart", (event) => {
    if (event.originalEvent) {
      handle.zoomChosen = true;
      pauseFollow(handle);
    }
  });
  map.on("dragend", () => {
    handle.lastGestureAt = Date.now();
  });
  map.on("load", () => {
    map.resize();
    map.addSource("own", { type: "geojson", data: empty() });
    map.addSource("track", { type: "geojson", data: empty() });
    map.addSource("ais", { type: "geojson", data: empty() });
    map.addSource("cpa", { type: "geojson", data: empty() });
    map.addSource("anchor", { type: "geojson", data: empty() });
    addOverlayLayers(map, night);
    map.on("click", (event) => {
      const point = event.point;
      let id: string | undefined;
      if (handle.latest) {
        let best = 36;
        for (const contact of handle.latest.contacts) {
          if (contact.latitude == null || contact.longitude == null) continue;
          const projected = map.project([contact.longitude, contact.latitude]);
          const distance = Math.hypot(projected.x - point.x, projected.y - point.y);
          if (distance < best) {
            best = distance;
            id = contact.id;
          }
        }
      }
      if (typeof id === "string") {
        handle.selectedId = id;
        paintCard(host, handle, handle.screen ?? model);
      }
    });
    void loadPacks(host, handle, night);
    updateMap(host, model);
  });
  tools.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest("button");
    const action = button?.dataset.map;
    if (!action) return;
    onTool(host, handle, action, model);
  });
  form.addEventListener("change", () => {
    handle.prefs = clampPrefs({ ...readForm(form), orientation: handle.prefs.orientation });
    writeMapSettings(deviceClassForWidth(model.width), handle.prefs);
    const orient = tools.querySelector<HTMLButtonElement>("[data-map='orient']");
    if (orient) orient.textContent = handle.prefs.orientation === "course" ? "Course-up" : "North-up";
    if (handle.following) follow(handle, model, false);
  });
  card.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest("[data-map-close]")) {
      handle.selectedId = null;
      card.hidden = true;
    }
  });
}

export function updateMap(host: HTMLElement, model: ScreenModel): void {
  const handle = handles.get(host);
  if (!handle) {
    mountMap(host, model);
    return;
  }
  handle.screen = model;
  host.dataset.fullRow = mapUsesFullRow(model.width) ? "true" : "false";
  if (!handle.map.isStyleLoaded()) return;
  const box = handle.map.getContainer();
  const gesturing = userGesture(handle.map);
  if (gesturing) pauseFollow(handle);
  const plan = mapLiveUpdate({
    following: handle.following,
    gestureActive: gesturing,
    width: box.clientWidth,
    height: box.clientHeight,
    seenWidth: handle.seenWidth,
    seenHeight: handle.seenHeight,
  });
  handle.following = plan.following;
  if (plan.resize) {
    handle.seenWidth = box.clientWidth;
    handle.seenHeight = box.clientHeight;
    handle.map.resize();
  }
  if (handle.night !== model.appNight && handle.map.isStyleLoaded()) {
    handle.night = model.appNight;
    paintTheme(handle.map, model.appNight);
  }
  const now = model.now;
  if (!gesturing && shouldReturnToFollow(handle.following, handle.lastGestureAt, now, handle.prefs.idleReturnS)) {
    handle.following = true;
  }
  if (now - handle.lastBoatAt >= 250) {
    handle.lastBoatAt = now;
    paintOwn(host, handle, model);
  }
  if (now - handle.lastAisAt >= 1000) {
    handle.lastAisAt = now;
    paintAis(host, handle, model);
    paintAnchor(handle, model);
  }
}

function onTool(host: HTMLElement, handle: Handle, action: string, model: ScreenModel): void {
  if (action === "recentre") {
    handle.following = true;
    follow(handle, model, true);
    return;
  }
  if (action === "orient") {
    handle.prefs = { ...handle.prefs, orientation: handle.prefs.orientation === "north" ? "course" : "north" };
    writeMapSettings(deviceClassForWidth(model.width), handle.prefs);
    const button = host.querySelector<HTMLButtonElement>("[data-map='orient']");
    if (button) button.textContent = handle.prefs.orientation === "course" ? "Course-up" : "North-up";
    if (handle.following) follow(handle, model, false);
    return;
  }
  if (action === "z05" || action === "z2" || action === "z8") {
    const miles = action === "z05" ? 0.5 : action === "z2" ? 2 : 8;
    const position = ownPosition(model);
    const lat = position?.latitude ?? handle.map.getCenter().lat;
    const zoom = zoomForNauticalMiles(host.clientWidth || 400, lat, miles);
    handle.zoomChosen = true;
    handle.map.easeTo({ zoom, duration: 300 });
    return;
  }
  if (action === "full") {
    const open = document.fullscreenElement === host || host.classList.contains("is-fullscreen");
    if (open) {
      host.classList.remove("is-fullscreen");
      if (document.fullscreenElement === host) void document.exitFullscreen();
    } else {
      host.classList.add("is-fullscreen");
      void host.requestFullscreen?.().catch(() => undefined);
    }
    handle.map.resize();
    return;
  }
  if (action === "settings") {
    const form = host.querySelector<HTMLFormElement>(".map-settings");
    if (form) form.hidden = !form.hidden;
  }
}

function paintOwn(host: HTMLElement, handle: Handle, model: ScreenModel): void {
  const position = ownPosition(model);
  const stale = positionStale(position?.at, model.now);
  const badge = host.querySelector<HTMLElement>(".map-stale");
  if (badge) badge.hidden = !stale;
  handle.boat.getElement().classList.toggle("is-stale", stale);
  if (!position) return;
  const heading = numberReading(model, model.paths.heading ?? "navigation.headingTrue");
  const cog = numberReading(model, model.paths.cog ?? "navigation.courseOverGroundTrue");
  const sog = numberReading(model, model.paths.sog ?? "navigation.speedOverGround");
  const headingRad = heading?.value ?? cog?.value ?? 0;
  handle.boat.setLngLat([position.longitude, position.latitude]);
  handle.boat.setRotation((headingRad * 180) / Math.PI);
  const features: Feature[] = [];
  const ahead = vectorEnd(position.latitude, position.longitude, headingRad, 2, 0.4);
  features.push(line([position.longitude, position.latitude], [ahead.longitude, ahead.latitude], { kind: "heading" }));
  if (cog && sog) {
    const end = vectorEnd(position.latitude, position.longitude, cog.value, sog.value, handle.prefs.vectorMinutes);
    features.push(line([position.longitude, position.latitude], [end.longitude, end.latitude], { kind: "cog" }));
  }
  setSource(handle.map, "own", features);
  const last = handle.track[handle.track.length - 1];
  if (!last || model.now - last.at > 5000) {
    handle.track.push({ longitude: position.longitude, latitude: position.latitude, at: model.now });
  }
  const keepAfter = model.now - handle.prefs.trackHours * 3600 * 1000;
  handle.track = handle.track.filter((point) => point.at >= keepAfter);
  setSource(handle.map, "track", [
    {
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: handle.track.map((point) => [point.longitude, point.latitude]) },
    },
  ]);
  if (handle.following) follow(handle, model, false);
}

function paintAis(host: HTMLElement, handle: Handle, model: ScreenModel): void {
  const position = ownPosition(model);
  const cog = numberReading(model, model.paths.cog ?? "navigation.courseOverGroundTrue");
  const sog = numberReading(model, model.paths.sog ?? "navigation.speedOverGround");
  const drawn = aisForMap(
    model.ais,
    {
      latitude: position?.latitude,
      longitude: position?.longitude,
      cogRad: cog?.value,
      sogMps: sog?.value,
      fixAt: position?.at,
    },
    model.aisLimits,
    model.now,
  );
  const dots: Feature[] = [];
  const cpa: Feature[] = [];
  for (const track of drawn.tracks) {
    const contact = drawn.contacts.find((item) => item.id === track.id);
    if (!contact || contact.latitude == null || contact.longitude == null) continue;
    const approach = track.stale ? "stale" : track.approach;
    dots.push({
      type: "Feature",
      properties: {
        id: track.id,
        approach,
        label: track.label,
        cogDeg: typeof contact.cogRad === "number" ? (contact.cogRad * 180) / Math.PI : 0,
      },
      geometry: { type: "Point", coordinates: [contact.longitude, contact.latitude] },
    });
    if (typeof contact.cogRad === "number" && typeof contact.sogMps === "number") {
      const end = vectorEnd(contact.latitude, contact.longitude, contact.cogRad, contact.sogMps, 3);
      dots.push(line([contact.longitude, contact.latitude], [end.longitude, end.latitude], { approach, id: track.id }));
    }
    if (!track.stale && (track.approach === "warn" || track.approach === "alarm") && track.converging && track.tcpaS != null && track.tcpaS >= 0 && position && cog && sog && contact.cogRad != null && contact.sogMps != null) {
      const minutes = track.tcpaS / 60;
      const ownThen = vectorEnd(position.latitude, position.longitude, cog.value, sog.value, minutes);
      const targetThen = vectorEnd(contact.latitude, contact.longitude, contact.cogRad, contact.sogMps, minutes);
      cpa.push(line([ownThen.longitude, ownThen.latitude], [targetThen.longitude, targetThen.latitude], { approach: track.approach }));
      cpa.push({
        type: "Feature",
        properties: { approach: track.approach },
        geometry: { type: "Point", coordinates: [targetThen.longitude, targetThen.latitude] },
      });
    }
  }
  handle.latest = drawn;
  setSource(handle.map, "ais", dots);
  setSource(handle.map, "cpa", cpa);
  syncShips(host, handle, dots);
  host.dataset.ais = String(drawn.tracks.length);
  paintCard(host, handle, model);
}

function paintCard(host: HTMLElement, handle: Handle, model: ScreenModel): void {
  const card = host.querySelector<HTMLElement>(".map-card");
  if (!card) return;
  if (!handle.selectedId) {
    card.hidden = true;
    return;
  }
  const position = ownPosition(model);
  const cog = numberReading(model, model.paths.cog ?? "navigation.courseOverGroundTrue");
  const sog = numberReading(model, model.paths.sog ?? "navigation.speedOverGround");
  const drawn = aisForMap(
    model.ais,
    { latitude: position?.latitude, longitude: position?.longitude, cogRad: cog?.value, sogMps: sog?.value, fixAt: position?.at },
    model.aisLimits,
    model.now,
  );
  const track = drawn.tracks.find((item) => item.id === handle.selectedId);
  const contact = drawn.contacts.find((item) => item.id === handle.selectedId);
  if (!track || !contact) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  card.className = `map-card ais-${track.stale ? "stale" : track.approach}`;
  card.replaceChildren(cardBody(track, contact));
}

function cardBody(track: AisTrack, contact: AisContact): HTMLElement {
  const wrap = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = track.label;
  const close = document.createElement("button");
  close.type = "button";
  close.dataset.mapClose = "true";
  close.textContent = "Close";
  const list = document.createElement("dl");
  const rows: [string, string][] = [
    ["MMSI", contact.mmsi ?? "--"],
    ["Range", `${formatNm(track.rangeM)} nm`],
    ["Bearing", formatBearing(track.bearingRad)],
    ["CPA", `${formatNm(track.cpaM)} nm`],
    ["TCPA", formatTcpa(track.tcpaS)],
    ["SOG", `${formatKnots(track.sogMps)} kn`],
    ["COG", formatBearing(track.cogRad)],
  ];
  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    list.append(dt, dd);
  }
  wrap.append(title, close, list);
  return wrap;
}

function paintAnchor(handle: Handle, model: ScreenModel): void {
  const anchor = model.anchor;
  if (!anchor?.set || anchor.latitude == null || anchor.longitude == null || anchor.radius_m == null) {
    setSource(handle.map, "anchor", []);
    return;
  }
  const state = anchor.dragging ? "alarm" : anchor.gpsFresh ? "ok" : "stale";
  const ring = circleRing(anchor.latitude, anchor.longitude, anchor.radius_m);
  setSource(handle.map, "anchor", [
    { type: "Feature", properties: { state }, geometry: { type: "Polygon", coordinates: [ring] } },
    { type: "Feature", properties: { state, kind: "drop" }, geometry: { type: "Point", coordinates: [anchor.longitude, anchor.latitude] } },
  ]);
}

function pauseFollow(handle: Handle): void {
  handle.following = false;
  handle.lastGestureAt = Date.now();
}

function userGesture(map: maplibregl.Map): boolean {
  const handlers = [map.dragPan, map.dragRotate, map.touchZoomRotate, map.scrollZoom, map.boxZoom, map.doubleClickZoom, map.keyboard];
  return handlers.some((handler) => handler.isActive());
}

function follow(handle: Handle, model: ScreenModel, animate: boolean): void {
  if (userGesture(handle.map)) {
    pauseFollow(handle);
    return;
  }
  const position = ownPosition(model);
  if (!position) return;
  const cog = numberReading(model, model.paths.cog ?? "navigation.courseOverGroundTrue");
  const bearing = handle.prefs.orientation === "course" && cog ? (cog.value * 180) / Math.PI : 0;
  const height = handle.map.getContainer().clientHeight || 300;
  const shift = Math.round((handle.prefs.followOffset - 0.5) * height);
  const width = handle.map.getContainer().clientWidth || 400;
  const camera = {
    center: [position.longitude, position.latitude] as [number, number],
    bearing,
    padding: { top: Math.max(0, shift), bottom: 0, left: 0, right: 0 },
    ...(handle.zoomChosen ? {} : { zoom: zoomForNauticalMiles(width, position.latitude, 2) }),
  };
  if (animate) handle.map.easeTo({ ...camera, duration: 400 });
  else handle.map.jumpTo(camera);
}

async function loadPacks(host: HTMLElement, handle: Handle, night: boolean): Promise<void> {
  let packs: Pack[] = [];
  try {
    const response = await fetch("/charts");
    if (response.ok) packs = (await response.json()) as Pack[];
  } catch {
    packs = [];
  }
  handle.packs = Array.isArray(packs) ? packs : [];
  const note = host.querySelector(".map-pack-note");
  const usable = handle.packs.filter((pack) => pack.files.base || pack.files.contours || pack.files.seamarks);
  if (note) {
    note.textContent = usable.length
      ? usable.map((pack) => pack.attribution || pack.name).join(" · ")
      : "No chart pack installed";
  }
  if (usable.length === 0) return;
  const pack = usable[0];
  if (!pack) return;
  const origin = window.location.origin;
  const url = (file: string) => `pmtiles://${origin}/charts/${pack.id}/${file}`;
  try {
    if (pack.files.base) handle.map.addSource("base", { type: "vector", url: url(pack.files.base) });
    if (pack.files.contours) handle.map.addSource("contours", { type: "vector", url: url(pack.files.contours) });
    if (pack.files.seamarks) handle.map.addSource("seamarks", { type: "vector", url: url(pack.files.seamarks) });
  } catch (error) {
    if (note) note.textContent = `Chart pack failed to open. ${error instanceof Error ? error.message : "error"}`;
    return;
  }
  const before = "own-heading";
  if (pack.files.base) {
    handle.map.addLayer(fill("land", "base", "earth", night ? "#3a1818" : "#efe6d2"), before);
    handle.map.addLayer(fill("water", "base", "water", night ? "#240a0a" : "#b7d0dc"), before);
    handle.map.addLayer(lineLayer("roads", "base", "roads", night ? "#6a3030" : "#c4b49a", 1), before);
  }
  if (pack.files.contours) {
    handle.map.addLayer(lineLayer("contours", "contours", "contours", night ? "#c46a62" : "#2f6d86", 1.2), before);
    handle.map.addLayer(
      {
        id: "contour-labels",
        type: "symbol",
        source: "contours",
        "source-layer": "contours",
        layout: { "symbol-placement": "line", "text-field": ["to-string", ["get", "elevation"]], "text-size": 11 },
        paint: { "text-color": night ? "#e7b2aa" : "#1d4e66" },
      },
      before,
    );
  }
  if (pack.files.seamarks) {
    handle.map.addLayer(
      {
        id: "seamarks",
        type: "circle",
        source: "seamarks",
        "source-layer": "seamarks",
        filter: ["!", ["in", ["get", "kind"], ["literal", ["light_minor", "light_major"]]]],
        paint: {
          "circle-radius": ["match", ["get", "kind"], "buoy_lateral", 3.2, "beacon_lateral", 3.2, "beacon_special_purpose", 3, 2.2],
          "circle-color": [
            "match",
            ["get", "kind"],
            "buoy_lateral",
            "#d64545",
            "beacon_lateral",
            "#1f8f4e",
            "beacon_special_purpose",
            "#e6c200",
            "harbour",
            "#8d7b5a",
            "anchorage",
            "#8d7b5a",
            "#9a8f78",
          ],
          "circle-opacity": 0.8,
          "circle-stroke-width": 0.6,
          "circle-stroke-color": night ? "#2a0c0c" : "#fff",
        },
      },
      before,
    );
    handle.map.addLayer(
      {
        id: "seamark-lights",
        type: "symbol",
        source: "seamarks",
        "source-layer": "seamarks",
        filter: ["in", ["get", "kind"], ["literal", ["light_minor", "light_major"]]],
        layout: { "icon-image": "seamark-light", "icon-size": 0.7, "icon-allow-overlap": true },
      },
      before,
    );
  }
}

function syncShips(host: HTMLElement, handle: Handle, features: Feature[]): void {
  const live = new Set<string>();
  for (const feature of features) {
    if (feature.geometry.type !== "Point") continue;
    const id = String(feature.properties?.id ?? "");
    if (!id) continue;
    live.add(id);
    const approach = String(feature.properties?.approach ?? "ok");
    const cog = Number(feature.properties?.cogDeg ?? 0);
    const [lon, lat] = feature.geometry.coordinates;
    if (typeof lon !== "number" || typeof lat !== "number") continue;
    let marker = handle.aisMarkers.get(id);
    if (!marker) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "map-ship";
      el.innerHTML = `<svg viewBox="0 0 24 36" aria-hidden="true"><path d="M12 1.5 20.5 15.5 18 33.5H6L3.5 15.5Z"/></svg>`;
      el.addEventListener("click", (event) => {
        event.stopPropagation();
        event.preventDefault();
        handle.selectedId = id;
        if (handle.screen) paintCard(host, handle, handle.screen);
      });
      marker = new maplibregl.Marker({ element: el, rotationAlignment: "map" }).setLngLat([lon, lat]).addTo(handle.map);
      handle.aisMarkers.set(id, marker);
    } else {
      marker.setLngLat([lon, lat]);
    }
    const el = marker.getElement();
    el.dataset.approach = approach;
    el.title = String(feature.properties?.label ?? "AIS target");
    marker.setRotation(Number.isFinite(cog) ? cog : 0);
  }
  for (const [id, marker] of handle.aisMarkers) {
    if (live.has(id)) continue;
    marker.remove();
    handle.aisMarkers.delete(id);
  }
}

function lightImage(): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = 24;
  canvas.height = 24;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new ImageData(24, 24);
  ctx.translate(12, 12);
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const radius = i % 2 === 0 ? 10 : 4;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = "#f7f3c4";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#7a6240";
  ctx.stroke();
  return ctx.getImageData(0, 0, 24, 24);
}

function paintTheme(map: maplibregl.Map, night: boolean): void {
  map.setPaintProperty("background", "background-color", night ? "#1a0808" : "#d5e4ec");
  const set = (id: string, prop: "fill-color" | "line-color" | "text-color", value: string) => {
    if (map.getLayer(id)) map.setPaintProperty(id, prop, value);
  };
  set("land", "fill-color", night ? "#3a1818" : "#efe6d2");
  set("water", "fill-color", night ? "#240a0a" : "#b7d0dc");
  set("roads", "line-color", night ? "#6a3030" : "#c4b49a");
  set("contours", "line-color", night ? "#c46a62" : "#2f6d86");
  set("contour-labels", "text-color", night ? "#e7b2aa" : "#1d4e66");
}

function addOverlayLayers(map: maplibregl.Map, night: boolean): void {
  const boat = night ? "#ffd2c8" : "#143044";
  map.addLayer({ id: "track-line", type: "line", source: "track", paint: { "line-color": night ? "#a85a52" : "#5f8ea3", "line-width": 2, "line-opacity": 0.8 } });
  map.addLayer({
    id: "anchor-ring",
    type: "fill",
    source: "anchor",
    filter: ["==", ["geometry-type"], "Polygon"],
    paint: {
      "fill-color": ["match", ["get", "state"], "alarm", "#ff7b7b", "stale", "#93aebb", "#8fd6b4"],
      "fill-opacity": 0.18,
    },
  });
  map.addLayer({
    id: "anchor-drop",
    type: "circle",
    source: "anchor",
    filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 5, "circle-color": ["match", ["get", "state"], "alarm", "#ff7b7b", "stale", "#93aebb", "#1d6b4f"] },
  });
  map.addLayer({
    id: "cpa-line",
    type: "line",
    source: "cpa",
    filter: ["==", ["geometry-type"], "LineString"],
    paint: { "line-color": ["match", ["get", "approach"], "alarm", "#ff7b7b", "#f0c36a"], "line-dasharray": [2, 2], "line-width": 2 },
  });
  map.addLayer({
    id: "cpa-point",
    type: "circle",
    source: "cpa",
    filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 4, "circle-color": ["match", ["get", "approach"], "alarm", "#ff7b7b", "#f0c36a"] },
  });
  map.addLayer({
    id: "ais-vectors",
    type: "line",
    source: "ais",
    filter: ["==", ["geometry-type"], "LineString"],
    paint: {
      "line-color": ["match", ["get", "approach"], "alarm", "#e23b3b", "warn", "#e6a817", "stale", "#8aa0ad", "#1d4e89"],
      "line-width": 2.5,
    },
  });
  map.addImage("seamark-light", lightImage());
  map.addLayer({
    id: "own-heading",
    type: "line",
    source: "own",
    filter: ["==", ["get", "kind"], "heading"],
    paint: { "line-color": boat, "line-width": 2 },
  });
  map.addLayer({
    id: "own-cog",
    type: "line",
    source: "own",
    filter: ["==", ["get", "kind"], "cog"],
    paint: { "line-color": night ? "#ff8d78" : "#1d6b4f", "line-width": 3 },
  });
}

function baseStyle(night: boolean, _packs: Pack[]): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [{ id: "background", type: "background", paint: { "background-color": night ? "#1a0808" : "#d5e4ec" } }],
  };
}

function fill(id: string, source: string, sourceLayer: string, color: string): maplibregl.LayerSpecification {
  return { id, type: "fill", source, "source-layer": sourceLayer, paint: { "fill-color": color } };
}

function lineLayer(id: string, source: string, sourceLayer: string, color: string, width: number): maplibregl.LayerSpecification {
  return { id, type: "line", source, "source-layer": sourceLayer, paint: { "line-color": color, "line-width": width } };
}

function empty(): FeatureCollection {
  return { type: "FeatureCollection", features: [] };
}

function line(from: [number, number], to: [number, number], properties: GeoJsonProperties): Feature {
  return { type: "Feature", properties, geometry: { type: "LineString", coordinates: [from, to] } };
}

function setSource(map: maplibregl.Map, id: string, features: Feature[]): void {
  const source = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  source?.setData({ type: "FeatureCollection", features });
}

function ownPosition(model: ScreenModel): { latitude: number; longitude: number; at: number } | null {
  const reading = model.readings.get(model.paths.position ?? "navigation.position");
  if (!reading || !reading.value || typeof reading.value !== "object") return null;
  const value = reading.value as { latitude?: unknown; longitude?: unknown };
  if (typeof value.latitude !== "number" || typeof value.longitude !== "number") return null;
  return { latitude: value.latitude, longitude: value.longitude, at: reading.at };
}

function numberReading(model: ScreenModel, path: string): { value: number; at: number } | null {
  const reading = model.readings.get(path);
  if (!reading || typeof reading.value !== "number" || !Number.isFinite(reading.value)) return null;
  return { value: reading.value, at: reading.at };
}

function tool(action: string, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.map = action;
  button.textContent = label;
  return button;
}

function fillSettings(form: HTMLFormElement, prefs: MapPrefs): void {
  const vector = form.elements.namedItem("vectorMinutes");
  const offset = form.elements.namedItem("followOffset");
  const idle = form.elements.namedItem("idleReturnS");
  const track = form.elements.namedItem("trackHours");
  if (vector instanceof HTMLInputElement) vector.value = String(prefs.vectorMinutes);
  if (offset instanceof HTMLInputElement) offset.value = String(Math.round(prefs.followOffset * 100) / 100);
  if (idle instanceof HTMLInputElement) idle.value = String(prefs.idleReturnS);
  if (track instanceof HTMLInputElement) track.value = String(prefs.trackHours);
}

function readForm(form: HTMLFormElement): MapPrefs {
  const value = (name: string) => {
    const field = form.elements.namedItem(name);
    return field instanceof HTMLInputElement ? Number(field.value) : Number.NaN;
  };
  return {
    vectorMinutes: value("vectorMinutes"),
    followOffset: value("followOffset"),
    idleReturnS: value("idleReturnS"),
    trackHours: value("trackHours"),
    orientation: "north",
  };
}
