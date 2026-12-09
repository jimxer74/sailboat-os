/** 1 m/s in knots. 1 nautical mile is 1852 m. */
export const METERS_PER_SECOND_TO_KNOTS = 3600 / 1852;

export function metersPerSecondToKnots(metersPerSecond: number): number {
  return metersPerSecond * METERS_PER_SECOND_TO_KNOTS;
}

export function knotsToMetersPerSecond(knots: number): number {
  return knots / METERS_PER_SECOND_TO_KNOTS;
}

export function radiansToDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

export function degreesToRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Fold any degree value into (-180, 180]. */
export function wrapDegrees(degrees: number): number {
  const wrapped = (((degrees + 180) % 360) + 360) % 360 - 180;
  return wrapped === -180 ? 180 : wrapped;
}

/** Fold radians into (-π, π]. */
export function wrapRadians(radians: number): number {
  return degreesToRadians(wrapDegrees(radiansToDegrees(radians)));
}

export type TrueWind = { twaRad: number; twsMps: number };

/**
 * True wind from apparent wind and speed through the water.
 *
 * Angles are the direction the wind comes from, in radians, relative to the
 * bow: positive to starboard, zero dead ahead. This is the Signal K convention.
 * The boat frame is +x forward and +y to starboard. Apparent wind velocity is
 * true wind velocity minus boat velocity, so true wind is apparent plus the
 * boat's way through the water. No leeway is assumed: the boat moves along its
 * bow.
 */
export function trueWindFromApparent(awaRad: number, awsMps: number, stwMps: number): TrueWind {
  const trueX = -awsMps * Math.cos(awaRad) + stwMps;
  const trueY = -awsMps * Math.sin(awaRad);
  const twsMps = Math.hypot(trueX, trueY);
  if (twsMps === 0) return { twaRad: 0, twsMps: 0 };
  return { twaRad: Math.atan2(-trueY, -trueX), twsMps };
}

/**
 * Apparent wind felt aboard, given true wind and speed through the water.
 * Inverse of {@link trueWindFromApparent} when the boat heads along its bow.
 */
export function apparentWindFromTrue(twaRad: number, twsMps: number, stwMps: number): TrueWind {
  const appX = -twsMps * Math.cos(twaRad) - stwMps;
  const appY = -twsMps * Math.sin(twaRad);
  const awsMps = Math.hypot(appX, appY);
  if (awsMps === 0) return { twaRad: 0, twsMps: 0 };
  return { twaRad: Math.atan2(-appY, -appX), twsMps: awsMps };
}
