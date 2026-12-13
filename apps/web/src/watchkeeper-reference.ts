/**
 * Independent CPA/TCPA reference for the Watchkeeper observer (phase 2).
 *
 * This file deliberately does not import `./ais`. It propagates both vessels
 * along great circles with the spherical destination formula, measures haversine
 * distance, scans time in fixed steps and refines the minimum with a
 * golden-section search. The AIS code uses a flat east/north frame and a closed
 * form, so agreement between the two is evidence, not a tautology.
 */

/** IUGG mean Earth radius, metres. Not shared with ais.ts on purpose. */
const R_M = 6_371_008.8;
const RAD = Math.PI / 180;

export type ReferenceVessel = {
  latitude: number;
  longitude: number;
  /** Radians, 0 at north, clockwise, as Signal K. */
  cogRad: number;
  sogMps: number;
};

export type ReferenceResult = {
  rangeM: number;
  cpaM: number;
  /** 0 when the closest point is now or already past. */
  tcpaS: number;
  /** True when the separation changes by under max(10 m, 0.5%) over the horizon (parallel motion). */
  steady: boolean;
  /**
   * Half-width, in seconds, of the time span where the separation stays within 1 m of
   * the minimum. A shallow minimum makes TCPA poorly defined; comparisons allow this much.
   */
  tcpaSpreadS: number;
};

export type ReferenceOptions = { horizonS?: number; stepS?: number };

export function haversineDistanceM(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const phi1 = a.latitude * RAD;
  const phi2 = b.latitude * RAD;
  const dPhi = phi2 - phi1;
  const dLambda = (b.longitude - a.longitude) * RAD;
  const h = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return 2 * R_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function propagate(vessel: ReferenceVessel, tS: number): { latitude: number; longitude: number } {
  const delta = (vessel.sogMps * tS) / R_M;
  const theta = vessel.cogRad;
  const phi1 = vessel.latitude * RAD;
  const lambda1 = vessel.longitude * RAD;
  const phi2 = Math.asin(Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta));
  const lambda2 =
    lambda1 +
    Math.atan2(Math.sin(theta) * Math.sin(delta) * Math.cos(phi1), Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2));
  return { latitude: phi2 / RAD, longitude: lambda2 / RAD };
}

export function referenceCpa(
  own: ReferenceVessel,
  target: ReferenceVessel,
  options: ReferenceOptions = {},
): ReferenceResult {
  const horizonS = options.horizonS ?? 7200;
  const stepS = options.stepS ?? 1;
  const separation = (t: number) => haversineDistanceM(propagate(own, t), propagate(target, t));
  const rangeM = separation(0);
  let bestT = 0;
  let bestD = rangeM;
  let maxD = rangeM;
  for (let t = stepS; t <= horizonS; t += stepS) {
    const d = separation(t);
    if (d < bestD) {
      bestD = d;
      bestT = t;
    }
    if (d > maxD) maxD = d;
  }
  if (bestT > 0) {
    let lo = Math.max(0, bestT - stepS);
    let hi = Math.min(horizonS, bestT + stepS);
    const g = (Math.sqrt(5) - 1) / 2;
    for (let i = 0; i < 60; i += 1) {
      const a = hi - g * (hi - lo);
      const b = lo + g * (hi - lo);
      if (separation(a) <= separation(b)) hi = b;
      else lo = a;
    }
    bestT = (lo + hi) / 2;
    bestD = separation(bestT);
  }
  let spreadS = 0;
  if (bestT > 0) {
    while (spreadS < 600 && separation(bestT + spreadS + 0.5) <= bestD + 1 && separation(Math.max(0, bestT - spreadS - 0.5)) <= bestD + 1) {
      spreadS += 0.5;
    }
  }
  return { rangeM, cpaM: bestD, tcpaS: bestT, steady: maxD - bestD < Math.max(10, 0.005 * rangeM), tcpaSpreadS: spreadS };
}

export type ReferenceTolerance = { cpaM: number; cpaRatio: number; tcpaS: number; tcpaRatio: number };

export const DEFAULT_REFERENCE_TOLERANCE: ReferenceTolerance = { cpaM: 15, cpaRatio: 0.01, tcpaS: 5, tcpaRatio: 0.01 };

export type ReferenceComparison = {
  agrees: boolean;
  cpaErrorM: number | null;
  tcpaErrorS: number | null;
  note: "converging" | "past" | "parallel" | "unassessed";
};

/**
 * Compare an AIS estimate (cpaM, tcpaS, as produced by evaluateAis) with the reference.
 * A negative AIS TCPA means the closest point is behind us; the reference reports 0 and
 * the current range. A null AIS TCPA means no relative motion; the reference must be steady.
 */
export function compareWithReference(
  estimate: { cpaM: number | null; tcpaS: number | null; rangeM: number | null },
  reference: ReferenceResult,
  tolerance: ReferenceTolerance = DEFAULT_REFERENCE_TOLERANCE,
): ReferenceComparison {
  if (estimate.cpaM == null || estimate.rangeM == null) {
    return { agrees: false, cpaErrorM: null, tcpaErrorS: null, note: "unassessed" };
  }
  const cpaTol = Math.max(tolerance.cpaM, tolerance.cpaRatio * reference.rangeM);
  if (estimate.tcpaS == null) {
    const cpaErrorM = Math.abs(estimate.cpaM - reference.cpaM);
    return { agrees: reference.steady && cpaErrorM <= cpaTol, cpaErrorM, tcpaErrorS: null, note: "parallel" };
  }
  if (estimate.tcpaS < 0) {
    const cpaErrorM = Math.abs(estimate.rangeM - reference.cpaM);
    return { agrees: reference.tcpaS === 0 && cpaErrorM <= cpaTol, cpaErrorM, tcpaErrorS: reference.tcpaS, note: "past" };
  }
  const cpaErrorM = Math.abs(estimate.cpaM - reference.cpaM);
  const tcpaErrorS = Math.abs(estimate.tcpaS - reference.tcpaS);
  const tcpaTol = Math.max(tolerance.tcpaS, tolerance.tcpaRatio * reference.tcpaS, reference.tcpaSpreadS);
  return { agrees: cpaErrorM <= cpaTol && tcpaErrorS <= tcpaTol, cpaErrorM, tcpaErrorS, note: "converging" };
}
