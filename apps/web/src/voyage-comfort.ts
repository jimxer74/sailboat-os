import { opposingFlow, type Current } from "./voyage-current";

export type Comfort = { height: number; steepness: number; seconds: number; opposing: number };
// Illustrative crew preferences, not vessel limits.
export const exampleComfort: Comfort = { height: .5, steepness: 3, seconds: 4, opposing: .5 };
export function checkComfort(c: Comfort) {
  if (![c.height, c.steepness, c.seconds, c.opposing].every(v => Number.isFinite(v) && v > 0))
    throw new Error("Enter a positive value for every crew comfort preference.");
}

export type Stretch = { total: number; run: number; longest: number; end: number };
export const emptyStretch: Stretch = { total: 0, run: 0, longest: 0, end: 0 };
export function accumulate(state: Stretch, start: number, hours: number, flagged: boolean): Stretch {
  if (!flagged) return state.run ? { ...state, run: 0 } : state;
  const run = state.run + hours;
  return { total: state.total + hours, run, longest: Math.max(state.longest, run),
    end: run > state.longest ? start + hours : state.end };
}

type Sea = { wave: number; waveFrom: number; period: number; wind: number; windFrom: number };
export function seaState(s: Sea, heading: number, through: number, flow: Current | undefined, limits: Comfort) {
  // Deep-water approximation. Wave bearings point to the source, so head seas add frequency.
  const length = 9.81 * s.period ** 2 / (2 * Math.PI);
  const steepness = 100 * s.wave / length;
  const towardSource = through * 1852 / 3600 * Math.cos((s.waveFrom - heading) * Math.PI / 180);
  const frequency = s.wave > 0 ? Math.abs(1 / s.period + towardSource / length) : 0;
  const opposing = flow && opposingFlow(s.wind, s.windFrom, flow);
  const reasons = [];
  if (s.wave >= limits.height) {
    if (steepness >= limits.steepness) reasons.push("Steep waves");
    if (frequency >= 1 / limits.seconds) reasons.push("Frequent encounters");
  }
  if (opposing !== undefined && opposing >= limits.opposing) reasons.push("Wind against current");
  return { steepness, frequency, reasons };
}
