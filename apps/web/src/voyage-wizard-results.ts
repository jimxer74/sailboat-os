import { hour, type Forecast, type Point } from "./ionian-forecast";
import { ScheduleError } from "./voyage-schedule";
import { relativeAngle, type Route } from "./voyage-planner";
import type { Corridor } from "./voyage-corridor";
import { scorePassageComfort, type ComfortScoreResult } from "./voyage-comfort-score";

/** Prototype defaults for the first step 3 pass. Shown on screen; never presented as the boat's known speed. */
export const PROTOTYPE_SPEED_KN = 5;
/**
 * Engine APIs require positive wind/wave limits. The wizard does not apply crew cutoffs;
 * these open ceilings only satisfy the contract so routes are ranked and peaks shown.
 */
export const OPEN_WIND_LIMIT_KN = 99;
export const OPEN_WAVE_LIMIT_M = 20;
/** @deprecated Use OPEN_WIND_LIMIT_KN — no hard 25 kn crew limit in the wizard. */
export const PROTOTYPE_WIND_LIMIT_KN = OPEN_WIND_LIMIT_KN;
/** @deprecated Use OPEN_WAVE_LIMIT_M — no hard 2 m crew limit in the wizard. */
export const PROTOTYPE_WAVE_LIMIT_M = OPEN_WAVE_LIMIT_M;

/**
 * Counts from an independent weather-check batch: stress scenarios in `stress`, ensemble wind
 * members in `ensemble` when downloaded. Each batch counts met, failed and unknown replays;
 * missing evidence stays `unknown` and never collapses into met or failed.
 */
export type UncertaintyCounts = { total: number; met: number; failed: number; unknown: number };
export type UncertaintySummary = { stress: UncertaintyCounts; ensemble?: UncertaintyCounts };

export type PassageResult =
  | { weatherUsed: false; departureUtc: string; arrivalUtc: string; miles: number; legs: { nm: number; hours: number }[]; marginMinutes?: number }
  | { weatherUsed: true; departureUtc: string; arrivalUtc: string; miles: number; marginMinutes?: number;
      route: Route; plan: { replay?: import("./voyage-gust-replay").Context; options: { label: string; route: Route; uncertainty?: UncertaintySummary }[]; preferred?: Route; failure?: { reasons: string[]; restrictions?: string[] } };
      midnightUtc: string; horizonUtc: string; polarSource?: "example" | "provided";
      highlights?: (signal?: AbortSignal) => {
        option: { route: Route; departureUtc: string; arrivalUtc: string; positions?: Point[]; uncertainty?: UncertaintySummary };
        labels: string[]; withinAllowance: boolean;
      }[];
    };

/** Hours spent close-hauled / beam / downwind under sail, plus motoring and passage total. */
export type PassageMix = {
  closeH: number;
  beamH: number;
  downwindH: number;
  motorH: number;
  totalH: number;
};

/**
 * Hours by relative wave direction, plus peak height and period at that peak.
 * Relative angle bands: head &lt; 45°, beam 45–90°, quartering 90–135°, following ≥ 135°.
 * `minPeriodS` is the shortest period among legs at the maximum wave height — not the
 * overall smallest period on the route.
 */
export type WaveMix = {
  headH: number;
  beamH: number;
  quarterH: number;
  followH: number;
  totalH: number;
  peakWaveM?: number;
  /** Shortest period (s) on legs that carry the peak wave height. */
  minPeriodS?: number;
};

/**
 * Hours by significant wave height band, plus peak height and max steepness.
 * Bands (m): calm &lt; 0.5, slight 0.5–1, moderate 1–1.5, rough 1.5–2, high ≥ 2.
 * Steepness uses the same deep-water H/L% approximation as the comfort model.
 */
export type WaveHeightMix = {
  calmH: number;
  slightH: number;
  moderateH: number;
  roughH: number;
  highH: number;
  totalH: number;
  peakWaveM?: number;
  /** Peak wave steepness (%) when height and period samples exist. */
  maxSteepnessPct?: number;
};

/**
 * Hours by mean wind-speed band on each leg, plus peak sustained wind.
 * Bands: light &lt; 10 kn, moderate 10–20, strong 20–30, gale ≥ 30.
 * `peakGustKn` is only set when the route carries a gust sample (not invented).
 */
export type WindMix = {
  lightH: number;
  moderateH: number;
  strongH: number;
  galeH: number;
  totalH: number;
  peakWindKn?: number;
  peakGustKn?: number;
};

export type ResultCard = {
  /** Per-leg forecast maxima for the Compare capability margins. */
  exposureLegs?: import("./voyage-capability-margins").ExposureLeg[];
  /** Per-leg track details for the advisory sailplan comparison. */
  sailplanLegs?: import("./voyage-sailplan").SailplanLeg[];
  windowGusts?: import("./voyage-planner-weather").WindowGusts;
  id: string;
  label: string;
  selected: boolean;
  leaveUtc: string;
  arriveUtc: string;
  miles: number;
  hours: number;
  peakWind?: number;
  peakWave?: number;
  /** Meteorological "from" bearing (degrees), when a directional sample exists on the peak leg. */
  peakWindFrom?: number;
  peakWaveFrom?: number;
  motorHours?: number;
  weatherUsed: boolean;
  /** Lon/lat track for the step 3 options map. Prefer engine highlight/advisory positions. */
  positions?: Point[];
  /** Point-of-sail / motor mix for the details card chart. */
  mix?: PassageMix;
  /** Relative wave-direction mix for the Wave direction chart. */
  waves?: WaveMix;
  /** Significant-wave-height band mix for the Wave height chart. */
  waveHeights?: WaveHeightMix;
  /** Wind-speed band mix for the Wind chart. */
  winds?: WindMix;
  /** Current direction mix for the Current chart (when currents were modelled). */
  currents?: CurrentMix;
  /** Per-leg map colouring for the selected track. */
  mapPaint?: CardMapPaint;
  /** HR38 passage comfort score (1–5) or insufficient-data. Advisory only. */
  comfort?: ComfortScoreResult;
  /**
   * Independent-weather-check counts for this option. Stress scenarios always; wind members when an
   * ensemble was downloaded. Missing evidence stays `unknown` — never silently a success. Shown in
   * the Compare dialog so resilience is visible across all options, not only the selected one.
   */
  uncertainty?: UncertaintySummary;
};

/**
 * Hours by current relative to course, plus the strongest wind-against-current component.
 * Along-track: head (against), tail (with); otherwise cross.
 */
export type CurrentMix = {
  headH: number;
  tailH: number;
  crossH: number;
  totalH: number;
  /** Peak current speed (kn) across legs with a current sample. */
  maxCurrentKn?: number;
  /** Peak opposing-flow component (kn) when wind and current oppose on a leg. */
  maxOpposingKn?: number;
};

export type MapPaintMode = "sail" | "waves" | "waveHeight" | "wind" | "current";

