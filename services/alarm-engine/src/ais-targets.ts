import { asNumber, asPosition } from "./values.js";

/** One AIS field and when this engine received it. */
export type Stamped<T> = { value: T; at: number };

/**
 * Another vessel heard on AIS. Each field keeps its own receipt time so a
 * stale course is never paired with a fresh position. Absent means missing.
 */
export type AisTarget = {
  /** Signal K context, for example vessels.urn:mrn:imo:mmsi:240111222 */
  id: string;
  mmsi?: string;
  name?: string;
  position?: Stamped<{ latitude: number; longitude: number }>;
  cogRad?: Stamped<number>;
  sogMps?: Stamped<number>;
  navState?: Stamped<string>;
  updatedAt: number;
};

export type AisTargets = Map<string, AisTarget>;

const MMSI_CONTEXT = /^vessels\.urn:mrn:imo:mmsi:(\d{9})$/;

/** Bare urn of a Signal K context or hello self, without the vessels. prefix. */
function bare(context: string): string {
  return context.startsWith("vessels.") ? context.slice("vessels.".length) : context;
}

/**
 * The hello `self` may be the full context or the bare urn. A missing context
 * and vessels.self are always our boat. Without a known self, every context is
 * treated as ours, which keeps the old self-only behaviour.
 */
export function isOwnContext(context: unknown, self: string | null): boolean {
  if (context == null || typeof context !== "string") return true;
  if (context === "vessels.self") return true;
  if (!self) return true;
  return bare(context) === bare(self);
}

export function mmsiFromContext(context: string): string | undefined {
  return MMSI_CONTEXT.exec(context)?.[1];
}

/** Paths the engine asks Signal K for on other vessels. */
export const AIS_SUBSCRIBE_PATHS = [
  "navigation.position",
  "navigation.courseOverGroundTrue",
  "navigation.speedOverGround",
  "navigation.state",
  "name",
  "mmsi",
] as const;

/**
 * Apply one Signal K value to a target. Invalid values are ignored rather than
 * stored, so the previous good value simply ages out. Nothing becomes 0.
 */
export function applyAisValue(
  targets: AisTargets, context: string, path: string, value: unknown, at: number, ownMmsi?: string,
): boolean {
  if (!context.startsWith("vessels.")) return false;
  const contextMmsi = mmsiFromContext(context);
  if (ownMmsi && contextMmsi === ownMmsi) return false;
  const target = targets.get(context) ?? { id: context, mmsi: contextMmsi, updatedAt: at };
  let changed = false;
  if (path === "navigation.position") {
    const position = asPosition(value);
    if (position) {
      target.position = { value: position, at };
      changed = true;
    }
  } else if (path === "navigation.courseOverGroundTrue") {
    const cog = asNumber(value);
    if (cog != null) {
      target.cogRad = { value: cog, at };
      changed = true;
    }
  } else if (path === "navigation.speedOverGround") {
    const sog = asNumber(value);
    if (sog != null && sog >= 0) {
      target.sogMps = { value: sog, at };
      changed = true;
    }
  } else if (path === "navigation.state") {
    if (typeof value === "string" && value.trim()) {
      target.navState = { value: value.trim(), at };
      changed = true;
    }
  } else if (path === "name") {
    if (typeof value === "string" && value.trim()) {
      target.name = value.trim();
      changed = true;
    }
  } else if (path === "mmsi") {
    if (typeof value === "string" || typeof value === "number") {
      target.mmsi = String(value);
      changed = true;
    }
  } else if (path === "" && value && typeof value === "object") {
    // Signal K sends vessel-root values such as the name with an empty path.
    const record = value as { name?: unknown; mmsi?: unknown };
    if (typeof record.name === "string" && record.name.trim()) {
      target.name = record.name.trim();
      changed = true;
    }
    if (typeof record.mmsi === "string" || typeof record.mmsi === "number") {
      target.mmsi = String(record.mmsi);
      changed = true;
    }
  }
  if (!changed) return false;
  if (ownMmsi && target.mmsi === ownMmsi) {
    targets.delete(context);
    return false;
  }
  target.updatedAt = Math.max(target.updatedAt, at);
  targets.set(context, target);
  return true;
}

/** Drop targets not heard from for maxAgeMs. */
export function pruneAisTargets(targets: AisTargets, now: number, maxAgeMs: number): void {
  for (const [id, target] of targets) {
    if (now - target.updatedAt > maxAgeMs) targets.delete(id);
  }
}

export function aisLabel(target: Pick<AisTarget, "id" | "name" | "mmsi">): string {
  if (target.name && target.mmsi) return `${target.name} (MMSI ${target.mmsi})`;
  if (target.name) return target.name;
  if (target.mmsi) return `MMSI ${target.mmsi}`;
  return target.id;
}
