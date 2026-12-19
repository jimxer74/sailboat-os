import { hour } from "../../ionian-forecast";

type Segment = {
  startUtcMs: number;
  endUtcMs: number;
  cellId?: string;
};

type Exposure = {
  status: "complete" | "partial" | "unknown" | "invalid";
  peakKn?: number;
  covered: number;
  required: number;
  unmapped: number;
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function intervalKey(cellId: string, endUtcMs: number) {
  return JSON.stringify([cellId, endUtcMs]);
}

function readSidecar(sidecar: unknown) {
  if (!record(sidecar) || sidecar.unit !== "kn" || sidecar.timeBasis !== "UTC" ||
      sidecar.interval !== "preceding-hour-maximum" || sidecar.provenance !== "synthetic-fixture" ||
      !Array.isArray(sidecar.readings)) return undefined;

  const values = new Map<string, number | null>();
  for (const reading of sidecar.readings) {
    if (!record(reading)) return undefined;
    const { cellId, endUtcMs, gustKn } = reading;
    if (typeof cellId !== "string" || !cellId || typeof endUtcMs !== "number" ||
        !Number.isSafeInteger(endUtcMs) || endUtcMs % hour !== 0 ||
        (gustKn !== null && (typeof gustKn !== "number" || !Number.isFinite(gustKn) || gustKn < 0)))
      return undefined;
    const key = intervalKey(cellId, endUtcMs);
    if (values.has(key)) return undefined;
    values.set(key, gustKn);
  }
  return values;
}

/** Summarize explicitly mapped synthetic segments. No spatial inference or weather interpolation. */
export function assessGustExposure(segments: readonly Segment[], sidecar?: unknown): Exposure {
  const keys = new Set<string>();
  let unmapped = 0;
  for (const { startUtcMs, endUtcMs, cellId } of segments) {
    if (!Number.isFinite(startUtcMs) || !Number.isFinite(endUtcMs) || endUtcMs < startUtcMs)
      return { status: "invalid", covered: 0, required: 0, unmapped: 0 };
    if (startUtcMs === endUtcMs) continue;
    if (!cellId) {
      unmapped++;
      continue;
    }
    // Count positive-duration overlap only. An interval ending at the start
    // of the segment, or beginning at its end, contributes nothing.
    for (let start = Math.floor(startUtcMs / hour) * hour; start < endUtcMs; start += hour)
      keys.add(intervalKey(cellId, start + hour));
  }

  const coverage = { covered: 0, required: keys.size, unmapped };
  if (sidecar === undefined) return { ...coverage, status: "unknown" };
  const values = readSidecar(sidecar);
  if (!values) return { ...coverage, status: "invalid" };

  let peakKn: number | undefined;
  for (const key of keys) {
    const value = values.get(key);
    if (value == null) continue;
    coverage.covered++;
    peakKn = peakKn === undefined ? value : Math.max(peakKn, value);
  }
  const status = !coverage.covered ? "unknown" :
    coverage.covered === coverage.required && !unmapped ? "complete" : "partial";
  return { ...coverage, status, peakKn };
}
