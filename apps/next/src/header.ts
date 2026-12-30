/** The always-visible readings: which ones, in what order, and how each is written. Works as in v0.1. */
import { classify, isUsable } from "@sailboat/data-quality";
import { INSTRUMENTS, type Evidence, type InstrumentId } from "./evidence.js";

type Point = { label: string; name: string; min: number; max: number; write: (value: number) => string };
const whole = (unit: string) => (value: number) => `${Math.round(value)}${unit}`;
const tenths = (unit: string) => (value: number) => `${value.toFixed(1)}${unit}`;

export const POINTS: Record<InstrumentId, Point> = {
  aws: { label: "AWS", name: "Apparent wind speed", min: 0, max: 150, write: whole(" kn") },
  awa: { label: "AWA", name: "Apparent wind angle", min: -180, max: 180, write: (value) => (Math.round(value) === 0 ? "0°" : `${Math.abs(Math.round(value))}° ${value < 0 ? "port" : "stbd"}`) },
  depth: { label: "Depth", name: "Depth", min: 0, max: 11_000, write: tenths(" m") },
  houseSoc: { label: "House", name: "House battery charge", min: 0, max: 100, write: whole("%") },
  houseCurrent: { label: "Amps", name: "House battery current", min: -2000, max: 2000, write: (value) => `${value > 0 ? "+" : ""}${Math.round(value)} A` },
  houseVoltage: { label: "Volts", name: "House battery voltage", min: 0, max: 70, write: tenths(" V") },
  starterVoltage: { label: "Start", name: "Starter battery voltage", min: 0, max: 70, write: tenths(" V") },
  sog: { label: "SOG", name: "Speed over ground", min: 0, max: 60, write: tenths(" kn") },
  heading: { label: "HDG", name: "Heading", min: 0, max: 360, write: (value) => `${Math.round(value) % 360}°` },
};

export const DEFAULT_POINTS: readonly InstrumentId[] = ["aws", "depth", "houseSoc"];

/** Missing or damaged storage gives the default. A saved empty list stays empty. */
export function parsePoints(raw: string | null): InstrumentId[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "");
    if (Array.isArray(saved)) return INSTRUMENTS.filter((id) => saved.includes(id)).sort((a, b) => saved.indexOf(a) - saved.indexOf(b));
  } catch {
    // Fall through to the default.
  }
  return [...DEFAULT_POINTS];
}

export const togglePoint = (points: readonly InstrumentId[], id: InstrumentId): InstrumentId[] => (points.includes(id) ? points.filter((point) => point !== id) : [...points, id]);

export function movePoint(points: readonly InstrumentId[], id: InstrumentId, by: -1 | 1): InstrumentId[] {
  const from = points.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= points.length) return [...points];
  const moved = points.filter((point) => point !== id);
  moved.splice(to, 0, id);
  return moved;
}

/** Null when there is no reading that may be used. An old value is never shown as if it were current. */
export function readPoint(evidence: Evidence, id: InstrumentId, staleAfterMs: number): string | null {
  const { min, max, write } = POINTS[id];
  const reading = evidence.instruments[id];
  const checked = classify(`simulated.${id}`, reading && { ...reading, source: "simulator" }, evidence.now, { rule: { kind: "number", min, max, staleAfterMs }, ageFrom: "observed", requireTime: true });
  return isUsable(checked.quality) ? write(checked.value as number) : null;
}
