import {
  evaluateAis,
  formatBearing,
  formatKnots,
  formatNm,
  formatTcpa,
  METERS_PER_NM,
  type AisContact,
  type AisLimits,
  type AisTrack,
  type OwnShip,
} from "./ais";
import { elementFromClick } from "./click-target";
import { radiansToDegrees, wrapDegrees } from "./units";

export type WindAisSettings = {
  enabled: boolean;
  /** Show targets whose CPA is strictly under this many nautical miles. Blank means no CPA limit. */
  maxCpaNm: number | null;
  /** Show targets whose TCPA is strictly under this many hours, and still ahead. Blank means no TCPA limit. */
  maxTcpaH: number | null;
};

export const DEFAULT_WIND_AIS: WindAisSettings = {
  enabled: true,
  maxCpaNm: 1,
  maxTcpaH: 2,
};

const KEY = "sailboat-wind-ais";
const FALLBACK_LIMIT = 5;

export type WindAisCandidate = {
  id: string;
  label: string;
  mmsi: string | null;
  cpaNm: number | null;
  tcpaS: number | null;
  rangeM: number | null;
  bearingRad: number | null;
  sogMps: number | null;
  cogRad: number | null;
};

export type WindAisMarker = WindAisCandidate & {
  cpaNm: number;
  /** Boat-up bearing. Null when this boat has no heading or course to measure from. */
  relBearingDeg: number | null;
  relCogDeg: number | null;
  color: string;
  size: number;
  selected: boolean;
  /** True when this target is at alarm level under an active ais-cpa alarm. */
  alarmed: boolean;
  /** Level under an active ais-cpa alarm. Absent means none. */
  level?: AisThreatLevel;
};

export function readWindAis(raw: string | null): WindAisSettings {
  if (!raw) return { ...DEFAULT_WIND_AIS };
  try {
    const parsed = JSON.parse(raw) as Partial<WindAisSettings>;
    return {
      enabled: parsed.enabled !== false,
      maxCpaNm: optionalLimit(parsed.maxCpaNm),
      maxTcpaH: optionalLimit(parsed.maxTcpaH),
    };
  } catch {
    return { ...DEFAULT_WIND_AIS };
  }
}

export function loadWindAis(read: (key: string) => string | null = readStorage): WindAisSettings {
  return readWindAis(read(KEY));
}

export function saveWindAis(settings: WindAisSettings, write: (key: string, value: string) => void = writeStorage): void {
  write(KEY, JSON.stringify(settings));
}

