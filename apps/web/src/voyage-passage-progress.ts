import { GPS_STALE_MS } from "@sailboat/data-quality";
import type { Point } from "./ionian-forecast";
import type { Passage } from "./voyage-saved-passages";

/** Fixed, visible rules. They describe the intended track only and say nothing about hazards. */
export const rules = { offRouteNm: 1, ambiguousNm: .25, separateNm: 1, gapMs: 10 * 60000, maxKn: 15, arrivalNm: .5,
  speedFromMs: 10 * 60000, speedWindowMs: 30 * 60000 };
const hour = 3600000;
const radians = Math.PI / 180;

export type Fix = Point & { at: number };
export type Tracker = {
  /** Last accepted match. */
  last: { alongNm: number; at: number } | null;
  /** Waypoints after departure passed in continuous tracking or confirmed by the skipper. */
  passed: number;
  samples: { at: number; alongNm: number }[];
};
export const emptyTracker = (): Tracker => ({ last: null, passed: 0, samples: [] });
export type Progress = {
  status: "on-route" | "off-route" | "ambiguous" | "no-fix";
  note: string;
  fix: Fix | null;
  offRouteNm: number | null;
  alongNm: number | null; totalNm: number; remainingNm: number | null;
  leg: number | null;
  passed: number;
  /** Set when waypoints were crossed without continuous tracking. The skipper confirms them. */
  toConfirm: number | null;
  /** Actual time minus the planned time at this place. */
  delayMs: number | null;
  /** The remaining plan kept at its planned speeds. */
  eta: number | null;
  speedKn: number | null;
  /** At the progress made over the last half hour. */
  speedEta: number | null;
  nearArrival: boolean;
};

const local = (from: Point, to: Point) => ({
  x: ((to.longitude - from.longitude + 540) % 360 - 180) * 60 * Math.cos((from.latitude + to.latitude) / 2 * radians),
  y: (to.latitude - from.latitude) * 60,
});
export const milesBetween = (a: Point, b: Point) => { const d = local(a, b); return Math.hypot(d.x, d.y); };

const lines = new WeakMap<Passage, ReturnType<typeof build>>();
function build(p: Passage) {
  const at = [0];
  for (let i = 1; i < p.track.length; i++) at.push(at[i - 1] + milesBetween(p.track[i - 1], p.track[i]));
  let from = 0;
  const waypoints = p.waypoints.slice(1).map((w, i, all) => {
    if (i === all.length - 1) return at[at.length - 1];
    const index = p.track.findIndex((t, j) => j >= from && milesBetween(t, w) < .02);
    if (index < 0) return NaN;
    from = index;
    return at[index];
  });
  return { at, total: at[at.length - 1], waypoints };
}
export function line(p: Passage) {
  let found = lines.get(p);
  if (!found) lines.set(p, found = build(p));
  return found;
}

function candidates(p: Passage, fix: Point) {
  const { at } = line(p);
  return p.track.slice(1).map((b, i) => {
    const a = p.track[i], ab = local(a, b), af = local(a, fix), length = ab.x ** 2 + ab.y ** 2;
    const f = length ? Math.max(0, Math.min(1, (af.x * ab.x + af.y * ab.y) / length)) : 0;
    return { leg: i, f, alongNm: at[i] + f * (at[i + 1] - at[i]), crossNm: Math.hypot(af.x - f * ab.x, af.y - f * ab.y) };
  });
}
export const distanceToTrack = (p: Passage, fix: Point) => Math.min(...candidates(p, fix).map(c => c.crossNm));

export function plannedTime(p: Passage, alongNm: number) {
  const { at } = line(p);
  let i = 0;
  while (i < p.legs.length - 1 && alongNm > at[i + 1]) i++;
  const span = at[i + 1] - at[i], leg = p.legs[i];
  return leg.start + (span ? Math.max(0, Math.min(1, (alongNm - at[i]) / span)) : 0) * (leg.end - leg.start);
}

function ambiguous(found: ReturnType<typeof candidates>, best: { alongNm: number; crossNm: number }) {
  return found.some(c => c.crossNm <= Math.min(rules.offRouteNm, best.crossNm + rules.ambiguousNm) && Math.abs(c.alongNm - best.alongNm) > rules.separateNm);
}

