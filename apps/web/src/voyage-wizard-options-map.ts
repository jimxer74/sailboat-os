import type { Point } from "./ionian-forecast";
import { coverage } from "./voyage-corridor";
import {
  bindMapFullscreen, clampMapMid, fitView, landPathD, LAND_RELOAD_MS, projector,
  type MapDeps, type MapView,
} from "./voyage-wizard-map";
import type { ManoeuvreMark, PaintedSegment } from "./voyage-wizard-results";

const MIN_SPAN = 0.006;
const MAX_SPAN = 8;

export type OptionTrack = {
  id: string;
  label: string;
  positions: Point[];
  selected: boolean;
};

export type TrackColoring = {
  label: string;
  segments: PaintedSegment[];
  manoeuvres?: ManoeuvreMark[];
};

export type OptionsMapDeps = Pick<MapDeps, "loadLand">;

/** Shared handle used by step 3 (SVG or MapLibre). */
export type OptionsMapHandle = {
  element: HTMLElement;
  setTracks(next: OptionTrack[], refit?: boolean): void;
  setColoring(next: TrackColoring | undefined): void;
  onSelect(listener: (id: string) => void): void;
  remeasure(): void;
  fit(): void;
  /** Optional: MapLibre hosts remount when the step becomes visible. */
  remount?(): void;
  readonly tracks: OptionTrack[];
  readonly coloring: TrackColoring | undefined;
};

type Point2 = { x: number; y: number };

