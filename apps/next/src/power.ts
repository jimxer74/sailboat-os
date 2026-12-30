/**
 * What charges the house batteries and what is used, right now.
 *
 * The battery sensor gives only the net flow. Use is worked out as charging less net flow, and only when every
 * fitted source and the battery were read at the same moment. Nothing unmeasured is guessed from the difference.
 */
import type { Evidence, InstrumentReading } from "./evidence.js";
import { readPoint } from "./header.js";
import type { SourceKind } from "./scenario.js";

/** Readings further apart than this do not describe one moment. */
const SAME_MOMENT_MS = 60_000;
/** Below this the battery counts as neither charging nor discharging. */
const IDLE_W = 3;
/** Sensors never agree exactly, but more than this below zero means that something is wrong. */
const TOLERANCE_W = 15;
const MAX_SOURCE_W = 50_000;

export type SourceView = { name: string; kind: SourceKind; watts: number | null; problem: string | null };
export type PowerView = {
  sources: SourceView[];
  /** Positive while charging. Null without a usable current and voltage from the same moment. */
  battery: { watts: number; amps: number; volts: number; flow: "charging" | "discharging" | "idle" } | null;
  /** Sum of the sources that have a reading, and whether that is all of them. Null when none has. */
  chargingW: number | null;
  allSources: boolean;
  useW: number | null;
  useProblem: string | null;
  /** When the oldest reading shown was taken. */
  readAt: number | null;
};

export function viewPower(evidence: Evidence, staleAfterMs: number): PowerView | null {
  if (evidence.electricalReplay) return replayPower(evidence.electricalReplay);
  const fitted = evidence.resources.energy?.sources;
  if (!fitted) return null;
  const { now } = evidence;
  const problemWith = (reading: InstrumentReading | null): string | null => {
    if (!reading) return "No reading";
    if (reading.observedAt > now || now - reading.observedAt > staleAfterMs) return "Old reading";
    return reading.value >= 0 && reading.value <= MAX_SOURCE_W ? null : "Not usable";
  };
  const times: number[] = [];
  const sources = fitted.map(({ name, kind, measured, reading }): SourceView => {
    const problem = measured ? problemWith(reading) : "Not measured";
    if (problem !== null) return { name, kind, watts: null, problem };
    times.push(reading!.observedAt);
    return { name, kind, watts: Math.round(reading!.value), problem: null };
  });

  const { houseCurrent, houseVoltage } = evidence.instruments;
  const usable = readPoint(evidence, "houseCurrent", staleAfterMs) !== null && readPoint(evidence, "houseVoltage", staleAfterMs) !== null;
  let battery: PowerView["battery"] = null;
  if (usable && Math.abs(houseCurrent!.observedAt - houseVoltage!.observedAt) <= SAME_MOMENT_MS) {
    const watts = Math.round(houseCurrent!.value * houseVoltage!.value) || 0;
    battery = { watts, amps: houseCurrent!.value, volts: houseVoltage!.value, flow: Math.abs(watts) < IDLE_W ? "idle" : watts > 0 ? "charging" : "discharging" };
    times.push(houseCurrent!.observedAt, houseVoltage!.observedAt);
  }

  const known = sources.flatMap(({ watts }) => (watts === null ? [] : [watts]));
  const chargingW = known.length ? known.reduce((sum, watts) => sum + watts, 0) : null;
  const allSources = known.length === sources.length;
  const difference = battery && allSources ? (chargingW ?? 0) - battery.watts : null;
  let useProblem: string | null = null;
  if (!battery) useProblem = "No battery reading";
  else if (!allSources) useProblem = "A source is not known";
  else if (Math.max(...times) - Math.min(...times) > SAME_MOMENT_MS) useProblem = "Readings differ in time";
  else if (difference! < -TOLERANCE_W) useProblem = "Readings do not add up";
  return { sources, battery, chargingW, allSources, useW: useProblem === null ? Math.max(0, difference!) : null, useProblem, readAt: times.length ? Math.min(...times) : null };
}

/** Preserve replay qualification. Only the partial subtotal is computed here. */
function replayPower(replay: NonNullable<Evidence["electricalReplay"]>): PowerView {
  const { netBatteryW, grossGenerationW, inferredConsumptionW, instruments } = replay;
  const times: number[] = [];
  const sources = replay.sources.map(({ name, kind, reading, problem }) => {
    if (reading) times.push(reading.observedAt);
    return { name, kind, watts: reading?.value ?? null, problem: problem === "too-old" ? "Old reading" : problem };
  });
  const { houseCurrent, houseVoltage } = instruments;
  let battery: PowerView["battery"] = null;
  if (netBatteryW !== null && houseCurrent && houseVoltage) {
    times.push(houseCurrent.observedAt, houseVoltage.observedAt);
    battery = {
      watts: netBatteryW, amps: houseCurrent.value, volts: houseVoltage.value,
      flow: netBatteryW === 0 ? "idle" : netBatteryW > 0 ? "charging" : "discharging",
    };
  }
  const known = sources.flatMap(s => s.watts === null ? [] : [s.watts]);
  const chargingW = grossGenerationW ?? (known.length ? known.reduce((a,b) => a + b) : null);
  const useProblem = inferredConsumptionW !== null ? null :
    !battery ? "No qualified battery reading" :
    replay.inconsistentBalance ? "Readings do not add up" :
    replay.boundary === "unverified" ? "Unverified source coverage" :
    known.length !== sources.length ? "A source is not known" : "Readings differ in time";
  return {
    sources, battery, chargingW, allSources: grossGenerationW !== null,
    useW: inferredConsumptionW, useProblem, readAt: times.length ? Math.min(...times) : null,
  };
}
