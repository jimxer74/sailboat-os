import { GPS_STALE_MS } from "@sailboat/data-quality";
import {
  evaluateAis,
  type AisContact,
  type AisLimits,
  type AisTrack,
  type OwnShip,
} from "./ais";

export const POSITION_STALE_MS = GPS_STALE_MS;
const EARTH_M = 6_371_000;

export type MapOrientation = "north" | "course";

export type MapPrefs = {
  vectorMinutes: number;
  /** Fraction of the screen height from the top where the boat sits in follow mode. */
  followOffset: number;
  idleReturnS: number;
  orientation: MapOrientation;
  trackHours: number;
};

export const DEFAULT_MAP_PREFS: MapPrefs = {
  vectorMinutes: 6,
  followOffset: 2 / 3,
  idleReturnS: 30,
  orientation: "north",
  trackHours: 6,
};

export function mapUsesFullRow(width: number): boolean {
  return width < 640;
}

export function positionStale(fixAt: number | undefined, now: number): boolean {
  if (fixAt == null || !Number.isFinite(fixAt)) return true;
  return now - fixAt > POSITION_STALE_MS;
}

/**
 * A periodic fix must not resize or recentre while a pan, pinch, or wheel zoom is in progress.
 * An active gesture also leaves follow mode so the next fix does not snap the chart back.
 */
export function mapLiveUpdate(input: {
  following: boolean;
  gestureActive: boolean;
  width: number;
  height: number;
  seenWidth: number;
  seenHeight: number;
}): { resize: boolean; moveCamera: boolean; following: boolean } {
  if (input.gestureActive) return { resize: false, moveCamera: false, following: false };
  const sized = input.width > 0 && input.height > 0;
  const resize = sized && (input.width !== input.seenWidth || input.height !== input.seenHeight);
  return { resize, moveCamera: input.following, following: input.following };
}

/** Leave free-pan and go back to follow after the owner has been still. */
export function shouldReturnToFollow(following: boolean, lastGestureAt: number, now: number, idleReturnS: number): boolean {
  if (following) return false;
  if (!Number.isFinite(lastGestureAt) || idleReturnS < 0) return false;
  return now - lastGestureAt >= idleReturnS * 1000;
}

export function offsetMeters(
  latitude: number,
  longitude: number,
  northM: number,
  eastM: number,
): { latitude: number; longitude: number } {
  const latRad = (latitude * Math.PI) / 180;
  return {
    latitude: latitude + (northM / EARTH_M) * (180 / Math.PI),
    longitude: longitude + (eastM / (EARTH_M * Math.cos(latRad))) * (180 / Math.PI),
  };
}

/** End of a COG/SOG vector. Course is radians, 0 at north, clockwise. */
export function vectorEnd(
  latitude: number,
  longitude: number,
  cogRad: number,
  sogMps: number,
  minutes: number,
): { latitude: number; longitude: number } {
  const meters = sogMps * minutes * 60;
  return offsetMeters(latitude, longitude, meters * Math.cos(cogRad), meters * Math.sin(cogRad));
}

/** Zoom that fits `nauticalMiles` across the map width. Web Mercator. */
export function zoomForNauticalMiles(widthPx: number, latitude: number, nauticalMiles: number): number {
  const meters = Math.max(1, nauticalMiles) * 1852;
  const mpp = meters / Math.max(1, widthPx);
  const cos = Math.cos((latitude * Math.PI) / 180);
  // MapLibre's zoom 0 world is one 512px tile, so this is half the 256px-tile constant.
  const metersPerPixelAtZoom0 = 156543.03392 / 2;
  return Math.log2((metersPerPixelAtZoom0 * Math.max(0.01, cos)) / mpp);
}

export function circleRing(
  latitude: number,
  longitude: number,
  radiusM: number,
  steps = 64,
): [number, number][] {
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    const point = offsetMeters(latitude, longitude, radiusM * Math.cos(angle), radiusM * Math.sin(angle));
    ring.push([point.longitude, point.latitude]);
  }
  return ring;
}

export type MapAis = {
  tracks: AisTrack[];
  contacts: AisContact[];
};

/** The map draws whatever the AIS list computed. It does not keep a second CPA. */
export function aisForMap(contacts: AisContact[], own: OwnShip, limits: AisLimits, now: number): MapAis {
  return { tracks: evaluateAis(contacts, own, limits, now), contacts };
}

export function clampPrefs(input: Partial<MapPrefs> | null | undefined): MapPrefs {
  const source = input ?? {};
  const vectorMinutes = numberIn(source.vectorMinutes, 1, 30, DEFAULT_MAP_PREFS.vectorMinutes);
  const followOffset = numberIn(source.followOffset, 0.4, 0.85, DEFAULT_MAP_PREFS.followOffset);
  const idleReturnS = numberIn(source.idleReturnS, 5, 300, DEFAULT_MAP_PREFS.idleReturnS);
  const trackHours = numberIn(source.trackHours, 0.25, 24, DEFAULT_MAP_PREFS.trackHours);
  const orientation = source.orientation === "course" ? "course" : "north";
  return { vectorMinutes, followOffset, idleReturnS, orientation, trackHours };
}

function numberIn(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}
