import { turnDeg } from "../angle.js";
import type { Assist } from "../sail-configurations.js";
import type { Conditions } from "../weather-window/index.js";

export type Polar = {
  winds: readonly number[];
  rows: readonly { angle: number; speeds: readonly number[] }[];
};
export type Model = {
  revision: string;
  polar: Polar | null;
  current: { speedKn: number; towardDeg: number } | null;
  propulsion: { kind: "sail-only" } | { kind: "motor-fallback"; motorKn: number };
};

const bounded = (n: number, max: number) => Number.isFinite(n) && n >= 0 && n <= max;

// Adapted from apps/web/src/voyage-polar.ts validPolar and polarSpeed.
// The first angle is the declared no-go boundary. Neither wind tail is covered.
export function validPolar({ winds, rows }: Polar) {
  return winds.length >= 2 && winds.length <= 32 && rows.length >= 2 && rows.length <= 32 &&
    Array.from(winds).every((w,i) => bounded(w,200) && (!i || w > winds[i-1]!)) &&
    Array.from(rows).every((row,i) => row && bounded(row.angle,180) && (!i || row.angle > rows[i-1]!.angle) &&
      row.speeds.length === winds.length && Array.from(row.speeds).every(s => bounded(s,100)));
}

export function polarSpeed(wind: number, angle: number, { winds, rows }: Polar) {
  if (!bounded(wind,winds.at(-1)!) || wind < winds[0]! || !bounded(angle,rows.at(-1)!.angle)) return null;
  if (angle < rows[0]!.angle) return 0;
  const i = Math.max(1, winds.findIndex(w => w >= wind));
  const j = Math.max(1, rows.findIndex(r => r.angle >= angle));
  const mix = (a: number, b: number, f: number) => a + (b - a) * f;
  const along = ({ speeds }: Polar["rows"][number]) => mix(speeds[i-1]!, speeds[i]!,
    (wind - winds[i-1]!) / (winds[i]! - winds[i-1]!));
  return mix(along(rows[j-1]!), along(rows[j]!),
    (angle - rows[j-1]!.angle) / (rows[j]!.angle - rows[j-1]!.angle));
}

// apps/web/src/voyage-current.ts groundTrack/progress. Cancel cross-track
// drift and iterate because the revised heading also changes polar speed.
export function progress(course: number, { windKn, windFromDeg }: Conditions, model: Model) {
  const { current, propulsion, polar } = model;
  if (!polar) return "polar-unavailable";
  if (!current || !bounded(current.speedKn,20) || !bounded(current.towardDeg,360) || current.towardDeg === 360)
    return "current-unknown";
  if (windKn == null || windFromDeg == null || !bounded(windFromDeg,360) || windFromDeg === 360 ||
      !bounded(windKn,200)) return "wind-unknown";
  const rad = Math.PI / 180;
  const angle = (current.towardDeg - course) * rad;
  const across = current.speedKn * Math.sin(angle);
  let heading = course;
  for (let i = 0; i < 10; i++) {
    const speed = polarSpeed(windKn, Math.abs(turnDeg(heading,windFromDeg)), polar);
    if (speed === null) return "outside-polar";
    const motor = speed === 0;
    if (motor && propulsion.kind !== "motor-fallback") return "cannot-sail-direct";
    const stwKn = motor && propulsion.kind === "motor-fallback" ? propulsion.motorKn : speed;
    if (!bounded(stwKn,100) || !stwKn) return "speed-unknown";
    if (Math.abs(across) > stwKn) return "track-infeasible";
    const sogKn = Math.sqrt(stwKn ** 2 - across ** 2) + current.speedKn * Math.cos(angle);
    if (!(sogKn > 1e-8)) return "track-infeasible";
    const headingDeg = (course - Math.asin(across / stwKn) / rad + 360) % 360;
    if (motor || Math.abs(turnDeg(heading,headingDeg)) < .01)
      return { headingDeg, stwKn, sogKn, propulsion: motor ? "motor" as const : "sail" as const };
    heading = headingDeg;
  }
  return "heading-unresolved";
}

/** With the engine beside the sails, when these alone are slow. What she makes under sail decides it, never the result. */
export function withEngine(course: number, track: ReturnType<typeof progress>, { current }: Model, { belowKn, kn }: Assist) {
  if (typeof track === "string" || track.propulsion !== "sail" || track.stwKn >= belowKn) return track;
  const helped = atSpeed(course, current, kn);
  return typeof helped === "string" ? helped : { ...helped, propulsion: "assisted" as const, sailOnlyKn: track.stwKn };
}

/** At a speed through the water that is given and does not come from the wind. */
export function atSpeed(course: number, current: Model["current"], kn: number) {
  if (!current || !bounded(current.speedKn,20) || !bounded(current.towardDeg,360) || current.towardDeg === 360) return "current-unknown";
  const angle = (current.towardDeg - course) * Math.PI / 180;
  const across = current.speedKn * Math.sin(angle);
  if (Math.abs(across) > kn) return "track-infeasible";
  const sogKn = Math.sqrt(kn ** 2 - across ** 2) + current.speedKn * Math.cos(angle);
  if (!(sogKn > 1e-8)) return "track-infeasible";
  return { headingDeg: (course - Math.asin(across / kn) * 180 / Math.PI + 360) % 360, stwKn: kn, sogKn };
}
