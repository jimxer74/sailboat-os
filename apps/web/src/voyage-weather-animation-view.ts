/**
 * Animated weather ribbon for the step 3 map: wind particles, wave crests, both, and a time slider.
 *
 * Display only. It draws on a canvas below the coastline, tracks and labels, makes no requests, and
 * stops when it is hidden, switched off or its forecast expires.
 */
import { hour } from "./ionian-forecast";
import { projector, type MapView } from "./voyage-wizard-map";
import type { WeatherUnderlay } from "./voyage-wizard-options-map";
import { waveHeightColor, windArrowColor } from "./voyage-wizard-results";
import {
  conditionsAt, crestSpacing, heading, particleSpeed, plannedAt, sectionConditions, toward, weatherPassage,
  type Conditions, type TimeMode, type WeatherPassage,
} from "./voyage-weather-animation";

export type WeatherLayer = "off" | "wind" | "waves" | "combined";
type Motion = "full" | "low" | "still";
type XY = { x: number; y: number };
type Quad = [XY, XY, XY, XY];
type Card = Parameters<typeof weatherPassage>[0];

const HALF_WIDTH = 24;
/** Crests per second passing a point. The same everywhere, so crests stay joined as the period changes. */
const CREST_RATE = .4;
const WIND_TICKS = [0, 7, 12, 18, 25, 34];
const WAVE_TICKS = [0, .5, 1, 1.5, 2, 2.8];
const LAYERS: { id: WeatherLayer; label: string; title: string }[] = [
  { id: "off", label: "Arrows", title: "Still wind and wave arrows" },
  { id: "wind", label: "Wind", title: "Moving wind along the route" },
  { id: "waves", label: "Waves", title: "Moving wave crests along the route" },
  { id: "combined", label: "Wind + waves", title: "Moving wind over wave crests" },
];

const two = (n: number) => String(n).padStart(2, "0");
const utc = (ms: number) => {
  const d = new Date(ms);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()] + " " + d.getUTCDate() + " " +
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()] + " " +
    two(d.getUTCHours()) + ":" + two(d.getUTCMinutes()) + " UTC";
};
const local = (ms: number) => { const d = new Date(ms); return two(d.getHours()) + ":" + two(d.getMinutes()) + " local"; };
const deg = (v: number) => two(Math.round(v) % 360).padStart(3, "0") + "°T";

export function windText(c: Conditions) {
  if (c.windKn === null) return "Wind unknown";
  return "Wind " + c.windKn.toFixed(0) + " kn " + (c.windFromDeg === null ? "(direction unknown)" : "from " + deg(c.windFromDeg)) +
    (c.gust ? " · gusts up to " + c.gust.kn.toFixed(0) + " kn in the hour ending " + utc(c.gust.endMs).slice(-9) : " · gusts unknown");
}
export function waveText(c: Conditions) {
  if (c.waveM === null) return "Waves unknown";
  return "Waves " + c.waveM.toFixed(1) + " m " + (c.waveFromDeg === null ? "(direction unknown)" : "from " + deg(c.waveFromDeg)) +
    " · period " + (c.periodS === null ? "unknown" : c.periodS.toFixed(0) + " s");
}

const turn = (a: XY, b: XY) => a.x * b.x + a.y * b.y;
/** Sharper than about 35°: square ends and a round corner, because a shared edge would fold over. */
const SHARP = .82;

/** Outline of each section as a four-sided piece. Neighbours share an edge except at a sharp turn. */
export function ribbon(line: XY[], half = HALF_WIDTH): { quads: Quad[]; corners: number[] } {
  const unit = (a: XY, b: XY) => { const l = Math.hypot(b.x - a.x, b.y - a.y); return l > 1e-6 ? { x: (b.x - a.x) / l, y: (b.y - a.y) / l } : null; };
  const dirs = line.slice(1).map((p, i) => unit(line[i], p));
  let last: XY = dirs.find(d => d) ?? { x: 1, y: 0 };
  const along = dirs.map(d => (last = d ?? last));
  const corners: number[] = [];
  for (let i = 1; i < along.length; i++) if (turn(along[i - 1], along[i]) < SHARP) corners.push(i);
  const edge = (i: number, own: XY, other: XY | undefined): [XY, XY] => {
    const next = other && turn(own, other) >= SHARP ? other : own, p = line[i];
    const n = { x: -(own.y + next.y), y: own.x + next.x }, l = Math.hypot(n.x, n.y);
    const reach = half * 2 / (l * l);
    return [{ x: p.x + n.x * reach, y: p.y + n.y * reach }, { x: p.x - n.x * reach, y: p.y - n.y * reach }];
  };
  const quads = along.map((d, i): Quad => {
    const [a, b] = edge(i, d, along[i - 1]), [c, e] = edge(i + 1, d, along[i + 1]);
    return [a, c, e, b];
  });
  return { quads, corners };
}

