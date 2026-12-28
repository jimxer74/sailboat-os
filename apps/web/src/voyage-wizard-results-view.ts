import { benchWeather, selectedGusts, type MapLibreBench, type BenchSnapshot } from "./voyage-wizard-gust";
import { plannerWeatherNote, renderGustReport, renderWindowGusts } from "./voyage-wizard-gust-view";
import { createPlannerWeather, type GustReport, type PlannerWeather, type WeatherLoader } from "./voyage-planner-weather";
import type { Route } from "./voyage-planner";
import type { Context } from "./voyage-gust-replay";
import { advisorySummary, appendAdvisory } from "./voyage-advisory-view";
import { coastline } from "./voyage-corridor";
import { downloadBatch, type Forecast } from "./ionian-forecast";
import type { Corridor } from "./voyage-corridor";
import { planWithAdvisories, type Advisory } from "./voyage-advisory";
import { type ScheduleRequest } from "./voyage-schedule";
import { compareDepartures } from "./voyage-window";
import { samplingPoints } from "./voyage-weather";
import {
  describeSettings, parseMaxWave, parseMaxWind, toEngineOptions, toScheduleRequest, type Settings,
} from "./voyage-wizard-settings";
import {
  OPEN_WAVE_LIMIT_M, OPEN_WIND_LIMIT_KN, PROTOTYPE_SPEED_KN,
  cardSummary, cardWeather, corridorReady, formatDurationHours, scheduleErrorText,
  summarizeDepartureWindow, summarizePassage,
  type CardMapPaint, type CurrentMix, type MapPaintMode, type PassageMix, type PassageResult, type ResultCard,
  type ResultsSummary, type WaveHeightMix, type WaveMix, type WindMix,
} from "./voyage-wizard-results";
import { type ComfortScoreResult } from "./voyage-comfort-score";
import {
  wizardOptionsMap, type OptionsMapDeps, type OptionsMapHandle,
} from "./voyage-wizard-options-map";
import { canCompareOptions, renderCompareView } from "./voyage-wizard-compare-view";
import { forecastWind, type WindAt } from "./voyage-sailplan";
import { renderSailplans } from "./voyage-sailplan-view";
import { weatherAnimation } from "./voyage-weather-animation-view";

function ensureSelection(summary: ResultsSummary): ResultsSummary {
  if (!summary.cards.length || summary.cards.some(c => c.selected)) return summary;
  return { ...summary, cards: summary.cards.map((c, i) => ({ ...c, selected: i === 0 })) };
}

type ChartPart = { cls: string; hours: number; label: string };

type MapColorHooks = {
  mode: MapPaintMode | undefined;
  toggle: (mode: MapPaintMode) => void;
  paint: CardMapPaint | undefined;
  showWindBarbs: boolean;
  toggleWindBarbs: () => void;
  showWaveMarks: boolean;
  toggleWaveMarks: () => void;
};

const MAP_TOGGLE_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">' +
  '<path fill="currentColor" d="M3 5.5 9 3l6 2.5L21 3v15.5L15 21l-6-2.5L3 21V5.5zm2 1.2v11.1l4-1.5V5.2L5 6.7zm6-.9v11.1l4 1.7V7.5L11 5.8zm6 1.9v11.2l2-1V5.8l-2 1.1z"/>' +
  "</svg>";

const WIND_BARB_TOGGLE_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">' +
  '<path fill="currentColor" d="M12 3 18 17l-6-2.5L6 17z"/>' +
  "</svg>";

const WAVE_MARK_TOGGLE_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">' +
  '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M6 16 12 6l6 10"/>' +
  '<path d="M6 20 12 10l6 10"/>' +
  "</g></svg>";

function mapModeLabel(mode: MapPaintMode) {
  if (mode === "sail") return "Point of sail";
  if (mode === "waves") return "Wave direction";
  if (mode === "waveHeight") return "Wave height";
  if (mode === "wind") return "Wind";
  return "Current";
}

function segmentsForMode(paint: CardMapPaint | undefined, mode: MapPaintMode) {
  if (!paint) return [];
  if (mode === "sail") return paint.sail;
  if (mode === "waves") return paint.waves;
  if (mode === "waveHeight") return paint.waveHeight;
  if (mode === "wind") return paint.wind;
  return paint.current;
}

const SAIL_SEGMENTS: { key: keyof Pick<PassageMix, "closeH" | "beamH" | "downwindH" | "motorH">; label: string; cls: string }[] = [
  { key: "closeH", label: "Close", cls: "wz-mix-red" },
  { key: "beamH", label: "Beam", cls: "wz-mix-green" },
  { key: "downwindH", label: "Downwind", cls: "wz-mix-blue" },
  { key: "motorH", label: "Motor", cls: "wz-mix-gray" },
];

const WAVE_SEGMENTS: { key: keyof Pick<WaveMix, "headH" | "beamH" | "quarterH" | "followH">; label: string; cls: string }[] = [
  { key: "headH", label: "Head seas", cls: "wz-mix-red" },
  { key: "beamH", label: "Beam seas", cls: "wz-mix-yellow" },
  { key: "quarterH", label: "Quartering seas", cls: "wz-mix-blue" },
  { key: "followH", label: "Following seas", cls: "wz-mix-green" },
];

const WAVE_HEIGHT_SEGMENTS: { key: keyof Pick<WaveHeightMix, "calmH" | "slightH" | "moderateH" | "roughH" | "highH">; label: string; cls: string }[] = [
  { key: "calmH", label: "0–0.5 m", cls: "wz-mix-green" },
  { key: "slightH", label: "0.5–1 m", cls: "wz-mix-yellow" },
  { key: "moderateH", label: "1–1.5 m", cls: "wz-mix-orange" },
  { key: "roughH", label: "1.5–2 m", cls: "wz-mix-red" },
  { key: "highH", label: "2+ m", cls: "wz-mix-violet" },
];

const WIND_SEGMENTS: { key: keyof Pick<WindMix, "lightH" | "moderateH" | "strongH" | "galeH">; label: string; cls: string }[] = [
  { key: "lightH", label: "Light 0–10 kn", cls: "wz-mix-green" },
  { key: "moderateH", label: "Moderate 10–20 kn", cls: "wz-mix-yellow" },
  { key: "strongH", label: "Strong 20–30 kn", cls: "wz-mix-orange" },
  { key: "galeH", label: "Gale 30+ kn", cls: "wz-mix-red" },
];

