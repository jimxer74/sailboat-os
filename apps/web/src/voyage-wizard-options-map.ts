import type { Point } from "./ionian-forecast";
import { coverage } from "./voyage-corridor";
import {
  bindMapFullscreen, clampMapMid, fitView, landPathD, LAND_RELOAD_MS, projector,
  type MapDeps, type MapView,
} from "./voyage-wizard-map";
import type { ManoeuvreMark, PaintedSegment, WaveHeightMark, WindBarbMark } from "./voyage-wizard-results";
import { windBarbSide } from "./voyage-wizard-results";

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

/** Drawing surface for the animated weather. The canvas lies below land, tracks and labels. */
export type WeatherUnderlay = {
  canvas: HTMLCanvasElement;
  /** Called with the current view at once, and on every pan, zoom and resize. */
  onView(listener: (view: MapView) => void): void;
  setYacht(next: { at: Point; courseDeg: number } | undefined): void;
  setLabels(next: { at: Point; courseDeg: number; text: string }[], offsetPx: number): void;
};

/** Shared handle used by step 3 (SVG or MapLibre). */
export type OptionsMapHandle = {
  element: HTMLElement;
  setTracks(next: OptionTrack[], refit?: boolean): void;
  setColoring(next: TrackColoring | undefined): void;
  /** Independent of colour mode — wind arrows along the selected track. */
  setWindBarbs(next: WindBarbMark[] | undefined): void;
  /** Independent of colour mode — wave-height ripples along the selected track. */
  setWaveMarks(next: WaveHeightMark[] | undefined): void;
  onSelect(listener: (id: string) => void): void;
  remeasure(): void;
  fit(): void;
  /** Optional: MapLibre hosts remount when the step becomes visible. */
  remount?(): void;
  /** Optional: hosts without it show no animated weather. */
  weather?: WeatherUnderlay;
  readonly tracks: OptionTrack[];
  readonly coloring: TrackColoring | undefined;
  readonly windBarbs: WindBarbMark[] | undefined;
  readonly waveMarks: WaveHeightMark[] | undefined;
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
    '<canvas class="wz-weather-canvas" aria-hidden="true" hidden></canvas>' +
    '<svg class="wz-svg" role="img" aria-label="North-up map with land outlines and route options">' +
    '<g class="wz-pan"><g class="wz-land-layer"></g><g class="wz-features"></g><g class="wz-weather-marks"></g><g class="wz-yacht"></g></g></svg>' +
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
  const canvas = frame.querySelector<HTMLCanvasElement>(".wz-weather-canvas")!;
  const marksLayer = svg.querySelector(".wz-weather-marks")!;
  const yachtLayer = svg.querySelector(".wz-yacht")!;
  let viewListener: ((view: MapView) => void) | undefined;
  let yacht: { at: Point; courseDeg: number } | undefined;
  let weatherLabels: { at: Point; courseDeg: number; text: string }[] = [];
  let labelOffset = 0;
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
  let windBarbs: WindBarbMark[] | undefined;
  let waveMarks: WaveHeightMark[] | undefined;
  let selectedWindArrow: number | undefined;
  let selectedWaveMark: number | undefined;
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
  /** The canvas is outside the SVG, so it follows a drag by hand. */
  function movePan(x: number, y: number) {
    pan.setAttribute("transform", x || y ? "translate(" + x.toFixed(1) + " " + y.toFixed(1) + ")" : "");
    canvas.style.transform = x || y ? "translate(" + x.toFixed(1) + "px, " + y.toFixed(1) + "px)" : "";
  }
  function drawYacht() {
    if (!yacht) { yachtLayer.innerHTML = ""; return; }
    const pr = project();
    if (!yachtLayer.firstChild) yachtLayer.innerHTML = '<circle r="13"/><path d="M0,-10 L6,8 L0,4 L-6,8 Z"/><title>Planned position, not the live boat</title>';
    yachtLayer.setAttribute("transform", "translate(" + pr.x(yacht.at.longitude).toFixed(1) + " " + pr.y(yacht.at.latitude).toFixed(1) + ")");
    yachtLayer.querySelector("path")!.setAttribute("transform", "rotate(" + yacht.courseDeg.toFixed(1) + ")");
  }
  function drawWeatherLabels() {
    const pr = project();
    const placed: { x: number; y: number }[] = [];
    marksLayer.innerHTML = weatherLabels.map(m => {
      // To the right of the course, clear of the ribbon.
      const rad = m.courseDeg * Math.PI / 180, dx = Math.cos(rad), dy = Math.sin(rad);
      const x = pr.x(m.at.longitude) + dx * labelOffset, y = pr.y(m.at.latitude) + dy * labelOffset + 4;
      // One readable label is better than two on top of each other.
      if (placed.some(p => Math.abs(p.x - x) < 130 && Math.abs(p.y - y) < 20)) return "";
      placed.push({ x, y });
      return '<text class="wz-weather-label" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) +
        '" text-anchor="' + (dx > .3 ? "start" : dx < -.3 ? "end" : "middle") + '">' + escapeText(m.text) + "</text>";
    }).join("");
  }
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
    movePan(0, 0);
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
    let activeWind = "";
    const gustsKnown = hasGusts(windBarbs);
    const barbs = windBarbs?.map((b, i) => {
      const arrow = windBarbSvg(pr, b, i, selectedWindArrow === i, view.w, view.h, gustsKnown);
      if (selectedWindArrow !== i) return arrow;
      activeWind = arrow;
      return "";
    }).join("") ?? "";
    const ripples = waveMarks?.length
      ? waveMarks.map((m, i) => waveMarkSvg(pr, m, i, selectedWaveMark === i)).join("")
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
    features.innerHTML = lines + colored + barbs + ripples + turns + markers + labels + activeWind;
    drawWeatherLabels();
    drawYacht();
    viewListener?.(view);
  }

  function syncChrome() {
    const pr = project();
    const drawable = tracks.filter(t => t.positions.length >= 2);
    const selected = tracks.find(t => t.selected);
    const colorSelected = !!(coloring?.segments.length && selected);
    const barbNote = windBarbs?.length ? " · wind arrows (" + (hasGusts(windBarbs) ? "G = gust kn, tap for details" : "no gust data, tap for wind") + ")" : "";
    const waveNote = waveMarks?.length ? " · wave arrows (open chevron · tip = travel · tap for metres)" : "";
    hint.textContent = !drawable.length
      ? "No route geometry to show yet"
      : colorSelected
        ? selected!.label + " · " + coloring!.label + " on map" +
          (coloring!.manoeuvres?.length ? " · T tack · G gybe" : "") +
          barbNote + waveNote +
          (coloring!.segments.some(s => s.emphasis) ? " · strong lines: wind against current" : "")
        : selected
          ? selected.label + barbNote + waveNote + " · tap another number to compare"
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
    const arrowEl = (e.target as Element | null)?.closest?.("[data-wind-arrow]");
    if (arrowEl) {
      const idx = Number(arrowEl.getAttribute("data-wind-arrow"));
      selectedWindArrow = selectedWindArrow === idx ? undefined : idx;
      selectedWaveMark = undefined;
      draw();
      return;
    }
    const waveEl = (e.target as Element | null)?.closest?.("[data-wave-mark]");
    if (waveEl) {
      const idx = Number(waveEl.getAttribute("data-wave-mark"));
      selectedWaveMark = selectedWaveMark === idx ? undefined : idx;
      selectedWindArrow = undefined;
      draw();
      return;
    }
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
    movePan(p.x - panDrag.start.x, p.y - panDrag.start.y);
  });
  const endPan = (event: Event, cancelled: boolean) => {
    const e = event as PointerEvent;
    if (!pointers.delete(e.pointerId)) return;
    if (!panDrag || panDrag.id !== e.pointerId) return;
    const start = panDrag.start;
    panDrag = undefined;
    if (cancelled) {
      movePan(0, 0);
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
    const arrow = (e.target as Element | null)?.closest?.("[data-wind-arrow]");
    if ((e.key === "Enter" || e.key === " ") && arrow) {
      e.preventDefault();
      const idx = Number(arrow.getAttribute("data-wind-arrow"));
      selectedWindArrow = selectedWindArrow === idx ? undefined : idx;
      selectedWaveMark = undefined;
      draw();
      return;
    }
    const wave = (e.target as Element | null)?.closest?.("[data-wave-mark]");
    if ((e.key === "Enter" || e.key === " ") && wave) {
      e.preventDefault();
      const idx = Number(wave.getAttribute("data-wave-mark"));
      selectedWaveMark = selectedWaveMark === idx ? undefined : idx;
      selectedWindArrow = undefined;
      draw();
      return;
    }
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
      if (refit || tracks.find(t => t.selected)?.id !== next.find(t => t.selected)?.id) selectedWindArrow = undefined;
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
    setWindBarbs(next: WindBarbMark[] | undefined) {
      windBarbs = next?.map(b => ({
        ...b,
        at: { ...b.at },
        courseDeg: b.courseDeg,
        fromDeg: b.fromDeg,
        towardDeg: b.towardDeg,
        color: b.color,
        gustKn: b.gustKn,
      }));
      if (selectedWindArrow !== undefined && !(windBarbs && selectedWindArrow < windBarbs.length))
        selectedWindArrow = undefined;
      draw();
    },
    setWaveMarks(next: WaveHeightMark[] | undefined) {
      waveMarks = next?.map(m => ({
        ...m,
        at: { ...m.at },
        courseDeg: m.courseDeg,
        fromDeg: m.fromDeg,
        towardDeg: m.towardDeg,
        color: m.color,
        periodS: m.periodS,
      }));
      if (selectedWaveMark !== undefined && !(waveMarks && selectedWaveMark < waveMarks.length))
        selectedWaveMark = undefined;
      draw();
    },
    onSelect(listener: (id: string) => void) { selectListener = listener; },
    remeasure() { if (measure()) { draw(); scheduleLand(); } },
    fit,
    weather: {
      canvas,
      onView(listener) { viewListener = listener; listener(view); },
      setYacht(next) { yacht = next; drawYacht(); },
      setLabels(next, offsetPx) { weatherLabels = next; labelOffset = offsetPx; drawWeatherLabels(); },
    },
    get tracks() { return tracks; },
    get coloring() { return coloring; },
    get windBarbs() { return windBarbs; },
    get waveMarks() { return waveMarks; },
  };
}