export type PaintedSegment = {
  from: Point;
  to: Point;
  /** Shared swatch / stroke class, e.g. wz-mix-red. */
  cls: string;
  label: string;
  /** Stronger map stroke — used for wind-against-current legs. */
  emphasis?: boolean;
};

export type ManoeuvreMark = {
  at: Point;
  kind: "Tack" | "Gybe";
};

/**
 * Wind sample for the step-3 wind-arrow overlay (own map toggle).
 * Tip points where the wind blows (`towardDeg`); `fromDeg` is meteorological wind-from
 * (used to place the arrow on the windward side of the track).
 * `color` is a fine-grained strength ramp (light green → red). Fixed arrow size.
 */
export type WindBarbMark = {
  at: Point;
  /** Degrees true, direction the wind comes from. */
  fromDeg: number;
  /** Degrees true, direction the wind blows (arrow tip). */
  towardDeg: number;
  /** Leg course degrees true — used to offset the arrow off the track. */
  courseDeg: number;
  kn: number;
  /** Original route leg, even when the overlay skips dense or missing samples. */
  legIndex?: number;
  /** Forecast maximum for the hour containing this leg's midpoint. */
  gustKn?: number;
  gustEndUtc?: string;
  /** CSS colour from `windArrowColor(kn)`. */
  color: string;
  label: string;
};

/**
 * Wave-height sample for the step-3 wave-arrow overlay (own map toggle).
 * Open chevron arrow (not the filled wind triangle); tip = wave travel direction.
 * `color` follows the wave-height ramp (green → violet). Fixed size.
 */
export type WaveHeightMark = {
  at: Point;
  /** Leg course degrees true — used to offset the mark off the track. */
  courseDeg: number;
  /** Wave-from when known; places the mark on the waveward side. */
  fromDeg?: number;
  /** Degrees true, direction waves travel (arrow tip). Falls back to course when unknown. */
  towardDeg: number;
  meters: number;
  periodS?: number;
  /** CSS colour from `waveHeightColor(meters)`. */
  color: string;
  label: string;
};

export type CardMapPaint = {
  sail: PaintedSegment[];
  waves: PaintedSegment[];
  waveHeight: PaintedSegment[];
  wind: PaintedSegment[];
  current: PaintedSegment[];
  manoeuvres: ManoeuvreMark[];
  /** Along-track wind samples for the optional wind-arrow overlay. */
  windBarbs: WindBarbMark[];
  /** Along-track wave-height samples for the optional wave-arrow overlay. */
  waveMarks: WaveHeightMark[];
};

/**
 * Split underway time into close / beam / downwind sail and motoring.
 * True wind angle bands: close &lt; 60°, beam 60–120°, downwind ≥ 120°.
 * Legs without a wind-from sample put remaining sail time in beam (neutral middle).
 */
export function passageMix(route: {
  legs?: Route["legs"];
  motorHours?: number;
  departure?: number;
  arrival?: number;
}, fallbackHours?: number): PassageMix {
  let closeH = 0, beamH = 0, downwindH = 0, motorH = 0;
  const legs = route.legs ?? [];
  for (const leg of legs) {
    const hours = Math.max(0, (leg.end ?? 0) - (leg.start ?? 0));
    if (!hours) continue;
    const motor = Math.min(hours, Math.max(0, leg.motorHours ?? 0));
    const sail = hours - motor;
    motorH += motor;
    if (sail <= 1e-9) continue;
    const windFrom = leg.midpoint?.windFrom;
    if (windFrom === undefined || !Number.isFinite(windFrom) || !Number.isFinite(leg.course)) {
      beamH += sail;
      continue;
    }
    const twa = relativeAngle(windFrom, leg.course);
    if (twa < 60) closeH += sail;
    else if (twa < 120) beamH += sail;
    else downwindH += sail;
  }
  const span = fallbackHours ?? (route.arrival !== undefined && route.departure !== undefined
    ? Math.max(0, route.arrival - route.departure) : undefined);
  const parts = closeH + beamH + downwindH + motorH;
  if (!legs.length || parts <= 1e-9) {
    const total = span ?? Math.max(0, route.motorHours ?? 0);
    const motor = Math.min(total, Math.max(0, route.motorHours ?? total));
    return { closeH: 0, beamH: 0, downwindH: 0, motorH: motor, totalH: total };
  }
  return { closeH, beamH, downwindH, motorH, totalH: span !== undefined ? Math.max(parts, span) : parts };
}

/**
 * Split underway time by relative wave direction (wave-from vs course).
 * Legs without wave-from stay out of the directional buckets; peak height comes from the
 * route, and period is taken from legs at that peak height. Returns undefined when there
 * is nothing to chart.
 */
export function passageWaves(route: Pick<Route, "legs" | "peakWave" | "departure" | "arrival">): WaveMix | undefined {
  let headH = 0, beamH = 0, quarterH = 0, followH = 0;
  let anyWave = false;
  let peakFromLegs = -Infinity;
  for (const leg of route.legs ?? []) {
    const hours = Math.max(0, (leg.end ?? 0) - (leg.start ?? 0));
    if (Number.isFinite(leg.wave)) {
      anyWave = true;
      peakFromLegs = Math.max(peakFromLegs, leg.wave);
    }
    if (!hours) continue;
    const waveFrom = leg.midpoint?.waveFrom;
    if (waveFrom === undefined || !Number.isFinite(waveFrom) || !Number.isFinite(leg.course)) continue;
    anyWave = true;
    const rwa = relativeAngle(waveFrom, leg.course);
    if (rwa < 45) headH += hours;
    else if (rwa < 90) beamH += hours;
    else if (rwa < 135) quarterH += hours;
    else followH += hours;
  }
  const directed = headH + beamH + quarterH + followH;
  const peakWaveM = route.peakWave !== undefined && Number.isFinite(route.peakWave)
    ? route.peakWave
    : (peakFromLegs > -Infinity ? peakFromLegs : undefined);
  let minPeriodS: number | undefined;
  if (peakWaveM !== undefined) {
    for (const leg of route.legs ?? []) {
      if (!(Number.isFinite(leg.wave) && leg.wave >= peakWaveM - 1e-9)) continue;
      const period = leg.midpoint?.period;
      if (period !== undefined && Number.isFinite(period) && period > 0)
        minPeriodS = minPeriodS === undefined ? period : Math.min(minPeriodS, period);
    }
  }
  if (!anyWave && peakWaveM === undefined && minPeriodS === undefined && directed <= 1e-9) return undefined;
  const span = route.arrival !== undefined && route.departure !== undefined
    ? Math.max(0, route.arrival - route.departure) : undefined;
  return {
    headH, beamH, quarterH, followH,
    totalH: span !== undefined ? Math.max(directed, span) : directed,
    peakWaveM,
    minPeriodS,
  };
}