export function parseOptionalLimit(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

/**
 * CPA and TCPA limits are strict upper bounds. When both are blank, keep the
 * one to five targets with the smallest CPA.
 */
export function filterWindAis(candidates: readonly WindAisCandidate[], settings: Pick<WindAisSettings, "maxCpaNm" | "maxTcpaH">): WindAisCandidate[] {
  const ranked = candidates
    .filter((item) => item.cpaNm != null && Number.isFinite(item.cpaNm))
    .sort((a, b) => (a.cpaNm as number) - (b.cpaNm as number));
  if (settings.maxCpaNm == null && settings.maxTcpaH == null) return ranked.slice(0, FALLBACK_LIMIT);
  const maxTcpaS = settings.maxTcpaH == null ? null : settings.maxTcpaH * 3600;
  return ranked.filter((item) => {
    if (settings.maxCpaNm != null && (item.cpaNm as number) >= settings.maxCpaNm) return false;
    if (maxTcpaS != null) {
      if (item.tcpaS == null || item.tcpaS < 0 || item.tcpaS >= maxTcpaS) return false;
    }
    return true;
  });
}

export function relativeDegrees(targetRad: number | null, ownRad: number | null): number | null {
  if (targetRad == null || ownRad == null || !Number.isFinite(targetRad) || !Number.isFinite(ownRad)) return null;
  return wrapDegrees(radiansToDegrees(targetRad) - radiansToDegrees(ownRad));
}

/** An AIS target under an active deterministic AIS CPA alarm, as the alarm engine names it. */
export type AlarmedAisTarget = { id: string; mmsi: string | null; level: "warning" | "alarm" };
export type AisThreatLevel = "none" | "warning" | "alarm";

/** Triangle fill for a target at alarm level under an active ais-cpa alarm. */
export const AIS_ALARMED_COLOR = "#ff3b30";
/** Triangle fill for a target at warning level: SailboatOS --warn, day #f0c36a and night #ff8d78. */
export const AIS_WARNING_COLOR = "var(--warn)";
/** Triangle fill for every other AIS target on the wind dial. */
export const AIS_IDLE_COLOR = "#8a97a0";

export function aisTriangleColor(level: AisThreatLevel): string {
  if (level === "alarm") return AIS_ALARMED_COLOR;
  if (level === "warning") return AIS_WARNING_COLOR;
  return AIS_IDLE_COLOR;
}

type AlarmLike = { id: string; severity: string; details?: Record<string, unknown> | null };
type ThreatLike = { targetId?: unknown; mmsi?: unknown; level?: unknown };

/**
 * Targets under an active ais-cpa alarm, with their level. The target named in
 * the alarm details (also kept while the alarm is held after data loss) takes
 * the alarm's severity. Current threats add their own level while the alarm is
 * active. Where a target appears twice, alarm beats warning. Nothing is listed
 * when no ais-cpa alarm is active.
 */
export function alarmedAisTargets(alarms: readonly AlarmLike[], threats: readonly ThreatLike[] = []): AlarmedAisTarget[] {
  const active = alarms.find((alarm) => alarm.id === "ais-cpa" && (alarm.severity === "alarm" || alarm.severity === "warning"));
  if (!active) return [];
  const out: AlarmedAisTarget[] = [];
  const add = (id: unknown, mmsi: unknown, level: "warning" | "alarm") => {
    const targetId = typeof id === "string" && id ? id : null;
    const mmsiText = typeof mmsi === "string" && mmsi ? mmsi : typeof mmsi === "number" ? String(mmsi) : null;
    if (!targetId && !mmsiText) return;
    out.push({ id: targetId ?? `vessels.urn:mrn:imo:mmsi:${mmsiText}`, mmsi: mmsiText ?? mmsiFromId(targetId), level });
  };
  add(active.details?.targetId, active.details?.mmsi, active.severity === "alarm" ? "alarm" : "warning");
  for (const threat of threats) {
    if (threat.level === "alarm" || threat.level === "warning") add(threat.targetId, threat.mmsi, threat.level);
  }
  return out;
}

function mmsiFromId(id: string | null): string | null {
  return id?.match(/mmsi:(\d+)$/)?.[1] ?? null;
}

function matches(target: { id: string; mmsi: string | null }, item: AlarmedAisTarget): boolean {
  const mmsi = target.mmsi ?? mmsiFromId(target.id);
  return item.id === target.id || (mmsi != null && (item.mmsi === mmsi || mmsiFromId(item.id) === mmsi));
}

export function aisTargetLevel(target: { id: string; mmsi: string | null }, alarmed: readonly AlarmedAisTarget[]): AisThreatLevel {
  let level: AisThreatLevel = "none";
  for (const item of alarmed) {
    if (!matches(target, item)) continue;
    if (item.level === "alarm") return "alarm";
    level = "warning";
  }
  return level;
}

/** True when the target is at alarm level. */
export function isAlarmedAisTarget(target: { id: string; mmsi: string | null }, alarmed: readonly AlarmedAisTarget[]): boolean {
  return aisTargetLevel(target, alarmed) === "alarm";
}

const MIN_SIZE = 7;
const MAX_SIZE = 16;

/** Faster SOG draws a larger triangle. Missing speed uses the minimum, clamped either way. */
export function aisTriangleSize(sogMps: number | null): number {
  const knots = sogMps == null || !Number.isFinite(sogMps) ? 0 : Math.max(0, (sogMps * 3600) / METERS_PER_NM);
  const t = Math.min(1, knots / 20);
  return round1(MIN_SIZE + (MAX_SIZE - MIN_SIZE) * t);
}

export function buildWindAis(input: {
  contacts: AisContact[];
  own: OwnShip;
  limits: AisLimits;
  now: number;
  headingRad: number | null;
  settings: WindAisSettings;
  selectedId: string | null;
  /** Targets under an active AIS CPA alarm, with level. Absent means none. */
  alarmed?: readonly AlarmedAisTarget[];
}): { markers: WindAisMarker[]; focus: WindAisMarker | null } {
  if (!input.settings.enabled) return { markers: [], focus: null };
  const tracks = evaluateAis(input.contacts, input.own, input.limits, input.now);
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const candidates = input.contacts.map((contact) => candidateFrom(contact, byId.get(contact.id)));
  const shown = filterWindAis(candidates, input.settings).flatMap((item) =>
    item.cpaNm == null ? [] : [{ ...item, cpaNm: item.cpaNm }],
  );
  const focusId = resolveSelection(
    shown.map((item) => item.id),
    shown.map((item) => item.cpaNm),
    input.selectedId,
  );
  const markers: WindAisMarker[] = shown.map((item) => ({
    ...item,
    relBearingDeg: relativeDegrees(item.bearingRad, input.headingRad),
    relCogDeg: relativeDegrees(item.cogRad, input.headingRad),
    alarmed: aisTargetLevel(item, input.alarmed ?? []) === "alarm",
    level: aisTargetLevel(item, input.alarmed ?? []),
    color: aisTriangleColor(aisTargetLevel(item, input.alarmed ?? [])),
    size: aisTriangleSize(item.sogMps),
    selected: item.id === focusId,
  }));
  return { markers, focus: markers.find((item) => item.selected) ?? null };
}

export function windAisFromInput(current: WindAisSettings, id: string, value: string, checked: boolean): WindAisSettings | null {
  if (id === "wind-ais-enabled") return { ...current, enabled: checked };
  if (id === "wind-ais-cpa") return { ...current, maxCpaNm: parseOptionalLimit(value) };
  if (id === "wind-ais-tcpa") return { ...current, maxTcpaH: parseOptionalLimit(value) };
  return null;
}

export function resolveSelection(ids: readonly string[], cpaNm: readonly number[], selectedId: string | null): string | null {
  if (ids.length === 0) return null;
  if (selectedId && ids.includes(selectedId)) return selectedId;
  let best = 0;
  for (let i = 1; i < ids.length; i += 1) {
    const value = cpaNm[i] ?? Number.POSITIVE_INFINITY;
    const current = cpaNm[best] ?? Number.POSITIVE_INFINITY;
    if (value < current) best = i;
  }
  return ids[best] ?? null;
}

export function aisTargetIdFromClick(target: EventTarget | null): string | null {
  const element = elementFromClick(target);
  const id = element?.closest("[data-ais-target]")?.getAttribute("data-ais-target");
  return id && id.length > 0 ? id : null;
}

export function aisTriangleMarkup(marker: WindAisMarker): string {
  if (marker.relBearingDeg == null) return "";
  const [x, y] = rimPoint(marker.relBearingDeg, 164);
  const size = marker.size;
  const turn = marker.relBearingDeg;
  const points = `0,${round1(-size)} ${round1(size * 0.72)},${round1(size * 0.78)} ${round1(-size * 0.72)},${round1(size * 0.78)}`;
  const selected = marker.selected ? " selected" : "";
  // Dotted ring around the selected triangle, drawn under it and not clickable.
  const ring = marker.selected
    ? `<circle class="ais-select-ring" r="${round1(size + 5)}" fill="none" pointer-events="none"/>`
    : "";
  return `<g class="ais-target${selected}" data-ais-target="${escapeAttr(marker.id)}" transform="translate(${x} ${y}) rotate(${turn.toFixed(2)})"><circle class="ais-hit" r="${Math.max(14, size + 4)}" fill="transparent"/>${ring}<polygon class="ais-triangle" points="${points}" fill="${marker.color}"/></g>`;
}

export function aisInfoRows(marker: WindAisMarker | null): Array<[string, string]> {
  if (!marker) return [];
  return [
    ["Name", marker.label],
    ["MMSI", marker.mmsi ?? "--"],
    ["CPA", `${formatNm(marker.cpaNm * METERS_PER_NM)} nm`],
    ["TCPA", formatTcpa(marker.tcpaS)],
    ["Range", `${formatNm(marker.rangeM)} nm`],
    ["Bearing", formatBearing(marker.bearingRad)],
    ["SOG", `${formatKnots(marker.sogMps)} kn`],
    ["COG", formatBearing(marker.cogRad)],
  ];
}

function candidateFrom(contact: AisContact, track: AisTrack | undefined): WindAisCandidate {
  return {
    id: contact.id,
    label: contact.name?.trim() || contact.mmsi || contact.id,
    mmsi: contact.mmsi ?? null,
    cpaNm: track?.cpaM == null ? null : track.cpaM / METERS_PER_NM,
    tcpaS: track?.tcpaS ?? null,
    rangeM: track?.rangeM ?? null,
    bearingRad: track?.bearingRad ?? null,
    sogMps: contact.sogMps ?? null,
    cogRad: contact.cogRad ?? null,
  };
}

function rimPoint(deg: number, radius: number): [string, string] {
  const rad = (deg * Math.PI) / 180;
  return [(120 + radius * Math.sin(rad)).toFixed(2), (120 - radius * Math.cos(rad)).toFixed(2)];
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function optionalLimit(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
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
    // The dial still uses the in-memory choice for this visit.
  }
}
