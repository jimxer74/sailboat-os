import { polarSpeed, validPolar } from "../../voyage-polar";
import { configurations, transitions, type Bounds, type ConfigurationId, type Envelope, type Equipment } from "./configurations";

/** `legs` bounds the legs where a change is tried. `trackLegs` bounds the whole track. */
export const limits = { legs: 8, trackLegs: 240, configurations: 8, minutes: 48 * 60, forecastPeriodsPerLeg: 48, candidates: 4096, weatherSamples: 100_000 } as const;

type Weather = { windKn: number; windFromDeg: number };
type Leg = { distanceNm: number; courseDeg: number; periods: readonly { untilMinute: number; weather: Weather | null }[];
  /** Covered under engine at this speed by every alternative. Sails and weather are not assessed. */
  motorKn?: number };
type Fixture = {
  departureMinute: number;
  initial: ConfigurationId;
  equipment: readonly Equipment[];
  clearForedeck: boolean;
  legs: readonly Leg[];
  /** Leg indexes where a change is tried. Every leg when omitted. */
  changeAt?: readonly number[];
};
type Conditions = { windKn: number; angleDeg: number };
type Sample = Conditions & { fromMinute: number; untilMinute: number };
type LegSchedule = {
  configuration: ConfigurationId;
  change: { from: ConfigurationId; startMinute: number; endMinute: number; workload: number; samples: Sample[] } | null;
  startMinute: number;
  arrivalMinute: number;
  samples: Sample[];
};
type Label = { configuration: ConfigurationId; minute: number; workload: number;
  changeMinutes: number; changes: number; legs: LegSchedule[] };

type Failure = { status: "infeasible" | "unknown"; reason: string; leg: number };
type Alternative = Failure | { status: "complete"; arrivalMinute: number; changeMinutes: number; changes: number;
  workload: number; legs: LegSchedule[] };

type Catalog = typeof configurations;
type Edges = typeof transitions;
const allEquipment = new Set<Equipment>(["main", "drifter", "genoa", "staysail", "pole"]);
const inBounds = (value: number, [minimum, maximum]: Bounds) => value >= minimum && value <= maximum;
const within = (value: Conditions, envelope: Envelope) =>
  inBounds(value.windKn, envelope.windKn) && inBounds(value.angleDeg, envelope.angleDeg);
const bearing = (value: number) => value >= 0 && value < 360;
const minuteInRange = (value: number) => Number.isInteger(value) && value >= 0 && value <= limits.minutes;

function validate(fixture: Fixture, configurations: Catalog, transitions: Edges, catalog: ReadonlyMap<ConfigurationId, Catalog[number]>) {
  if (!minuteInRange(fixture.departureMinute) || fixture.departureMinute === limits.minutes ||
      !catalog.has(fixture.initial) || typeof fixture.clearForedeck !== "boolean" ||
      !Array.isArray(fixture.equipment) || fixture.equipment.length > allEquipment.size ||
      fixture.equipment.some(item => !allEquipment.has(item)) ||
      !Array.isArray(fixture.legs) || !fixture.legs.length || fixture.legs.length > limits.trackLegs ||
      (fixture.changeAt?.length ?? fixture.legs.length) > limits.legs ||
      fixture.changeAt?.some(index => !Number.isInteger(index) || index < 0 || index >= fixture.legs.length))
    throw new RangeError("Invalid synthetic sailplan fixture bounds");

  for (const leg of fixture.legs as readonly Leg[]) {
    if (!leg || !inBounds(leg.distanceNm, [0.01, 100]) || !bearing(leg.courseDeg) ||
        (leg.motorKn !== undefined && !inBounds(leg.motorKn, [0.1, 30])) ||
        !Array.isArray(leg.periods) || leg.periods.length > limits.forecastPeriodsPerLeg)
      throw new RangeError("Invalid synthetic leg");
    let previous = 0;
    for (const period of leg.periods) {
      if (!period || !minuteInRange(period.untilMinute) || period.untilMinute <= previous ||
          (period.weather !== null && (!period.weather || !inBounds(period.weather.windKn, [0, 100]) ||
            !bearing(period.weather.windFromDeg))))
        throw new RangeError("Invalid or nonprogressing synthetic forecast");
      previous = period.untilMinute;
    }
  }

  if (!configurations.length || configurations.length > limits.configurations || catalog.size !== configurations.length || configurations.some(({ polar }) =>
    polar.winds.length > 8 || polar.rows.length > 8 || !validPolar(polar)) ||
    transitions.some(edge => !Number.isInteger(edge.minutes) || !inBounds(edge.minutes, [1, 60]) ||
      !Number.isFinite(edge.workload) || edge.workload < 0))
    throw new RangeError("Invalid synthetic model catalog");
}

