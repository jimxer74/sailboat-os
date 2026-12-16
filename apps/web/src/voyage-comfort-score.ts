/**
 * Deterministic passage comfort score (1–5) for step 3 route options.
 * Boat-specific weights live in voyage-comfort-profile-hr38.ts.
 * An LLM must never set or change this score — see docs/comfort-score.md.
 */

import { hour, type Point } from "./ionian-forecast";
import { accumulate, emptyStretch } from "./voyage-comfort";
import { hr38ComfortProfile, type ComfortProfile, type SeaSector, type WindSupport } from "./voyage-comfort-profile-hr38";
import { relativeAngle, type Route } from "./voyage-planner";
import { daylight } from "./voyage-restrictions";

export type ComfortScoreValue = 1 | 2 | 3 | 4 | 5;

export type ComfortScoreResult =
  | {
    status: "scored";
    score: ComfortScoreValue;
    /** 0–1 share of underway hours with the required inputs present. */
    coverage: number;
    /** Blended penalty used to map the score (lower is more comfortable). */
    penalty: number;
    /** Short driver labels for UI (e.g. "steep head seas"). */
    drivers: string[];
    /** Gusts are not on the forecast/route contract yet — always reported missing. */
    missing: { gusts: true };
  }
  | {
    status: "insufficient-data";
    coverage: number;
    reason: string;
    missing: { gusts: true };
  };

export type ComfortScoreInput = {
  route: Pick<Route, "legs" | "departure" | "arrival" | "motorHours" | "manoeuvres" | "miles">;
  /** UTC midnight ISO used to convert leg hours → absolute times for night. */
  midnightUtc?: string;
  /** Track points aligned with the route (optional; improves night sampling). */
  positions?: Point[];
  profile?: ComfortProfile;
};

type LegSample = {
  hours: number;
  wave?: number;
  period?: number;
  wind?: number;
  course?: number;
  waveFrom?: number;
  windFrom?: number;
  motorHours: number;
  propulsion?: string;
  manoeuvre?: string;
  oppositionKn?: number;
  from?: Point;
  to?: Point;
  startH: number;
  endH: number;
};

function finite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/** Deep-water steepness (%) · same H/L approximation as voyage-comfort seaState. */
export function steepnessPercent(waveM: number, periodS: number): number | undefined {
  if (!(waveM > 0) || !(periodS > 0)) return undefined;
  const length = 9.81 * periodS * periodS / (2 * Math.PI);
  if (!(length > 0)) return undefined;
  return 100 * waveM / length;
}

export function seaSector(waveFrom: number, course: number): SeaSector {
  const rwa = relativeAngle(waveFrom, course);
  if (rwa < 45) return "head";
  if (rwa < 90) return "beam";
  if (rwa < 135) return "quarter";
  return "follow";
}

export function windSupport(
  sample: Pick<LegSample, "hours" | "motorHours" | "wind" | "wave" | "propulsion">,
  profile: ComfortProfile,
): WindSupport {
  const hours = Math.max(0, sample.hours);
  const motor = Math.min(hours, Math.max(0, sample.motorHours));
  const wind = finite(sample.wind) ? sample.wind : undefined;
  const wave = finite(sample.wave) ? sample.wave : 0;
  const mostlyMotor = hours > 0 && motor >= hours * 0.5;
  const anyMotor = motor > 1e-6;
  const flat = wave <= profile.flatWaveM;

  if (mostlyMotor || sample.propulsion === "fixed") {
    if (flat) return "motorFlat";
    if (wind === undefined || wind < profile.bareMotorWindKn) return "bareMotor";
    // Enough wind to keep sails up while motoring → motorsail feel.
    if (wind >= profile.motorsailWindKn) return "motorsail";
    return "bareMotor";
  }
  if (anyMotor && wind !== undefined && wind >= profile.motorsailWindKn) return "motorsail";
  if (anyMotor && flat) return "motorFlat";
  if (anyMotor && (wind === undefined || wind < profile.bareMotorWindKn)) return "bareMotor";
  return "sailFull";
}

