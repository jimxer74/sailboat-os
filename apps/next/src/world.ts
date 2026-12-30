import { positionAt, turnDeg, type Place } from "./angle.js";
import type { DepartureChoice, Evidence, InstrumentReading, Watch, WindReading, FuelEvidence } from "./evidence.js";
import { chargeAt, litresAt, wattsAt, type InstrumentState, type Intention, type PhysicalContext, type Scenario, type Sensor, type WindState } from "./scenario.js";
import { demoAt } from "./telemetry/demo.js";

/** Something the skipper reported during the run. It changes what is known, not the weather. */
export type Report =
  /** What the crew or the simulation controls said about the yacht. Looking at another page is never one of these. */
  | { at: number; kind: "physical-context"; value: PhysicalContext }
  | { at: number; kind: "intention"; value: Intention }
  | { at: number; kind: "anchor-watch"; value: Watch }
  /** The cruising goal the passage idea is part of, by its id, or null for none. */
  | { at: number; kind: "passage-goal"; value: string | null }
  /** The start time to prepare for, or null for none. It says nothing about whether the yacht has left. */
  | { at: number; kind: "departure-choice"; value: DepartureChoice | null }
  /** Start the area covered again from here. */
  | { at: number; kind: "area-reset" };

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

/** The latest reading a sensor sent: its number, time, and whether it is nonsense. Null if it never sent one. */
function lastSample(scenario: Scenario, sensor: Sensor, now: number): { n: number; observedAt: number; implausible: boolean } | null {
  const { everyMs, faults } = scenario.sensor;
  for (let n = Math.floor((now - scenario.start) / everyMs); n >= 0; n -= 1) {
    const observedAt = scenario.start + n * everyMs;
    const fault = faults.find((entry) => entry.sensor === sensor && observedAt >= entry.from && observedAt < entry.to);
    if (fault?.kind !== "silent") return { n, observedAt, implausible: fault !== undefined };
  }
  return null;
}

export function latestReading(scenario: Scenario, now: number): WindReading | null {
  const sample = lastSample(scenario, "wind", now);
  if (!sample) return null;
  const { n, observedAt } = sample;
  if (sample.implausible) return { observedAt, directionDeg: 0, speedKn: 999, gustKn: 999 };
  const { speedNoiseKn, directionNoiseDeg } = scenario.sensor;
  const wind = truthAt(scenario, observedAt);
  const speedKn = Math.max(0, wind.speedKn + noise(scenario.seed, n, 0) * speedNoiseKn);
  return {
    observedAt,
    directionDeg: wrapDeg(wind.directionDeg + noise(scenario.seed, n, 1) * directionNoiseDeg),
    speedKn,
    gustKn: Math.max(speedKn, wind.gustKn + noise(scenario.seed, n, 2) * speedNoiseKn),
  };
}

function instrumentsAt(scenario: Scenario, at: number): Omit<InstrumentState, "at"> {
  const states = scenario.instruments;
  const index = Math.max(1, states.findIndex((state) => state.at >= at));
  const [a, b] = [states[index - 1]!, states[index]!];
  const part = (at - a.at) / (b.at - a.at);
  const mix = (key: Exclude<keyof InstrumentState, "at" | "headingDeg">) => a[key] + (b[key] - a[key]) * part;
  return {
    depthM: mix("depthM"),
    headingDeg: wrapDeg(a.headingDeg + turnDeg(a.headingDeg, b.headingDeg) * part),
    sogKn: mix("sogKn"),
    fromAnchorM: mix("fromAnchorM"),
    houseCurrentA: mix("houseCurrentA"),
    houseVoltageV: mix("houseVoltageV"),
    starterVoltageV: mix("starterVoltageV"),
  };
}

const NONSENSE = { latDeg: 99_999, lonDeg: 99_999 };

/** `metres` away from the anchor with the bow pointing at it. */
const lyingAt = (headingDeg: number, metres: number): Place => {
  const away = ((headingDeg + 180) * Math.PI) / 180;
  return [Math.sin(away) * metres, Math.cos(away) * metres];
};

/** How far a yacht at anchor sheers to each side, and how much she rides up when the rode slackens. */
const SWING = { sideDeg: 18, slackM: 5 } as const;