/** Deep-water steepness (%) · same H/L approximation as voyage-comfort seaState. */
export function waveSteepnessPercent(waveM: number, periodS: number): number | undefined {
  if (!(waveM > 0) || !(periodS > 0) || !Number.isFinite(waveM) || !Number.isFinite(periodS)) return undefined;
  const length = 9.81 * periodS * periodS / (2 * Math.PI);
  if (!(length > 0)) return undefined;
  return 100 * waveM / length;
}

function waveHeightBand(m: number): "calm" | "slight" | "moderate" | "rough" | "high" {
  if (m < 0.5) return "calm";
  if (m < 1) return "slight";
  if (m < 1.5) return "moderate";
  if (m < 2) return "rough";
  return "high";
}

/**
 * Split underway time by significant wave height. Returns undefined when there is no wave sample.
 */
export function passageWaveHeights(route: Pick<Route, "legs" | "peakWave" | "departure" | "arrival">): WaveHeightMix | undefined {
  let calmH = 0, slightH = 0, moderateH = 0, roughH = 0, highH = 0;
  let anyWave = false;
  let maxSteepnessPct: number | undefined;
  for (const leg of route.legs ?? []) {
    const hours = Math.max(0, (leg.end ?? 0) - (leg.start ?? 0));
    const wave = Number.isFinite(leg.wave) ? leg.wave : leg.midpoint?.wave;
    if (wave === undefined || !Number.isFinite(wave)) continue;
    anyWave = true;
    const period = leg.midpoint?.period;
    if (period !== undefined && Number.isFinite(period)) {
      const steep = waveSteepnessPercent(wave, period);
      if (steep !== undefined)
        maxSteepnessPct = maxSteepnessPct === undefined ? steep : Math.max(maxSteepnessPct, steep);
    }
    if (!hours) continue;
    const band = waveHeightBand(wave);
    if (band === "calm") calmH += hours;
    else if (band === "slight") slightH += hours;
    else if (band === "moderate") moderateH += hours;
    else if (band === "rough") roughH += hours;
    else highH += hours;
  }
  const peakWaveM = route.peakWave !== undefined && Number.isFinite(route.peakWave) ? route.peakWave : undefined;
  const parts = calmH + slightH + moderateH + roughH + highH;
  if (!anyWave && peakWaveM === undefined && maxSteepnessPct === undefined) return undefined;
  const span = route.arrival !== undefined && route.departure !== undefined
    ? Math.max(0, route.arrival - route.departure) : undefined;
  return {
    calmH, slightH, moderateH, roughH, highH,
    totalH: span !== undefined ? Math.max(parts, span) : parts,
    peakWaveM,
    maxSteepnessPct,
  };
}

function windBand(kn: number): "light" | "moderate" | "strong" | "gale" {
  if (kn < 10) return "light";
  if (kn < 20) return "moderate";
  if (kn < 30) return "strong";
  return "gale";
}

function sailClass(leg: Route["legs"][number]): { cls: string; label: string } {
  const hours = Math.max(0, (leg.end ?? 0) - (leg.start ?? 0));
  const motor = Math.min(hours, Math.max(0, leg.motorHours ?? 0));
  if (hours > 0 && motor >= hours / 2) return { cls: "wz-mix-gray", label: "Motor" };
  const windFrom = leg.midpoint?.windFrom;
  if (windFrom === undefined || !Number.isFinite(windFrom) || !Number.isFinite(leg.course))
    return { cls: "wz-mix-green", label: "Beam" };
  const twa = relativeAngle(windFrom, leg.course);
  if (twa < 60) return { cls: "wz-mix-red", label: "Close" };
  if (twa < 120) return { cls: "wz-mix-green", label: "Beam" };
  return { cls: "wz-mix-blue", label: "Downwind" };
}

function waveClass(leg: Route["legs"][number]): { cls: string; label: string } | undefined {
  const waveFrom = leg.midpoint?.waveFrom;
  if (waveFrom === undefined || !Number.isFinite(waveFrom) || !Number.isFinite(leg.course)) return undefined;
  const rwa = relativeAngle(waveFrom, leg.course);
  if (rwa < 45) return { cls: "wz-mix-red", label: "Head seas" };
  if (rwa < 90) return { cls: "wz-mix-yellow", label: "Beam seas" };
  if (rwa < 135) return { cls: "wz-mix-blue", label: "Quartering seas" };
  return { cls: "wz-mix-green", label: "Following seas" };
}

function waveHeightClass(leg: Route["legs"][number]): { cls: string; label: string } | undefined {
  const wave = Number.isFinite(leg.wave) ? leg.wave : leg.midpoint?.wave;
  if (wave === undefined || !Number.isFinite(wave)) return undefined;
  const band = waveHeightBand(wave);
  if (band === "calm") return { cls: "wz-mix-green", label: "0–0.5 m" };
  if (band === "slight") return { cls: "wz-mix-yellow", label: "0.5–1 m" };
  if (band === "moderate") return { cls: "wz-mix-orange", label: "1–1.5 m" };
  if (band === "rough") return { cls: "wz-mix-red", label: "1.5–2 m" };
  return { cls: "wz-mix-violet", label: "2+ m" };
}

function windClass(leg: Route["legs"][number]): { cls: string; label: string } | undefined {
  const wind = Number.isFinite(leg.wind) ? leg.wind : leg.midpoint?.wind;
  if (wind === undefined || !Number.isFinite(wind)) return undefined;
  const band = windBand(wind);
  if (band === "light") return { cls: "wz-mix-green", label: "Light 0–10 kn" };
  if (band === "moderate") return { cls: "wz-mix-yellow", label: "Moderate 10–20 kn" };
  if (band === "strong") return { cls: "wz-mix-orange", label: "Strong 20–30 kn" };
  return { cls: "wz-mix-red", label: "Gale 30+ kn" };
}

const rad = Math.PI / 180;

/** Classify current relative to ground course: head / tail / cross. */
export function currentRelative(
  course: number,
  flow: { speed: number; toward: number },
): "head" | "tail" | "cross" | undefined {
  if (!(flow.speed > 0) || !Number.isFinite(course) || !Number.isFinite(flow.toward)) return undefined;
  const angle = (flow.toward - course) * rad;
  const along = flow.speed * Math.cos(angle);
  const across = flow.speed * Math.sin(angle);
  if (Math.abs(across) >= Math.abs(along)) return "cross";
  return along < 0 ? "head" : "tail";
}

function currentClass(leg: Route["legs"][number]): { cls: string; label: string } | undefined {
  if (!leg.current || !(leg.current.speed > 0)) return undefined;
  const kind = currentRelative(leg.course, leg.current);
  if (kind === "head") return { cls: "wz-mix-red", label: "Head current" };
  if (kind === "tail") return { cls: "wz-mix-green", label: "Tail current" };
  if (kind === "cross") return { cls: "wz-mix-blue", label: "Cross current" };
  return undefined;
}

/**
 * Split underway time by current vs course. Returns undefined when no current samples exist.
 */
