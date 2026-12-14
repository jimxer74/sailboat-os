import { DEFAULT_AIS_DROP_S, DEFAULT_AIS_STALE_S, GPS_STALE_MS } from "@sailboat/data-quality";

/** Mean Earth radius, metres. Local east/north is enough for CPA inside a few miles. */
const EARTH_M = 6_371_000;
export const METERS_PER_NM = 1852;

export type AisLimits = {
  cpaWarnNm: number;
  cpaAlarmNm: number;
  tcpaWarnS: number;
  tcpaAlarmS: number;
  staleAfterS: number;
  dropAfterS: number;
};

export const DEFAULT_AIS_LIMITS: AisLimits = {
  cpaWarnNm: 1,
  cpaAlarmNm: 0.5,
  tcpaWarnS: 20 * 60,
  tcpaAlarmS: 10 * 60,
  staleAfterS: DEFAULT_AIS_STALE_S,
  dropAfterS: DEFAULT_AIS_DROP_S,
};

export type AisContact = {
  id: string;
  name?: string;
  mmsi?: string;
  latitude?: number;
  longitude?: number;
  cogRad?: number;
  sogMps?: number;
  updatedAt: number;
};

export type OwnShip = {
  latitude?: number;
  longitude?: number;
  cogRad?: number;
  sogMps?: number;
  /** When the own-ship fix was received. Missing means there is no fix. */
  fixAt?: number;
};

export type Approach = "none" | "warn" | "alarm";

export type AisTrack = {
  id: string;
  label: string;
  rangeM: number | null;
  bearingRad: number | null;
  cpaM: number | null;
  tcpaS: number | null;
  sogMps: number | null;
  cogRad: number | null;
  stale: boolean;
  /** True when TCPA is zero or in the future. Past, negative, or unknown TCPA is not converging. */
  converging: boolean;
  approach: Approach;
};

export type AisSortKey = "tcpa" | "cpa" | "range" | "name" | "sog";

export function localMeters(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
): { east: number; north: number } {
  const lat = (from.latitude * Math.PI) / 180;
  const north = ((to.latitude - from.latitude) * Math.PI) / 180 * EARTH_M;
  const east = ((to.longitude - from.longitude) * Math.PI) / 180 * EARTH_M * Math.cos(lat);
  return { east, north };
}

/** Course is radians, 0 at north, clockwise positive, matching Signal K. */
export function velocity(cogRad: number, sogMps: number): { east: number; north: number } {
  return { east: sogMps * Math.sin(cogRad), north: sogMps * Math.cos(cogRad) };
}

export function cpaTcpa(
  own: { latitude: number; longitude: number; cogRad: number; sogMps: number },
  target: { latitude: number; longitude: number; cogRad: number; sogMps: number },
): { rangeM: number; bearingRad: number; cpaM: number; tcpaS: number | null } {
  const rel = localMeters(own, target);
  const rangeM = Math.hypot(rel.east, rel.north);
  const bearingRad = Math.atan2(rel.east, rel.north);
  const ownV = velocity(own.cogRad, own.sogMps);
  const targetV = velocity(target.cogRad, target.sogMps);
  const relV = { east: targetV.east - ownV.east, north: targetV.north - ownV.north };
  const speed2 = relV.east ** 2 + relV.north ** 2;
  if (speed2 < 1e-4) return { rangeM, bearingRad, cpaM: rangeM, tcpaS: null };
  const tcpaS = -(rel.east * relV.east + rel.north * relV.north) / speed2;
  const cpaM = Math.hypot(rel.east + relV.east * tcpaS, rel.north + relV.north * tcpaS);
  return { rangeM, bearingRad, cpaM, tcpaS };
}

export function approachLevel(cpaNm: number | null, tcpaS: number | null, limits: AisLimits): Approach {
  if (cpaNm == null || tcpaS == null || tcpaS < 0) return "none";
  if (cpaNm <= limits.cpaAlarmNm && tcpaS <= limits.tcpaAlarmS) return "alarm";
  if (cpaNm <= limits.cpaWarnNm && tcpaS <= limits.tcpaWarnS) return "warn";
  return "none";
}

export function ageState(ageS: number, limits: AisLimits): "fresh" | "stale" | "drop" {
  if (ageS >= limits.dropAfterS) return "drop";
  if (ageS >= limits.staleAfterS) return "stale";
  return "fresh";
}