function recordSample(samples: Sample[], conditions: Conditions, minute: number) {
  const prior = samples.at(-1);
  if (prior?.windKn === conditions.windKn && prior.angleDeg === conditions.angleDeg) {
    prior.untilMinute = minute + 1;
  } else {
    samples.push({ ...conditions, fromMinute: minute, untilMinute: minute + 1 });
  }
}

function complete(label: Label): Alternative {
  return { status: "complete", arrivalMinute: label.minute, changeMinutes: label.changeMinutes,
    changes: label.changes, workload: label.workload, legs: label.legs };
}

export function compareSailplans(fixture: Fixture, configurationSet: Catalog = configurations, transitionSet: Edges = transitions) {
  const catalog = new Map(configurationSet.map(config => [config.id, config]));
  validate(fixture, configurationSet, transitionSet, catalog);
  const available = new Set(fixture.equipment);
  const compatible = (entry: { equipment: readonly Equipment[]; clearForedeck: boolean }) =>
    entry.equipment.every(item => available.has(item)) && (!entry.clearForedeck || fixture.clearForedeck);
  const fresh: Label = { configuration: fixture.initial, minute: fixture.departureMinute,
    workload: 0, changeMinutes: 0, changes: 0, legs: [] };
  let candidates = 0;
  let weatherSamples = 0;
  const budget = Symbol("search budget exhausted");
  const sample = (leg: Leg, minute: number): Conditions | undefined => {
    if (weatherSamples === limits.weatherSamples) throw budget;
    weatherSamples++;
    const weather = leg.periods.find(period => minute < period.untilMinute)?.weather;
    if (!weather) return undefined;
    return { windKn: weather.windKn, angleDeg: Math.abs((weather.windFromDeg - leg.courseDeg + 540) % 360 - 180) };
  };

  function advance(label: Label, index: number, target: ConfigurationId): Label | Failure {
    if (candidates === limits.candidates) throw budget;
    candidates++;
    const leg = fixture.legs[index];
    const fail = (status: Failure["status"], reason: string): Failure => ({ status, reason, leg: index + 1 });
    if (index === 0 && !compatible(catalog.get(fixture.initial)!))
      return fail("infeasible", "initial configuration equipment or compatibility");
    const targetConfig = catalog.get(target)!;
    if (!compatible(targetConfig)) return fail("infeasible", "configuration equipment or compatibility");
    let minute = label.minute;
    let change: LegSchedule["change"] = null;
    if (label.configuration !== target) {
      const edge = transitionSet.find(entry => entry.from === label.configuration && entry.to === target);
      if (!edge || !compatible(edge)) return fail("infeasible", "transition equipment or compatibility");
      const endMinute = minute + edge.minutes;
      const samples: Sample[] = [];
      change = { from: label.configuration, startMinute: minute, endMinute, workload: edge.workload, samples };
      for (; minute < endMinute; minute++) {
        const conditions = sample(leg, minute);
        if (!conditions) return fail("unknown", "missing transition weather");
        if (!within(conditions, edge.envelope)) return fail("infeasible", "transition envelope");
        recordSample(samples, conditions, minute);
      }
    }

    const startMinute = minute;
    const samples: Sample[] = [];
    let remaining = leg.distanceNm;
    const { polar, envelope } = targetConfig;
    if (leg.motorKn !== undefined) {
      minute += Math.ceil(remaining / leg.motorKn * 60 - 1e-9);
      if (minute > limits.minutes) return fail("unknown", "fixture horizon ended");
      remaining = 0;
    }
    while (remaining > 1e-9) {
      if (minute >= limits.minutes) return fail("unknown", "fixture horizon ended");
      const conditions = sample(leg, minute);
      if (!conditions) return fail("unknown", "missing sailing weather");
      if (!within(conditions, envelope)) return fail("infeasible", "configuration envelope");
      const { windKn, angleDeg } = conditions;
      // The shared polar returns zero below its lower bounds. Here those inputs
      // have no model coverage and must stay distinct from a modeled zero speed.
      if (windKn < polar.winds[0] || angleDeg < polar.rows[0].angle)
        return fail("unknown", "unsupported polar conditions");
      const speed = polarSpeed(windKn, angleDeg, polar);
      if (speed === null) return fail("unknown", "unsupported polar conditions");
      const next = remaining - speed / 60;
      if (next >= remaining) return fail("infeasible", "no modeled progress");
      recordSample(samples, conditions, minute);
      remaining = next;
      minute++;
    }
    return { configuration: target, minute, workload: label.workload + (change?.workload ?? 0),
      changes: label.changes + Number(change !== null),
      changeMinutes: label.changeMinutes + (change ? change.endMinute - change.startMinute : 0),
      legs: [...label.legs, { configuration: target, change, startMinute, arrivalMinute: minute, samples }] };
  }

  let fixed: Alternative | undefined;
  let fixedLabel = fresh;
  for (let index = 0; index < fixture.legs.length; index++) {
    const next = advance(fixedLabel, index, fixture.initial);
    if ("status" in next) {
      fixed = next;
      break;
    }
    fixedLabel = next;
  }
  fixed ??= complete(fixedLabel);

  let labels = [fresh];
  let unknownBranches = 0;
  let firstUnknown: Failure | undefined;
  let firstFailure: Failure | undefined;
  let truncated = false;
  try {
    for (let index = 0; index < fixture.legs.length && labels.length; index++) {
      const next: Label[] = [];
      for (const label of labels) {
        const changes = fixture.legs[index].motorKn === undefined && (!fixture.changeAt || fixture.changeAt.includes(index));
        const targets = [label.configuration, ...(changes ? transitionSet
          .filter(edge => edge.from === label.configuration).map(edge => edge.to) : [])];
        for (const target of targets) {
          const result = advance(label, index, target);
          if (!("status" in result)) next.push(result);
          else if (result.status === "unknown") {
            unknownBranches++;
            firstUnknown ??= result;
          } else firstFailure ??= result;
        }
      }
      labels = next;
    }
  } catch (error) {
    if (error !== budget) throw error;
    truncated = true;
    labels = [];
  }

  const failure: Failure = truncated ? { status: "unknown", reason: "search budget exhausted", leg: 0 } :
    firstUnknown ?? firstFailure ?? { status: "infeasible", reason: "no feasible schedule", leg: 0 };
  const timeOrder = (a: Label, b: Label) => a.minute - b.minute || a.workload - b.workload || a.changes - b.changes;
  const workloadOrder = (a: Label, b: Label) => a.workload - b.workload || a.changes - b.changes || a.minute - b.minute;
  const fastest = labels.length ? complete([...labels].sort(timeOrder)[0]) : failure;
  const lowWorkload = labels.length ? complete([...labels].sort(workloadOrder)[0]) : failure;
  return { fixed, fastest, lowWorkload, truncated, unknownBranches, candidates, weatherSamples,
    evaluatedComplete: labels.length };
}