const CURRENT_SEGMENTS: { key: keyof Pick<CurrentMix, "headH" | "tailH" | "crossH">; label: string; cls: string }[] = [
  { key: "headH", label: "Head current", cls: "wz-mix-red" },
  { key: "tailH", label: "Tail current", cls: "wz-mix-green" },
  { key: "crossH", label: "Cross current", cls: "wz-mix-blue" },
];

function formatMixPercent(hours: number, total: number) {
  if (!(total > 0) || !(hours >= 0) || !Number.isFinite(hours) || !Number.isFinite(total)) return "—";
  return Math.round((100 * hours) / total) + "%";
}

const DONUT_R = 34;
const DONUT_C = 2 * Math.PI * DONUT_R;

function appendDonut(doc: Document, parts: ChartPart[], center: string[]) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "wz-mix-donut");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("aria-hidden", "true");
  const track = doc.createElementNS("http://www.w3.org/2000/svg", "circle");
  track.setAttribute("class", "wz-mix-donut-track");
  track.setAttribute("cx", "50");
  track.setAttribute("cy", "50");
  track.setAttribute("r", String(DONUT_R));
  track.setAttribute("fill", "none");
  track.setAttribute("stroke-width", "14");
  svg.append(track);
  const ring = doc.createElementNS("http://www.w3.org/2000/svg", "g");
  ring.setAttribute("transform", "rotate(-90 50 50)");
  let offset = 0;
  const basis = parts.reduce((s, p) => s + p.hours, 0);
  if (basis > 0) {
    for (const part of parts) {
      const len = DONUT_C * (part.hours / basis);
      const arc = doc.createElementNS("http://www.w3.org/2000/svg", "circle");
      arc.setAttribute("class", "wz-mix-donut-arc " + part.cls);
      arc.setAttribute("cx", "50");
      arc.setAttribute("cy", "50");
      arc.setAttribute("r", String(DONUT_R));
      arc.setAttribute("fill", "none");
      arc.setAttribute("stroke-width", "14");
      arc.setAttribute("stroke-dasharray", len.toFixed(2) + " " + Math.max(0, DONUT_C - len).toFixed(2));
      arc.setAttribute("stroke-dashoffset", (-offset).toFixed(2));
      arc.setAttribute("stroke-linecap", "butt");
      ring.append(arc);
      offset += len;
    }
  }
  svg.append(ring);
  const lines = center.filter(Boolean);
  const startY = lines.length > 1 ? 46 : 50;
  lines.forEach((text, i) => {
    const label = doc.createElementNS("http://www.w3.org/2000/svg", "text");
    label.setAttribute("class", i === 0 ? "wz-mix-donut-total" : "wz-mix-donut-sub");
    label.setAttribute("x", "50");
    label.setAttribute("y", String(startY + i * 12));
    label.setAttribute("text-anchor", "middle");
    label.setAttribute("dominant-baseline", "central");
    label.textContent = text;
    svg.append(label);
  });
  return svg;
}

function appendChart(doc: Document, host: HTMLElement, opts: {
  title: string;
  aria: string;
  parts: ChartPart[];
  center: string[];
  emptyLegend?: string;
  mapMode?: MapPaintMode;
  mapHooks?: MapColorHooks;
}) {
  const section = doc.createElement("section");
  section.className = "wz-chart-block";
  const heading = doc.createElement("div");
  heading.className = "wz-chart-heading";
  const title = doc.createElement("h4");
  title.className = "wz-chart-title";
  title.textContent = opts.title;
  heading.append(title);
  if (opts.mapMode && opts.mapHooks) {
    const available = segmentsForMode(opts.mapHooks.paint, opts.mapMode).length > 0;
    const on = opts.mapHooks.mode === opts.mapMode;
    const toggle = doc.createElement("button");
    toggle.type = "button";
    toggle.className = "wz-map-toggle" + (on ? " wz-map-toggle-on" : "");
    toggle.disabled = !available;
    toggle.setAttribute("aria-pressed", String(on));
    toggle.setAttribute("aria-label", (on ? "Hide " : "Show ") + opts.title + " on map");
    toggle.title = available ? (on ? "Hide on map" : "Show on map") : "No map segments for this chart";
    toggle.innerHTML = MAP_TOGGLE_ICON;
    toggle.addEventListener("click", () => opts.mapHooks!.toggle(opts.mapMode!));
    heading.append(toggle);
  }
  const wrap = doc.createElement("div");
  wrap.className = "wz-mix";
  wrap.setAttribute("role", "img");
  wrap.setAttribute("aria-label", opts.aria);

  const legend = doc.createElement("ul");
  legend.className = "wz-mix-legend";
  const partTotal = opts.parts.reduce((s, p) => s + p.hours, 0);
  for (const seg of opts.parts) {
    const li = doc.createElement("li");
    const swatch = doc.createElement("span");
    swatch.className = "wz-mix-swatch " + seg.cls;
    swatch.setAttribute("aria-hidden", "true");
    const text = doc.createElement("span");
    text.className = "wz-mix-legend-text";
    text.textContent = seg.label + " " + formatMixPercent(seg.hours, partTotal);
    li.append(swatch, text);
    legend.append(li);
  }
  if (!opts.parts.length && opts.emptyLegend) {
    const li = doc.createElement("li");
    const text = doc.createElement("span");
    text.className = "wz-mix-legend-text";
    text.textContent = opts.emptyLegend;
    li.append(text);
    legend.append(li);
  }

  const chart = doc.createElement("div");
  chart.className = "wz-mix-chart";
  chart.append(appendDonut(doc, opts.parts, opts.center));
  wrap.append(legend, chart);
  section.append(heading, wrap);
  host.append(section);
}

function appendSailChart(doc: Document, host: HTMLElement, mix: PassageMix, mapHooks?: MapColorHooks) {
  const total = mix.totalH > 0 ? mix.totalH : SAIL_SEGMENTS.reduce((s, seg) => s + mix[seg.key], 0);
  const parts = SAIL_SEGMENTS
    .map(seg => ({ ...seg, hours: mix[seg.key] }))
    .filter(seg => seg.hours > 1e-6);
  const basis = parts.reduce((s, p) => s + p.hours, 0) || total;
  appendChart(doc, host, {
    title: "Point of sail",
    aria: "Point of sail · " + formatDurationHours(total) +
      ". Close " + formatMixPercent(mix.closeH, basis) + ", beam " + formatMixPercent(mix.beamH, basis) +
      ", downwind " + formatMixPercent(mix.downwindH, basis) + ", motor " + formatMixPercent(mix.motorH, basis) + ".",
    parts,
    center: [formatDurationHours(total)],
    emptyLegend: "Underway " + formatDurationHours(total),
    mapMode: "sail",
    mapHooks,
  });
}

