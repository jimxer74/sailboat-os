import { describeCurrent, formatHousePercent, readNumber, type Stamp } from "./header-status";
import { metersPerSecondToKnots, radiansToDegrees, wrapDegrees } from "./units";

export const HEADER_POINT_IDS = [
  "houseSoc",
  "houseCurrent",
  "houseVoltage",
  "starterVoltage",
  "sog",
  "depth",
  "aws",
  "awa",
  "heading",
] as const;

export type HeaderPointId = (typeof HEADER_POINT_IDS)[number];

export const DEFAULT_HEADER_POINTS: readonly HeaderPointId[] = ["houseSoc", "houseCurrent", "sog", "depth"];

const LABELS: Record<HeaderPointId, string> = {
  houseSoc: "House",
  houseCurrent: "Amps",
  houseVoltage: "Volts",
  starterVoltage: "Start",
  sog: "SOG",
  depth: "Depth",
  aws: "AWS",
  awa: "AWA",
  heading: "HDG",
};

const KEY = "sailboat-header-points";

export function isHeaderPointId(value: string): value is HeaderPointId {
  return (HEADER_POINT_IDS as readonly string[]).includes(value);
}

/** Missing or junk storage uses the default set. An explicit empty list stays empty. */
export function readHeaderPoints(raw: string | null): HeaderPointId[] {
  if (raw == null) return [...DEFAULT_HEADER_POINTS];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_HEADER_POINTS];
    const ids: HeaderPointId[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && isHeaderPointId(item) && !ids.includes(item)) ids.push(item);
    }
    return ids;
  } catch {
    return [...DEFAULT_HEADER_POINTS];
  }
}

export function writeHeaderPoints(ids: readonly HeaderPointId[], write: (key: string, value: string) => void = writeStorage): void {
  write(KEY, JSON.stringify(ids));
}

export function loadHeaderPoints(read: (key: string) => string | null = readStorage): HeaderPointId[] {
  return readHeaderPoints(read(KEY));
}

export function toggleHeaderPoint(ids: readonly HeaderPointId[], id: HeaderPointId): HeaderPointId[] {
  if (ids.includes(id)) return ids.filter((item) => item !== id);
  return [...ids, id];
}

export function moveHeaderPoint(ids: readonly HeaderPointId[], id: HeaderPointId, direction: -1 | 1): HeaderPointId[] {
  const index = ids.indexOf(id);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= ids.length) return [...ids];
  const copy = [...ids];
  const [item] = copy.splice(index, 1);
  if (!item) return [...ids];
  copy.splice(next, 0, item);
  return copy;
}

export type HeaderChip = {
  id: HeaderPointId;
  label: string;
  text: string;
  stale: boolean;
  direction?: string;
};

export type HeaderFormatInput = {
  now: number;
  staleAfterMs: number;
  units: { speed: "kn" | "m/s"; depth: "m" | "ft" };
  paths: {
    sog?: string;
    depth?: string;
    aws?: string;
    awa?: string;
    heading?: string;
    houseSoc?: string;
    houseCurrent?: string | null;
    houseVoltage?: string | null;
    starterVoltage?: string;
  };
  readings: { get(path: string): Stamp | undefined };
};

export function formatHeaderPoints(ids: readonly HeaderPointId[], input: HeaderFormatInput): HeaderChip[] {
  return ids.map((id) => formatOne(id, input));
}

export function headerPointLabel(id: HeaderPointId): string {
  return LABELS[id];
}

function formatOne(id: HeaderPointId, input: HeaderFormatInput): HeaderChip {
  const path = pathFor(id, input.paths);
  const reading = path ? input.readings.get(path) : undefined;
  const fresh = readNumber(reading, input.now, input.staleAfterMs);
  const held = readNumber(reading, input.now, Number.POSITIVE_INFINITY);
  const label = LABELS[id];
  if (held == null) return { id, label, text: "--", stale: true };
  if (id === "houseSoc") {
    return { id, label, text: formatHousePercent(held).text, stale: fresh == null };
  }
  if (id === "houseCurrent") {
    const described = describeCurrent(held);
    return { id, label, text: described.short, stale: fresh == null, direction: described.direction };
  }
  if (id === "houseVoltage" || id === "starterVoltage") {
    return { id, label, text: `${held.toFixed(1)} V`, stale: fresh == null };
  }
  if (id === "sog" || id === "aws") {
    const value = input.units.speed === "kn" ? metersPerSecondToKnots(held) : held;
    const unit = input.units.speed === "kn" ? "kn" : "m/s";
    return { id, label, text: `${value.toFixed(1)} ${unit}`, stale: fresh == null };
  }
  if (id === "depth") {
    const meters = held;
    const value = input.units.depth === "ft" ? meters * 3.28084 : meters;
    const unit = input.units.depth === "ft" ? "ft" : "m";
    return { id, label, text: `${value.toFixed(1)} ${unit}`, stale: fresh == null };
  }
  if (id === "awa") {
    const degrees = Math.round(wrapDegrees(radiansToDegrees(held)));
    return { id, label, text: `${degrees}°`, stale: fresh == null };
  }
  const degrees = Math.round(((radiansToDegrees(held) % 360) + 360) % 360);
  return { id, label, text: `${degrees}°`, stale: fresh == null };
}

function pathFor(id: HeaderPointId, paths: HeaderFormatInput["paths"]): string | null | undefined {
  switch (id) {
    case "houseSoc":
      return paths.houseSoc;
    case "houseCurrent":
      return paths.houseCurrent;
    case "houseVoltage":
      return paths.houseVoltage;
    case "starterVoltage":
      return paths.starterVoltage;
    case "sog":
      return paths.sog;
    case "depth":
      return paths.depth;
    case "aws":
      return paths.aws;
    case "awa":
      return paths.awa;
    case "heading":
      return paths.heading;
  }
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The header still uses the in-memory choice for this visit.
  }
}
