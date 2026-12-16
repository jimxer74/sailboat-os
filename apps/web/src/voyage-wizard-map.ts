import type { Point } from "./ionian-forecast";
import { coastline, coverage } from "./voyage-corridor";
import { roleOf } from "./voyage-wizard-model";

export const HOLD_MS = 900;
export const MOVE_TOLERANCE = 10;
/** Delay before reloading coastline after pan/zoom so rapid drags do not stack heavy work. */
export const LAND_RELOAD_MS = 160;
const DOTS = 16;
const MIN_SPAN = 0.006;
const MAX_SPAN = 8;
/** Floor on cos(latitude) so longitude projection never blows up near the poles. */
const MIN_COS = 0.2;
const MAX_LAT = 80;

export type Timers = { set(fn: () => void, ms: number): unknown; clear(id: unknown): void };
export type MapDeps = {
  timers: Timers;
  holdMs: number;
  vibrate?: (ms: number) => void;
  reducedMotion: () => boolean;
  loadLand: (view: { mid: Point; radius: number; scale: number }) => Promise<[number, number][][]>;
};
export const defaultMapDeps = (doc: Document): MapDeps => ({
  timers: { set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id as number) },
  holdMs: HOLD_MS,
  vibrate: ms => { try { doc.defaultView?.navigator?.vibrate?.(ms); } catch { /* optional */ } },
  reducedMotion: () => !!doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches,
  loadLand: view => coastline(view),
});

export type MapView = { mid: Point; span: number; w: number; h: number };

/** Keep the view centre in a numerically safe latitude band. */
export function clampMapMid(mid: Point): Point {
  return {
    latitude: Math.max(-MAX_LAT, Math.min(MAX_LAT, mid.latitude)),
    longitude: mid.longitude,
  };
}

/** Equirectangular around the view centre: span is degrees of latitude from top to bottom, one SVG unit is one pixel. */
export function projector(v: MapView) {
  const cos = Math.max(MIN_COS, Math.abs(Math.cos(v.mid.latitude * Math.PI / 180)));
  const k = v.h / v.span;
  return { k, cos,
    x: (lon: number) => v.w / 2 + (lon - v.mid.longitude) * cos * k,
    y: (lat: number) => v.h / 2 - (lat - v.mid.latitude) * k,
    inverse: (x: number, y: number): Point => ({ latitude: v.mid.latitude - (y - v.h / 2) / k, longitude: v.mid.longitude + (x - v.w / 2) / (k * cos) }) };
}

/**
 * Build an SVG path for coastline rings, collapsing consecutive samples that fall on the same pixel.
 * Keeps pan/zoom responsive when detailed packs or Natural Earth produce dense rings.
 */
export function landPathD(rings: [number, number][][], pr: { x(lon: number): number; y(lat: number): number }) {
  let out = "";
  for (const ring of rings) {
    let d = "";
    let prevX = Infinity;
    let prevY = Infinity;
    let n = 0;
    for (const [lon, lat] of ring) {
      const x = pr.x(lon);
      const y = pr.y(lat);
      if (n && Math.abs(x - prevX) < 0.8 && Math.abs(y - prevY) < 0.8) continue;
      prevX = x;
      prevY = y;
      n++;
      d += (d ? " " : "M") + x.toFixed(1) + "," + y.toFixed(1);
    }
    if (n > 1) out += d + "Z";
  }
  return out;
}

export function fitView(points: Point[], w: number, h: number) {
  const valid = points.filter(p => Number.isFinite(p.latitude + p.longitude));
  if (!valid.length) return undefined;
  const range = (values: number[]) => [Math.min(...values), Math.max(...values)];
  const [south, north] = range(valid.map(p => p.latitude)), [west, east] = range(valid.map(p => p.longitude));
  const mid = { latitude: (south + north) / 2, longitude: (west + east) / 2 };
  const cos = Math.cos(mid.latitude * Math.PI / 180);
  const need = Math.max((north - south) * 1.35, (east - west) * cos * 1.35 * h / w, .02);
  return { mid, span: Math.min(MAX_SPAN, Math.max(MIN_SPAN, need)) };
}

