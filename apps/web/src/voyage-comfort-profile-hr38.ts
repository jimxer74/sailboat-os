/**
 * Editable HR38 comfort profile for the step 3 passage comfort score.
 * Jani owns these values; they encode boat-specific experience, not generic sailing wisdom.
 * See docs/comfort-score.md.
 */

export type SeaSector = "head" | "beam" | "quarter" | "follow";
export type WindSupport = "sailFull" | "motorsail" | "bareMotor" | "motorFlat";

export type ComfortProfile = {
  id: string;
  label: string;
  /** Waterline length (m) used to scale wave height. */
  lwlM: number;
  /** True wind (kn) below which bare motoring is assumed (sails down). */
  bareMotorWindKn: number;
  /**
   * True wind (kn) forward-of-beam threshold for “sails in shape” motorsailing.
   * Apparent wind is not on the route contract yet; the scorer uses true wind.
   */
  motorsailWindKn: number;
  /** Wave height (m) at or below which motoring counts as flat water. */
  flatWaveM: number;
  /** Reef / work bands on true wind (kn). */
  reef: { r1Kn: number; r2Kn: number; r3Kn: number };
  /** Extra penalty for reef bands (motion is separate; this is workload). */
  reefPenalty: { r1: number; r2: number; r3: number };
  /** Multiplier on base severity by sea sector (encounter / roll feel). */
  seaEncounter: Record<SeaSector, number>;
  /**
   * Multiplier on base severity by wind-support state.
   * Values &lt; 1 reduce severity; bareMotor in swell is the worst case (&gt; 1).
   */
  supportFactor: Record<WindSupport, number>;
  /** Extra flat add when wind-against-current is present on the leg. */
  oppositionPenalty: number;
  /** Penalty per night hour on the leg. */
  nightPenaltyPerH: number;
  /** Flat add when the leg starts with a tack or gybe. */
  manoeuvrePenalty: number;
  /** Mild penalty per motoring hour (fatigue / noise), after support classification. */
  motorPenaltyPerH: number;
  /** Mild fatigue add per total underway hour (applied once at aggregation). */
  fatiguePerH: number;
  /**
   * Interaction table: support × sea → relative penalty scale (1 = neutral).
   * Encodes Jani’s HR38 notes (reaching + quartering comfortable; bare motor in swell worst).
   */
  interaction: Record<WindSupport, Record<SeaSector, number>>;
  /**
   * Continuous-stretch blend: final = (1 - stretchWeight) × mean + stretchWeight × stretchCost.
   * stretchCost grows with the longest high-penalty run.
   */
  stretchWeight: number;
  /** Leg penalty at or above this value counts toward the worst continuous stretch. */
  stretchFlagAt: number;
  /** Minimum share of underway hours with required inputs before a numeric score is shown. */
  minCoverage: number;
  /**
   * Map blended penalty → score 1–5 (5 = most comfortable).
   * Thresholds are upper bounds for each score (inclusive).
   */
  scoreAtOrBelow: { five: number; four: number; three: number; two: number };
};

/** Default HR38 profile — starting calibration; adjust after real passages. */
export const hr38ComfortProfile: ComfortProfile = {
  id: "hr38",
  label: "Hallberg-Rassy 38",
  lwlM: 9.5,
  bareMotorWindKn: 6,
  motorsailWindKn: 9,
  flatWaveM: 0.35,
  reef: { r1Kn: 18, r2Kn: 25, r3Kn: 30 },
  reefPenalty: { r1: 0.15, r2: 0.55, r3: 1.1 },
  seaEncounter: {
    head: 1.35,
    beam: 1.05,
    quarter: 0.95,
    follow: 0.85,
  },
  supportFactor: {
    sailFull: 0.75,
    motorsail: 0.7,
    bareMotor: 1.45,
    motorFlat: 0.55,
  },
  oppositionPenalty: 0.45,
  nightPenaltyPerH: 0.12,
  manoeuvrePenalty: 0.2,
  motorPenaltyPerH: 0.05,
  fatiguePerH: 0.04,
  interaction: {
    // Beam/broad reach + quartering seas: wind pressure steadies the boat.
    sailFull: { head: 1.35, beam: 0.9, quarter: 0.7, follow: 0.85 },
    motorsail: { head: 1.15, beam: 0.8, quarter: 0.75, follow: 0.8 },
    // Bare motoring in swell: highest penalty (no sail support, HR38 rolls).
    bareMotor: { head: 1.5, beam: 1.55, quarter: 1.45, follow: 1.35 },
    motorFlat: { head: 0.6, beam: 0.55, quarter: 0.55, follow: 0.5 },
  },
  stretchWeight: 0.35,
  stretchFlagAt: 2.5,
  minCoverage: 0.6,
  scoreAtOrBelow: { five: 1.2, four: 2.2, three: 3.6, two: 5.4 },
};