export type WizardOptionsMap = ReturnType<typeof wizardOptionsMap>;

function endMarker(pr: ReturnType<typeof projector>, p: Point, letter: string) {
  return '<g class="wz-opt-end" transform="translate(' + pr.x(p.longitude).toFixed(1) + " " + pr.y(p.latitude).toFixed(1) +
    ')"><circle r="6" fill="var(--text)"/><text y="18" text-anchor="middle">' + letter + "</text></g>";
}

const gustUsable = (barb: WindBarbMark) => barb.gustKn !== undefined && Number.isFinite(barb.gustKn);
const hasGusts = (barbs: WindBarbMark[] | undefined) => !!barbs?.some(gustUsable);

/** Screen-space offset (px) on the windward side so the tip points toward the route. */
const WIND_ARROW_OFFSET_PX = 22;

/**
 * Fixed-size wind arrow. Tip points where the wind blows (towardDeg).
 * Placed on the windward side of the leg so the wind blows toward the route.
 */
function windBarbSvg(
  pr: ReturnType<typeof projector>,
  barb: WindBarbMark,
  index: number,
  selected: boolean,
  width: number,
  height: number,
  showGust: boolean,
) {
  const s = 14;
  const rad = (barb.courseDeg * Math.PI) / 180;
  // North-up SVG: 0° → −Y, 90° → +X. Starboard-of-course looking forward = (−alongY, alongX).
  const alongX = Math.sin(rad);
  const alongY = -Math.cos(rad);
  const side = windBarbSide(barb.courseDeg, barb.fromDeg);
  const x = (pr.x(barb.at.longitude) + side * (-alongY) * WIND_ARROW_OFFSET_PX).toFixed(1);
  const y = (pr.y(barb.at.latitude) + side * alongX * WIND_ARROW_OFFSET_PX).toFixed(1);
  const tip = (-s).toFixed(1);
  const base = (s * 0.45).toFixed(1);
  const half = (s * 0.4).toFixed(1);
  const notch = (s * 0.12).toFixed(1);
  const speed = Math.round(barb.kn) + " kn";
  const gust = gustUsable(barb)
    ? "gust " + barb.gustKn!.toFixed(1) + " kn"
    : "gusts —";
  const calloutText = speed + " · " + gust;
  const time = barb.gustEndUtc ? "Hour ending " + barb.gustEndUtc : "";
  const box = Math.max(100, calloutText.length * 7 + 16, time.length * 7 + 16);
  const dx = Math.max(5, Math.min(+x + 16, width - box - 5)) - +x;
  const dy = +y < 65 ? 16 : -(time ? 54 : 38);
  const top = Math.max(4, Math.min(+y + dy, height - 42)) - +y;
  const callout = selected
    ? '<g class="wz-wind-callout" transform="translate(' + dx + ' ' + top + ')">' +
      '<rect width="' + box + '" height="' + (time ? 38 : 22) + '" rx="4"/>' +
      '<text x="7" y="15">' + escapeText(calloutText) + "</text>" +
      (time ? '<text x="7" y="30">' + escapeText(time) + "</text>" : "") + "</g>"
    : "";
  // Label away from the track. On north-south legs it goes above or below, clear of the wave arrow beside it.
  // A missing gust shows as a dash, never as zero.
  const awayX = side * -alongY, awayY = side * alongX;
  const label = Math.abs(awayX) > 1.4 * Math.abs(awayY)
    ? { x: 0, y: awayY > 0 ? 25 : -17, anchor: "middle" }
    : { x: awayX >= 0 ? 15 : -15, y: 4, anchor: awayX >= 0 ? "start" : "end" };
  const gustLabel = showGust && !selected
    ? '<text class="wz-wind-gust" x="' + label.x + '" y="' + label.y + '" text-anchor="' + label.anchor + '">G' +
      (gustUsable(barb) ? Math.round(barb.gustKn!) : "—") + "</text>"
    : "";
  return '<g class="wz-wind-arrow-wrap" data-wind-arrow="' + index +
    '" tabindex="0" role="button" aria-pressed="' + String(selected) +
    '" aria-label="Wind ' + escapeAttr(calloutText + (time ? ", " + time : "")) + (selected ? ", details shown" : ", show details") +
    '" transform="translate(' + x + " " + y + ')">' +
    '<g class="wz-wind-arrow" transform="rotate(' + barb.towardDeg.toFixed(1) +
    ')" style="color:' + escapeAttr(barb.color) + '">' +
    '<circle class="hit" r="16" fill="transparent"/>' +
    '<path d="M0,' + tip + " L" + half + "," + base + " L0," + notch + " L-" + half + "," + base + ' Z"/>' +
    "</g>" + gustLabel + callout +
    "<title>" + escapeText(barb.label) + " · " + escapeText(calloutText) + "</title></g>";
}