export function step(p: Passage, tracker: Tracker, fix: Fix | null, now: number): { tracker: Tracker; progress: Progress } {
  const { total, waypoints } = line(p);
  const none = (status: Progress["status"], note: string, offRouteNm: number | null = null) => ({ tracker, progress: {
    status, note, fix: status === "no-fix" ? null : fix, offRouteNm, alongNm: null, totalNm: total, remainingNm: null, leg: null, passed: tracker.passed,
    toConfirm: null, delayMs: null, eta: null, speedKn: null, speedEta: null, nearArrival: false } satisfies Progress });
  if (!fix || !Number.isFinite(fix.latitude) || !Number.isFinite(fix.longitude) || Math.abs(fix.latitude) > 90 || Math.abs(fix.longitude) > 180)
    return none("no-fix", "No position. Progress and arrival are unknown.");
  if (fix.at > now + 5000 || now - fix.at > GPS_STALE_MS) return none("no-fix", "The last position is too old. Progress and arrival are unknown.");
  const found = candidates(p, fix), { last } = tracker;
  const closest = found.reduce((a, b) => b.crossNm < a.crossNm ? b : a);
  if (closest.crossNm > rules.offRouteNm)
    return none("off-route", closest.crossNm.toFixed(1) + " NM from the planned track. Arrival is unknown.", closest.crossNm);
  const since = last ? fix.at - last.at : Infinity;
  const continuous = since >= 0 && since <= rules.gapMs;
  let best = closest;
  if (last && continuous) {
    const reach = .3 + rules.maxKn * since / hour;
    const near = found.filter(c => Math.abs(c.alongNm - last.alongNm) <= reach && c.crossNm <= rules.offRouteNm);
    if (!near.length) return none("ambiguous", "The position jumped along the track. Waiting for steady positions.", closest.crossNm);
    best = near.reduce((a, b) => b.crossNm < a.crossNm ? b : a);
  } else if (ambiguous(found, closest))
    return none("ambiguous", "The track passes here more than once, so progress is unknown.", closest.crossNm);
  const reached = waypoints.filter(w => best.alongNm >= w - .02).length;
  const crossed = Math.max(tracker.passed, reached);
  const passed = continuous ? crossed : tracker.passed;
  // A confirmation still owed is not settled by continuous tracking that began after the gap.
  const owed = last && continuous && tracker.passed < waypoints.filter(w => last.alongNm >= w - .02).length;
  const kept = owed ? tracker.passed : passed;
  const samples = continuous ? tracker.samples.filter(s => fix.at - s.at <= rules.speedWindowMs) : [];
  if (!samples.length || fix.at - samples[samples.length - 1].at >= 60000) samples.push({ at: fix.at, alongNm: best.alongNm });
  const first = samples[0], span = fix.at - first.at;
  const speedKn = span >= rules.speedFromMs ? Math.max(0, (best.alongNm - first.alongNm) / (span / hour)) : null;
  const remainingNm = Math.max(0, total - best.alongNm);
  const delayMs = Math.round(now - plannedTime(p, best.alongNm));
  return { tracker: { last: { alongNm: best.alongNm, at: fix.at }, passed: kept, samples }, progress: {
    status: "on-route", note: "", fix, offRouteNm: best.crossNm, alongNm: best.alongNm, totalNm: total, remainingNm, leg: best.leg,
    passed: kept, toConfirm: crossed > kept ? crossed : null, delayMs, eta: p.arrival + delayMs, speedKn,
    speedEta: speedKn !== null && speedKn >= .5 ? Math.round(now + remainingNm / speedKn * hour) : null,
    nearArrival: milesBetween(fix, p.track[p.track.length - 1]) <= rules.arrivalNm && remainingNm <= rules.arrivalNm } };
}

export const practices = [
  { id: "plan", label: "Follows the plan" },
  { id: "slow", label: "30% slower than planned" },
  { id: "off", label: "Leaves the track after 40%" },
  { id: "gap", label: "Loses GPS from 40% to 60%" },
] as const;
export type Practice = { kind: typeof practices[number]["id"]; percent: number };

function pointAt(p: Passage, alongNm: number, offsetNm: number): Point {
  const { at } = line(p);
  let i = 0;
  while (i < p.track.length - 2 && alongNm > at[i + 1]) i++;
  const a = p.track[i], b = p.track[i + 1], f = (alongNm - at[i]) / (at[i + 1] - at[i] || 1), d = local(a, b), length = Math.hypot(d.x, d.y) || 1;
  const latitude = a.latitude + f * (b.latitude - a.latitude);
  return { latitude: latitude - offsetNm * d.x / length / 60,
    longitude: a.longitude + f * (b.longitude - a.longitude) + offsetNm * d.y / length / 60 / Math.cos(latitude * radians) };
}

/** Replays made-up positions through the real matching rules. The result is never stored. */
export function practise(p: Passage, started: number, { kind, percent }: Practice) {
  const { at, total } = line(p), duration = p.arrival - p.departure, end = duration * Math.max(0, Math.min(100, percent)) / 100;
  const interval = Math.min(5 * 60000, Math.max(1000, duration / 100));
  const along = (ms: number) => {
    const t = p.departure + ms;
    const i = p.legs.findIndex(l => t < l.end);
    if (i < 0) return total;
    const leg = p.legs[i];
    return at[i] + Math.max(0, (t - leg.start) / (leg.end - leg.start)) * (at[i + 1] - at[i]);
  };
  let tracker = emptyTracker(), result: Progress | undefined, fix: Fix | null = null;
  for (let ms = 0; ; ms = Math.min(end, ms + interval)) {
    const part = ms / duration, now = Math.round(started + ms);
    if (!(kind === "gap" && part >= .4 && part < .6))
      fix = { ...pointAt(p, along(kind === "slow" ? ms * .7 : ms), kind === "off" && part >= .4 ? 3 : 0), at: now };
    ({ tracker, progress: result } = step(p, tracker, fix, now));
    if (ms >= end) return { progress: result, now };
  }
}