/** Crest lines inside one piece: where the phase passes a whole number. phase(p) = base + (p − origin)·dir / spacing. */
export function crestLines(quad: Quad, origin: XY, dir: XY, spacing: number, base: number): [XY, XY][] {
  const phase = quad.map(p => base + ((p.x - origin.x) * dir.x + (p.y - origin.y) * dir.y) / spacing);
  const lines: [XY, XY][] = [];
  const to = Math.floor(Math.max(...phase));
  for (let n = Math.ceil(Math.min(...phase)); n <= to && lines.length < 600; n++) {
    const cut: XY[] = [];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, a = phase[i] - n, b = phase[j] - n;
      if ((a < 0) === (b < 0)) continue;
      const f = a / (a - b);
      cut.push({ x: quad[i].x + (quad[j].x - quad[i].x) * f, y: quad[i].y + (quad[j].y - quad[i].y) * f });
    }
    if (cut.length === 2) lines.push([cut[0], cut[1]]);
  }
  return lines;
}

type Particle = { i: number; x: number; y: number; age: number; life: number };

export function weatherAnimation(doc: Document, map: WeatherUnderlay | undefined, now: () => number, onLayer: (layer: WeatherLayer) => void) {
  const win = doc.defaultView;
  const reduced = !!win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const root = doc.createElement("div");
  root.className = "wz-av";
  root.hidden = true;
  root.innerHTML =
    '<div class="wz-av-row"><div class="wz-av-layers" role="group" aria-label="Weather shown on the map">' +
    LAYERS.map(l => '<button type="button" data-layer="' + l.id + '" title="' + l.title + '" aria-pressed="' + (l.id === "off") + '">' + l.label + "</button>").join("") +
    '</div><span class="wz-av-more"><label>Motion <select class="wz-av-motion"><option value="full">Normal</option><option value="low">Low power</option><option value="still">Still</option></select></label>' +
    '<label>Colour <input class="wz-av-opacity" type="range" min="20" max="100" step="10" value="70" aria-label="Colour strength"></label></span></div>' +
    '<p class="wz-av-why" hidden></p>' +
    '<div class="wz-av-body" hidden>' +
    '<div class="wz-av-row"><label class="wz-av-mode-label">Show <select class="wz-av-mode"><option value="encounter">weather when you get there</option><option value="forecast">one time everywhere</option></select></label>' +
    '<button type="button" class="wz-av-play" aria-label="Play">▶</button>' +
    '<button type="button" class="wz-av-back" aria-label="One hour earlier">−1 h</button>' +
    '<input class="wz-av-time" type="range" min="0" step="5" aria-label="Forecast time">' +
    '<button type="button" class="wz-av-next" aria-label="One hour later">+1 h</button>' +
    '<label>Speed <select class="wz-av-speed"><option value="0.25">15 min/s</option><option value="1" selected>1 h/s</option><option value="3">3 h/s</option></select></label></div>' +
    '<p class="wz-av-when"></p><p class="wz-av-values"></p>' +
    '<div class="wz-av-legend"></div><p class="wz-av-note"></p></div>';
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const why = $(".wz-av-why"), body = $(".wz-av-body"), play = $<HTMLButtonElement>(".wz-av-play");
  const slider = $<HTMLInputElement>(".wz-av-time");
  const choose = (s: string, value: string) => { for (const o of root.querySelectorAll(s + " option")) o.toggleAttribute("selected", o.getAttribute("value") === value); };
  const ctx = (() => { try { return map?.canvas.getContext?.("2d") ?? null; } catch { return null; } })();

  let layer: WeatherLayer = "off";
  let motion: Motion = reduced ? "still" : "full";
  if (reduced) choose(".wz-av-motion", "still");
  let opacity = .7, mode: TimeMode = "encounter", speed = 1, playing = false;
  let bound: { legs: unknown; positions: unknown; forecasts: unknown; leave: string } | undefined;
  let passage: WeatherPassage | undefined;
  let clock = 0;
  let conditions: Conditions[] = [], fieldMs = NaN;
  let view: MapView | undefined;
  let line: XY[] = [], quads: Quad[] = [], corners: number[] = [], lengths: number[] = [], shown: boolean[] = [], bases: number[] = [];
  let clip: Path2D | undefined;
  let particles: Particle[] = [];
  let visible = true, raf = 0, lastFrame = 0, lastText = 0, elapsed = 0, cost = 0, scale = 1;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  const active = () => layer !== "off" && !!passage;
  const range = () => mode === "encounter"
    ? { from: passage!.departureMs, to: passage!.arrivalMs }
    : { from: passage!.forecastFromMs, to: passage!.forecastToMs };

  function pause() {
    playing = false;
    play.textContent = "▶";
    play.setAttribute("aria-label", "Play");
  }
  function drop(reason: string) {
    pause();
    passage = undefined;
    conditions = [];
    particles = [];
    if (expiry !== undefined) clearTimeout(expiry);
    expiry = undefined;
    why.textContent = "Moving weather is not available: " + reason;
    refresh();
  }
  function expired() {
    if (!passage || now() < passage.expiresAt) return false;
    drop("the forecast expired.");
    return true;
  }

  function set(card: Card, forecasts: Parameters<typeof weatherPassage>[1]) {
    root.hidden = !map || !card;
    const same = bound && card && bound.legs === card.sailplanLegs && bound.positions === card.positions &&
      bound.forecasts === forecasts && bound.leave === card.leaveUtc;
    if (same) { if (!expired()) refresh(); return; }
    bound = card && { legs: card.sailplanLegs, positions: card.positions, forecasts, leave: card.leaveUtc };
    pause();
    const result = weatherPassage(card, forecasts);
    if (!result.ok) return drop(result.reason);
    passage = result.passage;
    if (expired()) return;
    if (expiry !== undefined) clearTimeout(expiry);
    expiry = setTimeout(expired, passage.expiresAt - now());
    (expiry as { unref?: () => void }).unref?.();
    clock = passage.departureMs;
    fieldMs = NaN;
    rebuild();
    refresh();
  }

  function sample() {
    if (!passage) return;
    const key = mode === "encounter" ? 0 : clock;
    if (fieldMs === key) return;
    fieldMs = key;
    conditions = sectionConditions(passage, mode, clock);
    phases();
    labels();
  }
  /** Continue the crest phase from piece to piece, so crests join along the route. */
  function phases() {
    let base = 0;
    bases = conditions.map((c, i) => {
      const at = base;
      if (c.waveFromDeg !== null && c.periodS !== null && line[i + 1]) {
        const d = heading(toward(c.waveFromDeg));
        base += ((line[i + 1].x - line[i].x) * d.x + (line[i + 1].y - line[i].y) * d.y) / crestSpacing(c.periodS);
      }
      return at;
    });
  }
  function rebuild() {
    if (!passage || !view) return;
    const pr = projector(view), at = (p: { latitude: number; longitude: number }) => ({ x: pr.x(p.longitude), y: pr.y(p.latitude) });
    line = [at(passage.sections[0].from), ...passage.sections.map(s => at(s.to))];
    ({ quads, corners } = ribbon(line));
    lengths = quads.map((_, i) => Math.hypot(line[i + 1].x - line[i].x, line[i + 1].y - line[i].y));
    shown = quads.map(q => Math.max(...q.map(p => p.x)) > 0 && Math.min(...q.map(p => p.x)) < view!.w &&
      Math.max(...q.map(p => p.y)) > 0 && Math.min(...q.map(p => p.y)) < view!.h);
    particles = [];
    clip = undefined;
    const Path = (win as unknown as { Path2D?: typeof Path2D } | null)?.Path2D;
    if (ctx && Path) {
      clip = new Path();
      for (const q of quads) { clip.moveTo(q[0].x, q[0].y); for (const p of q.slice(1)) clip.lineTo(p.x, p.y); clip.closePath(); }
      for (const i of corners) { clip.moveTo(line[i].x + HALF_WIDTH, line[i].y); clip.arc(line[i].x, line[i].y, HALF_WIDTH, 0, 7); }
    }
    phases();
    labels();
  }
  function labels() {
    if (!map) return;
    const marks: Parameters<WeatherUnderlay["setLabels"]>[0] = [];
    const total = lengths.reduce((s, l) => s + l, 0);
    if (active() && conditions.length && total > 0) {
      const count = Math.max(1, Math.min(6, Math.floor(total / 150)));
      let run = 0, next = 0;
      for (const [i, c] of conditions.entries()) {
        run += lengths[i];
        if (run < (next + .5) * total / count) continue;
        next = Math.floor(run / total * count + .5);
        const wind = c.windKn === null ? "wind ?" : c.windKn.toFixed(0) + " kn";
        const waves = c.waveM === null ? "waves ?" : c.waveM.toFixed(1) + " m";
        const s = passage!.sections[i];
        marks.push({ at: s.mid, courseDeg: s.courseDeg, text: layer === "wind" ? wind
          : layer === "waves" ? waves + " · " + (c.periodS === null ? "? s" : c.periodS.toFixed(0) + " s") : wind + " · " + waves });
      }
    }
    map.setLabels(marks, HALF_WIDTH + 14);
  }

  function legend() {
    const bar = (name: string, unit: string, ticks: number[], color: (v: number) => string) => {
      const max = ticks[ticks.length - 1], at = (v: number) => (100 * v / max).toFixed(1) + "%";
      return '<div class="wz-av-scale"><span>' + name + " (" + unit + ')</span><div class="wz-av-bar" style="background:linear-gradient(90deg,' +
        ticks.map(v => color(v) + " " + at(v)).join(",") + ')"></div><div class="wz-av-ticks">' +
        ticks.map((v, i) => '<i style="left:' + at(v) + '">' + v + (i === ticks.length - 1 ? "+" : "") + "</i>").join("") + "</div></div>";
    };
    $(".wz-av-legend").innerHTML = (layer === "wind" ? bar("Sustained wind", "kn", WIND_TICKS, windArrowColor)
      : bar("Wave height", "m", WAVE_TICKS, waveHeightColor)) +
      "<span>" + (layer === "wind" ? "" : "Dark lines: wave crests. Closer together means a shorter period. ") +
      (layer === "waves" ? "" : "White streaks: wind. Faster and longer means stronger. ") + "Grey stripes: unknown.</span>";
  }

  function texts() {
    if (!passage) return;
    const { from, to } = range();
    slider.setAttribute("max", String(Math.round((to - from) / 60000)));
    slider.value = String(Math.round((clock - from) / 60000));
    const planned = plannedAt(passage, clock);
    slider.setAttribute("aria-valuetext", utc(clock));
    $(".wz-av-when").textContent = utc(clock) + " (" + local(clock) + ") · " + (planned
      ? "planned position" + (planned.stationary ? ", turning" : planned.propulsion === "engine" ? ", under engine" : planned.propulsion === "mixed" ? ", partly under engine" : ", under sail")
      : clock < passage.departureMs ? "before planned departure" : "after planned arrival");
    const c = planned && conditionsAt(passage, planned.point, clock);
    $(".wz-av-values").textContent = c ? "At the boat: " + windText(c) + " · " + waveText(c) + "."
      : "The boat is not on the route at this time. Colours show the forecast along the whole route.";
    const part = conditions.some(x => (layer !== "waves" && x.windKn !== null && x.windKn >= .5 && x.windFromDeg === null) ||
      (layer !== "wind" && x.waveM !== null && (x.waveFromDeg === null || x.periodS === null)));
    $(".wz-av-note").textContent = (mode === "encounter"
      ? "Each part of the route shows the forecast for when you plan to be there, so the colours are from different times. "
      : "The whole route shows the forecast for this one time. ") +
      (part ? "Where direction or period is unknown, nothing moves. " : "") +
      "Movement is symbolic. The band shows forecast points near the route, not detail across it. Forecast retrieved " +
      utc(passage.retrieved) + ", model issue time unknown; times between hours are interpolated. Not a sign that the route is safe.";
    map?.setYacht(active() && planned ? { at: planned.point, courseDeg: planned.courseDeg } : undefined);
  }

  function refresh() {
    for (const b of root.querySelectorAll<HTMLButtonElement>("[data-layer]")) {
      b.setAttribute("aria-pressed", String(b.dataset.layer === layer));
      b.disabled = !passage && b.dataset.layer !== "off";
    }
    why.hidden = !!passage;
    body.hidden = !active();
    $(".wz-av-more").hidden = !active();
    if (map) map.canvas.hidden = !active();
    if (active()) {
      sample();
      if (!active()) return;
      legend();
      labels();
      texts();
      draw(0);
      start();
    } else {
      map?.setLabels([], 0);
      map?.setYacht(undefined);
      ctx?.clearRect(0, 0, map!.canvas.width, map!.canvas.height);
    }
  }

  function setClock(ms: number) {
    if (!passage) return;
    const { from, to } = range();
    clock = Math.min(to, Math.max(from, ms));
    sample();
    texts();
    if (!raf) draw(0);
  }

  // ---- Drawing ----

  function spawn(p?: Particle): Particle | undefined {
    const usable = (i: number) => shown[i] && lengths[i] > 0 && conditions[i]?.windKn !== null && (conditions[i].windFromDeg !== null || conditions[i].windKn! < .5);
    let total = 0;
    for (let i = 0; i < quads.length; i++) if (usable(i)) total += lengths[i];
    if (!total) return;
    let pick = Math.random() * total, i = 0;
    for (let n = 0; n < quads.length; n++) { if (!usable(n)) continue; i = n; pick -= lengths[n]; if (pick <= 0) break; }
    const u = Math.random(), v = (Math.random() * 2 - 1) * HALF_WIDTH, a = line[i], b = line[i + 1], l = lengths[i];
    const life = 1.5 + Math.random() * 2.5;
    return Object.assign(p ?? {}, { i, x: a.x + (b.x - a.x) * u - (b.y - a.y) / l * v, y: a.y + (b.y - a.y) * u + (b.x - a.x) / l * v, age: p ? 0 : Math.random() * life, life }) as Particle;
  }
  function move(p: Particle, dt: number) {
    p.age += dt;
    const c = conditions[p.i];
    if (p.age > p.life || !c || c.windKn === null) return void spawn(p);
    if (c.windFromDeg !== null) {
      const d = heading(toward(c.windFromDeg)), s = particleSpeed(c.windKn) * dt;
      p.x += d.x * s;
      p.y += d.y * s;
    }
    const a = line[p.i], b = line[p.i + 1], l = lengths[p.i] || 1;
    const u = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l;
    const v = ((p.y - a.y) * (b.x - a.x) - (p.x - a.x) * (b.y - a.y)) / l;
    if (u < 0) p.i--; else if (u > l) p.i++;
    if (Math.abs(v) > HALF_WIDTH * 1.4 || p.i < 0 || p.i >= quads.length || !shown[p.i] || conditions[p.i].windKn === null ||
        (conditions[p.i].windFromDeg === null && conditions[p.i].windKn! >= .5)) spawn(p);
  }
  const trace = (c: CanvasRenderingContext2D, q: Quad) => { c.moveTo(q[0].x, q[0].y); for (let n = 1; n < 4; n++) c.lineTo(q[n].x, q[n].y); c.closePath(); };

  function draw(dt: number) {
    if (!ctx || !map || !view || !passage || !conditions.length) return;
    const ratio = Math.min(2, win?.devicePixelRatio || 1), w = Math.round(view.w * ratio), h = Math.round(view.h * ratio);
    if (map.canvas.width !== w || map.canvas.height !== h) { map.canvas.width = w; map.canvas.height = h; }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);
    const waves = layer !== "wind", wind = layer !== "waves";
    const unknown: number[] = [];
    const valueAt = (i: number) => (waves ? conditions[i].waveM : conditions[i].windKn);
    const colour = (v: number) => (waves ? waveHeightColor(v) : windArrowColor(v));
    for (const i of corners) {
      const a = valueAt(i - 1), b = valueAt(i);
      if (a === null || b === null) continue;
      ctx.beginPath();
      ctx.arc(line[i].x, line[i].y, HALF_WIDTH, 0, 7);
      ctx.fillStyle = colour(b);
      ctx.fill();
    }
    for (let i = 0; i < quads.length; i++) {
      if (!shown[i]) continue;
      const value = valueAt(i);
      if (value === null) { unknown.push(i); continue; }
      ctx.beginPath();
      trace(ctx, quads[i]);
      ctx.fillStyle = colour(value);
      ctx.fill();
    }
    // Fade once at the end, so parts of a zig-zag that overlap do not turn darker than the legend.
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = "rgba(0,0,0," + opacity + ")";
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.globalCompositeOperation = "source-over";
    // Unknown is striped, so it cannot be read as a colour on the scale.
    ctx.strokeStyle = "rgba(140,140,140,.8)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const i of unknown) for (const [a, b] of crestLines(quads[i], { x: 0, y: 0 }, { x: Math.SQRT1_2, y: Math.SQRT1_2 }, 9, 0)) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    ctx.stroke();

    if (waves) {
      const crests = (shift: number) => {
        ctx.beginPath();
        for (let i = 0; i < quads.length; i++) {
          const c = conditions[i];
          if (!shown[i] || !c.waveM || c.waveFromDeg === null || c.periodS === null) continue;
          const d = heading(toward(c.waveFromDeg)), gap = crestSpacing(c.periodS);
          // Phase falls with time, so each crest line moves the way the waves travel.
          for (const [a, b] of crestLines(quads[i], line[i], d, gap, bases[i] - elapsed * CREST_RATE + shift / gap)) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
        }
        ctx.stroke();
      };
      ctx.lineCap = "round";
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = "rgba(255,255,255,.55)";
      crests(2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(12,32,56,.75)";
      crests(0);
    }
    if (wind) {
      ctx.save();
      if (clip) ctx.clip(clip);
      if (motion === "still") arrows(ctx); else streaks(ctx, dt);
      ctx.restore();
    }
  }
  function twice(c: CanvasRenderingContext2D, path: () => void) {
    c.lineCap = c.lineJoin = "round";
    c.beginPath();
    path();
    c.lineWidth = 4;
    c.strokeStyle = "rgba(10,24,40,.55)";
    c.stroke();
    c.lineWidth = 1.8;
    c.strokeStyle = "rgba(255,255,255,.95)";
    c.stroke();
  }
  function streaks(c: CanvasRenderingContext2D, dt: number) {
    let length = 0;
    lengths.forEach((l, i) => { if (shown[i]) length += Math.min(l, Math.hypot(view!.w, view!.h)); });
    const wanted = Math.round(Math.min(motion === "low" ? 150 : 450, length * HALF_WIDTH * 2 / 700) * scale);
    while (particles.length < wanted) { const p = spawn(); if (!p) break; particles.push(p); }
    particles.length = Math.min(particles.length, wanted);
    for (const p of particles) move(p, dt);
    twice(c, () => {
      for (const p of particles) {
        const at = conditions[p.i];
        if (!at || at.windKn === null) continue;
        const fade = Math.min(1, p.age / .4, (p.life - p.age) / .4);
        const d = at.windFromDeg === null || at.windKn < .5 ? { x: 0, y: 0 } : heading(toward(at.windFromDeg));
        const tail = (5 + at.windKn * .55) * Math.max(0, fade);
        c.moveTo(p.x, p.y);
        c.lineTo(p.x - d.x * tail + .01, p.y - d.y * tail);
      }
    });
  }
  function arrows(c: CanvasRenderingContext2D) {
    twice(c, () => {
      let run = 23, side = 1;
      for (let i = 0; i < quads.length; i++) {
        const at = conditions[i];
        for (; run <= lengths[i]; run += 30) {
          side = -side;
          if (!shown[i] || at.windKn === null || (at.windFromDeg === null && at.windKn >= .5)) continue;
          // Beside the route line, on alternate sides, so the line does not cover them.
          const f = run / lengths[i], off = side * HALF_WIDTH * .55 / lengths[i], dx = line[i + 1].x - line[i].x, dy = line[i + 1].y - line[i].y;
          const x = line[i].x + dx * f - dy * off, y = line[i].y + dy * f + dx * off;
          if (at.windFromDeg === null || at.windKn < .5) { c.moveTo(x, y); c.lineTo(x + .01, y); continue; }
          const d = heading(toward(at.windFromDeg)), r = 5 + Math.min(5, at.windKn * .2);
          c.moveTo(x - d.x * r, y - d.y * r);
          c.lineTo(x + d.x * r, y + d.y * r);
          c.moveTo(x + d.x * (r - 5) - d.y * 4, y + d.y * (r - 5) + d.x * 4);
          c.lineTo(x + d.x * r, y + d.y * r);
          c.lineTo(x + d.x * (r - 5) + d.y * 4, y + d.y * (r - 5) - d.x * 4);
        }
        run -= lengths[i];
      }
    });
  }

  // ---- Clock. The browser pauses it in a hidden tab, and the observer stops it when the map is not on screen. ----

  const running = () => active() && visible && !!map?.canvas.isConnected && (motion !== "still" || playing);
  function start() {
    if (raf || !running() || !win?.requestAnimationFrame) return;
    lastFrame = 0;
    raf = win.requestAnimationFrame(tick);
  }
  function tick(t: number) {
    raf = 0;
    if (!running()) return;
    raf = win!.requestAnimationFrame(tick);
    const gap = motion === "low" ? 80 : 32;
    if (lastFrame && t - lastFrame < gap - 3) return;
    const dt = lastFrame ? Math.min(.12, (t - lastFrame) / 1000) : 0;
    lastFrame = t;
    if (motion !== "still") elapsed += dt;
    if (t - lastText > 1000 && expired()) return;
    if (playing && passage) {
      const { to } = range();
      clock = Math.min(to, clock + dt * speed * hour);
      if (clock >= to) pause();
      if (t - lastText > 150 || clock >= to) { lastText = t; sample(); texts(); }
      else {
        const planned = plannedAt(passage, clock);
        map?.setYacht(planned ? { at: planned.point, courseDeg: planned.courseDeg } : undefined);
      }
    } else if (t - lastText > 1000) lastText = t;
    const began = performance.now();
    draw(dt);
    cost = cost * .9 + (performance.now() - began) * .1;
    // Give way before the page does.
    if (cost > 12 && scale > .3) { scale *= .7; cost = 0; }
    map!.canvas.dataset.drawMs = cost.toFixed(2);
    map!.canvas.dataset.frames = String(Number(map!.canvas.dataset.frames ?? 0) + 1);
  }

  if (map) {
    map.onView(next => { view = next; if (passage) { rebuild(); if (active()) draw(0); } });
    const Observer = (win as unknown as { IntersectionObserver?: typeof IntersectionObserver } | null)?.IntersectionObserver;
    if (Observer) new Observer(entries => { visible = entries[entries.length - 1].isIntersecting; start(); }).observe(map.canvas.parentElement!);
  }

  for (const b of root.querySelectorAll<HTMLButtonElement>("[data-layer]")) b.addEventListener("click", () => setLayer(b.dataset.layer as WeatherLayer));
  function setLayer(next: WeatherLayer) {
    if (next === layer || (next !== "off" && !passage) || expired()) return;
    layer = next;
    if (layer === "off") pause();
    particles = [];
    refresh();
    onLayer(layer);
  }
  $(".wz-av-motion").addEventListener("change", e => { motion = (e.target as HTMLSelectElement).value as Motion; particles = []; draw(0); start(); });
  $(".wz-av-opacity").addEventListener("input", e => { opacity = Number((e.target as HTMLInputElement).value) / 100; if (!raf) draw(0); });
  $(".wz-av-mode").addEventListener("change", e => {
    mode = (e.target as HTMLSelectElement).value as TimeMode;
    pause();
    fieldMs = NaN;
    setClock(clock);
  });
  $(".wz-av-speed").addEventListener("change", e => { speed = Number((e.target as HTMLSelectElement).value) || 1; });
  slider.addEventListener("input", () => { if (passage) { pause(); setClock(range().from + Number(slider.value) * 60000); } });
  const step = (direction: 1 | -1) => () => {
    pause();
    // To the next whole forecast hour, where values are not interpolated.
    setClock(direction > 0 ? Math.floor(clock / hour + 1) * hour : Math.ceil(clock / hour - 1) * hour);
  };
  $(".wz-av-back").addEventListener("click", step(-1));
  $(".wz-av-next").addEventListener("click", step(1));
  play.addEventListener("click", () => {
    if (!active() || expired()) return;
    if (playing) return pause();
    if (clock >= range().to) setClock(range().from);
    playing = true;
    play.textContent = "❚❚";
    play.setAttribute("aria-label", "Pause");
    start();
  });

  return { element: root, set, get layer() { return layer; } };
}
