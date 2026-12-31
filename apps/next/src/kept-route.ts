/**
 * The one route that this browser keeps: the points and times the crew set, and where the map was. It is a wish and not
 * where the yacht is or goes. Nothing that was worked out is in it, so the way is always worked out again.
 */
import { MAX_POINTS, type Place } from "./explore.js";
import { readLocal, writeLocal } from "./format.js";
import { FLEXIBLE, TIMES, type TimeField, type TimeTexts } from "./timing.js";

export type Camera = { centre: readonly [number, number]; zoom: number };
export type KeptRoute = { points: readonly Place[]; times: TimeTexts; camera: Camera | null };

/** It says what it is, so it is never taken for a report about the yacht. */
const FORM = { version: 1, kind: "hypothetical-route", workspace: "plan-map" } as const;
const MAX_TEXT = 2000;
const [FIRST, LAST] = [Date.UTC(2000, 0), Date.UTC(2100, 0)];
const FIELDS = Object.keys(TIMES) as TimeField[];

const within = (value: unknown, low: number, high: number): value is number => typeof value === "number" && value >= low && value <= high;
const isPlace = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && within(value[0], -180, 180) && within(value[1], -90, 90);
const isTime = (value: unknown): value is number => within(value, FIRST, LAST) && value % 60_000 === 0;
const wrap = (lon: number): number => (lon >= -180 && lon <= 180 ? lon : ((((lon + 180) % 360) + 360) % 360) - 180);

/** Null when there is no route to keep. A time that is only half written is not kept. */
export function writeRoute({ points, times, camera }: KeptRoute, utcOffsetMinutes: number): string | null {
  if (!points.length) return null;
  const at = Object.fromEntries(FIELDS.map((field) => {
    const time = readLocal(times[field], utcOffsetMinutes);
    return [field, isTime(time) ? time : null];
  }));
  return JSON.stringify({ ...FORM, points, times: at, camera: camera && { centre: [wrap(camera.centre[0]), camera.centre[1]], zoom: camera.zoom } });
}

/** All of it, or nothing. Whether the points are still on a known coastline is for the calculation to say. */
export function readRoute(raw: string | null, utcOffsetMinutes: number): { route: KeptRoute | null; damaged: boolean } {
  if (raw === null) return { route: null, damaged: false };
  const damaged = { route: null, damaged: true };
  if (raw.length > MAX_TEXT) return damaged;
  try {
    const { version, kind, workspace, points, times, camera } = JSON.parse(raw);
    if (version !== FORM.version || kind !== FORM.kind || workspace !== FORM.workspace) return damaged;
    if (!Array.isArray(points) || !points.length || points.length > MAX_POINTS || !points.every(isPlace)) return damaged;
    if (!FIELDS.every((field) => times[field] === null || isTime(times[field]))) return damaged;
    // Only the view. The route is worth more than that.
    const seen = isPlace(camera?.centre) && within(camera.zoom, 0, 24) ? { centre: camera.centre, zoom: camera.zoom } : null;
    const texts = { ...FLEXIBLE };
    for (const field of FIELDS) if (times[field] !== null) texts[field] = writeLocal(times[field], utcOffsetMinutes);
    return { route: { points, times: texts, camera: seen }, damaged: false };
  } catch {
    return damaged;
  }
}