function appendWaveChart(doc: Document, host: HTMLElement, waves: WaveMix, mapHooks?: MapColorHooks) {
  const parts = WAVE_SEGMENTS
    .map(seg => ({ ...seg, hours: waves[seg.key] }))
    .filter(seg => seg.hours > 1e-6);
  const basis = parts.reduce((s, p) => s + p.hours, 0);
  const peak = waves.peakWaveM !== undefined ? waves.peakWaveM.toFixed(1) + " m" : "";
  const period = waves.minPeriodS !== undefined ? "min " + Math.round(waves.minPeriodS) + " s" : "";
  const center = [peak, period].filter(Boolean);
  if (!center.length && basis > 0) center.push("100%");
  appendChart(doc, host, {
    title: "Wave direction",
    aria: "Wave direction · peak " + (peak || "unknown") + ", " + (period || "period unknown") +
      ". Head " + formatMixPercent(waves.headH, basis) + ", beam " + formatMixPercent(waves.beamH, basis) +
      ", quartering " + formatMixPercent(waves.quarterH, basis) + ", following " + formatMixPercent(waves.followH, basis) + ".",
    parts,
    center,
    emptyLegend: parts.length ? undefined : (peak ? "Peak " + peak : "Wave direction unavailable"),
    mapMode: "waves",
    mapHooks,
  });
}

function appendWaveHeightChart(doc: Document, host: HTMLElement, heights: WaveHeightMix, mapHooks?: MapColorHooks) {
  const parts = WAVE_HEIGHT_SEGMENTS
    .map(seg => ({ ...seg, hours: heights[seg.key] }))
    .filter(seg => seg.hours > 1e-6);
  const basis = parts.reduce((s, p) => s + p.hours, 0);
  const steep = heights.maxSteepnessPct !== undefined && heights.maxSteepnessPct > 0
    ? heights.maxSteepnessPct.toFixed(1) + "%"
    : "";
  const peak = heights.peakWaveM !== undefined ? heights.peakWaveM.toFixed(1) + " m" : "";
  const center: string[] = [];
  if (steep) {
    center.push(steep);
    center.push(peak ? "steep · max " + peak : "steep");
  } else if (peak) {
    center.push(peak, "max");
  } else if (basis > 0) {
    center.push("100%");
  }
  appendChart(doc, host, {
    title: "Wave height",
    aria: "Wave height · " + (steep ? "max steepness " + steep : "steepness unavailable") +
      (peak ? ", peak " + peak : "") +
      ". 0–0.5 m " + formatMixPercent(heights.calmH, basis) +
      ", 0.5–1 m " + formatMixPercent(heights.slightH, basis) +
      ", 1–1.5 m " + formatMixPercent(heights.moderateH, basis) +
      ", 1.5–2 m " + formatMixPercent(heights.roughH, basis) +
      ", 2+ m " + formatMixPercent(heights.highH, basis) + ".",
    parts,
    center,
    emptyLegend: parts.length ? undefined : (steep || peak || "Wave height unavailable"),
    mapMode: "waveHeight",
    mapHooks,
  });
  if (!mapHooks) return;
  const section = host.lastElementChild;
  const heading = section?.querySelector(".wz-chart-heading");
  if (!heading) return;
  const available = (mapHooks.paint?.waveMarks.length ?? 0) > 0;
  const on = mapHooks.showWaveMarks;
  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "wz-map-toggle wz-wave-mark-toggle" + (on ? " wz-map-toggle-on" : "");
  toggle.disabled = !available;
  toggle.setAttribute("aria-pressed", String(on));
  toggle.setAttribute("aria-label", on ? "Hide wave height marks on map" : "Show wave height marks on map");
  toggle.title = available
    ? (on ? "Hide wave arrows" : "Show wave arrows · tip = travel · colour = height")
    : "No wave samples for marks";
  toggle.innerHTML = WAVE_MARK_TOGGLE_ICON;
  toggle.addEventListener("click", () => mapHooks.toggleWaveMarks());
  heading.append(toggle);
}

function appendWindChart(doc: Document, host: HTMLElement, winds: WindMix, mapHooks?: MapColorHooks, separateGusts = false) {
  const parts = WIND_SEGMENTS
    .map(seg => ({ ...seg, hours: winds[seg.key] }))
    .filter(seg => seg.hours > 1e-6);
  const basis = parts.reduce((s, p) => s + p.hours, 0);
  const peak = winds.peakWindKn !== undefined ? Math.round(winds.peakWindKn) + " kn" : "";
  const gust = winds.peakGustKn !== undefined ? "gust " + Math.round(winds.peakGustKn) + " kn" : "";
  const center = [peak, gust].filter(Boolean);
  if (!center.length && basis > 0) center.push("100%");
  appendChart(doc, host, {
    title: "Wind",
    aria: "Wind · max " + (peak || "unknown") + (gust ? ", " + gust : separateGusts ? ", see separate gust advisory" : ", gust unavailable") +
      ". Light " + formatMixPercent(winds.lightH, basis) + ", moderate " + formatMixPercent(winds.moderateH, basis) +
      ", strong " + formatMixPercent(winds.strongH, basis) + ", gale " + formatMixPercent(winds.galeH, basis) + ".",
    parts,
    center,
    emptyLegend: parts.length ? undefined : (peak ? "Max " + peak : "Wind samples unavailable"),
    mapMode: "wind",
    mapHooks,
  });
  if (!mapHooks) return;
  const section = host.lastElementChild;
  const heading = section?.querySelector(".wz-chart-heading");
  if (!heading) return;
  const available = (mapHooks.paint?.windBarbs.length ?? 0) > 0;
  const on = mapHooks.showWindBarbs;
  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "wz-map-toggle wz-wind-barb-toggle" + (on ? " wz-map-toggle-on" : "");
  toggle.disabled = !available;
  toggle.setAttribute("aria-pressed", String(on));
  toggle.setAttribute("aria-label", on ? "Hide wind arrows on map" : "Show wind arrows on map");
  toggle.title = available
    ? (on ? "Hide wind arrows" : "Show wind arrows · tip = blow · colour = strength")
    : "No wind samples for arrows";
  toggle.innerHTML = WIND_BARB_TOGGLE_ICON;
  toggle.addEventListener("click", () => mapHooks.toggleWindBarbs());
  heading.append(toggle);
}