function readPosition(scenario: Scenario, now: number): Evidence["position"] {
  const sample = lastSample(scenario, "navigation", now);
  if (!sample) return null;
  const { headingDeg, fromAnchorM } = instrumentsAt(scenario, sample.observedAt);
  const side = noise(scenario.seed, sample.n, 3) * SWING.sideDeg;
  const slack = Math.min(fromAnchorM, ((1 + noise(scenario.seed, sample.n, 4)) / 2) * SWING.slackM);
  return { observedAt: sample.observedAt, ...(sample.implausible ? NONSENSE : positionAt(scenario.position, lyingAt(headingDeg + side, fromAnchorM - slack))) };
}

/** Every position sent from `from` on, beginning with the one that was current then. Nothing is filled in while the sensor is silent. */
function readTrack(scenario: Scenario, from: number, now: number): Evidence["track"] {
  const track: Evidence["track"] = [];
  const { everyMs } = scenario.sensor;
  for (let at = scenario.start + Math.floor((from - scenario.start) / everyMs) * everyMs; at <= now; at += everyMs) {
    const fix = readPosition(scenario, at);
    if (fix && fix.observedAt === at) track.push(fix);
  }
  return track;
}

/** The last report from each boat, up to the moment it stopped sending or the receiver failed. */
function hearAis(scenario: Scenario, now: number): Evidence["ais"] {
  return scenario.traffic.flatMap(({ name, track }) => {
    const sample = lastSample(scenario, "ais", Math.min(now, track.at(-1)!.at));
    if (!sample || sample.observedAt < track[0]!.at) return [];
    const index = Math.max(1, track.findIndex((point) => point.at >= sample.observedAt));
    const [a, b] = [track[index - 1]!, track[index]!];
    const part = (sample.observedAt - a.at) / (b.at - a.at);
    const place: Place = [a.place[0] + (b.place[0] - a.place[0]) * part, a.place[1] + (b.place[1] - a.place[1]) * part];
    return [{ name, observedAt: sample.observedAt, headingDeg: wrapDeg(a.headingDeg + turnDeg(a.headingDeg, b.headingDeg) * part), ...(sample.implausible ? NONSENSE : positionAt(scenario.position, place)) }];
  });
}

function readInstruments(scenario: Scenario, now: number, windReading: WindReading | null): Evidence["instruments"] {
  const read = (sensor: Sensor, value: (at: number) => number): InstrumentReading | null => {
    const sample = lastSample(scenario, sensor, now);
    return sample && { observedAt: sample.observedAt, value: sample.implausible ? 99_999 : value(sample.observedAt) };
  };
  const state = (at: number) => instrumentsAt(scenario, at);
  const heading = read("navigation", (at) => state(at).headingDeg);
  return {
    // At anchor the yacht hardly moves, so apparent wind is taken as the measured wind.
    aws: windReading && { observedAt: windReading.observedAt, value: windReading.speedKn },
    awa: windReading && heading && { observedAt: Math.min(windReading.observedAt, heading.observedAt), value: heading.value > 360 || windReading.speedKn > 900 ? 99_999 : turnDeg(heading.value, windReading.directionDeg) },
    depth: read("depth", (at) => state(at).depthM),
    houseSoc: read("battery", (at) => chargeAt(scenario, at)),
    houseCurrent: read("battery", (at) => state(at).houseCurrentA),
    houseVoltage: read("battery", (at) => state(at).houseVoltageV),
    starterVoltage: read("battery", (at) => state(at).starterVoltageV),
    sog: read("navigation", (at) => state(at).sogKn),
    heading,
  };
}

/** Each charging source has its own meter. One without a meter is listed, and nothing more is known of it. */
function readEnergy(scenario: Scenario, now: number): Evidence["resources"]["energy"] {
  if (!scenario.energy) return null;
  const { sources, forecasts, solarCheck, ...entered } = scenario.energy;
  // A reading counts from the moment it is received, not from when it was taken.
  const last = <T extends { receivedAt: number }>(readings: T[]): T | null => readings.filter(({ receivedAt }) => receivedAt <= now).at(-1) ?? null;
  return {
    ...entered,
    ...(entered.solarArray && entered.solarArray.enteredAt > now ? { solarArray: null } : {}),
    ...(solarCheck ? { solarCheck: { array: solarCheck.array && solarCheck.array.enteredAt <= now ? solarCheck.array : null, sun: last(solarCheck.sun), harvest: last(solarCheck.harvest) } } : {}),
    forecasts: forecasts.filter((forecast) => forecast.issuedAt <= now && forecast.receivedAt <= now),
    sources:
      sources?.map(({ name, kind, watts }) => {
        const sample = watts && lastSample(scenario, kind, now);
        return { name, kind, measured: watts !== null, reading: sample && { observedAt: sample.observedAt, value: sample.implausible ? 99_999 : wattsAt(watts, sample.observedAt) } };
      }) ?? null,
  };
}