export function passageCurrents(route: Pick<Route, "legs" | "departure" | "arrival">): CurrentMix | undefined {
  let headH = 0, tailH = 0, crossH = 0;
  let maxCurrentKn: number | undefined;
  let maxOpposingKn: number | undefined;
  let any = false;
  for (const leg of route.legs ?? []) {
    const hours = Math.max(0, (leg.end ?? 0) - (leg.start ?? 0));
    if (leg.current && leg.current.speed > 0) {
      any = true;
      maxCurrentKn = maxCurrentKn === undefined ? leg.current.speed : Math.max(maxCurrentKn, leg.current.speed);
    }
    const opp = leg.opposition?.component;
    if (opp !== undefined && Number.isFinite(opp) && opp > 0)
      maxOpposingKn = maxOpposingKn === undefined ? opp : Math.max(maxOpposingKn, opp);
    if (!hours || !leg.current || !(leg.current.speed > 0)) continue;
    const kind = currentRelative(leg.course, leg.current);
    if (kind === "head") headH += hours;
    else if (kind === "tail") tailH += hours;
    else if (kind === "cross") crossH += hours;
  }
  if (!any && maxOpposingKn === undefined) return undefined;
  const parts = headH + tailH + crossH;
  const span = route.arrival !== undefined && route.departure !== undefined
    ? Math.max(0, route.arrival - route.departure) : undefined;
  return {
    headH, tailH, crossH,
    totalH: span !== undefined ? Math.max(parts, span) : parts,
    maxCurrentKn,
    maxOpposingKn,
  };
}

/**
 * Build colourable track segments from corridor positions and route legs.
 * `positions[i]→positions[i+1]` matches leg i. Manoeuvres are marked at the leg start.
 * Wind and wave arrows (optional map overlays) sit at sampled leg midpoints.
 */
export function buildRouteMapPaint(
  positions: Point[] | undefined,
  route: Pick<Route, "legs">,
): CardMapPaint | undefined {
  const legs = route.legs ?? [];
  if (!positions || positions.length < 2 || !legs.length) return undefined;
  const sail: PaintedSegment[] = [];
  const waves: PaintedSegment[] = [];
  const waveHeight: PaintedSegment[] = [];
  const wind: PaintedSegment[] = [];
  const current: PaintedSegment[] = [];
  const manoeuvres: ManoeuvreMark[] = [];
  const windBarbs: WindBarbMark[] = [];
  const waveMarks: WaveHeightMark[] = [];
  const n = Math.min(legs.length, positions.length - 1);
  // Cap overlays so long passages stay readable (~one every few legs when dense).
  const step = Math.max(1, Math.ceil(n / 20));
  for (let i = 0; i < n; i++) {
    const from = positions[i], to = positions[i + 1];
    const leg = legs[i];
    const sailPaint = sailClass(leg);
    sail.push({ from, to, cls: sailPaint.cls, label: sailPaint.label });
    const wavePaint = waveClass(leg);
    if (wavePaint) waves.push({ from, to, cls: wavePaint.cls, label: wavePaint.label });
    const heightPaint = waveHeightClass(leg);
    if (heightPaint) waveHeight.push({ from, to, cls: heightPaint.cls, label: heightPaint.label });
    const windPaint = windClass(leg);
    if (windPaint) wind.push({ from, to, cls: windPaint.cls, label: windPaint.label });
    const currentPaint = currentClass(leg);
    if (currentPaint) {
      const oppose = (leg.opposition?.component ?? 0) > 0;
      current.push({
        from, to, cls: currentPaint.cls,
        label: currentPaint.label + (oppose ? " · wind against current" : ""),
        ...(oppose ? { emphasis: true as const } : {}),
      });
    }
    if (leg.manoeuvre === "Tack" || leg.manoeuvre === "Gybe")
      manoeuvres.push({ at: from, kind: leg.manoeuvre });
    if (i % step === 0) {
      const barb = windBarbForLeg(from, to, leg);
      if (barb) windBarbs.push({ ...barb, legIndex: i });
      const mark = waveHeightMarkForLeg(from, to, leg);
      if (mark) waveMarks.push(mark);
    }
  }
  if (!sail.length && !waves.length && !waveHeight.length && !wind.length && !current.length) return undefined;
  return { sail, waves, waveHeight, wind, current, manoeuvres, windBarbs, waveMarks };
}

function windBarbForLeg(
  from: Point,
  to: Point,
  leg: Route["legs"][number],
): WindBarbMark | undefined {
  const windFrom = leg.midpoint?.windFrom;
  const kn = Number.isFinite(leg.wind) ? leg.wind : leg.midpoint?.wind;
  if (windFrom === undefined || !Number.isFinite(windFrom) || kn === undefined || !Number.isFinite(kn))
    return undefined;
  const fromDeg = ((windFrom % 360) + 360) % 360;
  const paint = windClass(leg);
  return {
    at: {
      latitude: (from.latitude + to.latitude) / 2,
      longitude: (from.longitude + to.longitude) / 2,
    },
    fromDeg,
    towardDeg: (fromDeg + 180) % 360,
    courseDeg: legCourseDeg(from, to, leg),
    kn,
    color: windArrowColor(kn),
    label: (paint?.label ?? (Math.round(kn) + " kn")) + " · from " + Math.round(windFrom) + "°",
  };
}

function legCourseDeg(from: Point, to: Point, leg: Route["legs"][number]): number {
  const dLat = to.latitude - from.latitude;
  const dLon = to.longitude - from.longitude;
  if (Number.isFinite(leg.course)) return ((leg.course % 360) + 360) % 360;
  return ((Math.atan2(dLon * Math.cos(((from.latitude + to.latitude) / 2) * Math.PI / 180), dLat) * 180 / Math.PI) + 360) % 360;
}

function waveHeightMarkForLeg(
  from: Point,
  to: Point,
  leg: Route["legs"][number],
): WaveHeightMark | undefined {
  const meters = Number.isFinite(leg.wave) ? leg.wave : leg.midpoint?.wave;
  if (meters === undefined || !Number.isFinite(meters)) return undefined;
  const paint = waveHeightClass(leg);
  const waveFrom = leg.midpoint?.waveFrom;
  const periodS = Number.isFinite(leg.midpoint?.period) ? leg.midpoint!.period : undefined;
  const courseDeg = legCourseDeg(from, to, leg);
  const fromDeg = waveFrom !== undefined && Number.isFinite(waveFrom)
    ? ((waveFrom % 360) + 360) % 360
    : undefined;
  return {
    at: {
      latitude: (from.latitude + to.latitude) / 2,
      longitude: (from.longitude + to.longitude) / 2,
    },
    courseDeg,
    fromDeg,
    towardDeg: fromDeg !== undefined ? (fromDeg + 180) % 360 : courseDeg,
    meters,
    periodS,
    color: waveHeightColor(meters),
    label: (paint?.label ?? (meters.toFixed(1) + " m")) +
      (fromDeg !== undefined ? " · from " + Math.round(fromDeg) + "°" : "") +
      (periodS !== undefined ? " · " + Math.round(periodS) + " s" : ""),
  };
}

