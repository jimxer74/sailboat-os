import type { Encounter, Trace } from "./distribution.js";

type Waves = Pick<Encounter,"waveM" | "periodS" | "waveAngleDeg" | "from" | "until">;
type Assumptions = {
  height: "significant" | "unknown";
  period: "intrinsic-peak" | "mean" | "unknown";
  depthM: number | null;
  currentKn: number | null;
};

// Linear deep-water approximation, BSEE Ohmsett wave hydrodynamics, Eq. 3.
// https://www.bsee.gov/sites/bsee.gov/files/research-reports/1045aa.pdf#page=7
// Same restricted intrinsic period and zero-current case as MVP-005A (#26).
export function geometry(hs:number|null, seconds:number|null, basis:Assumptions) {
  if (basis.height !== "significant" || basis.period !== "intrinsic-peak" ||
      basis.currentKn !== 0 || !Number.isFinite(basis.depthM) || basis.depthM === null ||
      hs === null || !Number.isFinite(hs) || hs < 0 || hs > 40 ||
      seconds === null || !(seconds >= 0.5 && seconds <= 40)) return null;
  const lengthM = 9.81 * seconds ** 2 / (2*Math.PI);
  if (basis.depthM <= lengthM/2) return null;
  return { lengthM, steepness:hs/lengthM };
}

// The trace schema declares neither Hs nor period type. Never infer local
// depth from the anchor sounder or turn the practice current into evidence.
export const illustration = "Height and period types unspecified. Assume significant height (Hs), intrinsic peak period, 200 m depth and no current.";
/** What stands beside the figures. The whole of it is in the information. */
export const premise = "If the water is deep and has no current.";
export const caveat = "Local geometry and HR38 response are unknown.";
export function illustrate({ waveM,periodS }: Pick<Waves,"waveM"|"periodS">) {
  return geometry(waveM,periodS,{ height:"significant",period:"intrinsic-peak",depthM:200,currentKn:0 });
}

export function exposure({ departure,arrival,encounters }: Pick<Trace,"departure"|"arrival"|"encounters">) {
  if (!Number.isSafeInteger(departure) || !Number.isSafeInteger(arrival) || arrival <= departure ||
      encounters.length > 512) return null;
  let previous = departure, coveredMs = 0;
  let peak: { stretch:Waves; lengthM:number; steepness:number; durationMs:number } | null = null;
  for (const stretch of encounters) {
    const { from,until,waveAngleDeg } = stretch;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(until) ||
        from < previous || until <= from || until > arrival) return null;
    previous = until;
    const example = illustrate(stretch);
    if (!example || waveAngleDeg === null || !(waveAngleDeg >= 0 && waveAngleDeg <= 180)) continue;
    coveredMs += until-from;
    if (!peak || example.steepness > peak.steepness) peak = { stretch,...example,durationMs:until-from };
    else if (stretch.waveM === peak.stretch.waveM && stretch.periodS === peak.stretch.periodS &&
        waveAngleDeg === peak.stretch.waveAngleDeg) peak.durationMs += until-from;
  }
  return { peak,coveredMs,unknownMs:arrival-departure-coveredMs };
}