function appendCurrentChart(doc: Document, host: HTMLElement, currents: CurrentMix, mapHooks?: MapColorHooks) {
  const parts = CURRENT_SEGMENTS
    .map(seg => ({ ...seg, hours: currents[seg.key] }))
    .filter(seg => seg.hours > 1e-6);
  const basis = parts.reduce((s, p) => s + p.hours, 0);
  const max = currents.maxCurrentKn !== undefined && currents.maxCurrentKn > 0
    ? currents.maxCurrentKn.toFixed(1) + " kn"
    : "";
  const oppose = currents.maxOpposingKn !== undefined && currents.maxOpposingKn > 0
    ? currents.maxOpposingKn.toFixed(1) + " kn vs wind"
    : "";
  const center: string[] = [];
  if (max) {
    center.push(max);
    center.push(oppose || "max");
  } else if (oppose) {
    center.push(oppose.replace(" vs wind", ""), "against wind");
  } else if (basis > 0) {
    center.push("100%");
  }
  appendChart(doc, host, {
    title: "Current",
    aria: "Current · " + (max ? "max " + max : "max unknown") +
      (oppose ? ", " + oppose : ", no wind-against-current sample") +
      ". Head " + formatMixPercent(currents.headH, basis) + ", tail " + formatMixPercent(currents.tailH, basis) +
      ", cross " + formatMixPercent(currents.crossH, basis) + ".",
    parts,
    center,
    emptyLegend: parts.length ? undefined : (max || oppose || "Current samples unavailable"),
    mapMode: "current",
    mapHooks,
  });
}

function appendComfort(doc: Document, host: HTMLElement, comfort: ComfortScoreResult, mapLibre: boolean) {
  const block = doc.createElement("div");
  block.className = "wz-comfort";
  const label = doc.createElement("p");
  label.className = "wz-comfort-label";
  label.textContent = "Comfort";
  const value = doc.createElement("p");
  value.className = "wz-comfort-value";
  if (comfort.status === "scored") {
    value.setAttribute("data-score", String(comfort.score));
    value.textContent = comfort.score + " / 5";
    const meta = doc.createElement("p");
    meta.className = "wz-comfort-meta";
    meta.textContent = Math.round(comfort.coverage * 100) + "% coverage · HR38 profile";
    block.append(label, value, meta);
    if (comfort.drivers.length) {
      const drivers = doc.createElement("p");
      drivers.className = "wz-comfort-drivers";
      drivers.textContent = comfort.drivers.join(" · ");
      block.append(drivers);
    }
  } else {
    value.classList.add("wz-comfort-insufficient");
    value.textContent = "Insufficient data";
    const meta = doc.createElement("p");
    meta.className = "wz-comfort-meta";
    meta.textContent = comfort.reason;
    block.append(label, value, meta);
  }
  const note = doc.createElement("p");
  note.className = "wz-comfort-note";
  note.textContent = mapLibre ? "Advisory only · Gusts excluded from comfort score." : "Advisory only · gusts not in forecast yet";
  block.append(note);
  host.append(block);
}

function appendDetails(doc: Document, host: HTMLElement, card: ResultCard, advisory: Advisory | undefined, mapHooks: MapColorHooks, gusts?: string | HTMLElement, mapLibre = false) {
  const article = doc.createElement("article");
  article.className = "wz-option wz-selected";
  article.setAttribute("data-option", card.id);
  const title = doc.createElement("h3");
  title.textContent = card.label;
  const body = doc.createElement("p");
  body.textContent = cardSummary(card);
  article.append(title, body);
  if (typeof gusts === "string") {
    const panel = doc.createElement("div");
    panel.innerHTML = gusts;
    article.append(panel);
  } else if (gusts) article.append(gusts);
  if (card.comfort) appendComfort(doc, article, card.comfort, mapLibre);
  if (card.mix) appendSailChart(doc, article, card.mix, mapHooks);
  if (card.waves) appendWaveChart(doc, article, card.waves, mapHooks);
  if (card.waveHeights) appendWaveHeightChart(doc, article, card.waveHeights, mapHooks);
  if (card.winds) appendWindChart(doc, article, card.winds, mapHooks, !!gusts);
  if (card.currents) appendCurrentChart(doc, article, card.currents, mapHooks);
  const weatherLine = cardWeather(card);
  if (weatherLine) {
    const weather = doc.createElement("p");
    weather.className = "wz-pass-weather";
    weather.textContent = weatherLine;
    article.append(weather);
  }
  if (advisory) {
    const index = advisory.advisory === "exceeded"
      ? Math.max(0, advisory.options.findIndex((_, i) => card.id === "review-" + i))
      : 0;
    appendAdvisory(doc, article, advisory, index);
  }
  host.append(article);
}

export type ResultsDeps = OptionsMapDeps & {
  now: () => number;
  fetch: typeof fetch;
  download: typeof downloadBatch;
  plan: typeof planWithAdvisories;
  compare: typeof compareDepartures;
  /** Override step-3 map (MapLibre parallel planner). Default: SVG `wizardOptionsMap`. */
  createOptionsMap?: (doc: Document, deps: OptionsMapDeps) => OptionsMapHandle;
};

export const defaultResultsDeps = (): ResultsDeps => ({
  now: () => Date.now(),
  fetch: globalThis.fetch.bind(globalThis),
  download: downloadBatch,
  plan: planWithAdvisories,
  compare: compareDepartures,
  loadLand: view => coastline(view),
});

export type RunArgs = {
  grid: Corridor;
  settings: Settings;
};

type ProgressPhase = "idle" | "weather" | "route";