/** Fine wind-strength ramp: very light green → green → yellow → orange → red. */
const WIND_ARROW_COLOR_STOPS: { kn: number; rgb: [number, number, number] }[] = [
  { kn: 0, rgb: [198, 236, 208] },
  { kn: 7, rgb: [110, 196, 130] },
  { kn: 12, rgb: [42, 143, 92] },
  { kn: 18, rgb: [212, 160, 23] },
  { kn: 25, rgb: [217, 119, 6] },
  { kn: 34, rgb: [194, 59, 46] },
];

/** Wave-height ramp aligned with chart bands: green → yellow → orange → red → violet. */
const WAVE_HEIGHT_COLOR_STOPS: { m: number; rgb: [number, number, number] }[] = [
  { m: 0, rgb: [198, 236, 208] },
  { m: 0.5, rgb: [42, 143, 92] },
  { m: 1, rgb: [212, 160, 23] },
  { m: 1.5, rgb: [217, 119, 6] },
  { m: 2, rgb: [194, 59, 46] },
  { m: 2.8, rgb: [91, 44, 111] },
];

/** Continuous CSS colour for wind arrows from true-wind speed (kn). */
export function windArrowColor(kn: number): string {
  return rampColor(Math.max(0, Number.isFinite(kn) ? kn : 0), WIND_ARROW_COLOR_STOPS.map(s => ({ at: s.kn, rgb: s.rgb })));
}

/** Continuous CSS colour for wave-height ripples from significant height (m). */
export function waveHeightColor(meters: number): string {
  return rampColor(Math.max(0, Number.isFinite(meters) ? meters : 0), WAVE_HEIGHT_COLOR_STOPS.map(s => ({ at: s.m, rgb: s.rgb })));
}

function rampColor(v: number, stops: { at: number; rgb: [number, number, number] }[]): string {
  if (v <= stops[0].at) return rgbCss(stops[0].rgb);
  const last = stops[stops.length - 1];
  if (v >= last.at) return rgbCss(last.rgb);
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    if (v > b.at) continue;
    const t = (v - a.at) / (b.at - a.at);
    return rgbCss([
      Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
      Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
      Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
    ]);
  }
  return rgbCss(last.rgb);
}

function rgbCss(rgb: [number, number, number]) {
  return "rgb(" + rgb[0] + ", " + rgb[1] + ", " + rgb[2] + ")";
}

/**
 * Which side of the track the wind approaches from (+1 starboard, −1 port).
 * Relative wind-from in (0°, 180°) is starboard; otherwise port (incl. dead ahead / astern).
 */
export function windBarbSide(courseDeg: number, fromDeg: number): 1 | -1 {
  const rel = (((fromDeg - courseDeg) % 360) + 360) % 360;
  return rel > 0 && rel < 180 ? 1 : -1;
}

/**
 * Split underway time by leg mean wind into light / moderate / strong / gale.
 * Returns undefined when there is no wind sample to chart.
 */
export function passageWinds(route: Pick<Route, "legs" | "peakWind" | "departure" | "arrival"> & {
  peakGust?: number;
}): WindMix | undefined {
  let lightH = 0, moderateH = 0, strongH = 0, galeH = 0;
  let anyWind = false;
  let peakGustKn: number | undefined =
    route.peakGust !== undefined && Number.isFinite(route.peakGust) ? route.peakGust : undefined;
  for (const leg of route.legs ?? []) {
    const hours = Math.max(0, (leg.end ?? 0) - (leg.start ?? 0));
    const wind = Number.isFinite(leg.wind) ? leg.wind : leg.midpoint?.wind;
    if (wind === undefined || !Number.isFinite(wind)) continue;
    anyWind = true;
    if (!hours) continue;
    const band = windBand(wind);
    if (band === "light") lightH += hours;
    else if (band === "moderate") moderateH += hours;
    else if (band === "strong") strongH += hours;
    else galeH += hours;
    // Gusts are not on the current route contract; keep an optional hook for when they are.
    const sample = leg.midpoint as { gust?: number } | undefined;
    if (sample?.gust !== undefined && Number.isFinite(sample.gust))
      peakGustKn = peakGustKn === undefined ? sample.gust : Math.max(peakGustKn, sample.gust);
  }
  const peakWindKn = route.peakWind !== undefined && Number.isFinite(route.peakWind)
    ? route.peakWind
    : undefined;
  if (!anyWind && peakWindKn === undefined) return undefined;
  const parts = lightH + moderateH + strongH + galeH;
  const span = route.arrival !== undefined && route.departure !== undefined
    ? Math.max(0, route.arrival - route.departure) : undefined;
  return {
    lightH, moderateH, strongH, galeH,
    totalH: span !== undefined ? Math.max(parts, span) : parts,
    peakWindKn,
    peakGustKn,
  };
}

/** Corridor lane path for a weather route — same construction the engine puts on highlights. */
export function routeTrack(grid: Corridor, route: Pick<Route, "legs">): Point[] {
  const legs = route.legs ?? [];
  if (!legs.length) return corridorTrack(grid);
  return [grid.position(0, 4), ...legs.map(l => grid.position(l.endPoint.row, l.endPoint.lane))];
}

/** Bare corridor vertices when weather routing is off or no option legs exist. */
export function corridorTrack(grid: Corridor): Point[] {
  return grid.route.map(v => ({ ...v.position }));
}

export type ResultsSummary = {
  weatherUsed: boolean;
  sourceNote: string;
  defaultsNote: string;
  horizonUtc?: string;
  polarNote?: string;
  /** Plain-language breakdown of why sampled leave times failed (window routing). */
  diagNote?: string;
  cards: ResultCard[];
  emptyReason?: string;
};

export type WindowSlot = {
  departureUtc: string;
  status: string;
  reasons?: readonly string[];
};

/** Engine constraint codes → skipper wording (mirrors the bench explainFailure map). */
const CONSTRAINT_LABEL: Record<string, string> = {
  wind: "wind limit",
  waves: "wave limit",
  period: "wave period too short at maximum height",
  night: "part of the route falls after dark",
  "night-arrival": "arrival falls after dark",
  deadline: "arrival deadline",
  gap: "forecast gap on the track",
  polar: "sailing polar could not hold the course",
  track: "could not hold track with currents/speed",
  land: "mapped land / shore margin",
  exclusion: "exclusion zone",
};

const SLOT_STATUS_LABEL: Record<string, string> = {
  "no-passage": "blocked by weather or route limits",
  "forecast-gap": "incomplete forecast along the passage",
  "beyond-forecast": "beyond downloaded forecast coverage",
  deadline: "leave time at or after the arrive-by deadline",
  available: "worked",
};

function labelConstraint(code: string) {
  return CONSTRAINT_LABEL[code] ?? code;
}