export type RouteDraw = { geometry: Point[]; detours: Point[]; miles?: number };
export type MapState = {
  points: () => readonly Point[];
  route: () => RouteDraw | undefined;
  conflict: () => { index: number; choices: Point[] } | undefined;
};
export type MapHooks = { add(point: Point, how: "hold" | "keyboard"): void; remove(index: number): void; announce(text: string): void };

type Gesture =
  | { kind: "hold"; id: number; start: Point2; timer: unknown; ringTimer?: unknown; stage?: unknown[] }
  | { kind: "marker"; id: number; start: Point2; index: number }
  | { kind: "pan"; id: number; start: Point2 }
  | { kind: "done"; id: number };

/** Delay before the hold ring appears so a normal pan does not flash the add-point UI. */
export const HOLD_RING_DELAY_MS = 140;
type Point2 = { x: number; y: number };

const focusEl = (el: Element | null | undefined) => (el as unknown as { focus?: () => void } | null)?.focus?.();

/** Full-screen toggle for wizard maps. Uses the Fullscreen API when available, with a CSS fallback for mobile browsers that block it. */
export function bindMapFullscreen(frame: HTMLElement, button: HTMLButtonElement, onChange?: () => void) {
  const doc = frame.ownerDocument;
  const isOpen = () => frame.classList.contains("is-fullscreen") || doc.fullscreenElement === frame;
  const sync = () => {
    const open = isOpen();
    button.setAttribute("aria-pressed", String(open));
    button.textContent = open ? "Exit" : "Full";
    button.setAttribute("aria-label", open ? "Exit full screen" : "Full screen");
    onChange?.();
  };
  button.addEventListener("click", () => {
    if (isOpen()) {
      frame.classList.remove("is-fullscreen");
      if (doc.fullscreenElement === frame) void doc.exitFullscreen?.().catch(() => undefined);
    } else {
      frame.classList.add("is-fullscreen");
      void frame.requestFullscreen?.().catch(() => undefined);
    }
    sync();
  });
  doc.addEventListener("fullscreenchange", () => {
    if (doc.fullscreenElement !== frame) frame.classList.remove("is-fullscreen");
    else frame.classList.add("is-fullscreen");
    sync();
  });
  frame.addEventListener("keydown", event => {
    const e = event as KeyboardEvent;
    if (e.key !== "Escape" || doc.fullscreenElement === frame || !frame.classList.contains("is-fullscreen")) return;
    e.preventDefault();
    frame.classList.remove("is-fullscreen");
    sync();
  });
  sync();
}

