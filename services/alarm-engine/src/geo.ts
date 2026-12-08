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