function stampShort(iso: string) {
  return iso.slice(0, 16).replace("T", " ");
}

/**
 * Counts slot outcomes and aggregates engine `reasons` so leave-anytime failures
 * are not a black box. Pure; does not invent causes the engine did not report.
 */
export function describeWindowSlots(
  slots: WindowSlot[],
  extras: { windLimitKn?: number; waveLimitM?: number; limitsOpen?: boolean } = {},
): { countsLine: string; reasonsLine?: string; examplesLine?: string; suggestion: string } {
  const total = slots.length;
  const byStatus = new Map<string, number>();
  const byReason = new Map<string, number>();
  const examples: string[] = [];
  for (const slot of slots) {
    byStatus.set(slot.status, (byStatus.get(slot.status) ?? 0) + 1);
    if (slot.status === "available") continue;
    for (const code of slot.reasons ?? []) byReason.set(code, (byReason.get(code) ?? 0) + 1);
    if (examples.length < 4) {
      const why = slot.reasons?.length
        ? slot.reasons.map(labelConstraint).join(", ")
        : (SLOT_STATUS_LABEL[slot.status] ?? slot.status);
      examples.push(stampShort(slot.departureUtc) + " UTC — " + why);
    }
  }
  const available = byStatus.get("available") ?? 0;
  const statusBits = [...byStatus.entries()]
    .filter(([status]) => status !== "available")
    .sort((a, b) => b[1] - a[1])
    .map(([status, n]) => n + " " + (SLOT_STATUS_LABEL[status] ?? status));
  const countsLine = available + " of " + total + " sampled leave times worked" +
    (statusBits.length ? ". Failed: " + statusBits.join("; ") : ".");
  const open = extras.limitsOpen || extras.windLimitKn === undefined || extras.waveLimitM === undefined;
  const reasonBits = [...byReason.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([code, n]) => {
      const detail = !open && code === "wind" ? "wind over " + extras.windLimitKn + " kn"
        : !open && code === "waves" ? "waves over " + extras.waveLimitM + " m"
        : labelConstraint(code);
      return n + "× " + detail;
    });
  const reasonsLine = reasonBits.length
    ? "Engine constraints reported: " + reasonBits.join("; ") + "."
    : statusBits.length
      ? "No per-sample constraint codes were returned; only the failure class above is known."
      : undefined;
  const examplesLine = examples.length ? "Examples: " + examples.join(" · ") + "." : undefined;
  let suggestion = "Try Exact time for one departure, a different leave window, or a shorter passage.";
  if (byReason.has("wind") || byReason.has("waves"))
    suggestion = open
      ? "Weather or route constraints blocked samples. Try another window, Exact time, or a shorter passage."
      : "Weather limits blocked samples (wind ≤ " + extras.windLimitKn +
        " kn, waves ≤ " + extras.waveLimitM + " m). Try another window, Exact time, or a shorter passage.";
  else if ((byStatus.get("beyond-forecast") ?? 0) + (byStatus.get("forecast-gap") ?? 0) > 0)
    suggestion = "Forecast coverage was incomplete or too short for some leave times. Narrow the window toward earlier leaves, or use Exact time inside the horizon.";
  else if (byStatus.has("deadline"))
    suggestion = "Some leave times sit at or after the arrive-by deadline. Widen the deadline or leave earlier.";
  return { countsLine, reasonsLine, examplesLine, suggestion };
}

function defaultsNoteFor(extras: {
  speedKn: number;
  windLimitKn?: number;
  waveLimitM?: number;
  limitsOpen?: boolean;
  weatherUsed: boolean;
}) {
  if (!extras.weatherUsed)
    return "Prototype default · constant " + extras.speedKn + " kn for timing only. Not the boat's known motoring speed.";
  if (extras.limitsOpen || extras.windLimitKn === undefined || extras.waveLimitM === undefined)
    return "Prototype default · " + extras.speedKn + " kn motoring. No wind or wave limits applied — peaks are shown for review. Not the boat's known speeds.";
  return "Prototype defaults · " + extras.speedKn + " kn motoring · wind ≤ " + extras.windLimitKn +
    " kn · waves ≤ " + extras.waveLimitM + " m. Not the boat's known speeds.";
}

const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ") + " UTC";

export function formatDurationHours(hours: number) {
  if (!Number.isFinite(hours) || hours < 0) return "—";
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? h + " h " + String(m).padStart(2, "0") + " m" : m + " min";
}

function utcFromHours(midnightUtc: string, hours: number) {
  return new Date(Date.parse(midnightUtc) + hours * hour).toISOString();
}

export function scheduleErrorText(error: unknown): string {
  if (error instanceof ScheduleError) {
    if (error.code === "beyond-forecast")
      return "The chosen time is beyond the downloaded forecast" + (error.horizonUtc ? " (usable until " + stamp(error.horizonUtc) + ")" : "") + ". " + error.message;
    if (error.code === "missing-forecast") return "No matching forecast is available. " + error.message;
    if (error.code === "forecast-gap") return "Forecast coverage has a gap along the passage. " + error.message;
    if (error.code === "no-passage") return "No evaluated departure met the limits and time. " + error.message;
    if (error.code === "unknown-coverage") return "Coastline coverage is unknown, so the passage was not timed. " + error.message;
    if (error.code === "invalid-time") return "The time could not be used. " + error.message;
    if (error.code === "invalid-model") return "Speed, polar or weather limits are not usable. " + error.message;
    return error.message;
  }
  if (error instanceof Error && error.name === "AbortError") return "Calculation cancelled.";
  if (error instanceof Error) return error.message;
  return "The passage could not be calculated.";
}