export function wizardMap(doc: Document, state: MapState, hooks: MapHooks, deps: MapDeps) {
  const frame = doc.createElement("div");
  frame.className = "wz-map";
  frame.tabIndex = 0;
  frame.setAttribute("role", "group");
  frame.setAttribute("aria-label", "Passage map. Press and hold to add a point. With the keyboard, use the arrow keys to move the crosshair and Enter to add a point. Plus and minus zoom. Full screen available.");
  frame.innerHTML = '<svg class="wz-svg" role="img" aria-label="North-up map with land outlines and your passage points">' +
    '<g class="wz-pan"><g class="wz-land-layer"></g><g class="wz-features"></g></g><g class="wz-ui"></g></svg>' +
    '<p class="wz-hint" aria-hidden="true"></p>' +
    '<div class="wz-tools"><button type="button" class="wz-zoom-in" aria-label="Zoom in">+</button><button type="button" class="wz-zoom-out" aria-label="Zoom out">−</button><button type="button" class="wz-fit">Fit</button><button type="button" class="wz-full" aria-pressed="false">Full</button></div>' +
    '<div class="wz-popover" role="dialog" aria-label="Point options" hidden></div>' +
    '<p class="wz-info"></p>';
  const svg = frame.querySelector("svg")!;
  const pan = svg.querySelector(".wz-pan")!;
  const landLayer = svg.querySelector(".wz-land-layer")!;
  const features = svg.querySelector(".wz-features")!;
  const ui = svg.querySelector(".wz-ui")!;
  const info = frame.querySelector(".wz-info")!;
  const hint = frame.querySelector(".wz-hint")!;
  const popover = frame.querySelector<HTMLElement>(".wz-popover")!;

  let view: MapView = { mid: { latitude: 39.35, longitude: 19.95 }, span: 1.4, w: 800, h: 600 };
  let rings: [number, number][][] = [];
  let loading = 0;
  let loadFailed = false;
  let landTimer: unknown;
  let landDirty = false;
  /** Land path was projected for a previous mid; keep a residual translate until the next coast reload. */
  let landResidual: Point2 = { x: 0, y: 0 };
  let dragOffset: Point2 | undefined;
  let crosshair: Point2 | undefined;
  let keyboard = false;
  let gesture: Gesture | undefined;
  const pointers = new Map<number, Point2>();
  let pinch: { a: number; b: number; mid: Point2; dist: number; ratio: number; at: Point2 } | undefined;
  let popFor = -1;

  function measure() {
    const box = svg.getBoundingClientRect?.();
    const w = Math.round(box?.width || 0) || view.w, h = Math.round(box?.height || 0) || view.h;
    const changed = w !== view.w || h !== view.h;
    view = { ...view, w, h };
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    return changed;
  }
  const project = () => projector(view);
  const local = (event: Event): Point2 => {
    const e = event as PointerEvent;
    const box = svg.getBoundingClientRect?.();
    return { x: e.clientX - (box?.left ?? 0), y: e.clientY - (box?.top ?? 0) };
  };
  const toScreen = (p: Point): Point2 => { const pr = project(); return { x: pr.x(p.longitude), y: pr.y(p.latitude) }; };
  const toPoint = (x: number, y: number) => project().inverse(x, y);

  function interacting() {
    return pointers.size > 0 || !!pinch || gesture?.kind === "pan" || gesture?.kind === "hold" || gesture?.kind === "marker";
  }

  async function loadLand() {
    const token = ++loading;
    const pr = project();
    const radius = Math.max(view.w, view.h) / 2 / pr.k * 1.3;
    try {
      const next = await deps.loadLand({ mid: view.mid, radius, scale: pr.cos });
      if (token !== loading) return;
      rings = next;
      loadFailed = false;
    } catch {
      if (token !== loading) return;
      loadFailed = true;
    }
    // Never rebuild SVG mid-gesture: clearing the pan transform makes the map feel stuck.
    if (interacting()) {
      landDirty = true;
      return;
    }
    landDirty = false;
    drawLand();
    drawFeatures();
    syncChrome();
  }

  function flushLandDraw() {
    if (!landDirty || interacting()) return;
    landDirty = false;
    drawLand();
    syncChrome();
  }

  function scheduleLand() {
    deps.timers.clear(landTimer);
    landTimer = deps.timers.set(() => { void loadLand(); }, LAND_RELOAD_MS);
  }

  function setLandResidual(offset: Point2) {
    landResidual = offset;
    if (landResidual.x || landResidual.y) {
      landLayer.setAttribute("transform",
        "translate(" + landResidual.x.toFixed(1) + " " + landResidual.y.toFixed(1) + ")");
    } else {
      landLayer.setAttribute("transform", "");
    }
  }

  /**
   * @param mode `pan` updates the camera without rebuilding coastline SVG (Map-page-like feel).
   * `full` rebuilds land + features (zoom / fit / first paint).
   */
  function setView(next: { mid: Point; span: number }, reload = true, mode: "pan" | "full" = "full") {
    const spanChanged = Math.abs(next.span - view.span) > 1e-12;
    view = {
      ...view,
      mid: clampMapMid(next.mid),
      span: Math.min(MAX_SPAN, Math.max(MIN_SPAN, next.span)),
    };
    dragOffset = undefined;
    pan.setAttribute("transform", "");
    if (mode === "full" || spanChanged) {
      setLandResidual({ x: 0, y: 0 });
      drawLand();
    }
    drawFeatures();
    syncChrome();
    if (reload) scheduleLand();
  }

  function zoomAt(factor: number, x: number, y: number) {
    const anchor = toPoint(x, y);
    const span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, view.span * factor));
    const k = view.h / span, cos = project().cos;
    setView({ span, mid: { latitude: anchor.latitude + (y - view.h / 2) / k, longitude: anchor.longitude - (x - view.w / 2) / (k * cos) } }, true, "full");
  }

  function fit() {
    const route = state.route();
    const next = fitView([...state.points(), ...(route?.geometry ?? [])], view.w, view.h);
    if (next) setView(next, true, "full");
  }

  function drawLand() {
    const pr = project();
    landLayer.innerHTML = '<path class="wz-land" d="' + landPathD(rings, pr) + '"/>';
    setLandResidual({ x: 0, y: 0 });
  }

  function drawFeatures() {
    const pr = project();
    const keep = doc.activeElement && features.contains(doc.activeElement)
      ? (doc.activeElement as Element).closest?.(".wz-marker")?.getAttribute("data-index")
      : null;
    const points = state.points();
    const at = (p: Point) => pr.x(p.longitude).toFixed(1) + "," + pr.y(p.latitude).toFixed(1);
    const route = state.route();
    const conflict = state.conflict();
    const preview = !route && points.length > 1 ? '<polyline class="wz-preview" points="' + points.map(at).join(" ") + '"/>' : "";
    const solid = route ? '<polyline class="wz-route" points="' + route.geometry.map(at).join(" ") + '"/>' +
      route.detours.map(p => '<circle class="wz-turn" r="4.5" cx="' + pr.x(p.longitude).toFixed(1) + '" cy="' + pr.y(p.latitude).toFixed(1) + '"><title>Added turn around mapped land</title></circle>').join("") : "";
    const choices = (conflict?.choices ?? []).map((p, i) => '<g class="wz-choice" transform="translate(' + pr.x(p.longitude).toFixed(1) + " " + pr.y(p.latitude).toFixed(1) + ')"><circle r="11"/><text y="4" text-anchor="middle">' + String.fromCharCode(88 + i) + "</text><title>Nearby choice " + String.fromCharCode(88 + i) + "</title></g>").join("");
    const markers = points.map((p, i) => {
      const role = roleOf(i, points.length);
      const shape = role.kind === "arrival" ? '<rect class="shape" x="-13" y="-13" width="26" height="26" rx="5"/>' : '<circle class="shape" r="' + (role.kind === "departure" ? 14 : 12) + '"/>';
      const issue = conflict?.index === i ? '<circle class="wz-conflict" r="21"/>' : "";
      return '<g class="wz-marker wz-' + role.kind + '" data-index="' + i + '" tabindex="0" role="button" aria-label="' + role.label + (conflict?.index === i ? ", needs a new position" : "") + '. Press Enter for options." transform="translate(' + at(p).replace(",", " ") + ')">' +
        '<circle class="hit" r="22" fill="transparent"/>' + issue + shape + '<text y="5" text-anchor="middle">' + role.letter + "</text><title>" + role.label + "</title></g>";
    }).join("");
    features.innerHTML = preview + solid + choices + markers;
    if (keep != null) focusEl(features.querySelector('.wz-marker[data-index="' + keep + '"]'));
  }

  function syncChrome() {
    const pr = project();
    ui.querySelector(".wz-cross")?.remove();
    if (keyboard && crosshair) {
      const g = doc.createElementNS("http://www.w3.org/2000/svg", "g");
      g.setAttribute("class", "wz-cross");
      g.setAttribute("transform", "translate(" + crosshair.x.toFixed(1) + " " + crosshair.y.toFixed(1) + ")");
      g.innerHTML = '<circle r="16"/><path d="M-26 0H-8M8 0H26M0 -26V-8M0 8V26"/>';
      ui.append(g);
    }
    const cover = coverage({ mid: view.mid, radius: view.span / 2, scale: pr.cos });
    info.textContent = "North up · " + (view.span * 60).toFixed(view.span * 60 < 10 ? 1 : 0) + " NM top to bottom · " + cover + (loadFailed ? " · Could not load the coastline, land may be missing" : "");
    const done = state.route();
    const points = state.points();
    hint.textContent = done?.miles != null ? "Route created · " + done.miles.toFixed(1) + " NM. Details below the map" : points.length === 0 ? "Press and hold on the map to place the departure" : points.length === 1 ? "Press and hold to place the arrival" : "Press and hold to add another point. The last one is the arrival";
  }

  function draw() {
    drawLand();
    drawFeatures();
    syncChrome();
    if (dragOffset) {
      pan.setAttribute("transform",
        "translate(" + dragOffset.x.toFixed(1) + " " + dragOffset.y.toFixed(1) + ")");
    } else {
      pan.setAttribute("transform", "");
    }
  }

  // Hold indicator: a ring of dots that fills clockwise. Reduced motion steps through four stages instead.
  function showHold(p: Point2) {
    const dots = Array.from({ length: DOTS }, (_, i) => {
      const a = i / DOTS * Math.PI * 2 - Math.PI / 2;
      return '<circle class="wz-dot" data-q="' + Math.floor(i * 4 / DOTS) + '" r="3.2" cx="' + (27 * Math.cos(a)).toFixed(1) + '" cy="' + (27 * Math.sin(a)).toFixed(1) + '" style="--i:' + i + '"/>';
    }).join("");
    const g = doc.createElementNS("http://www.w3.org/2000/svg", "g");
    g.setAttribute("class", "wz-hold");
    g.setAttribute("data-stage", "0");
    g.setAttribute("style", "--step:" + (deps.holdMs / DOTS).toFixed(1) + "ms");
    g.setAttribute("transform", "translate(" + p.x.toFixed(1) + " " + p.y.toFixed(1) + ")");
    g.innerHTML = '<circle class="wz-hold-bg" r="36"/>' + dots + '<circle class="wz-hold-core" r="3"/>';
    ui.append(g);
    return g;
  }
  const hideHold = () => ui.querySelector(".wz-hold")?.remove();
  function cancelHold() {
    if (gesture?.kind === "hold") {
      deps.timers.clear(gesture.timer);
      if (gesture.ringTimer !== undefined) deps.timers.clear(gesture.ringTimer);
      gesture.stage?.forEach(t => deps.timers.clear(t));
    }
    hideHold();
  }
  function startHold(id: number, p: Point2): Gesture {
    // Defer the ring so a normal pan does not flash the add-point UI (Map page has no such conflict).
    const ringTimer = deps.timers.set(() => {
      if (gesture?.kind !== "hold" || gesture.id !== id) return;
      const g = showHold(p);
      if (deps.reducedMotion()) {
        gesture.stage = [1, 2, 3].map(n => deps.timers.set(() => g.setAttribute("data-stage", String(n)), deps.holdMs * n / 4));
      }
    }, HOLD_RING_DELAY_MS);
    const timer = deps.timers.set(() => {
      if (gesture?.kind !== "hold" || gesture.id !== id) return;
      gesture = { kind: "done", id };
      hideHold();
      hooks.add(toPoint(p.x, p.y), "hold");
      deps.vibrate?.(15);
    }, deps.holdMs);
    return { kind: "hold", id, start: p, timer, ringTimer };
  }

  function transform(t: string) {
    if (t.startsWith("translate(") && !t.includes("scale(")) {
      const m = /^translate\(([-\d.]+)\s+([-\d.]+)\)$/.exec(t);
      dragOffset = m ? { x: Number(m[1]), y: Number(m[2]) } : undefined;
    } else if (!t) {
      dragOffset = undefined;
    }
    pan.setAttribute("transform", t);
  }
  function commitPan(dx: number, dy: number) {
    const pr = project();
    // Keep coastline DOM; residual translate matches the camera move until coast reloads (avoids main-thread path rebuild).
    setLandResidual({ x: landResidual.x + dx, y: landResidual.y + dy });
    setView({ mid: pr.inverse(view.w / 2 - dx, view.h / 2 - dy), span: view.span }, true, "pan");
  }
  /** Drop every contact and any gesture in progress, and undo an unfinished visual pan or pinch. */
  function resetGesture() {
    cancelHold();
    pointers.clear();
    pinch = undefined;
    gesture = undefined;
    transform("");
    flushLandDraw();
  }
  /** After a pinch ends with one finger still down, that finger carries on as a pan from where it is. */
  function continueWithRemaining() {
    gesture = undefined;
    if (pointers.size !== 1) return;
    const [[id, p]] = Array.from(pointers.entries());
    gesture = { kind: "pan", id, start: { ...p } };
  }
  function startPinch() {
    const [[a, pa], [b, pb]] = Array.from(pointers.entries()).slice(0, 2);
    const mid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
    pinch = { a, b, mid, dist: Math.hypot(pa.x - pb.x, pa.y - pb.y) || 1, ratio: 1, at: mid };
    gesture = undefined;
  }
  function movePinch() {
    const pa = pointers.get(pinch!.a), pb = pointers.get(pinch!.b);
    if (!pa || !pb) return;
    const mid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
    const ratio = Math.min(8, Math.max(.125, (Math.hypot(pa.x - pb.x, pa.y - pb.y) || 1) / pinch!.dist));
    pinch = { ...pinch!, ratio, at: mid };
    transform("translate(" + (mid.x - ratio * pinch.mid.x).toFixed(1) + " " + (mid.y - ratio * pinch.mid.y).toFixed(1) + ") scale(" + ratio.toFixed(3) + ")");
  }
  function commitPinch() {
    const { ratio, mid, at } = pinch!;
    pinch = undefined;
    const pr = project();
    // The point that was under the first midpoint ends under the second.
    const p = pr.inverse(mid.x + (view.w / 2 - at.x) / ratio, mid.y + (view.h / 2 - at.y) / ratio);
    setView({ mid: p, span: view.span / ratio });
  }

  svg.addEventListener("pointerdown", event => {
    const e = event as PointerEvent;
    if (e.pointerType === "mouse" && e.button) return;
    // A primary pointer is the first contact of a new gesture. If earlier contacts are still recorded, their end was
    // never delivered (the browser dropped it, for example when a captured element was redrawn), so forget them.
    // Otherwise this one finger would count as the second finger of a pinch: drags would zoom and holds would not start.
    if (e.isPrimary && pointers.size > 0) resetGesture();
    if (pointers.has(e.pointerId)) pointers.delete(e.pointerId);
    closePopover();
    keyboard = false;
    ui.querySelector(".wz-cross")?.remove();
    const p = local(event);
    pointers.set(e.pointerId, p);
    // Capture on the svg, which is never redrawn. Touch pointers are otherwise captured implicitly by the shape under
    // the finger, and redrawing the land (innerHTML) removes that shape and silently ends the capture.
    try { svg.setPointerCapture?.(e.pointerId); } catch { /* not every pointer can be captured */ }
    if (pointers.size === 2) { cancelHold(); startPinch(); return; }
    if (pointers.size > 2) return;
    const marker = (event.target as Element | null)?.closest?.(".wz-marker");
    gesture = marker ? { kind: "marker", id: e.pointerId, start: p, index: Number(marker.getAttribute("data-index")) } : startHold(e.pointerId, p);
  });
  svg.addEventListener("pointermove", event => {
    const e = event as PointerEvent;
    const p = local(event);
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, p);
    if (pinch) return movePinch();
    if (!gesture || gesture.id !== e.pointerId || gesture.kind === "done") return;
    if (gesture.kind === "hold" || gesture.kind === "marker") {
      if (Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) <= MOVE_TOLERANCE) return;
      cancelHold();
      gesture = { kind: "pan", id: e.pointerId, start: gesture.start };
    }
    if (gesture.kind === "pan") transform("translate(" + (p.x - gesture.start.x).toFixed(1) + " " + (p.y - gesture.start.y).toFixed(1) + ")");
  });
  function release(event: Event, cancelled: boolean) {
    const e = event as PointerEvent;
    const p = local(event);
    const had = pointers.delete(e.pointerId);
    if (!had) return;
    if (pinch) {
      if (!cancelled) commitPinch(); else { pinch = undefined; transform(""); }
      continueWithRemaining();
      return;
    }
    if (!gesture || gesture.id !== e.pointerId) return;
    const g = gesture;
    if (g.kind === "hold") cancelHold();
    gesture = undefined;
    if (g.kind === "pan") { if (cancelled) transform(""); else commitPan(p.x - g.start.x, p.y - g.start.y); }
    else if (g.kind === "marker" && !cancelled && Math.hypot(p.x - g.start.x, p.y - g.start.y) <= MOVE_TOLERANCE) openPopover(g.index);
    flushLandDraw();
  }
  // Ends are watched on the window as well, so a finger lifted outside the map, or an end delivered to another
  // element, still clears the contact. The second delivery of the same end finds nothing and does nothing.
  const endTarget: EventTarget = doc.defaultView ?? svg;
  svg.addEventListener("pointerup", event => release(event, false));
  svg.addEventListener("pointercancel", event => release(event, true));
  if (endTarget !== svg) {
    endTarget.addEventListener("pointerup", event => release(event, false));
    endTarget.addEventListener("pointercancel", event => release(event, true));
  }
  // Losing capture is not the end of a gesture: the finger may still be down and its pointerup still to come.
  // If the end never comes, the next primary pointerdown clears the stale contact.
  // When the window or tab loses focus mid-gesture, no end will arrive, so reset.
  endTarget.addEventListener("blur", () => { if (pointers.size) resetGesture(); });
  svg.addEventListener("wheel", event => {
    const e = event as WheelEvent;
    if (!e.deltaY) return;
    e.preventDefault();
    const p = local(event);
    zoomAt(e.deltaY > 0 ? 1.3 : 1 / 1.3, p.x, p.y);
  }, { passive: false });
  // No browser menu or text selection while holding.
  for (const type of ["contextmenu", "selectstart", "dragstart"]) frame.addEventListener(type, e => e.preventDefault());

  // Marker options.
  function openPopover(index: number) {
    const points = state.points();
    if (index >= points.length) return;
    const role = roleOf(index, points.length);
    const s = toScreen(points[index]);
    popFor = index;
    popover.innerHTML = '<p><b></b></p><div><button type="button" class="wz-remove"></button><button type="button" class="wz-close">Close</button></div>';
    popover.querySelector("b")!.textContent = role.label;
    const remove = popover.querySelector<HTMLButtonElement>(".wz-remove")!;
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", "Remove " + role.label);
    popover.style.left = Math.min(Math.max(8, s.x - 70), Math.max(8, view.w - 160)) + "px";
    popover.style.top = Math.min(Math.max(8, s.y + 24), Math.max(8, view.h - 110)) + "px";
    popover.hidden = false;
    remove.focus();
  }
  function closePopover(returnFocus = false) {
    if (popover.hidden) return;
    popover.hidden = true;
    const index = popFor;
    popFor = -1;
    if (returnFocus) focusEl(pan.querySelector('.wz-marker[data-index="' + index + '"]'));
  }
  popover.addEventListener("click", event => {
    const target = event.target as Element;
    if (target.closest(".wz-remove")) { const index = popFor; closePopover(); hooks.remove(index); frame.focus(); }
    else if (target.closest(".wz-close")) closePopover(true);
  });
  popover.addEventListener("keydown", event => { if ((event as KeyboardEvent).key === "Escape") { event.stopPropagation(); closePopover(true); } });
  pan.addEventListener("keydown", event => {
    const e = event as KeyboardEvent;
    const marker = (e.target as Element | null)?.closest?.(".wz-marker");
    if (!marker) return;
    const index = Number(marker.getAttribute("data-index"));
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPopover(index); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); hooks.remove(index); frame.focus(); }
  });

  // Keyboard alternative to the long press: a crosshair moved with the arrows, Enter or Space to add.
  frame.addEventListener("keydown", event => {
    const e = event as KeyboardEvent;
    if (e.target !== frame) return;
    const step = e.shiftKey ? 96 : 24;
    const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (move[e.key]) {
      e.preventDefault();
      keyboard = true;
      crosshair ??= { x: view.w / 2, y: view.h / 2 };
      const [dx, dy] = move[e.key];
      const nx = crosshair.x + dx, ny = crosshair.y + dy;
      const x = Math.min(view.w - 24, Math.max(24, nx)), y = Math.min(view.h - 24, Math.max(24, ny));
      crosshair = { x, y };
      // At the edge the map pans under the crosshair instead.
      if (x !== nx || y !== ny) setView({ mid: project().inverse(view.w / 2 + (nx - x), view.h / 2 + (ny - y)), span: view.span });
      else draw();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      keyboard = true;
      crosshair ??= { x: view.w / 2, y: view.h / 2 };
      hooks.add(toPoint(crosshair.x, crosshair.y), "keyboard");
      deps.vibrate?.(15);
    } else if (e.key === "+" || e.key === "=") { e.preventDefault(); const c = crosshair ?? { x: view.w / 2, y: view.h / 2 }; zoomAt(.6, c.x, c.y); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); const c = crosshair ?? { x: view.w / 2, y: view.h / 2 }; zoomAt(1 / .6, c.x, c.y); }
  });
  frame.addEventListener("focus", () => { if (!crosshair) crosshair = { x: view.w / 2, y: view.h / 2 }; });
  frame.addEventListener("keyup", () => { if (keyboard) draw(); });
  frame.addEventListener("focusin", event => {
    let visible = false;
    try { visible = event.target === frame && !!frame.matches?.(":focus-visible"); } catch { /* selector unsupported */ }
    if (visible) { keyboard = true; draw(); }
  });
  frame.addEventListener("focusout", event => { if (event.target === frame && keyboard) { keyboard = false; ui.querySelector(".wz-cross")?.remove(); } });

  frame.querySelector(".wz-zoom-in")!.addEventListener("click", () => zoomAt(.6, view.w / 2, view.h / 2));
  frame.querySelector(".wz-zoom-out")!.addEventListener("click", () => zoomAt(1 / .6, view.w / 2, view.h / 2));
  frame.querySelector(".wz-fit")!.addEventListener("click", fit);
  bindMapFullscreen(frame, frame.querySelector<HTMLButtonElement>(".wz-full")!, () => {
    if (measure()) { draw(); scheduleLand(); }
  });
  const ResizeObs = (doc.defaultView as unknown as { ResizeObserver?: typeof ResizeObserver } | null)?.ResizeObserver;
  if (ResizeObs) new ResizeObs(() => { if (measure()) { draw(); scheduleLand(); } }).observe(svg as unknown as Element);

  measure();
  draw();
  void loadLand();
  return { element: frame, svg, redraw() { closePopover(); draw(); }, remeasure() { if (measure()) { draw(); scheduleLand(); } }, fit, toScreen, toPoint,
    closePopover, get view() { return view; }, get crosshair() { return crosshair; }, ready: () => loading === 0 && !landTimer };
}
export type WizardMap = ReturnType<typeof wizardMap>;