/** Step 3: download forecast if needed, call planWithAdvisories, show option cards + options map. */
export function renderResultsStep(doc: Document, deps: ResultsDeps = defaultResultsDeps(), mapLibre?: { bench?: MapLibreBench; weather?: WeatherLoader }) {
  const simulated = mapLibre?.bench && benchWeather(doc, mapLibre.bench);
  const ordinary = !!mapLibre && !mapLibre.bench;
  // Production ordinary MapLibre uses the gated planner loader. Tests may inject a loader.
  const loadWeather: WeatherLoader | undefined = ordinary
    ? mapLibre.weather ?? createPlannerWeather(doc, { download: deps.download, fetch: deps.fetch, now: deps.now })
    : undefined;
  let snapshot: BenchSnapshot | undefined;
  let windAt: WindAt | undefined;
  /** The forecast the shown routes were planned with. Read by the animated map layer only. */
  let planned: Forecast[] | undefined;
  let plannerWeather: PlannerWeather | undefined;
  let replay: Context | undefined;
  let midnight = NaN;
  const routes = new Map<string, Route>();
  function ordinaryReport(id: string): GustReport {
    if (!plannerWeather) return { kind: "unavailable", reason: "missing" };
    if (!plannerWeather.forecasts.length) {
      try {
        const report = plannerWeather.report(undefined, undefined, Number.isFinite(midnight) ? midnight : 0, deps.now());
        return report.kind === "unavailable" ? report : { kind: "unavailable", reason: "offline" };
      } catch {
        return { kind: "unavailable", reason: "offline" };
      }
    }
    if (!replay) return { kind: "unavailable", reason: "unsupported" };
    try {
      return plannerWeather.report(routes.get(id), replay, midnight, deps.now());
    } catch {
      return { kind: "unavailable", reason: "unsupported" };
    }
  }
  function gusts(id: string, report?: GustReport) {
    if (!mapLibre || !needsWeather) return;
    if (simulated) {
      if (!replay) return '<p class="gust-advisory">Gusts unavailable · Replay requires an individual forecast passage with complete route data.</p>';
      return selectedGusts(routes.get(id), replay, midnight, snapshot, deps.now());
    }
    return report && renderGustReport(doc, report, deps.now());
  }
  let summary: (ResultsSummary & { advisory?: Advisory }) | undefined;
  let statusText = "";
  let busy = false;
  let progressPhase: ProgressPhase = "idle";
  let needsWeather = false;
  let abort: AbortController | undefined;
  let token = 0;
  let mapColorMode: MapPaintMode | undefined;
  let showWindBarbs = false;
  let showWaveMarks = false;
  const listeners: (() => void)[] = [];

  const root = doc.createElement("section");
  root.className = "wz-step wz-step3";
  root.setAttribute("data-step", "3");
  root.setAttribute("aria-labelledby", "wz-s3-title");
  root.innerHTML =
    '<h2 id="wz-s3-title" class="wz-step-title" tabindex="-1">Route options</h2>' +
    '<p class="wz-recap"></p>' +
    '<p class="wz-defaults"></p>' +
    '<p class="wz-source"></p>' +
    '<div class="wz-progress" hidden>' +
    '<div class="wz-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Working">' +
    '<div class="wz-progress-pulse"></div></div>' +
    '<ol class="wz-progress-phases">' +
    '<li data-phase="weather">Weather data</li>' +
    '<li data-phase="route">Route calculation</li>' +
    "</ol></div>" +
    '<p class="wz-status wz-s3-status" role="status"></p>' +
    '<div class="wz-s3-tools">' +
    '<button type="button" class="wz-compare-open" disabled>Compare options</button>' +
    "</div>" +
    '<div class="wz-s3-main">' +
    '<div class="wz-s3-body">' +
    '<div class="wz-s3-map-host" hidden></div>' +
    '<div class="wz-s3-list">' +
    '<div class="wz-options"></div>' +
    '<p class="wz-empty" hidden></p>' +
    '<p class="wz-diag" hidden></p>' +
    '<p class="wz-polar" hidden></p>' +
    '<p class="wz-horizon" hidden></p>' +
    '<p class="wz-note">Advisory only · Never use for navigation. Depths and restrictions are unavailable.</p>' +
    "</div></div></div>";

  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const options = $(".wz-options");
  const empty = $(".wz-empty");
  const status = $(".wz-s3-status");
  const progress = $(".wz-progress");
  const progressBar = $(".wz-progress-bar");
  const mapHost = $(".wz-s3-map-host");
  const main = $(".wz-s3-main");
  if (simulated || ordinary) $(".wz-s3-tools").prepend($(".wz-source"));
  const compareOpen = $<HTMLButtonElement>(".wz-compare-open");
  const optionsMap = (deps.createOptionsMap ?? wizardOptionsMap)(doc, deps);
  mapHost.append(optionsMap.element);
  const overlayBar = doc.createElement("div");
  overlayBar.className = "wz-map-overlays";
  overlayBar.setAttribute("role", "toolbar");
  overlayBar.setAttribute("aria-label", "Map colour, wind and wave overlays");
  optionsMap.element.append(overlayBar);
  const animation = weatherAnimation(doc, optionsMap.weather, deps.now, layer => {
    // Moving weather replaces the arrows. They come back with it off, and can be switched on by hand.
    showWindBarbs = showWaveMarks = false;
    if (layer === "off") enableDefaultWeatherOverlays();
    paint();
  });
  if (optionsMap.weather) {
    optionsMap.element.append(animation.element);
    optionsMap.element.classList.add("wz-has-av");
    const Resize = (doc.defaultView as unknown as { ResizeObserver?: typeof ResizeObserver } | null)?.ResizeObserver;
    if (Resize) new Resize(() => optionsMap.element.style.setProperty("--av-h", animation.element.offsetHeight + "px")).observe(animation.element);
  }
  const compare = renderCompareView(doc);
  root.append(compare);

  function selectCard(id: string) {
    if (!summary?.cards.some(c => c.id === id)) return;
    if (summary.cards.find(c => c.selected)?.id === id) return;
    summary = {
      ...summary,
      cards: summary.cards.map(c => ({ ...c, selected: c.id === id })),
    };
    const next = summary.cards.find(c => c.id === id);
    if (mapColorMode && !segmentsForMode(next?.mapPaint, mapColorMode).length) mapColorMode = undefined;
    if (showWindBarbs && !(next?.mapPaint?.windBarbs.length)) showWindBarbs = false;
    if (showWaveMarks && !(next?.mapPaint?.waveMarks.length)) showWaveMarks = false;
    compare.setCards(summary.cards, mapLibre ? windAt : undefined);
    paint();
    listeners.forEach(l => l());
  }

  function closeCompare() {
    compare.hide();
    paint();
  }

  function openCompare() {
    if (!canCompareOptions(summary?.cards)) return;
    compare.setCards(summary!.cards, mapLibre ? windAt : undefined);
    compare.show();
    paint();
  }

  compare.onSelect(selectCard);
  compare.onClose(closeCompare);
  compareOpen.addEventListener("click", openCompare);

  function toggleMapColor(mode: MapPaintMode) {
    mapColorMode = mapColorMode === mode ? undefined : mode;
    paint();
    listeners.forEach(l => l());
  }

  function toggleWindBarbs() {
    showWindBarbs = !showWindBarbs;
    paint();
    listeners.forEach(l => l());
  }

  function toggleWaveMarks() {
    showWaveMarks = !showWaveMarks;
    paint();
    listeners.forEach(l => l());
  }

  /** When weather map paint first arrives, turn wind + wave arrows on (user can still hide). */
  function enableDefaultWeatherOverlays() {
    for (const option of summary?.cards ?? []) {
      const sample = option.windowGusts;
      if (!sample) continue;
      if (option.winds) option.winds.peakGustKn = sample.peakKn;
      for (const arrow of option.mapPaint?.windBarbs ?? []) {
        const gust = arrow.legIndex === undefined ? undefined : sample.legs?.[arrow.legIndex];
        arrow.gustKn = gust?.kn;
        arrow.gustEndUtc = gust?.endUtc;
      }
    }
    const card = summary?.cards.find(c => c.selected) ?? summary?.cards[0];
    const paint = card?.mapPaint;
    if (!paint || animation.layer !== "off") return;
    if (paint.windBarbs.length) showWindBarbs = true;
    if (paint.waveMarks.length) showWaveMarks = true;
  }

  function applyMapOverlays(card: ResultCard | undefined) {
    if (!card?.mapPaint || !mapColorMode) {
      optionsMap.setColoring(undefined);
    } else {
      const segments = segmentsForMode(card.mapPaint, mapColorMode);
      if (!segments.length) {
        optionsMap.setColoring(undefined);
      } else {
        optionsMap.setColoring({
          label: mapModeLabel(mapColorMode),
          segments,
          manoeuvres: mapColorMode === "sail" ? card.mapPaint.manoeuvres : undefined,
        });
      }
    }
    const barbs = showWindBarbs && card?.mapPaint?.windBarbs.length
      ? card.mapPaint.windBarbs
      : undefined;
    optionsMap.setWindBarbs(barbs);
    const ripples = showWaveMarks && card?.mapPaint?.waveMarks.length
      ? card.mapPaint.waveMarks
      : undefined;
    optionsMap.setWaveMarks(ripples);
  }

  const OVERLAY_MODES: { mode: MapPaintMode; label: string }[] = [
    { mode: "sail", label: "Point of sail" },
    { mode: "waves", label: "Wave dir" },
    { mode: "waveHeight", label: "Wave height" },
    { mode: "wind", label: "Wind" },
    { mode: "current", label: "Current" },
  ];

  function syncOverlayBar(card: ResultCard | undefined) {
    overlayBar.replaceChildren();
    const paint = card?.mapPaint;
    for (const item of OVERLAY_MODES) {
      const available = segmentsForMode(paint, item.mode).length > 0;
      const on = mapColorMode === item.mode;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "wz-overlay-toggle" + (on ? " wz-overlay-toggle-on" : "");
      btn.disabled = !available;
      btn.setAttribute("aria-pressed", String(on));
      btn.setAttribute("aria-label", (on ? "Hide " : "Show ") + mapModeLabel(item.mode) + " on map");
      btn.textContent = item.label;
      btn.addEventListener("click", () => toggleMapColor(item.mode));
      overlayBar.append(btn);
    }
    const barbsAvailable = (paint?.windBarbs.length ?? 0) > 0;
    const barbBtn = doc.createElement("button");
    barbBtn.type = "button";
    barbBtn.className = "wz-overlay-toggle wz-overlay-barbs" + (showWindBarbs ? " wz-overlay-toggle-on" : "");
    barbBtn.disabled = !barbsAvailable;
    barbBtn.setAttribute("aria-pressed", String(showWindBarbs));
    barbBtn.setAttribute("aria-label", showWindBarbs ? "Hide wind arrows on map" : "Show wind arrows on map");
    barbBtn.textContent = "Wind arrows";
    barbBtn.addEventListener("click", () => toggleWindBarbs());
    overlayBar.append(barbBtn);
    const wavesAvailable = (paint?.waveMarks.length ?? 0) > 0;
    const waveBtn = doc.createElement("button");
    waveBtn.type = "button";
    waveBtn.className = "wz-overlay-toggle wz-overlay-waves" + (showWaveMarks ? " wz-overlay-toggle-on" : "");
    waveBtn.disabled = !wavesAvailable;
    waveBtn.setAttribute("aria-pressed", String(showWaveMarks));
    waveBtn.setAttribute("aria-label", showWaveMarks ? "Hide wave height marks on map" : "Show wave height marks on map");
    waveBtn.textContent = "Wave arrows";
    waveBtn.addEventListener("click", () => toggleWaveMarks());
    overlayBar.append(waveBtn);
  }

  optionsMap.onSelect(selectCard);

  function paintProgress() {
    progress.hidden = !busy;
    root.setAttribute("aria-busy", String(busy));
    progressBar.setAttribute("aria-valuetext", statusText || (busy ? "Working" : "Idle"));
    progress.classList.toggle("wz-progress-weather", needsWeather);
    for (const li of progress.querySelectorAll<HTMLElement>("[data-phase]")) {
      const phase = li.dataset.phase as "weather" | "route";
      const skipWeather = phase === "weather" && !needsWeather;
      li.hidden = skipWeather;
      let state: "pending" | "current" | "done" = "pending";
      if (skipWeather || progressPhase === "idle") state = "pending";
      else if (progressPhase === phase) state = "current";
      else if (phase === "weather" && progressPhase === "route") state = "done";
      li.dataset.state = state;
      if (state === "current") li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    }
  }

  function paint() {
    status.textContent = statusText;
    status.hidden = !statusText;
    status.classList.toggle("wz-bad", !!statusText && !busy && !summary?.cards.length);
    status.classList.toggle("wz-working", busy);
    paintProgress();
    $(".wz-defaults").textContent = summary?.defaultsNote ?? "";
    const selected = summary?.cards.find(c => c.selected) ?? summary?.cards[0];
    const report = ordinary && selected && needsWeather && (!selected.windowGusts || replay) ? ordinaryReport(selected.id) : undefined;
    $(".wz-source").textContent = simulated && needsWeather
      ? "Simulated bench · Synthetic weather only. " + (snapshot?.note ?? "")
      : ordinary && needsWeather && plannerWeather
        ? plannerWeatherNote(plannerWeather.source, summary?.sourceNote ?? "",
          selected?.windowGusts?.days !== 5 && (report?.kind === "forecast" || selected?.windowGusts?.peakKn !== undefined))
        : summary?.sourceNote ?? "";
    const polar = $(".wz-polar");
    polar.hidden = !summary?.polarNote;
    polar.textContent = summary?.polarNote ?? "";
    const horizon = $(".wz-horizon");
    horizon.hidden = !summary?.horizonUtc;
    horizon.textContent = summary?.horizonUtc ? "Forecast usable until " + summary.horizonUtc.slice(0, 16).replace("T", " ") + " UTC." : "";
    empty.hidden = !summary?.emptyReason;
    empty.textContent = summary?.emptyReason ?? "";
    const diag = $(".wz-diag");
    diag.hidden = !summary?.diagNote;
    diag.textContent = summary?.diagNote ?? "";
    options.replaceChildren();
    if (selected) {
      const advisory = selected.windowGusts ? renderWindowGusts(doc, selected.windowGusts) : gusts(selected.id, report);
      if (selected.windowGusts && report?.kind === "forecast" && advisory && typeof advisory !== "string") {
        const details = doc.createElement("details");
        const title = doc.createElement("summary");
        title.textContent = "Two-day gust scenario replay";
        details.append(title, renderGustReport(doc, report, deps.now()));
        advisory.append(details);
      }
      appendDetails(doc, options, selected, summary?.advisory, {
        mode: mapColorMode,
        toggle: toggleMapColor,
        paint: selected.mapPaint,
        showWindBarbs,
        toggleWindBarbs,
        showWaveMarks,
        toggleWaveMarks,
      }, advisory, !!mapLibre);
      if (mapLibre && selected.sailplanLegs) options.append(renderSailplans(doc, selected, windAt));
    }

    const tracks = (summary?.cards ?? [])
      .filter(c => (c.positions?.length ?? 0) >= 2)
      .map(c => ({
        id: c.id,
        label: c.label,
        positions: c.positions!,
        selected: c.selected,
      }));
    const showMap = tracks.length > 0;
    mapHost.hidden = !showMap;
    if (showMap) {
      // setTracks remounts MapLibre hosts when geometry arrives (not during weather download).
      optionsMap.setTracks(tracks);
      optionsMap.remeasure();
      applyMapOverlays(selected);
      syncOverlayBar(selected);
      animation.set(selected, planned);
    } else {
      animation.set(undefined, undefined);
      optionsMap.setTracks([]);
      optionsMap.setColoring(undefined);
      optionsMap.setWindBarbs(undefined);
      optionsMap.setWaveMarks(undefined);
      overlayBar.replaceChildren();
    }

    const comparable = canCompareOptions(summary?.cards);
    compareOpen.disabled = !comparable || busy;
    compareOpen.title = comparable
      ? "Open a side-by-side comparison of all route options"
      : "Need at least two route options to compare";
    if (summary?.cards) compare.setCards(summary.cards, mapLibre ? windAt : undefined);
    if (!comparable && compare.open) {
      compare.hide();
    }
    main.hidden = compare.open;
    compareOpen.hidden = compare.open;
  }

  function setStatus(text: string) {
    statusText = text;
    paint();
    listeners.forEach(l => l());
  }

  function setPhase(phase: ProgressPhase, text: string) {
    progressPhase = phase;
    setStatus(text);
  }

  async function run(args: RunArgs) {
    abort?.abort();
    const mine = ++token;
    busy = false;
    progressPhase = "idle";
    routes.clear();
    snapshot = plannerWeather = replay = windAt = planned = undefined;
    animation.set(undefined, undefined);
    if (!corridorReady(args.grid)) {
      summary = undefined;
      setStatus("Create a covered route on step 1 before calculating options.");
      return;
    }
    abort = new AbortController();
    const signal = abort.signal;
    busy = true;
    summary = undefined;
    mapColorMode = undefined;
    showWindBarbs = false;
    showWaveMarks = false;
    needsWeather = !!args.settings.weather;
    progressPhase = "idle";
    if (compare.open) closeCompare();
    setStatus("Preparing…");

    const windLimit = parseMaxWind(args.settings.maxWindKn) ?? OPEN_WIND_LIMIT_KN;
    const waveLimit = parseMaxWave(args.settings.maxWaveM) ?? OPEN_WAVE_LIMIT_M;
    const mapped = toEngineOptions(args.settings, {
      now: deps.now(),
      motorKn: PROTOTYPE_SPEED_KN,
      windLimit,
      waveLimit,
    });
    if (!mapped.ok) {
      busy = false;
      progressPhase = "idle";
      setStatus([
        mapped.errors.time, mapped.errors.minSailingKn,
        mapped.errors.maxWindKn, mapped.errors.maxWaveM, mapped.errors.minWavePeriodS,
      ].filter(Boolean).join(" "));
      return;
    }

    needsWeather = mapped.options.request.weather === "forecast";
    let batch: Forecast[] | undefined;
    try {
      if (needsWeather) {
        setPhase("weather", mapLibre?.weather ? "Checking route weather…" : args.settings.currents
          ? "Downloading wind, waves and currents…"
          : "Downloading wind and waves…" + (args.settings.ensemble ? " Including ensemble members…" : ""));
        const points = samplingPoints(args.grid.position);
        try {
          if (simulated) {
            const downloaded = await simulated(points, mapped.options.forecast.includeCurrents,
              mapped.options.forecast.includeEnsemble, signal);
            if (mine !== token || signal.aborted) return;
            snapshot = downloaded;
            batch = downloaded.forecasts;
          } else if (loadWeather) {
            const downloaded = await loadWeather(points, mapped.options.forecast.includeCurrents,
              mapped.options.forecast.includeEnsemble, signal, mapped.options.search === "window");
            if (mine !== token || signal.aborted) return;
            plannerWeather = downloaded;
            batch = downloaded.forecasts.length ? downloaded.forecasts : undefined;
          } else {
            const downloaded = await deps.download(
              points, deps.fetch, deps.now, true,
              mapped.options.forecast.includeCurrents,
              mapped.options.forecast.includeEnsemble,
              mapped.options.forecast.days, true,
            );
            if (mine !== token || signal.aborted) return;
            batch = downloaded.forecasts;
          }
        } catch {
          if (mine !== token || signal.aborted) return;
          // Preserve the checked track even when the network or provider fails.
          batch = undefined;
        }
        if (mapLibre?.weather && !batch?.length && (!plannerWeather || plannerWeather.diagnostic)) {
          busy = false;
          progressPhase = "idle";
          setStatus(plannerWeather?.diagnostic ?? "Weather unavailable. Try downloading again or turn off weather routing for a timing estimate.");
          return;
        }
        windAt = batch?.length ? forecastWind(batch) : undefined;
        planned = batch;
        setPhase("route", "Calculating route options…");
      } else {
        setPhase("route", "Calculating timing…");
      }

      const draft = mapped.options.request;
      const request: ScheduleRequest | undefined = draft.weather === "forecast" && !batch?.length ? {
        weather: "forecast",
        departure: draft.departure, arrival: draft.arrival, window: draft.window,
        windLimit, waveLimit,
        propulsion: { kind: "fixed", motorKn: PROTOTYPE_SPEED_KN },
        ...(draft.minWavePeriodS !== undefined ? { minWavePeriodS: draft.minWavePeriodS } : {}),
        ...(draft.noNightSailing ? { noNightSailing: true } : {}),
        ...(draft.noNightArrival ? { noNightArrival: true } : {}),
      } : toScheduleRequest(mapped.options, {
        speed: PROTOTYPE_SPEED_KN,
        motorKn: PROTOTYPE_SPEED_KN,
        windLimit,
        waveLimit,
        batch,
      });
      if (!request) {
        busy = false;
        progressPhase = "idle";
        setStatus("Missing speed for the schedule draft. This prototype should supply it automatically.");
        return;
      }
      const withSignal: ScheduleRequest = { ...request, signal, now: deps.now() };
      const limitsExtras = {
        speedKn: PROTOTYPE_SPEED_KN,
        windLimitKn: windLimit,
        waveLimitM: waveLimit,
        limitsOpen: false as const,
        includeCurrents: args.settings.currents,
        grid: args.grid,
      };

      if (mapped.options.search === "window" && withSignal.weather === "forecast" && withSignal.window && batch?.length) {
        setPhase("route", "Comparing leave times in the window…");
        const compared = await deps.compare(args.grid, {
          ...withSignal,
          window: withSignal.window,
          stepMinutes: draft.stepMinutes,
          onProgress(done, total) {
            if (mine === token && !signal.aborted)
              setPhase("route", "Forecast loaded · checked " + done + " of " + total + " departure times…");
          },
          signal,
          now: deps.now(),
        });
        if (mine !== token || signal.aborted) return;
        const windowSummary = summarizeDepartureWindow(compared, limitsExtras);
        const sample = plannerWeather?.windowGusts;
        if (sample && compared.status === "compared") {
          const now = deps.now();
          for (const [i, { option }] of compared.highlights.entries()) {
            windowSummary.cards[i].windowGusts = sample(option.route, args.grid.position, Date.parse(option.midnightUtc), now);
          }
        }
        const preview = mapLibre?.weather && compared.status === "unavailable" ? compared.preview : undefined;
        if (preview && (preview.advisory === "exceeded" || preview.wind !== null || preview.wave !== null)) {
          const review = advisorySummary(preview);
          summary = { ...windowSummary, ...ensureSelection(review), advisory: preview,
            sourceNote: windowSummary.sourceNote + " " + review.sourceNote,
            cards: review.cards.map((card, i) => ({ ...card, selected: i === 0,
              windowGusts: sample && preview.advisory === "exceeded"
                ? sample(preview.options[i].route, args.grid.position, Date.parse(preview.departureUtc.slice(0, 10) + "T00:00:00Z"), deps.now())
                : sample ? { coverage: "No complete forecast route" } : undefined,
              label: "Earliest departure · review only · " + card.label })) };
        } else summary = ensureSelection(windowSummary);
        enableDefaultWeatherOverlays();
        busy = false;
        progressPhase = "idle";
        setStatus(summary.advisory
          ? "No sampled departure met all limits. Earliest departure shown for review only."
          : summary.cards.length
          ? "Compared leave window · " + summary.cards.length + " highlighted option" + (summary.cards.length === 1 ? "" : "s") + "."
          : (summary.emptyReason ?? "No options in this window."));
        return;
      }

      const result = await deps.plan(args.grid, withSignal) as PassageResult | Advisory;
      if (mine !== token || signal.aborted) return;
      if ("advisory" in result) {
        summary = { ...ensureSelection(advisorySummary(result)), advisory: result };
        if (plannerWeather?.windowGusts && result.advisory === "exceeded") {
          const base = Date.parse(result.departureUtc.slice(0, 10) + "T00:00:00Z");
          for (const [i, card] of summary.cards.entries())
            card.windowGusts = plannerWeather.windowGusts(result.options[i].route, args.grid.position, base, deps.now());
        }
        enableDefaultWeatherOverlays();
        busy = false;
        progressPhase = "idle";
        setStatus(result.advisory === "estimate" ? "Route estimate only · review gaps and limits" :
          "Weather limits exceeded · review each option");
        return;
      }
      const highlightRows = result.weatherUsed && typeof result.highlights === "function"
        ? result.highlights(signal)
        : undefined;
      if ((simulated || ordinary) && result.weatherUsed && result.plan.replay?.grid === args.grid) {
        replay = result.plan.replay;
        midnight = Date.parse(result.midnightUtc);
      }
      summary = ensureSelection(summarizePassage(result, {
        bindRoute: replay || plannerWeather?.windowGusts ? (id, route) => routes.set(id, route) : undefined,
        ...limitsExtras,
        includeEnsemble: args.settings.ensemble && !!batch?.[0]?.members,
        highlights: highlightRows,
      }));
      if (plannerWeather?.windowGusts && result.weatherUsed) {
        const base = Date.parse(result.midnightUtc);
        for (const card of summary.cards) {
          const route = routes.get(card.id);
          if (route) card.windowGusts = plannerWeather.windowGusts(route, args.grid.position, base, deps.now());
        }
      }
      if (result.weatherUsed && args.settings.ensemble && !batch?.[0]?.members)
        summary.sourceNote += " Wind ensemble unavailable.";
      enableDefaultWeatherOverlays();
      busy = false;
      progressPhase = "idle";
      setStatus(summary.cards.length
        ? (summary.weatherUsed ? summary.cards.length + " route option" + (summary.cards.length === 1 ? "" : "s") + "." : "Timing estimate ready.")
        : (summary.emptyReason ?? "No options."));
    } catch (error) {
      if (mine !== token) return;
      if (signal.aborted || (error instanceof Error && error.name === "AbortError")) {
        busy = false;
        progressPhase = "idle";
        setStatus("Calculation cancelled.");
        return;
      }
      busy = false;
      progressPhase = "idle";
      summary = undefined;
      setStatus(scheduleErrorText(error));
    }
  }

  function cancel() {
    abort?.abort();
    abort = undefined;
    token++;
    planned = undefined;
    animation.set(undefined, undefined);
    if (simulated || ordinary) {
      routes.clear();
      snapshot = plannerWeather = replay = summary = undefined;
      options.replaceChildren();
      statusText = "";
    }
    busy = false;
    progressPhase = "idle";
    if (compare.open) closeCompare();
    if (simulated || ordinary) paint();
    else paintProgress();
  }

  paint();
  return Object.defineProperties(Object.assign(root, {
    enter(args: RunArgs) {
      $(".wz-recap").textContent = describeSettings(args.settings);
      void run(args);
    },
    cancel,
    onChange(listener: () => void) { listeners.push(listener); },
  }), {
    summary: { get: () => summary },
    status: { get: () => statusText },
    busy: { get: () => busy },
  }) as HTMLElement & {
    summary: ResultsSummary | undefined;
    status: string;
    busy: boolean;
    enter(args: RunArgs): void;
    cancel(): void;
    onChange(l: () => void): void;
  };
}