/** Read-only north-up map for step 3: all option tracks, selected solid, click to select. */
export function wizardOptionsMap(doc: Document, deps: OptionsMapDeps): OptionsMapHandle {
  const frame = doc.createElement("div");
  frame.className = "wz-map wz-options-map";
  frame.tabIndex = 0;
  frame.setAttribute("role", "group");
  frame.setAttribute("aria-label", "Route options map. Click a numbered track to select it. Plus and minus zoom. Full screen available.");
  frame.innerHTML =
    '<svg class="wz-svg" role="img" aria-label="North-up map with land outlines and route options">' +
    '<g class="wz-pan"><g class="wz-land-layer"></g><g class="wz-features"></g></g></svg>' +
    '<p class="wz-hint" aria-hidden="true"></p>' +
    '<div class="wz-tools"><button type="button" class="wz-zoom-in" aria-label="Zoom in">+</button>' +
    '<button type="button" class="wz-zoom-out" aria-label="Zoom out">−</button>' +
    '<button type="button" class="wz-fit">Fit</button>' +
    '<button type="button" class="wz-full" aria-pressed="false">Full</button></div>' +
    '<p class="wz-info"></p>';
  const svg = frame.querySelector("svg")!;
  const pan = svg.querySelector(".wz-pan")!;
  const landLayer = svg.querySelector(".wz-land-layer")!;
  const features = svg.querySelector(".wz-features")!;
  const info = frame.querySelector(".wz-info")!;
  const hint = frame.querySelector(".wz-hint")!;

  let view: MapView = { mid: { latitude: 39.35, longitude: 19.95 }, span: 1.4, w: 800, h: 600 };
  let rings: [number, number][][] = [];
  let loading = 0;
  let loadFailed = false;
  let landTimer: ReturnType<typeof setTimeout> | undefined;
  let landDirty = false;
  let landResidual: Point2 = { x: 0, y: 0 };
  let tracks: OptionTrack[] = [];
  let coloring: TrackColoring | undefined;
  let panDrag: { id: number; start: Point2; mid: Point } | undefined;
  const pointers = new Map<number, Point2>();
  let selectListener: ((id: string) => void) | undefined;
  const win = doc.defaultView;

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
  const toPoint = (x: number, y: number) => project().inverse(x, y);

  function interacting() {
    return pointers.size > 0 || !!panDrag;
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
    if (interacting()) {
      landDirty = true;
      return;
    }
    landDirty = false;
    drawLand();
    drawFeatures();
    syncChrome();
  }

  function scheduleLand() {
    if (landTimer !== undefined) (win?.clearTimeout ?? clearTimeout)(landTimer);
    landTimer = (win?.setTimeout ?? setTimeout)(() => {
      landTimer = undefined;
      void loadLand();
    }, LAND_RELOAD_MS);
  }

  function flushLandDraw() {
    if (!landDirty || interacting()) return;
    landDirty = false;
    drawLand();
    syncChrome();
  }

  function setLandResidual(offset: Point2) {
    landResidual = offset;
    landLayer.setAttribute("transform",
      landResidual.x || landResidual.y
        ? "translate(" + landResidual.x.toFixed(1) + " " + landResidual.y.toFixed(1) + ")"
        : "");
  }

  function setView(next: { mid: Point; span: number }, reload = true, mode: "pan" | "full" = "full") {
    const spanChanged = Math.abs(next.span - view.span) > 1e-12;
    view = {
      ...view,
      mid: clampMapMid(next.mid),
      span: Math.min(MAX_SPAN, Math.max(MIN_SPAN, next.span)),
    };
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
    setView({
      span,
      mid: {
        latitude: anchor.latitude + (y - view.h / 2) / k,
        longitude: anchor.longitude - (x - view.w / 2) / (k * cos),
      },
    }, true, "full");
  }

  function fit() {
    const points = tracks.flatMap(t => t.positions);
    const next = fitView(points, view.w, view.h);
    if (next) setView(next, true, "full");
    else draw();
  }

  function drawLand() {
    landLayer.innerHTML = '<path class="wz-land" d="' + landPathD(rings, project()) + '"/>';
    setLandResidual({ x: 0, y: 0 });
  }

  function drawFeatures() {
    const pr = project();
    const at = (p: Point) => pr.x(p.longitude).toFixed(1) + "," + pr.y(p.latitude).toFixed(1);
    const drawable = tracks.filter(t => t.positions.length >= 2);
    const selected = tracks.find(t => t.selected);
    const colorSelected = !!(coloring?.segments.length && selected);
    const order = drawable.map((_, i) => i).sort((a, b) => Number(drawable[a].selected) - Number(drawable[b].selected));
    const lines = order.map(i => {
      const t = drawable[i];
      const sel = t.selected;
      if (sel && colorSelected) {
        return '<polyline data-option="' + escapeAttr(t.id) + '" class="wz-opt-track wz-opt-selected wz-opt-underlay" points="' +
          t.positions.map(at).join(" ") + '" fill="none"/>';
      }
      return '<polyline data-option="' + escapeAttr(t.id) + '" class="wz-opt-track' + (sel ? " wz-opt-selected" : "") +
        '" points="' + t.positions.map(at).join(" ") + '" fill="none" stroke="' + (sel ? "var(--sail)" : "var(--muted)") +
        '" stroke-width="' + (sel ? 4 : 1.8) + '" stroke-linejoin="round" stroke-linecap="round"' +
        (sel ? "" : ' stroke-dasharray="5 5"') + "/>";
    }).join("");
    const colored = colorSelected
      ? coloring!.segments.map(seg =>
        '<polyline class="wz-opt-seg ' + escapeAttr(seg.cls) + (seg.emphasis ? " wz-opt-seg-emphasis" : "") +
        '" points="' + at(seg.from) + " " + at(seg.to) +
        '" fill="none"><title>' + escapeText(seg.label) + "</title></polyline>").join("")
      : "";
    const turns = colorSelected && coloring!.manoeuvres?.length
      ? coloring!.manoeuvres.map(m => {
        const letter = m.kind === "Tack" ? "T" : "G";
        return '<g class="wz-opt-turn" transform="translate(' + at(m.at).replace(",", " ") + ')">' +
          '<circle r="8" fill="var(--bg)" stroke="var(--text)" stroke-width="1.5"/>' +
          '<text y="4" text-anchor="middle">' + letter + "</text>" +
          "<title>" + m.kind + "</title></g>";
      }).join("")
      : "";
    const labels = drawable.map((t, i) => {
      const idx = Math.min(t.positions.length - 1, Math.floor((i + 1) * t.positions.length / (drawable.length + 1)));
      const p = t.positions[idx];
      const sel = t.selected;
      return '<g class="wz-opt-label" data-option="' + escapeAttr(t.id) + '" tabindex="0" role="button" aria-pressed="' +
        String(sel) + '" aria-label="Option ' + (i + 1) + ". " + escapeAttr(t.label) +
        '" transform="translate(' + at(p).replace(",", " ") + ')">' +
        '<circle class="hit" r="16" fill="transparent"/>' +
        '<rect x="-11" y="-11" width="22" height="22" rx="4" fill="' + (sel ? "var(--sail)" : "var(--bg)") +
        '" stroke="var(--sail)" stroke-width="' + (sel ? 2.5 : 1.5) + '"/>' +
        '<text y="5" text-anchor="middle">' + (i + 1) + "</text>" +
        "<title>" + escapeText(t.label) + "</title></g>";
    }).join("");
    const ends = selected?.positions ?? drawable[0]?.positions;
    const markers = ends && ends.length >= 2
      ? endMarker(pr, ends[0], "A") + endMarker(pr, ends[ends.length - 1], "B")
      : "";
    features.innerHTML = lines + colored + turns + markers + labels;
  }

  function syncChrome() {
    const pr = project();
    const drawable = tracks.filter(t => t.positions.length >= 2);
    const selected = tracks.find(t => t.selected);
    const colorSelected = !!(coloring?.segments.length && selected);
    hint.textContent = !drawable.length
      ? "No route geometry to show yet"
      : colorSelected
        ? selected!.label + " · " + coloring!.label + " on map" +
          (coloring!.manoeuvres?.length ? " · T tack · G gybe" : "") +
          (coloring!.segments.some(s => s.emphasis) ? " · strong lines: wind against current" : "")
        : selected
          ? selected.label + " · tap another number to compare"
          : drawable.length + " options · tap a numbered track to choose";
    const cover = coverage({ mid: view.mid, radius: view.span / 2, scale: pr.cos });
    info.textContent = "North up · " + (view.span * 60).toFixed(view.span * 60 < 10 ? 1 : 0) +
      " NM top to bottom · " + cover +
      (loadFailed ? " · Could not load the coastline, land may be missing" : "") +
      " · Never use for navigation";
  }

  function draw() {
    const keepPan = panDrag ? pan.getAttribute("transform") || "" : "";
    drawLand();
    drawFeatures();
    syncChrome();
    pan.setAttribute("transform", keepPan);
  }

  function pickAt(x: number, y: number): string | undefined {
    const pr = project();
    const drawable = tracks.filter(t => t.positions.length >= 2);
    let best: string | undefined;
    let near = 16;
    drawable.forEach((t, i) => {
      const idx = Math.min(t.positions.length - 1, Math.floor((i + 1) * t.positions.length / (drawable.length + 1)));
      const p = t.positions[idx];
      const d = Math.hypot(pr.x(p.longitude) - x, pr.y(p.latitude) - y);
      if (d <= near) { best = t.id; near = d; }
    });
    if (best) return best;
    near = 10;
    for (const t of drawable) {
      for (let j = 1; j < t.positions.length; j++) {
        const a = t.positions[j - 1], b = t.positions[j];
        const ax = pr.x(a.longitude), ay = pr.y(a.latitude);
        const bx = pr.x(b.longitude), by = pr.y(b.latitude);
        const len = (bx - ax) ** 2 + (by - ay) ** 2;
        const u = len ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len)) : 0;
        const d = Math.hypot(ax + u * (bx - ax) - x, ay + u * (by - ay) - y);
        if (d < near) { best = t.id; near = d; }
      }
    }
    return best;
  }

  function emitSelect(id: string) {
    if (!tracks.some(t => t.id === id)) return;
    selectListener?.(id);
  }

  svg.addEventListener("pointerdown", event => {
    const e = event as PointerEvent;
    if (e.pointerType === "mouse" && e.button) return;
    const p = local(e);
    pointers.set(e.pointerId, p);
    const fromAttr = (e.target as Element | null)?.closest?.("[data-option]")?.getAttribute("data-option");
    const hit = fromAttr || pickAt(p.x, p.y);
    if (hit) {
      emitSelect(hit);
      return;
    }
    // Grab-the-map: visual translate while dragging; commit mid like the step 1 map.
    panDrag = { id: e.pointerId, start: p, mid: view.mid };
    try { svg.setPointerCapture?.(e.pointerId); } catch { /* optional */ }
  });
  svg.addEventListener("pointermove", event => {
    const e = event as PointerEvent;
    if (!panDrag || panDrag.id !== e.pointerId) return;
    const p = local(e);
    pan.setAttribute("transform",
      "translate(" + (p.x - panDrag.start.x).toFixed(1) + " " + (p.y - panDrag.start.y).toFixed(1) + ")");
  });
  const endPan = (event: Event, cancelled: boolean) => {
    const e = event as PointerEvent;
    if (!pointers.delete(e.pointerId)) return;
    if (!panDrag || panDrag.id !== e.pointerId) return;
    const start = panDrag.start;
    panDrag = undefined;
    if (cancelled) {
      pan.setAttribute("transform", "");
      flushLandDraw();
      return;
    }
    const p = local(e);
    const dx = p.x - start.x, dy = p.y - start.y;
    const pr = project();
    setLandResidual({ x: landResidual.x + dx, y: landResidual.y + dy });
    // Same convention as wizardMap.commitPan: finger drag moves the chart with the pointer.
    setView({ mid: pr.inverse(view.w / 2 - dx, view.h / 2 - dy), span: view.span }, true, "pan");
    flushLandDraw();
  };
  svg.addEventListener("pointerup", event => endPan(event, false));
  svg.addEventListener("pointercancel", event => endPan(event, true));
  svg.addEventListener("keydown", event => {
    const e = event as KeyboardEvent;
    const target = (e.target as Element | null)?.closest?.("[data-option]");
    if ((e.key === "Enter" || e.key === " ") && target) {
      e.preventDefault();
      const id = target.getAttribute("data-option");
      if (id) emitSelect(id);
    }
  });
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

  return {
    element: frame,
    setTracks(next: OptionTrack[], refit = false) {
      const sameIds = tracks.length === next.length && tracks.every((t, i) => t.id === next[i]?.id);
      tracks = next.map(t => ({ ...t, positions: t.positions.map(p => ({ ...p })) }));
      if (!sameIds || refit) {
        measure();
        fit();
        scheduleLand();
      } else draw();
    },
    setColoring(next: TrackColoring | undefined) {
      coloring = next
        ? {
          label: next.label,
          segments: next.segments.map(s => ({ ...s, from: { ...s.from }, to: { ...s.to } })),
          manoeuvres: next.manoeuvres?.map(m => ({ ...m, at: { ...m.at } })),
        }
        : undefined;
      draw();
    },
    onSelect(listener: (id: string) => void) { selectListener = listener; },
    remeasure() { if (measure()) { draw(); scheduleLand(); } },
    fit,
    get tracks() { return tracks; },
    get coloring() { return coloring; },
  };
}

export type WizardOptionsMap = ReturnType<typeof wizardOptionsMap>;

function endMarker(pr: ReturnType<typeof projector>, p: Point, letter: string) {
  return '<g class="wz-opt-end" transform="translate(' + pr.x(p.longitude).toFixed(1) + " " + pr.y(p.latitude).toFixed(1) +
    ')"><circle r="6" fill="var(--text)"/><text y="18" text-anchor="middle">' + letter + "</text></g>";
}

function escapeAttr(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function escapeText(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}
