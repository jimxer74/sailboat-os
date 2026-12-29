import { turnDeg } from "./angle.js";
import type { Evidence, WindReading } from "./evidence.js";
import type { Intention, PhysicalContext, Scenario, WindState } from "./scenario.js";

/** Something the skipper reported during the run. It changes what is known, not the weather. */
export type Report =
  | { at: number; kind: "physical-context"; value: PhysicalContext }
  | { at: number; kind: "intention"; value: Intention };

const wrapDeg = (value: number) => ((value % 360) + 360) % 360;

/** The simulated weather itself. Only the sensor model below and tests may read it. */
export function truthAt(scenario: Scenario, at: number): WindState {
  const points = scenario.truth;
  let index = points.findIndex((point) => point.at > at);
  if (index === -1) index = points.length - 1;
  const after = points[Math.max(1, index)]!;
  const before = points[Math.max(1, index) - 1]!;
  const part = Math.min(1, Math.max(0, (at - before.at) / (after.at - before.at)));
  const mix = (a: number, b: number) => a + (b - a) * part;
  return {
    at,
    directionDeg: wrapDeg(before.directionDeg + turnDeg(before.directionDeg, after.directionDeg) * part),
    speedKn: mix(before.speedKn, after.speedKn),
    gustKn: mix(before.gustKn, after.gustKn),
  };
}

/** Repeatable noise from -1 to 1. It depends only on the seed, the reading number and the channel. */
function noise(seed: number, reading: number, channel: number): number {
  let h = (seed ^ Math.imul(reading + 1, 0x9e3779b1) ^ Math.imul(channel + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), h | 1);
  h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
  return (((h ^ (h >>> 14)) >>> 0) / 0xffffffff) * 2 - 1;
}

export function latestReading(scenario: Scenario, now: number): WindReading | null {
  const { everyMs, faults, speedNoiseKn, directionNoiseDeg } = scenario.sensor;
  for (let n = Math.floor((now - scenario.start) / everyMs); n >= 0; n -= 1) {
    const observedAt = scenario.start + n * everyMs;
    const fault = faults.find((entry) => observedAt >= entry.from && observedAt < entry.to);
    if (fault?.kind === "silent") continue;
    if (fault) return { observedAt, directionDeg: 0, speedKn: 999, gustKn: 999 };
    const wind = truthAt(scenario, observedAt);
    const speedKn = Math.max(0, wind.speedKn + noise(scenario.seed, n, 0) * speedNoiseKn);
    return {
      observedAt,
      directionDeg: wrapDeg(wind.directionDeg + noise(scenario.seed, n, 1) * directionNoiseDeg),
      speedKn,
      gustKn: Math.max(speedKn, wind.gustKn + noise(scenario.seed, n, 2) * speedNoiseKn),
    };
  }
  return null;
}

function lastReport<K extends Report["kind"]>(reports: Report[], kind: K, now: number): Extract<Report, { kind: K }> | undefined {
  return reports.filter((report): report is Extract<Report, { kind: K }> => report.kind === kind && report.at <= now).at(-1);
}

/** What is known at `now`. Truth and future forecasts stop here. */
export function evidenceAt(scenario: Scenario, reports: Report[], now: number): Evidence {
  const context = lastReport(reports, "physical-context", now);
  const intention = lastReport(reports, "intention", now);
  const { initial } = scenario;
  return {
    now,
    utcOffsetMinutes: scenario.utcOffsetMinutes,
    physicalContext: context
      ? { value: context.value, reportedAt: context.at }
      : { value: initial.physicalContext, reportedAt: initial.physicalContext === "unknown" ? null : scenario.start },
    intention: intention
      ? { value: intention.value, reportedAt: intention.at }
      : { value: initial.intention, reportedAt: initial.intention.kind === "unknown" ? null : scenario.start },
    shelter: scenario.shelter,
    latestWind: latestReading(scenario, now),
    models: scenario.models,
    forecasts: scenario.forecasts.filter((forecast) => forecast.receivedAt <= now),
  };
}