export function summarizePassage(result: PassageResult, extras: {
  speedKn: number;
  windLimitKn?: number;
  waveLimitM?: number;
  /** When true, no crew wind/wave cutoffs were applied (open engine ceilings only). */
  limitsOpen?: boolean;
  includeEnsemble?: boolean;
  includeCurrents?: boolean;
  bindRoute?: (id: string, route: Route) => void;
  /** Shared highlight cards from result.highlights() when present. */
  highlights?: {
    option: { route: Route; departureUtc: string; arrivalUtc: string; positions?: Point[]; uncertainty?: UncertaintySummary };
    labels: string[];
    withinAllowance: boolean;
  }[];
  /** When set, fills missing card tracks from the corridor / route legs. */
  grid?: Corridor;
}): ResultsSummary {
  const defaultsNote = defaultsNoteFor({
    speedKn: extras.speedKn,
    windLimitKn: extras.windLimitKn,
    waveLimitM: extras.waveLimitM,
    limitsOpen: extras.limitsOpen,
    weatherUsed: result.weatherUsed,
  });
  const sourceNote = result.weatherUsed
    ? "Weather routing · downloaded forecast" + (extras.includeCurrents ? " with currents" : "") + (extras.includeEnsemble ? ". Ensemble members were downloaded; comparison is not shown in this prototype." : ".")
    : "Weather routing off · timing from the checked route at constant speed. No wind, waves or sail prediction.";

  if (!result.weatherUsed) {
    const hours = result.legs.reduce((sum, leg) => sum + leg.hours, 0);
    return {
      weatherUsed: false,
      sourceNote,
      defaultsNote,
      cards: [{
        id: "timing",
        label: "Timing estimate",
        selected: true,
        leaveUtc: result.departureUtc,
        arriveUtc: result.arrivalUtc,
        miles: result.miles,
        hours,
        weatherUsed: false,
        positions: extras.grid ? corridorTrack(extras.grid) : undefined,
        mix: passageMix({ motorHours: hours }, hours),
      }],
    };
  }

  const polarNote = result.polarSource === "example" ? "Sailing speeds use an example polar, not HR38 data." :
    result.polarSource === "provided" ? "Sailing speeds use the supplied polar." : undefined;
  const options = result.plan.options;
  if (!options.length) {
    const codes = [
      ...(result.plan.failure?.reasons ?? []),
      ...(result.plan.failure?.restrictions ?? []),
    ];
    const labelled = codes.map(c => !extras.limitsOpen && c === "wind" && extras.windLimitKn !== undefined
      ? "wind over " + extras.windLimitKn + " kn"
      : !extras.limitsOpen && c === "waves" && extras.waveLimitM !== undefined
        ? "waves over " + extras.waveLimitM + " m"
        : labelConstraint(c));
    const diagNote = labelled.length
      ? "Exact departure blocked by: " + labelled.join("; ") + "."
      : undefined;
    return {
      weatherUsed: true,
      sourceNote,
      defaultsNote,
      horizonUtc: result.horizonUtc,
      polarNote,
      diagNote,
      cards: [],
      emptyReason: labelled.length
        ? "No route option met the limits (" + labelled.join(", ") + ")."
        : "No route option met the limits for that departure.",
    };
  }

  const highlightRows = extras.highlights;
  const rows: {
    option: { route: Route; departureUtc: string; arrivalUtc: string; positions?: Point[]; uncertainty?: UncertaintySummary };
    labels: string[];
    withinAllowance: boolean;
  }[] = highlightRows?.length ? highlightRows : options.map((option, i) => ({
    option: {
      route: option.route,
      departureUtc: utcFromHours(result.midnightUtc, option.route.departure),
      arrivalUtc: utcFromHours(result.midnightUtc, option.route.arrival),
      uncertainty: option.uncertainty,
    },
    labels: [option.label || ("Option " + (i + 1))],
    withinAllowance: true,
  }));
  const cards = rows.map((row, i) => {
    const route = row.option.route;
    extras.bindRoute?.("opt-" + i, route);
    const selected = i === 0 || route === result.plan.preferred || route === result.route;
    const positions = row.option.positions?.length
      ? row.option.positions
      : extras.grid ? routeTrack(extras.grid, route) : undefined;
    return {
      id: "opt-" + i,
      label: row.labels.join(" · ") + (row.withinAllowance ? "" : " · outside arrival allowance"),
      selected,
      leaveUtc: row.option.departureUtc,
      arriveUtc: row.option.arrivalUtc,
      miles: route.miles,
      hours: route.arrival - route.departure,
      ...weatherFields(route),
      motorHours: route.motorHours > 0 ? route.motorHours : undefined,
      weatherUsed: true,
      positions,
      mix: passageMix(route),
      waves: passageWaves(route),
      waveHeights: passageWaveHeights(route),
      winds: passageWinds(route),
      currents: passageCurrents(route),
      mapPaint: buildRouteMapPaint(positions, route),
      comfort: comfortFor(route, { midnightUtc: result.midnightUtc, positions }),
      uncertainty: row.option.uncertainty,
    } satisfies ResultCard;
  });

  return { weatherUsed: true, sourceNote, defaultsNote, horizonUtc: result.horizonUtc, polarNote, cards };
}

const bearing = (deg: number) => ((Math.round(deg) % 360) + 360) % 360 + "°";

/**
 * Peak wind/wave for a weather route, plus direction at the peak sample when legs carry midpoints.
 * Directions are omitted (not invented) when the forecast had no directional fields.
 */
export function passageWeather(route: Pick<Route, "peakWind" | "peakWave" | "legs">): {
  peakWind: number;
  peakWave: number;
  peakWindFrom?: number;
  peakWaveFrom?: number;
} {
  const atPeak = (kind: "wind" | "wave") => {
    const peak = kind === "wind" ? route.peakWind : route.peakWave;
    let fallback: number | undefined;
    let fallbackVal = -Infinity;
    for (const leg of route.legs ?? []) {
      const val = kind === "wind" ? leg.wind : leg.wave;
      const from = kind === "wind" ? leg.midpoint?.windFrom : leg.midpoint?.waveFrom;
      if (from === undefined || !Number.isFinite(from)) continue;
      if (val >= peak - 1e-9) return from;
      if (val > fallbackVal) {
        fallbackVal = val;
        fallback = from;
      }
    }
    return fallback;
  };
  return {
    peakWind: route.peakWind,
    peakWave: route.peakWave,
    peakWindFrom: atPeak("wind"),
    peakWaveFrom: atPeak("wave"),
  };
}

function comfortFor(
  route: Route,
  extras: { midnightUtc?: string; positions?: Point[] },
): ComfortScoreResult {
  return scorePassageComfort({
    route,
    midnightUtc: extras.midnightUtc,
    positions: extras.positions,
  });
}

export function sailplanLegs(route: Pick<Route, "legs">) {
  return route.legs?.map(({ start, end, course, speed, motorHours }) =>
    ({ start, end, course, motorHours, miles: speed * (end - start) }));
}

export function exposureLegs(route: Pick<Route, "legs">) {
  return route.legs?.map(({ start, end, wind, wave }) => ({ start, end, wind, wave }));
}

function weatherFields(route: Pick<Route, "peakWind" | "peakWave" | "legs">) {
  const w = passageWeather(route);
  return {
    exposureLegs: exposureLegs(route),
    sailplanLegs: sailplanLegs(route),
    peakWind: w.peakWind,
    peakWave: w.peakWave,
    peakWindFrom: w.peakWindFrom,
    peakWaveFrom: w.peakWaveFrom,
  };
}

export function cardSummary(card: ResultCard) {
  return stamp(card.leaveUtc) + " → " + stamp(card.arriveUtc) + " · " + card.miles.toFixed(1) + " NM";
}

/** Optional wind-from note when the Wind chart has no direction of its own. */
export function cardWeather(card: ResultCard) {
  if (!card.weatherUsed || card.winds) return "";
  if (card.peakWind === undefined) return "";
  let line = "Peak wind " + card.peakWind.toFixed(0) + " kn" +
    (card.peakWindFrom !== undefined ? " from " + bearing(card.peakWindFrom) : "");
  if (card.peakWindFrom === undefined) line += " · wind direction unavailable on the peak sample";
  return line;
}