function reefExtra(wind: number, profile: ComfortProfile): number {
  if (wind > profile.reef.r3Kn) return profile.reefPenalty.r3;
  if (wind > profile.reef.r2Kn) return profile.reefPenalty.r2;
  if (wind > profile.reef.r1Kn) return profile.reefPenalty.r1;
  return 0;
}

/**
 * Base severity from wave height (vs LWL) and steepness.
 * Missing period → height-only term; steepness contribution stays unknown (not 0).
 */
function baseSeverity(wave: number, steep: number | undefined, profile: ComfortProfile): number {
  const heightTerm = 8 * Math.max(0, wave) / Math.max(0.1, profile.lwlM);
  const steepTerm = steep !== undefined ? Math.max(0, steep) / 2.2 : heightTerm * 0.35;
  return heightTerm + steepTerm;
}

function nightHoursOnLeg(
  from: Point | undefined,
  to: Point | undefined,
  startH: number,
  endH: number,
  midnightUtc: string | undefined,
): number | undefined {
  if (!midnightUtc || !from || !to) return undefined;
  const midnight = Date.parse(midnightUtc);
  if (!Number.isFinite(midnight)) return undefined;
  const startMs = midnight + startH * hour;
  const endMs = midnight + endH * hour;
  if (!(endMs > startMs)) return 0;
  const steps = Math.max(1, Math.ceil((endMs - startMs) / 300_000));
  let night = 0;
  for (let i = 0; i < steps; i++) {
    const f = (i + 0.5) / steps;
    const point = {
      latitude: from.latitude + f * (to.latitude - from.latitude),
      longitude: from.longitude + f * (to.longitude - from.longitude),
    };
    if (!daylight(point, startMs + f * (endMs - startMs))) night += (endH - startH) / steps;
  }
  return night;
}

function legSamples(input: ComfortScoreInput): LegSample[] {
  const route = input.route;
  const legs = route.legs ?? [];
  const positions = input.positions;
  const out: LegSample[] = [];
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const hours = Math.max(0, (leg.end ?? 0) - (leg.start ?? 0));
    // endPoint on Route legs is a grid {row,lane}; night sampling needs lon/lat track points only.
    const from = positions?.[i];
    const to = positions?.[i + 1];
    out.push({
      hours,
      wave: finite(leg.wave) ? leg.wave : finite(leg.midpoint?.wave) ? leg.midpoint!.wave : undefined,
      period: finite(leg.midpoint?.period) ? leg.midpoint!.period : undefined,
      wind: finite(leg.wind) ? leg.wind : finite(leg.midpoint?.wind) ? leg.midpoint!.wind : undefined,
      course: finite(leg.course) ? leg.course : undefined,
      waveFrom: finite(leg.midpoint?.waveFrom) ? leg.midpoint!.waveFrom : undefined,
      windFrom: finite(leg.midpoint?.windFrom) ? leg.midpoint!.windFrom : undefined,
      motorHours: Math.max(0, leg.motorHours ?? 0),
      propulsion: leg.propulsion,
      manoeuvre: leg.manoeuvre,
      oppositionKn: leg.opposition && finite(leg.opposition.component) ? leg.opposition.component : undefined,
      from,
      to,
      startH: leg.start ?? 0,
      endH: leg.end ?? 0,
    });
  }
  return out;
}

function mapScore(penalty: number, profile: ComfortProfile): ComfortScoreValue {
  const t = profile.scoreAtOrBelow;
  if (penalty <= t.five) return 5;
  if (penalty <= t.four) return 4;
  if (penalty <= t.three) return 3;
  if (penalty <= t.two) return 2;
  return 1;
}

function driverLabel(support: WindSupport, sea: SeaSector, steep: number | undefined, wave: number): string {
  const seaWord = sea === "head" ? "head seas" : sea === "beam" ? "beam seas"
    : sea === "quarter" ? "quartering seas" : "following seas";
  if (support === "bareMotor" && wave > 0.35) return "bare motoring in swell";
  if (steep !== undefined && steep >= 3 && sea === "head") return "steep head seas";
  if (support === "sailFull" && sea === "quarter") return "reaching in quartering seas";
  if (support === "motorsail") return "motorsailing";
  return seaWord;
}