export function evaluateAis(
  contacts: AisContact[],
  own: OwnShip,
  limits: AisLimits,
  now: number,
  fixMaxAgeMs = GPS_STALE_MS,
): AisTrack[] {
  const ownFix =
    typeof own.latitude === "number" &&
    typeof own.longitude === "number" &&
    typeof own.fixAt === "number" &&
    now - own.fixAt <= fixMaxAgeMs;
  const ownMotion = ownFix && typeof own.cogRad === "number" && typeof own.sogMps === "number";
  const tracks: AisTrack[] = [];
  for (const contact of contacts) {
    const ageS = (now - contact.updatedAt) / 1000;
    if (ageState(ageS, limits) === "drop") continue;
    const stale = ageState(ageS, limits) === "stale";
    const positioned = typeof contact.latitude === "number" && typeof contact.longitude === "number";
    let rangeM: number | null = null;
    let bearingRad: number | null = null;
    let cpaM: number | null = null;
    let tcpaS: number | null = null;
    if (ownFix && positioned) {
      if (ownMotion && typeof contact.cogRad === "number" && typeof contact.sogMps === "number") {
        const approach = cpaTcpa(
          { latitude: own.latitude as number, longitude: own.longitude as number, cogRad: own.cogRad as number, sogMps: own.sogMps as number },
          { latitude: contact.latitude as number, longitude: contact.longitude as number, cogRad: contact.cogRad, sogMps: contact.sogMps },
        );
        rangeM = approach.rangeM;
        bearingRad = approach.bearingRad;
        cpaM = approach.cpaM;
        tcpaS = approach.tcpaS;
      } else {
        const rel = localMeters(
          { latitude: own.latitude as number, longitude: own.longitude as number },
          { latitude: contact.latitude as number, longitude: contact.longitude as number },
        );
        rangeM = Math.hypot(rel.east, rel.north);
        bearingRad = Math.atan2(rel.east, rel.north);
      }
    }
    const cpaNm = cpaM == null ? null : cpaM / METERS_PER_NM;
    tracks.push({
      id: contact.id,
      label: contact.name?.trim() || contact.mmsi || contact.id,
      rangeM,
      bearingRad,
      cpaM,
      tcpaS,
      sogMps: contact.sogMps ?? null,
      cogRad: contact.cogRad ?? null,
      stale,
      converging: tcpaS != null && tcpaS >= 0,
      approach: stale ? "none" : approachLevel(cpaNm, tcpaS, limits),
    });
  }
  return tracks;
}

/**
 * Default order: converging targets by shortest TCPA, then smaller CPA.
 * Diverging, past, and unknown TCPA follow, by CPA then range.
 */
export function sortAisTracks(tracks: AisTrack[], key: AisSortKey = "tcpa", descending = false): AisTrack[] {
  const copy = [...tracks];
  copy.sort((a, b) => {
    const cmp = key === "tcpa" && !descending ? defaultOrder(a, b) : directed(a, b, key, descending);
    return cmp;
  });
  return copy;
}

function defaultOrder(a: AisTrack, b: AisTrack): number {
  const group = (track: AisTrack) => (track.converging ? 0 : 1);
  const byGroup = group(a) - group(b);
  if (byGroup !== 0) return byGroup;
  if (a.converging) return compareNumber(a.tcpaS, b.tcpaS) || compareNumber(a.cpaM, b.cpaM) || compareNumber(a.rangeM, b.rangeM);
  return compareNumber(a.cpaM, b.cpaM) || compareNumber(a.rangeM, b.rangeM) || compareNumber(a.tcpaS, b.tcpaS);
}

function directed(a: AisTrack, b: AisTrack, key: AisSortKey, descending: boolean): number {
  const sign = descending ? -1 : 1;
  if (key === "name") return sign * a.label.localeCompare(b.label);
  const value = (track: AisTrack) => {
    if (key === "tcpa") return track.tcpaS;
    if (key === "cpa") return track.cpaM;
    if (key === "range") return track.rangeM;
    return track.sogMps;
  };
  const cmp = compareNumber(value(a), value(b));
  return cmp === 0 ? a.label.localeCompare(b.label) : sign * cmp;
}

function compareNumber(a: number | null, b: number | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
}

export function formatNm(meters: number | null): string {
  if (meters == null || !Number.isFinite(meters)) return "--";
  const nm = meters / METERS_PER_NM;
  return nm >= 10 ? nm.toFixed(1) : nm.toFixed(2);
}

export function formatBearing(radians: number | null): string {
  if (radians == null || !Number.isFinite(radians)) return "--";
  let degrees = Math.round((radians * 180) / Math.PI) % 360;
  if (degrees < 0) degrees += 360;
  return `${String(degrees).padStart(3, "0")}°`;
}

/** Under an hour, mm:ss. At an hour or more, h:mm. A past TCPA keeps the minus sign. */
export function formatTcpa(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds)) return "--";
  const sign = seconds < 0 ? "-" : "";
  const abs = Math.abs(seconds);
  if (abs >= 3600) {
    const hours = Math.floor(abs / 3600);
    const minutes = Math.floor((abs % 3600) / 60);
    return `${sign}${hours}:${String(minutes).padStart(2, "0")}`;
  }
  const minutes = Math.floor(abs / 60);
  const secs = Math.floor(abs % 60);
  return `${sign}${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatKnots(metersPerSecond: number | null): string {
  if (metersPerSecond == null || !Number.isFinite(metersPerSecond)) return "--";
  return (metersPerSecond * 3600 / METERS_PER_NM).toFixed(1);
}
