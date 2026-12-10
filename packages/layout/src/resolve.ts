import type { Binding } from "./schema.js";

export type Reading = {
  value: unknown;
  at: number;
  source?: string;
  history?: { value: unknown; at: number }[];
};

export type Resolved =
  | { status: "ok"; value: unknown; values: unknown[] }
  | { status: "missing" }
  | { status: "stale"; value: unknown; at: number };

/**
 * Read a binding. Missing and stale are distinct from a real zero.
 * A number 0 with a fresh timestamp is status "ok".
 */
export function resolveBinding(
  binding: Binding,
  now: number,
  get: (path: string) => Reading | undefined,
): Resolved {
  if (binding.paths.length === 0) return { status: "missing" };
  const readings = binding.paths.map((path) => get(path));
  if (readings.some((reading) => reading == null)) return { status: "missing" };
  const present = readings as Reading[];
  if (binding.sourcePreference && binding.sourcePreference.length > 0) {
    const allowed = new Set(binding.sourcePreference);
    if (present.some((reading) => reading.source != null && !allowed.has(reading.source))) {
      return { status: "missing" };
    }
  }
  const limit = binding.staleAfterS * 1000;
  if (present.some((reading) => now - reading.at > limit)) {
    return { status: "stale", value: present[0]?.value, at: present[0]?.at ?? now };
  }
  const values = present.map((reading) => reading.value);
  if (binding.transform) {
    const transformed = applyTransform(binding, present, values, now);
    if (transformed == null) return { status: "missing" };
    return { status: "ok", value: transformed, values: [transformed] };
  }
  return { status: "ok", value: values[0], values };
}

function applyTransform(binding: Binding, readings: Reading[], values: unknown[], now: number): unknown {
  const transform = binding.transform;
  if (!transform) return values[0];
  if (transform.op === "derived" && transform.derived === "vmg") {
    const speed = asNumber(values[0]);
    const angle = asNumber(values[1]);
    if (speed == null || angle == null) return null;
    return speed * Math.cos(angle);
  }
  const windowS = transform.windowS ?? binding.staleAfterS;
  const samples = series(readings[0], now, windowS);
  if (samples.length === 0) return null;
  if (transform.op === "difference") {
    if (samples.length < 2) return null;
    return samples[samples.length - 1] - samples[0];
  }
  if (transform.op === "min") return Math.min(...samples);
  if (transform.op === "max") return Math.max(...samples);
  if (transform.op === "sum") return samples.reduce((sum, value) => sum + value, 0);
  if (transform.op === "avg") return samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return null;
}

function series(reading: Reading | undefined, now: number, windowS: number): number[] {
  if (!reading) return [];
  const from = now - windowS * 1000;
  const points = [...(reading.history ?? []), { value: reading.value, at: reading.at }];
  const numbers: number[] = [];
  for (const point of points) {
    if (point.at < from) continue;
    const value = asNumber(point.value);
    if (value != null) numbers.push(value);
  }
  return numbers;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