/**
 * Score a weather route for HR38 comfort. Weather-off / empty legs → insufficient data.
 * Missing inputs are never coerced to calm (0).
 */
export function scorePassageComfort(input: ComfortScoreInput): ComfortScoreResult {
  const profile = input.profile ?? hr38ComfortProfile;
  const samples = legSamples(input);
  const totalH = samples.reduce((s, l) => s + l.hours, 0)
    || Math.max(0, (input.route.arrival ?? 0) - (input.route.departure ?? 0));

  if (!samples.length || !(totalH > 0)) {
    return {
      status: "insufficient-data",
      coverage: 0,
      reason: "No underway legs to score",
      missing: { gusts: true },
    };
  }

  let coveredH = 0;
  let weighted = 0;
  let weightH = 0;
  let stretch = emptyStretch;
  const driverHours = new Map<string, number>();

  for (const leg of samples) {
    if (!(leg.hours > 0)) continue;
    // Required for a scored hour: wave + wind + course + wave direction (for sector).
    const ready = finite(leg.wave) && finite(leg.wind) && finite(leg.course) && finite(leg.waveFrom);
    if (!ready) continue;
    coveredH += leg.hours;

    const steep = finite(leg.period) ? steepnessPercent(leg.wave!, leg.period!) : undefined;
    const sea = seaSector(leg.waveFrom!, leg.course!);
    const support = windSupport(leg, profile);
    let penalty = baseSeverity(leg.wave!, steep, profile);
    penalty *= profile.seaEncounter[sea];
    penalty *= profile.supportFactor[support];
    penalty *= profile.interaction[support][sea];
    penalty += reefExtra(leg.wind!, profile);
    if (leg.oppositionKn !== undefined && leg.oppositionKn > 0) penalty += profile.oppositionPenalty;
    if (leg.manoeuvre === "Tack" || leg.manoeuvre === "Gybe") penalty += profile.manoeuvrePenalty;
    if (leg.motorHours > 0) penalty += profile.motorPenaltyPerH * Math.min(leg.hours, leg.motorHours);

    const nightH = nightHoursOnLeg(leg.from, leg.to, leg.startH, leg.endH, input.midnightUtc);
    if (nightH !== undefined && nightH > 0) penalty += profile.nightPenaltyPerH * nightH;

    weighted += penalty * leg.hours;
    weightH += leg.hours;
    stretch = accumulate(stretch, leg.startH, leg.hours, penalty >= profile.stretchFlagAt);

    const label = driverLabel(support, sea, steep, leg.wave!);
    driverHours.set(label, (driverHours.get(label) ?? 0) + leg.hours);
  }

  const coverage = totalH > 0 ? coveredH / totalH : 0;
  if (coverage < profile.minCoverage || !(weightH > 0)) {
    return {
      status: "insufficient-data",
      coverage,
      reason: coverage < profile.minCoverage
        ? "Fewer than " + Math.round(profile.minCoverage * 100) + "% of underway hours have wind, wave and direction samples"
        : "Required wind/wave samples missing",
      missing: { gusts: true },
    };
  }

  const mean = weighted / weightH;
  const stretchCost = stretch.longest > 0
    ? mean + Math.min(4, stretch.longest * 0.35)
    : mean;
  const fatigue = profile.fatiguePerH * totalH;
  const blended = (1 - profile.stretchWeight) * mean + profile.stretchWeight * stretchCost + fatigue;
  const score = mapScore(blended, profile);

  const drivers = [...driverHours.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([label, hours]) => Math.round(hours * 10) / 10 + " h " + label);

  return {
    status: "scored",
    score,
    coverage,
    penalty: blended,
    drivers,
    missing: { gusts: true },
  };
}

/** Compact label for cards and compare rows. */
export function formatComfortScore(result: ComfortScoreResult | undefined): string {
  if (!result) return "—";
  if (result.status === "insufficient-data") return "Insufficient data";
  const cov = Math.round(result.coverage * 100);
  return result.score + "/5 · " + cov + "% coverage";
}