/** Screen-space offset for wave arrows (further out than wind arrows). */
// Keep both 16 px hit targets distinct when wind and waves arrive from the same side.
const WAVE_MARK_OFFSET_PX = WIND_ARROW_OFFSET_PX + 34;

/**
 * Open double-chevron wave arrow — tip points where waves travel (towardDeg).
 * Hollow outline (not the filled wind triangle) so the two overlays stay distinct.
 */
function waveMarkSvg(
  pr: ReturnType<typeof projector>,
  mark: WaveHeightMark,
  index: number,
  selected: boolean,
) {
  const rad = (mark.courseDeg * Math.PI) / 180;
  const alongX = Math.sin(rad);
  const alongY = -Math.cos(rad);
  // Waveward when known; otherwise port (−1) so they tend to sit opposite typical windward arrows.
  const side = mark.fromDeg !== undefined ? windBarbSide(mark.courseDeg, mark.fromDeg) : -1;
  const x = (pr.x(mark.at.longitude) + side * (-alongY) * WAVE_MARK_OFFSET_PX).toFixed(1);
  const y = (pr.y(mark.at.latitude) + side * alongX * WAVE_MARK_OFFSET_PX).toFixed(1);
  const height = mark.meters.toFixed(1) + " m";
  const period = mark.periodS !== undefined && Number.isFinite(mark.periodS)
    ? Math.round(mark.periodS) + " s"
    : "period —";
  const calloutText = height + " · " + period;
  const callout = selected
    ? '<g class="wz-wave-callout" transform="translate(16 -6)">' +
      '<rect x="-4" y="-11" width="' + Math.max(78, calloutText.length * 6.2 + 8).toFixed(0) +
      '" height="18" rx="4"/>' +
      '<text x="4" y="2">' + escapeText(calloutText) + "</text></g>"
    : "";
  // Two open chevrons stacked along the travel axis (tip toward −Y before rotate).
  const chevrons =
    '<path d="M-8,6 L0,-10 L8,6"/>' +
    '<path d="M-8,12 L0,-4 L8,12"/>';
  return '<g class="wz-wave-mark-wrap" data-wave-mark="' + index +
    '" tabindex="0" role="button" aria-pressed="' + String(selected) +
    '" aria-label="Wave height ' + escapeAttr(height) + (selected ? ", details shown" : ", show height") +
    '" transform="translate(' + x + " " + y + ')">' +
    '<g class="wz-wave-mark" transform="rotate(' + mark.towardDeg.toFixed(1) +
    ')" style="color:' + escapeAttr(mark.color) + '">' +
    '<circle class="hit" r="16" fill="transparent"/>' + chevrons + "</g>" + callout +
    "<title>" + escapeText(mark.label) + " · " + escapeText(calloutText) + "</title></g>";
}

function escapeAttr(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function escapeText(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}