/** Summarise compareDepartures winners for the step 3 list. */
export function summarizeDepartureWindow(result: {
  status: "compared" | "unavailable";
  stepMinutes: number;
  horizonUtc: string;
  preferred?: { departureUtc: string; arrivalUtc: string; durationMinutes: number; route: Route; polarSource?: string; uncertainty?: UncertaintySummary };
  earliest?: { departureUtc: string; arrivalUtc: string; durationMinutes: number; route: Route; uncertainty?: UncertaintySummary };
  fastest?: { departureUtc: string; arrivalUtc: string; durationMinutes: number; route: Route; uncertainty?: UncertaintySummary };
  gentlest?: { departureUtc: string; arrivalUtc: string; durationMinutes: number; route: Route; uncertainty?: UncertaintySummary };
  highlights?: {
    option: { route: Route; departureUtc: string; arrivalUtc: string; durationMinutes?: number; positions?: Point[]; uncertainty?: UncertaintySummary };
    labels: string[];
    withinAllowance: boolean;
  }[];
  feasibleWindows?: { firstUtc: string; lastUtc: string; samples: number }[];
  slots: WindowSlot[];
}, extras: {
  speedKn: number;
  windLimitKn?: number;
  waveLimitM?: number;
  limitsOpen?: boolean;
  includeCurrents?: boolean;
  grid?: Corridor;
}): ResultsSummary {
  const defaultsNote = defaultsNoteFor({
    speedKn: extras.speedKn,
    windLimitKn: extras.windLimitKn,
    waveLimitM: extras.waveLimitM,
    limitsOpen: extras.limitsOpen,
    weatherUsed: true,
  });
  const diag = describeWindowSlots(result.slots, extras);
  const available = result.slots.filter(s => s.status === "available").length;
  const failed = result.slots.length - available;
  const windowsNote = result.feasibleWindows?.length
    ? " · Feasible sample groups: " + result.feasibleWindows.map(w =>
      stampShort(w.firstUtc) + (w.firstUtc === w.lastUtc ? "" : "–" + stampShort(w.lastUtc)) +
      " UTC (" + w.samples + " sample" + (w.samples === 1 ? "" : "s") + ")").join("; ")
    : "";
  const sourceNote = "Leave-anytime comparison · sampled every " + result.stepMinutes + " min · " +
    available + " of " + result.slots.length + " leave times worked" +
    (extras.includeCurrents ? " · with currents" : "") +
    windowsNote +
    ". Best among those samples — not every minute in the window.";
  const diagParts = [diag.countsLine, diag.reasonsLine, diag.examplesLine].filter(Boolean) as string[];
  const diagNote = diagParts.length ? diagParts.join("\n") : undefined;

  if (result.status !== "compared" || !result.preferred) {
    const emptyReason = available === 0
      ? "No sampled leave time met the limits in this window. " + diag.suggestion
      : "Leave times produced routes, but none ranked as a preferred option inside the allowance. " + diag.suggestion;
    return {
      weatherUsed: true, sourceNote, defaultsNote, horizonUtc: result.horizonUtc, diagNote, cards: [],
      emptyReason,
    };
  }

  let cards: ResultCard[];
  if (result.highlights?.length) {
    cards = result.highlights.map((row, i) => {
      const hours = row.option.durationMinutes !== undefined
        ? row.option.durationMinutes / 60
        : row.option.route.arrival - row.option.route.departure;
      const positions = row.option.positions?.length
        ? row.option.positions
        : extras.grid ? routeTrack(extras.grid, row.option.route) : undefined;
      return {
        id: "win-" + i,
        label: row.labels.join(" · ") + (row.withinAllowance ? "" : " · outside arrival allowance"),
        selected: i === 0,
        leaveUtc: row.option.departureUtc,
        arriveUtc: row.option.arrivalUtc,
        miles: row.option.route.miles,
        hours,
        ...weatherFields(row.option.route),
        motorHours: row.option.route.motorHours > 0 ? row.option.route.motorHours : undefined,
        weatherUsed: true,
        positions,
        mix: passageMix(row.option.route, hours),
        waves: passageWaves(row.option.route),
        waveHeights: passageWaveHeights(row.option.route),
        winds: passageWinds(row.option.route),
        currents: passageCurrents(row.option.route),
        mapPaint: buildRouteMapPaint(positions, row.option.route),
        comfort: comfortFor(row.option.route, { midnightUtc: undefined, positions }),
        uncertainty: row.option.uncertainty,
      } satisfies ResultCard;
    });
  } else {
    const picks: { key: string; label: string; row: NonNullable<typeof result.preferred> }[] = [];
    const add = (label: string, row: typeof result.preferred | undefined) => {
      if (!row) return;
      if (picks.some(p => p.row.departureUtc === row.departureUtc && p.row.route === row.route)) {
        const existing = picks.find(p => p.row.departureUtc === row.departureUtc && p.row.route === row.route)!;
        if (!existing.label.includes(label)) existing.label += " · " + label;
        return;
      }
      picks.push({ key: "win-" + picks.length, label, row });
    };
    add("Preferred", result.preferred);
    add("Earliest arrival", result.earliest);
    add("Fastest underway", result.fastest);
    add("Gentlest", result.gentlest);
    cards = picks.map(({ key, label, row }) => {
      const positions = extras.grid ? routeTrack(extras.grid, row.route) : undefined;
      return {
        id: key,
        label,
        selected: row === result.preferred,
        leaveUtc: row.departureUtc,
        arriveUtc: row.arrivalUtc,
        miles: row.route.miles,
        hours: row.durationMinutes / 60,
        ...weatherFields(row.route),
        motorHours: row.route.motorHours > 0 ? row.route.motorHours : undefined,
        weatherUsed: true,
        positions,
        mix: passageMix(row.route, row.durationMinutes / 60),
        waves: passageWaves(row.route),
        waveHeights: passageWaveHeights(row.route),
        winds: passageWinds(row.route),
        currents: passageCurrents(row.route),
        mapPaint: buildRouteMapPaint(positions, row.route),
        comfort: comfortFor(row.route, { positions }),
        uncertainty: row.uncertainty,
      } satisfies ResultCard;
    });
  }

  const polarNote = result.preferred.polarSource === "example" ? "Sailing speeds use an example polar, not HR38 data." :
    result.preferred.polarSource === "provided" ? "Sailing speeds use the supplied polar." : undefined;

  // Keep a short failure digest when some samples failed, so partial success is not opaque.
  const successDiag = failed > 0 ? diagNote : undefined;
  return { weatherUsed: true, sourceNote, defaultsNote, horizonUtc: result.horizonUtc, polarNote, diagNote: successDiag, cards };
}

/** True when the corridor from step 1 is still usable for scheduling. */
export function corridorReady(grid: Corridor | undefined): grid is Corridor {
  return !!grid?.coverage?.covered && !!grid.route?.length;
}

export type ForecastBatch = Forecast[];
