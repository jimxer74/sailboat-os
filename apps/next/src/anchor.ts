/**
 * Where the yacht lies in her anchor circle, and which other boats are heard nearby.
 *
 * It is a picture, not an alarm. A missing position is never "inside", and no AIS is never "no boats".
 */
import { bearingDeg, distanceM, placeOf, type Place } from "./angle.js";
import type { Evidence, PositionReading } from "./evidence.js";

/** v0.1 shows an AIS report as old after 3 minutes and drops it after 10. */
export const AIS = { oldMs: 3 * 60_000, dropMs: 10 * 60_000, nearbyM: 300 } as const;

export type Neighbour = { name: string; place: Place; headingDeg: number; old: boolean; distanceM: number; bearingDeg: number };
export type AnchorView = {
  state: "not-set" | "no-position" | "inside" | "outside";
  /** Metres east and north of the anchor, or of the yacht when no watch is set. */
  boat: Place | null;
  distanceM: number | null;
  radiusM: number | null;
  /** False when the depth is not known, and the circle is then drawn at its widest. */
  depthKnown: boolean;
  /** Nearest first. Distances are from the yacht, or from the anchor when she has no position. */
  neighbours: Neighbour[];
};

/** A measured position that may be used now, or null when it is old, missing or impossible. */
export function currentPosition({ now, position }: Pick<Evidence, "now" | "position">, staleAfterMs: number): PositionReading | null {
  if (!position || position.observedAt > now || now - position.observedAt > staleAfterMs) return null;
  return isPossible(position) ? position : null;
}
const isPossible = ({ latDeg, lonDeg }: PositionReading) => Math.abs(latDeg) <= 90 && Math.abs(lonDeg) <= 180;

/** How far the yacht can lie from her anchor, plus room for swing. The same rule as v0.1's anchor alarm. */
export function circleRadiusM(rodeM: number, depthM: number | null, toleranceM: number): number {
  const reach = depthM === null || depthM <= 0 ? rodeM : depthM >= rodeM ? 0 : Math.sqrt(rodeM ** 2 - depthM ** 2);
  return reach + toleranceM;
}

export function viewAnchor(evidence: Evidence, staleAfterMs: number): AnchorView {
  const { now, anchor, ais } = evidence;
  const position = currentPosition(evidence, staleAfterMs);
  const origin = anchor ?? position;
  const boat = origin && position ? placeOf(origin, position) : null;
  const { depth } = evidence.instruments;
  const depthM = depth && depth.observedAt <= now && now - depth.observedAt <= staleAfterMs && depth.value >= 0 && depth.value < 1000 ? depth.value : null;
  const radiusM = anchor && circleRadiusM(anchor.rodeM, depthM, anchor.toleranceM);
  const away = anchor && boat ? distanceM([0, 0], boat) : null;
  const from: Place = boat ?? [0, 0];
  const neighbours = !origin
    ? []
    : ais
        .filter((report) => isPossible(report) && report.observedAt <= now && now - report.observedAt < AIS.dropMs)
        .map((report): Neighbour => {
          const place = placeOf(origin, report);
          return { name: report.name, place, headingDeg: report.headingDeg, old: now - report.observedAt >= AIS.oldMs, distanceM: distanceM(from, place), bearingDeg: bearingDeg(from, place) };
        })
        .sort((a, b) => a.distanceM - b.distanceM);
  return { state: !anchor ? "not-set" : away === null ? "no-position" : away > radiusM! ? "outside" : "inside", boat, distanceM: away, radiusM, depthKnown: depthM !== null, neighbours };
}
