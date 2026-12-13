export type LatLon = { latitude: number; longitude: number };

const EARTH_M = 6_371_000;

/** Great-circle distance in meters. */
export function haversineM(a: LatLon, b: LatLon): number {
  const lat1 = (a.latitude * Math.PI) / 180;
  const lat2 = (b.latitude * Math.PI) / 180;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * How far the boat can sit from the anchor if the rode is paid out and taut.
 * Depth shortens that horizontal reach. Without a depth, the rode itself is
 * the outer bound. A rode shorter than the depth cannot reach sideways, so
 * the horizontal reach is zero and only the swing tolerance remains.
 */
export function horizontalScopeM(rodeOutM: number, depthM: number | null): number {
  if (!Number.isFinite(rodeOutM) || rodeOutM < 0) return 0;
  if (depthM == null || !Number.isFinite(depthM) || depthM <= 0) return rodeOutM;
  if (depthM >= rodeOutM) return 0;
  return Math.sqrt(rodeOutM * rodeOutM - depthM * depthM);
}

/** Watch circle: horizontal reach of the rode, plus room for swing and GPS wander. */
export function watchRadiusM(
  rodeOutM: number,
  depthM: number | null,
  swingToleranceM: number,
): number {
  const tolerance = Number.isFinite(swingToleranceM) ? Math.max(0, swingToleranceM) : 0;
  return horizontalScopeM(rodeOutM, depthM) + tolerance;
}

export const METERS_PER_NM = 1852;

/** Longitude difference in degrees, wrapped into (-180, 180] so the antimeridian is not a jump. */
function deltaLongitude(from: number, to: number): number {
  const d = (((to - from + 180) % 360) + 360) % 360 - 180;
  return d === -180 ? 180 : d;
}

/**
 * East/north metres from one point to another on a local tangent plane at
 * the first point. The same projection the dashboard AIS list uses for CPA;
 * accurate for targets inside a few tens of miles, which is all a CPA alarm
 * looks at.
 */
export function localMeters(from: LatLon, to: LatLon): { east: number; north: number } {
  const lat = (from.latitude * Math.PI) / 180;
  const north = (((to.latitude - from.latitude) * Math.PI) / 180) * EARTH_M;
  const east = ((deltaLongitude(from.longitude, to.longitude) * Math.PI) / 180) * EARTH_M * Math.cos(lat);
  return { east, north };
}

/** Course in radians, 0 at north, clockwise positive, matching Signal K. */
export function velocity(cogRad: number, sogMps: number): { east: number; north: number } {
  return { east: sogMps * Math.sin(cogRad), north: sogMps * Math.cos(cogRad) };
}

export type Mover = LatLon & { cogRad: number; sogMps: number };

/**
 * Closest point of approach between two vessels on straight courses.
 * tcpaS is null when they have no relative motion (the range never changes).
 * A negative tcpaS means the closest point is already behind.
 */
export function cpaTcpa(own: Mover, target: Mover): { rangeM: number; bearingRad: number; cpaM: number; tcpaS: number | null } {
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
