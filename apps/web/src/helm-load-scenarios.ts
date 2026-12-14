/**
 * Bench scenarios for the autopilot load and weather helm monitor.
 *
 * Deterministic, simulated, self-contained sample series for exercising src/helm-load.ts on the
 * bench. There is no randomness: a small sum of sines stands in for noise, so every run gives the
 * same assessments. Bench only. Nothing here reads a sensor, the alarm engine or the network,
 * and nothing is sent to the boat. The numbers are made up for the bench and are not HR38 data.
 */
import { replayHelmLoad, valid, missing, type HelmLoadAssessment, type HelmSample } from "./helm-load";
import type { SailState } from "./watchkeeper-advisory";

const KN = 1852 / 3600;
const DEG = Math.PI / 180;

/** 13 December 2026, 22:00 local-ish bench epoch. Fixed so every run has the same timestamps. */
export const HELM_SCENARIO_EPOCH_MS = Date.UTC(2026, 11, 13, 20, 0, 0);

export type HelmScenario = {
  id: string;
  title: string;
  summary: string;
  origin: "simulated";
  stepS: number;
  durationS: number;
  sail: SailState;
  sample: (tS: number) => HelmSample;
};

const SAIL: SailState = { source: "skipper-manual", mode: "sailing", mainsail: "full", genoa: "full", staysail: false, drifter: false, poledOut: false };

const wobble = (tS: number, amp: number) => amp * (Math.sin(tS / 7) * 0.6 + Math.sin(tS / 3.1) * 0.4);
const ramp = (tS: number, from: number, to: number, startS: number, endS: number) =>
  tS <= startS ? from : tS >= endS ? to : from + ((to - from) * (tS - startS)) / (endS - startS);

type Shape = {
  helmDeg: number;
  awaDeg: number;
  twsKn: number;
  currentA: number | null;
  heelDeg: number | null;
  pilot: string;
};

function build(atMs: number, tS: number, s: Shape): HelmSample {
  const side = s.awaDeg >= 0 ? 1 : -1;
  return {
    atMs,
    rudderRad: valid((-side * (s.helmDeg + wobble(tS, 0.8)) * DEG)),
    awaRad: valid(s.awaDeg * DEG),
    awsMps: valid(s.twsKn * 1.25 * KN),
    twsMps: valid(s.twsKn * KN),
    currentA: s.currentA == null ? missing() : valid(Math.max(0, s.currentA + wobble(tS, 0.3))),
    rollRad: s.heelDeg == null ? missing() : valid(-side * (s.heelDeg + wobble(tS, 0.5)) * DEG),
    pilotState: valid(s.pilot),
  };
}

export const HELM_SCENARIOS: HelmScenario[] = [
  {
    id: "balanced-reach",
    title: "Balanced beam reach",
    summary: "Steady 14 kn, rudder about 2 degrees, pilot about 2 A. No advisory is expected.",
    origin: "simulated",
    stepS: 5,
    durationS: 30 * 60,
    sail: SAIL,
    sample: (t) => build(HELM_SCENARIO_EPOCH_MS + t * 1000, t, { helmDeg: 2, awaDeg: 85, twsKn: 14, currentA: 2, heelDeg: 12, pilot: "auto" }),
  },
  {
    id: "building-overpressed",
    title: "Wind builds, full main and genoa close-hauled",
    summary: "True wind rises from 14 to 26 kn over 15 minutes. Weather helm, pilot current and heel climb with it. A watch, then an advisory is expected.",
    origin: "simulated",
    stepS: 5,
    durationS: 35 * 60,
    sail: SAIL,
    sample: (t) =>
      build(HELM_SCENARIO_EPOCH_MS + t * 1000, t, {
        helmDeg: ramp(t, 3, 14, 5 * 60, 20 * 60),
        awaDeg: 40,
        twsKn: ramp(t, 14, 26, 5 * 60, 20 * 60),
        currentA: ramp(t, 2, 7, 5 * 60, 20 * 60),
        heelDeg: ramp(t, 12, 27, 5 * 60, 20 * 60),
        pilot: "auto",
      }),
  },
  {
    id: "gusty-but-balanced",
    title: "Gusty but balanced",
    summary: "Three 40 second gusts push the rudder to 20 degrees. The window means and the time-above filter keep this from raising anything.",
    origin: "simulated",
    stepS: 5,
    durationS: 30 * 60,
    sail: SAIL,
    sample: (t) => {
      const inGust = [600, 960, 1320].some((g) => t >= g && t < g + 40);
      return build(HELM_SCENARIO_EPOCH_MS + t * 1000, t, { helmDeg: inGust ? 20 : 3, awaDeg: 50, twsKn: inGust ? 24 : 16, currentA: inGust ? 6 : 2, heelDeg: inGust ? 24 : 14, pilot: "auto" });
    },
  },
  {
    id: "tack-while-overpressed",
    title: "Tack while overpressed",
    summary: "Overpressed on starboard tack, a tack at 12 minutes, still overpressed on port tack. The helm sign follows the wind side, so the advisory holds across the tack.",
    origin: "simulated",
    stepS: 5,
    durationS: 28 * 60,
    sail: SAIL,
    sample: (t) => {
      const tackAt = 12 * 60;
      const transitional = t >= tackAt && t < tackAt + 15;
      const awaDeg = t < tackAt ? 42 : transitional ? 8 : -42;
      return build(HELM_SCENARIO_EPOCH_MS + t * 1000, t, { helmDeg: transitional ? 0 : 12, awaDeg, twsKn: 24, currentA: 6, heelDeg: 24, pilot: "auto" });
    },
  },
  {
    id: "no-current-sensor",
    title: "Overpressed with no pilot current sensor",
    summary: "The same overpressed boat as above, but the current shunt is not installed or has dropped out. Rudder and heel carry it, with lower stated confidence.",
    origin: "simulated",
    stepS: 5,
    durationS: 25 * 60,
    sail: SAIL,
    sample: (t) => build(HELM_SCENARIO_EPOCH_MS + t * 1000, t, { helmDeg: 12, awaDeg: 40, twsKn: 24, currentA: null, heelDeg: 24, pilot: "auto" }),
  },
  {
    id: "standby-hand-steering",
    title: "Autopilot in standby",
    summary: "Heavy helm while the skipper hand steers with the pilot in standby. Nothing is assessed.",
    origin: "simulated",
    stepS: 5,
    durationS: 15 * 60,
    sail: SAIL,
    sample: (t) => build(HELM_SCENARIO_EPOCH_MS + t * 1000, t, { helmDeg: 14, awaDeg: 40, twsKn: 24, currentA: 0.3, heelDeg: 24, pilot: "standby" }),
  },
];

export type HelmScenarioFrame = { tS: number; assessment: HelmLoadAssessment };

/** Replay a scenario from the start. upToS limits how far. The same scenario always gives the same frames. */
export function runHelmScenario(id: string, upToS?: number): HelmScenarioFrame[] {
  const scenario = HELM_SCENARIOS.find((s) => s.id === id);
  if (!scenario) throw new Error("Unknown helm scenario " + id);
  const end = Math.min(upToS ?? scenario.durationS, scenario.durationS);
  const inputs = [];
  for (let t = 0; t <= end; t += scenario.stepS) {
    const sample = scenario.sample(t);
    inputs.push({ nowMs: sample.atMs, sail: scenario.sail, sample });
  }
  const { assessments } = replayHelmLoad(inputs);
  return assessments.map((assessment, i) => ({ tS: i * scenario.stepS, assessment }));
}
