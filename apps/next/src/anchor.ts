/**
 * Where the yacht lies in her anchor circle, and which other boats are heard nearby.
 *
 * It is a picture, not an alarm. A missing position is never "inside", and no AIS is never "no boats".
 */
import { bearingDeg, distanceM, outlineOf, placeOf, type Place } from "./angle.js";
import type { Evidence, PositionReading, Watch } from "./evidence.js";

/** v0.1 shows an AIS report as old after 3 minutes and drops it after 10. */
export const AIS = { oldMs: 3 * 60_000, dropMs: 10 * 60_000, nearbyM: 300 } as const;

export type Neighbour = { name: string; place: Place; headingDeg: number; old: boolean; distanceM: number; bearingDeg: number };
export type AnchorView = {
  /** Not set means there is no alarm, or it is off. Paused says nothing about inside or outside. */
  state: "not-set" | "paused" | "no-position" | "inside" | "outside";
  /** Metres east and north of the anchor, or of the yacht when no anchor place is known. */
  boat: Place | null;
  distanceM: number | null;
  radiusM: number | null;
  /** False when the depth is not known, and the circle is then drawn at its widest. */
  depthKnown: boolean;
  /** Outline of the area the yacht has covered, from measured positions only. */
  covered: Place[];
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

/** Provisional choices for the radius, in metres. */
export const RADIUS = { minM: 10, maxM: 300, stepM: 5, startM: 40 } as const;

/** The next multiple of the step, so an odd starting value becomes a round one. */
export function changeRadius(radiusM: number, by: 1 | -1): number {
  const steps = Math.round(radiusM) / RADIUS.stepM;
  return Math.min(RADIUS.maxM, Math.max(RADIUS.minM, (by === 1 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1) * RADIUS.stepM));
}

/** Starts again where the anchor was. Without an earlier place the yacht's position is used, as when the anchor is let go. */
export function startWatch(earlier: Watch | null, position: PositionReading | null): Watch | null {
  if (earlier) return { ...earlier, state: "on" };
  return position && { latDeg: position.latDeg, lonDeg: position.lonDeg, state: "on", rode: null, radiusM: RADIUS.startM };
}

export function viewAnchor(evidence: Evidence, staleAfterMs: number): AnchorView {
  const { now, anchor, ais } = evidence;
  const position = currentPosition(evidence, staleAfterMs);
  const origin = anchor ?? position;
  const watch = anchor && anchor.state !== "off" ? anchor : null;
  const boat = origin && position ? placeOf(origin, position) : null;
  const { depth } = evidence.instruments;
  const depthM = depth && depth.observedAt <= now && now - depth.observedAt <= staleAfterMs && depth.value >= 0 && depth.value < 1000 ? depth.value : null;
  const radiusM = watch && (watch.radiusM ?? (watch.rode ? circleRadiusM(watch.rode.rodeM, depthM, watch.rode.toleranceM) : RADIUS.startM));
  const away = watch && boat ? distanceM([0, 0], boat) : null;
  const covered = origin ? outlineOf(evidence.track.filter(isPossible).map((fix) => placeOf(origin, fix))) : [];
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
  return { state: !watch ? "not-set" : watch.state === "paused" ? "paused" : away === null ? "no-position" : away > radiusM! ? "outside" : "inside", boat, distanceM: away, radiusM, depthKnown: depthM !== null, covered, neighbours };
}