/** Only reports already made count, so a later refill or correction is never known early. */
function readFuel(scenario: Scenario, now: number): FuelEvidence | null {
  if (!scenario.fuel) return null;
  const { reports, ...entered } = scenario.fuel;
  return { ...entered, report: reports.filter(({ at }) => at <= now).at(-1) ?? null };
}

/** The simulated tank gauge. What is really used stays hidden, as with the wind. */
function readWater(scenario: Scenario, now: number): Evidence["resources"]["water"] {
  if (!scenario.water) return null;
  const { truth: _, ...inputs } = scenario.water;
  const sample = lastSample(scenario, "water", now);
  return { ...inputs, level: sample && { observedAt: sample.observedAt, value: sample.implausible ? 99_999 : litresAt({ start: scenario.start, water: scenario.water }, sample.observedAt) } };
}

function lastReport<K extends Report["kind"]>(reports: Report[], kind: K, now: number): Extract<Report, { kind: K }> | undefined {
  return reports.filter((report): report is Extract<Report, { kind: K }> => report.kind === kind && report.at <= now).at(-1);
}

/** What is known at `now`. Truth and future forecasts stop here. */
export function evidenceAt(scenario: Scenario, reports: Report[], now: number): Evidence {
  const context = lastReport(reports, "physical-context", now);
  const intention = lastReport(reports, "intention", now);
  const { initial } = scenario;
  const latestWind = latestReading(scenario, now);
  const replay = scenario.electricalReplay && demoAt(scenario.start, now);
  const instruments = readInstruments(scenario, now, latestWind);
  const energy = readEnergy(scenario, now);
  if (replay) {
    Object.assign(instruments, replay.instruments, { starterVoltage: null });
    if (energy) energy.sources = replay.sources;
  }
  return {
    ...(replay && { electricalReplay: replay }),
    now,
    utcOffsetMinutes: scenario.utcOffsetMinutes,
    physicalContext: context
      ? { value: context.value, reportedAt: context.at }
      : { value: initial.physicalContext, reportedAt: initial.physicalContext === "unknown" ? null : scenario.start },
    intention: intention
      ? { value: intention.value, reportedAt: intention.at }
      : { value: initial.intention, reportedAt: initial.intention.kind === "unknown" ? null : scenario.start },
    shelter: scenario.shelter,
    map: scenario.map,
    mapAt: scenario.position,
    position: readPosition(scenario, now),
    track: readTrack(scenario, lastReport(reports, "area-reset", now)?.at ?? scenario.start, now),
    anchor: lastReport(reports, "anchor-watch", now)?.value ?? (scenario.anchorWatch && { ...scenario.position, state: "on", rode: scenario.anchorWatch, radiusM: null }),
    ais: hearAis(scenario, now),
    latestWind,
    instruments,
    models: scenario.models,
    forecasts: scenario.forecasts.filter((forecast) => forecast.receivedAt <= now),
    ...(scenario.geographicStudy && scenario.geographicStudy.enteredAt <= now && {
      geographicStudy: {
        ...scenario.geographicStudy,
        forecasts: scenario.geographicStudy.forecasts.filter(f => f.receivedAt <= now),
      },
    }),
    ...(scenario.routePlanning && scenario.routePlanning.enteredAt <= now && {
      routePlanning: {
        ...scenario.routePlanning,
        forecasts: scenario.routePlanning.forecasts.filter(f => f.receivedAt <= now),
      },
    }),
    passage: scenario.passage && {
      ...scenario.passage,
      plans: scenario.passage.plans.filter(({ enteredAt }) => enteredAt <= now),
      forecasts: scenario.passage.forecasts.filter(({ receivedAt }) => receivedAt <= now),
      goalId: lastReport(reports, "passage-goal", now)?.value ?? null,
      chosen: lastReport(reports, "departure-choice", now)?.value ?? null,
    },
    resources: {
      energy,
      water: readWater(scenario, now),
      fuel: readFuel(scenario, now),
    },
  };
}
