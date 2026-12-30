/**
 * The scenario file format, and the only way into the simulator.
 *
 * A scenario is data, never code. Everything is checked against fixed bounds, and unknown fields are
 * rejected rather than ignored, so a typo cannot silently change what a scenario means.
 */
import { isInside, type Place } from "./angle.js";
import type { Conditions, Criteria, Screening, Segment } from "./weather-window/index.js";

export const FORMAT = "sailboatos-scenario";
export const VERSION = 1;
export const MAX_TEXT_LENGTH = 256 * 1024;

const HOUR = 3_600_000;
const MINUTE = 60_000;
const MAX_ERRORS = 12;

export const CONTEXTS = ["at-anchor", "moored", "departure", "underway", "approach", "unknown"] as const;
export type PhysicalContext = (typeof CONTEXTS)[number];
export type Intention = { kind: "stay" } | { kind: "leave"; at: number } | { kind: "unknown" };

/** Degrees true, clockwise from one edge to the other. */
export type Sector = { fromDeg: number; toDeg: number };

export type WindState = { at: number; directionDeg: number; speedKn: number; gustKn: number };
/** A forecast may leave a field out. It is then null, never zero. */
export type ForecastPoint = {
  at: number;
  directionDeg: number | null;
  speedKn: number | null;
  gustKn: number | null;
  cloudPct: number | null;
  /** Rain in the hour from `at`. */
  rainMm: number | null;
  /** Chance of a thunderstorm in that hour. */
  thunderPct: number | null;
  /** Significant wave height in open water outside the anchorage, not at the boat. */
  waveM: number | null;
  waveFromDeg: number | null;
  /** Air temperature. */
  tempC: number | null;
};

/** A simple picture of the anchorage: land outlines around the anchor, which is at 0, 0. */
export type AnchorageMap = { widthM: number; land: Place[][] };
export type Forecast = { model: string; issuedAt: number; receivedAt: number; points: ForecastPoint[] };
/** What can charge the house batteries. Each kind has its own simulated power sensor. */
export const SOURCES = ["solar", "wind-generator", "engine", "shore"] as const;
export type SourceKind = (typeof SOURCES)[number];
export const SENSORS = ["wind", "depth", "battery", "navigation", "ais", "water", ...SOURCES] as const;
export type Sensor = (typeof SENSORS)[number];
export type SensorFault = { sensor: Sensor; from: number; to: number; kind: "silent" | "implausible" };

/** The circle is the reach of the rode at the measured depth, plus the tolerance, as in v0.1. */
export type AnchorWatch = { rodeM: number; toleranceM: number };
/** Metres east and north of the yacht's anchor. */
export type Vessel = { name: string; track: { at: number; place: Place; headingDeg: number }[] };

/**
 * Solar energy at the battery, in Wh for each interval from `startsAt`. Null means not given.
 * `lowGenerationWh` is the same with less sun. It is not a statistical limit.
 */
export type SolarForecast = {
  issuedAt: number; receivedAt: number; expiresAt: number; startsAt: number; stepHours: number;
  generationWh: (number | null)[]; lowGenerationWh: (number | null)[] | null;
  irradiance?: { poaWm2: (number | null)[]; lowPoaWm2: (number | null)[] };
};
export type SolarArray = {
  enteredAt: number; expiresAt: number;
  ratedWp: number | null; retainedFraction: number | null; chargeLimitW: number | null;
};
/** A fitted source and its true power into the house system. Null means that nothing measures it. */
export type ChargingSource = { name: string; kind: SourceKind; watts: { at: number; watts: number }[] | null };
/** When something was measured, when it reached the yacht's system and until when it counts. */
type Measured = { source: string; arrayId: string; observedAt: number; receivedAt: number; expiresAt: number };
/** Sunlight on the plane of the panels. `representative` says that it stands for the whole array. */
export type SunReading = Measured & { poaWm2: number | null; representative: boolean };
/** What the battery and the other use could take, measured apart from the solar output. */
export type HarvestReading = Measured & {
  boundary: (typeof BOUNDARIES)[number];
  stage: (typeof STAGES)[number];
  bms: (typeof BMS_STATES)[number];
  controller: (typeof CONTROLLER_STATES)[number];
  availableChargeW: number | null;
  remainingLoadW: number | null;
};
export const BOUNDARIES = ["house-dc", "unverified"] as const;
export const STAGES = ["bulk", "absorption", "float", "full", "unknown"] as const;
export const BMS_STATES = ["accepting", "limited", "unknown"] as const;
export const CONTROLLER_STATES = ["tracking", "configured-cap", "curtailed", "unknown"] as const;
/** What is needed to judge the solar output. The output itself is the `solar` entries in `sources`. */
export type SolarCheck = {
  array: {
    id: string; source: string; enteredAt: number; expiresAt: number; boundary: (typeof BOUNDARIES)[number];
    /** Names of the solar sources, one for each charge controller. */
    controllers: string[];
    ratedWp: number; retainedLow: number; retainedHigh: number; capW: number; toleranceW: number; minimumSignalW: number;
  } | null;
  sun: SunReading[];
  harvest: HarvestReading[];
};
/** What the skipper entered about the battery, and the solar forecasts. Null means not entered. */
export type EnergyInputs = {
  /** Presence selects the POA model. Null means its configuration is unavailable. */
  solarArray?: SolarArray | null;
  enteredAt: number;
  expiresAt: number;
  usableWh: number | null;
  reserveWh: number | null;
  /** Average use that is always there. */
  essentialW: number | null;
  /** Something optional, such as cooking, with what one time costs and when it usually happens. */
  activity: { name: string; wh: number; localHour: number } | null;
  forecasts: SolarForecast[];
  /** Every source that is fitted. Null when nobody has said. */
  sources: ChargingSource[] | null;
  solarCheck?: SolarCheck;
};
export type WaterInputs = { enteredAt: number; expiresAt: number; tankL: number | null; reserveL: number | null; usualLPerDay: number | null; higherLPerDay: number | null };
/** What the crew found in the tank, and until when they trust it. */
export type FuelReport = { at: number; expiresAt: number; litres: number };
/** Usable fuel only. Null means not entered, which is never the same as zero. */
export type FuelInputs = {
  enteredAt: number;
  expiresAt: number;
  capacityL: number | null;
  reserveL: number | null;
  /** Burn at one stated way of running the engine. */
  engine: { operatingPoint: string; usualLPerH: number | null; higherLPerH: number | null } | null;
  /** Other diesel use while the engine runs, such as a heater. */
  otherLPerH: number | null;
  /** In order of time. A refill counts from the report made after it. */
  reports: FuelReport[];
};
/** What is really in the tank and really used. Only the simulated gauge reads it. */
export type WaterTruth = { startL: number; use: { at: number; litresPerDay: number }[] };

/** True instrument values. Battery charge is not listed: it follows from the current. */
export type InstrumentState = {
  at: number;
  depthM: number;
  headingDeg: number;
  sogKn: number;
  /** Metres from the anchor. The yacht lies downwind of it, so the anchor is ahead. */
  fromAnchorM: number;
  /** Positive while charging. */
  houseCurrentA: number;
  houseVoltageV: number;
  starterVoltageV: number;
};

export type Scenario = {
  electricalReplay?: "five-meter-demo";
  id: string;
  title: string;
  description: string;
  author: string;
  assumptions: string[];
  seed: number;
  start: number;
  end: number;
  stepMs: number;
  utcOffsetMinutes: number;
  placeName: string;
  /** Where the anchor lies. The yacht's own position follows from it. */
  position: { latDeg: number; lonDeg: number };
  /** Null when there is no picture of the place. */
  map: AnchorageMap | null;
  /** Null when nobody has described the shelter. */
  shelter: Sector[] | null;
  initial: { physicalContext: PhysicalContext; intention: Intention };
  /** What the simulated weather really does. Never shown to the advice logic. */
  truth: WindState[];
  battery: { capacityAh: number; startSocPct: number };
  instruments: InstrumentState[];
  /** The anchor watch the skipper has set, or null. */
  anchorWatch: AnchorWatch | null;
  /** Other boats that send AIS, between their first and last point. */
  traffic: Vessel[];
  sensor: { everyMs: number; speedNoiseKn: number; directionNoiseDeg: number; faults: SensorFault[] };
  /** Forecast models in order of preference. The advice uses the first one that is fresh. */
  models: string[];
  forecasts: Forecast[];
  /** Null when the file says nothing about them. They are then unknown. */
  energy: EnergyInputs | null;
  water: (WaterInputs & { truth: WaterTruth }) | null;
  fuel: FuelInputs | null;
  passage: PassageIdea | null;
  routePlanning?: ReturnType<typeof readRoutePlanning>;
  geographicStudy?: ReturnType<typeof readGeographicStudy>;
};

/** What the crew had in mind from `enteredAt` on: the legs, what they would like, and the start times to check. */
export type PassagePlan = { enteredAt: number; routeRevision: string; assumptionsRevision: string; segments: Segment[]; criteria: Criteria; supplies?: PassageSupplies };
/** What the crew expects to use. Null means not given, which is never the same as zero. */
export type PassageSupplies = {
  expiresAt: number;
  /** Use while under way. Use until departure is the one in resources.water. */
  water: { usualLPerDay: number | null; higherLPerDay: number | null } | null;
  /** Engine hours on the whole passage, sailing legs included, and any diesel used while the engine is off. */
  fuel: { engineHoursUsual: number | null; engineHoursHigher: number | null; engineOffLPerDay: number | null } | null;
};
/** An idea for a passage. It is not a route, and nobody has decided to go. */
export type PassageIdea = { id: string; name: string; plans: PassagePlan[]; forecasts: Screening["forecast"][] };

export type ParseResult = { ok: true; scenario: Scenario } | { ok: false; errors: string[] };

/** Battery charge in percent: the starting charge plus all current since, as amp-hours. */
export function chargeAt({ start, battery, instruments }: Pick<Scenario, "start" | "battery" | "instruments">, at: number): number {
  let ampHours = 0;
  for (let i = 1; i < instruments.length; i += 1) {
    const [a, b] = [instruments[i - 1]!, instruments[i]!];
    const from = Math.max(a.at, start);
    const to = Math.min(b.at, at);
    if (to <= from) continue;
    const amps = (time: number) => a.houseCurrentA + ((b.houseCurrentA - a.houseCurrentA) * (time - a.at)) / (b.at - a.at);
    ampHours += ((amps(from) + amps(to)) / 2) * ((to - from) / HOUR);
  }
  return battery.startSocPct + (ampHours / battery.capacityAh) * 100;
}

/** Usable litres in the tank: the start less everything used since. */
export function litresAt({ start, water }: { start: number; water: { truth: WaterTruth } }, at: number): number {
  const { startL, use } = water.truth;
  return use.reduce((litres, { at: from, litresPerDay }, index) => {
    const until = Math.min(at, use[index + 1]?.at ?? Infinity);
    return litres - (Math.max(0, until - Math.max(from, start)) / (24 * HOUR)) * litresPerDay;
  }, startL);
}

export function wattsAt(points: { at: number; watts: number }[], at: number): number {
  const index = Math.max(1, points.findIndex((point) => point.at >= at));
  const [a, b] = [points[index - 1]!, points[index]!];
  return a.watts + ((b.watts - a.watts) * (at - a.at)) / (b.at - a.at);
}

type Fields = Record<string, unknown>;

class Reader {
  readonly errors: string[] = [];

  fail(path: string, problem: string): void {
    if (this.errors.length < MAX_ERRORS) this.errors.push(`${path}: ${problem}`);
    else if (this.errors.length === MAX_ERRORS) this.errors.push("More problems were found. Fix these first.");
  }

  object(value: unknown, path: string, allowed: readonly string[]): Fields {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      this.fail(path, "must be an object");
      return {};
    }
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) this.fail(`${path}.${key}`, "is not a known field");
    }
    return value as Fields;
  }

  text(value: unknown, path: string, max: number): string {
    if (typeof value !== "string" || value.trim() === "") this.fail(path, "must be non-empty text");
    else if (value.length > max) this.fail(path, `must be at most ${max} characters`);
    else return value.trim();
    return "";
  }

  number(value: unknown, path: string, min: number, max: number, integer = false): number {
    if (typeof value !== "number" || !Number.isFinite(value)) this.fail(path, "must be a number");
    else if (value < min || value > max) this.fail(path, `must be from ${min} to ${max}`);
    else if (integer && !Number.isInteger(value)) this.fail(path, "must be a whole number");
    else return value;
    return min;
  }

  /** A field that has to be present, but may be null to say "not given". */
  optionalNumber(value: unknown, path: string, min: number, max: number): number | null {
    if (value === null) return null;
    if (value === undefined) {
      this.fail(path, "is missing. Use null when the value is not given");
      return null;
    }
    return this.number(value, path, min, max);
  }

  time(value: unknown, path: string): number {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/.test(value)) {
      const parsed = Date.parse(value);
      // Date.parse rolls 31 June over to 1 July, so compare the date back.
      if (Number.isFinite(parsed) && new Date(parsed).toISOString().startsWith(value.slice(0, 16))) return parsed;
    }
    this.fail(path, "must be a real UTC time such as 2027-06-14T06:00Z");
    return 0;
  }

  list(value: unknown, path: string, min: number, max: number): unknown[] {
    if (!Array.isArray(value)) this.fail(path, "must be a list");
    else if (value.length < min || value.length > max) this.fail(path, `must have ${min} to ${max} entries`);
    else return value;
    return [];
  }

  choice<T extends string>(value: unknown, path: string, choices: readonly T[]): T {
    if (typeof value === "string" && (choices as readonly string[]).includes(value)) return value as T;
    this.fail(path, `must be one of ${choices.join(", ")}`);
    return choices[0]!;
  }

  ascending(times: number[], path: string): void {
    if (times.some((time, index) => index > 0 && time <= times[index - 1]!)) this.fail(path, "times must increase");
  }
}

export function parseScenario(text: string): ParseResult {
  if (text.length > MAX_TEXT_LENGTH) return { ok: false, errors: [`The file is larger than ${MAX_TEXT_LENGTH / 1024} KB.`] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["The file is not valid JSON."] };
  }

  const r = new Reader();
  const root = r.object(raw, "scenario", [
    "geographicStudy",
    "format", "version", "id", "title", "description", "author", "fictional", "assumptions", "seed", "start",
    "durationHours", "stepMinutes", "utcOffsetMinutes", "place", "initial", "truth", "battery", "instruments", "anchorWatch", "traffic", "sensor", "models", "forecasts", "resources", "electricalReplay", "passage", "routePlanning",
  ]);
  if (root.format !== FORMAT) r.fail("scenario.format", `must be "${FORMAT}"`);
  if (root.version !== VERSION) r.fail("scenario.version", `must be ${VERSION}`);
  if (root.fictional !== true) r.fail("scenario.fictional", "must be true. Only fictional scenarios can be run");

  const id = r.text(root.id, "scenario.id", 60);
  if (id && !/^[a-z0-9-]+$/.test(id)) r.fail("scenario.id", "may use only a-z, 0-9 and hyphens");
  const start = r.time(root.start, "scenario.start");
  const end = start + r.number(root.durationHours, "scenario.durationHours", 1, 14 * 24) * HOUR;
  const stepMs = r.number(root.stepMinutes, "scenario.stepMinutes", 10, 360, true) * MINUTE;

  const place = r.object(root.place, "place", ["name", "position", "shelteredFrom", "map"]);
  const position = r.object(place.position, "place.position", ["latDeg", "lonDeg"]);
  let map: AnchorageMap | null = null;
  if (place.map !== null) {
    const fields = r.object(place.map, "place.map", ["widthM", "land"]);
    const widthM = r.number(fields.widthM, "place.map.widthM", 100, 5000);
    const land = r.list(fields.land, "place.map.land", 0, 20).map((entry, index) =>
      r.list(entry, `place.map.land[${index}]`, 3, 100).map((corner, cornerIndex): Place => {
        const path = `place.map.land[${index}][${cornerIndex}]`;
        const [east, north] = r.list(corner, path, 2, 2);
        return [r.number(east, `${path}[0]`, -20_000, 20_000), r.number(north, `${path}[1]`, -20_000, 20_000)];
      }),
    );
    if (land.some((outline) => isInside([0, 0], outline))) r.fail("place.map.land", "puts the anchor on land");
    map = { widthM, land };
  }
  let shelter: Sector[] | null = null;
  if (place.shelteredFrom !== null) {
    shelter = r.list(place.shelteredFrom, "place.shelteredFrom", 1, 8).map((entry, index) => {
      const path = `place.shelteredFrom[${index}]`;
      const sector = r.object(entry, path, ["fromDeg", "toDeg"]);
      return { fromDeg: r.number(sector.fromDeg, `${path}.fromDeg`, 0, 359), toDeg: r.number(sector.toDeg, `${path}.toDeg`, 0, 359) };
    });
  }

  const initial = r.object(root.initial, "initial", ["physicalContext", "intention"]);
  const physicalContext = r.choice(initial.physicalContext, "initial.physicalContext", CONTEXTS);
  const intentionFields = r.object(initial.intention, "initial.intention", ["kind", "at"]);
  const kind = r.choice(intentionFields.kind, "initial.intention.kind", ["unknown", "stay", "leave"] as const);
  let intention: Intention;
  if (kind === "leave") {
    intention = { kind, at: r.time(intentionFields.at, "initial.intention.at") };
    if (intention.at < start) r.fail("initial.intention.at", "must not be before the start");
  } else {
    intention = { kind };
    if (intentionFields.at !== undefined) r.fail("initial.intention.at", "is only used with leave");
  }

  const truthFields = r.object(root.truth, "truth", ["wind"]);
  const truth = r.list(truthFields.wind, "truth.wind", 2, 400).map((entry, index) => {
    const path = `truth.wind[${index}]`;
    const wind = r.object(entry, path, ["at", "directionDeg", "speedKn", "gustKn"]);
    const state = {
      at: r.time(wind.at, `${path}.at`),
      directionDeg: r.number(wind.directionDeg, `${path}.directionDeg`, 0, 359),
      speedKn: r.number(wind.speedKn, `${path}.speedKn`, 0, 100),
      gustKn: r.number(wind.gustKn, `${path}.gustKn`, 0, 150),
    };
    if (state.gustKn < state.speedKn) r.fail(`${path}.gustKn`, "must not be below speedKn");
    return state;
  });
  r.ascending(truth.map((state) => state.at), "truth.wind");
  if (truth.length && (truth[0]!.at > start || truth.at(-1)!.at < end)) r.fail("truth.wind", "must cover the whole run");

  const batteryFields = r.object(root.battery, "battery", ["capacityAh", "startSocPct"]);
  const battery = { capacityAh: r.number(batteryFields.capacityAh, "battery.capacityAh", 10, 5000), startSocPct: r.number(batteryFields.startSocPct, "battery.startSocPct", 0, 100) };
  const instruments = r.list(root.instruments, "instruments", 2, 400).map((entry, index): InstrumentState => {
    const path = `instruments[${index}]`;
    const fields = r.object(entry, path, ["at", "depthM", "headingDeg", "sogKn", "fromAnchorM", "houseCurrentA", "houseVoltageV", "starterVoltageV"]);
    return {
      at: r.time(fields.at, `${path}.at`),
      depthM: r.number(fields.depthM, `${path}.depthM`, 0, 1000),
      headingDeg: r.number(fields.headingDeg, `${path}.headingDeg`, 0, 359),
      sogKn: r.number(fields.sogKn, `${path}.sogKn`, 0, 50),
      fromAnchorM: r.number(fields.fromAnchorM, `${path}.fromAnchorM`, 0, 2000),
      houseCurrentA: r.number(fields.houseCurrentA, `${path}.houseCurrentA`, -1000, 1000),
      houseVoltageV: r.number(fields.houseVoltageV, `${path}.houseVoltageV`, 0, 70),
      starterVoltageV: r.number(fields.starterVoltageV, `${path}.starterVoltageV`, 0, 70),
    };
  });
  r.ascending(instruments.map((state) => state.at), "instruments");
  if (instruments.length && (instruments[0]!.at > start || instruments.at(-1)!.at < end)) r.fail("instruments", "must cover the whole run");
  if (!r.errors.length) {
    const charge = [...instruments.map((state) => state.at).filter((at) => at > start && at < end), end].map((at) => chargeAt({ start, battery, instruments }, at));
    if (charge.some((value) => value < 0 || value > 100)) r.fail("instruments", "the current would take the battery below 0 or above 100 percent");
  }

  let anchorWatch: AnchorWatch | null = null;
  if (root.anchorWatch !== null) {
    const fields = r.object(root.anchorWatch, "anchorWatch", ["rodeM", "toleranceM"]);
    anchorWatch = { rodeM: r.number(fields.rodeM, "anchorWatch.rodeM", 1, 500), toleranceM: r.number(fields.toleranceM, "anchorWatch.toleranceM", 0, 200) };
  }
  const traffic = r.list(root.traffic, "traffic", 0, 30).map((entry, index): Vessel => {
    const path = `traffic[${index}]`;
    const fields = r.object(entry, path, ["name", "track"]);
    const track = r.list(fields.track, `${path}.track`, 2, 200).map((point, pointIndex) => {
      const pointPath = `${path}.track[${pointIndex}]`;
      const values = r.object(point, pointPath, ["at", "eastM", "northM", "headingDeg"]);
      const place: Place = [r.number(values.eastM, `${pointPath}.eastM`, -20_000, 20_000), r.number(values.northM, `${pointPath}.northM`, -20_000, 20_000)];
      return { at: r.time(values.at, `${pointPath}.at`), place, headingDeg: r.number(values.headingDeg, `${pointPath}.headingDeg`, 0, 359) };
    });
    r.ascending(track.map((point) => point.at), `${path}.track`);
    return { name: r.text(fields.name, `${path}.name`, 40), track };
  });

  const sensorFields = r.object(root.sensor, "sensor", ["everyMinutes", "speedNoiseKn", "directionNoiseDeg", "faults"]);
  const sensor = {
    everyMs: r.number(sensorFields.everyMinutes, "sensor.everyMinutes", 1, 60, true) * MINUTE,
    speedNoiseKn: r.number(sensorFields.speedNoiseKn, "sensor.speedNoiseKn", 0, 5),
    directionNoiseDeg: r.number(sensorFields.directionNoiseDeg, "sensor.directionNoiseDeg", 0, 30),
    faults: r.list(sensorFields.faults, "sensor.faults", 0, 20).map((entry, index): SensorFault => {
      const path = `sensor.faults[${index}]`;
      const fault = r.object(entry, path, ["sensor", "from", "to", "kind"]);
      const from = r.time(fault.from, `${path}.from`);
      const to = r.time(fault.to, `${path}.to`);
      if (to <= from) r.fail(`${path}.to`, "must be after from");
      return { sensor: r.choice(fault.sensor, `${path}.sensor`, SENSORS), from, to, kind: r.choice(fault.kind, `${path}.kind`, ["silent", "implausible"] as const) };
    }),
  };

  const models = r.list(root.models, "scenario.models", 1, 4).map((entry, index) => r.text(entry, `scenario.models[${index}]`, 30));
  if (new Set(models).size !== models.length) r.fail("scenario.models", "must not repeat a name");
  const forecasts = r.list(root.forecasts, "forecasts", 0, 60).map((entry, index): Forecast => {
    const path = `forecasts[${index}]`;
    const fields = r.object(entry, path, ["model", "issuedAt", "receivedAt", "points"]);
    const model = r.choice(fields.model, `${path}.model`, models.length ? models : [""]);
    const issuedAt = r.time(fields.issuedAt, `${path}.issuedAt`);
    const receivedAt = r.time(fields.receivedAt, `${path}.receivedAt`);
    if (receivedAt < issuedAt) r.fail(`${path}.receivedAt`, "must not be before issuedAt");
    const points = r.list(fields.points, `${path}.points`, 1, 200).map((pointEntry, pointIndex): ForecastPoint => {
      const pointPath = `${path}.points[${pointIndex}]`;
      const point = r.object(pointEntry, pointPath, ["at", "directionDeg", "speedKn", "gustKn", "cloudPct", "rainMm", "thunderPct", "waveM", "waveFromDeg", "tempC"]);
      const speedKn = r.optionalNumber(point.speedKn, `${pointPath}.speedKn`, 0, 100);
      const gustKn = r.optionalNumber(point.gustKn, `${pointPath}.gustKn`, 0, 150);
      if (speedKn !== null && gustKn !== null && gustKn < speedKn) r.fail(`${pointPath}.gustKn`, "must not be below speedKn");
      return {
        at: r.time(point.at, `${pointPath}.at`),
        directionDeg: r.optionalNumber(point.directionDeg, `${pointPath}.directionDeg`, 0, 359),
        speedKn,
        gustKn,
        cloudPct: r.optionalNumber(point.cloudPct, `${pointPath}.cloudPct`, 0, 100),
        rainMm: r.optionalNumber(point.rainMm, `${pointPath}.rainMm`, 0, 200),
        thunderPct: r.optionalNumber(point.thunderPct, `${pointPath}.thunderPct`, 0, 100),
        waveM: r.optionalNumber(point.waveM, `${pointPath}.waveM`, 0, 30),
        waveFromDeg: r.optionalNumber(point.waveFromDeg, `${pointPath}.waveFromDeg`, 0, 359),
        tempC: r.optionalNumber(point.tempC, `${pointPath}.tempC`, -60, 60),
      };
    });
    r.ascending(points.map((point) => point.at), `${path}.points`);
    if (points.length && points[0]!.at < issuedAt) r.fail(`${path}.points[0].at`, "must not be before issuedAt");
    return { model, issuedAt, receivedAt, points };
  });
  for (const model of models) r.ascending(forecasts.filter((forecast) => forecast.model === model).map((forecast) => forecast.issuedAt), `forecasts from ${model}, issuedAt`);

  // Optional, so files from before resources were added still run.
  const resources = root.resources === undefined ? {} : r.object(root.resources, "resources", ["energy", "water", "fuel"]);
  const energy = resources.energy === undefined || resources.energy === null ? null : readEnergy(r, resources.energy, start, end);
  const water = resources.water === undefined || resources.water === null ? null : readWater(r, resources.water, start);
  const fuel = resources.fuel === undefined || resources.fuel === null ? null : readFuel(r, resources.fuel, start);
  const passage = root.passage === undefined || root.passage === null ? null : readPassage(r, root.passage, start);
  if (root.geographicStudy !== undefined && (root.routePlanning !== undefined || passage))
    r.fail("geographicStudy","cannot be combined with passage or routePlanning");
  if (water && !r.errors.length && litresAt({ start, water }, end) < 0) r.fail("resources.water.use", "would take more than the tank holds");

  if (energy?.sources?.every((source) => source.watts) && !r.errors.length) {
    // What is used is the charging less what the battery takes, so it can never be negative.
    const short = instruments.find((state) => state.at >= start && state.at <= end && energy.sources!.reduce((sum, source) => sum + wattsAt(source.watts!, state.at), 0) < state.houseCurrentA * state.houseVoltageV - 1);
    if (short) r.fail("resources.energy.sources", `give less than the battery takes at ${new Date(short.at).toISOString().slice(0, 16)}Z`);
  }

  if (root.electricalReplay !== undefined) {
    if (root.electricalReplay !== "five-meter-demo" || !energy || energy.sources !== null ||
        end - start !== HOUR || stepMs !== 15 * MINUTE) {
      r.fail("electricalReplay", "requires five-meter-demo, a one-hour run in 15-minute steps and energy without separate sources");
    }
  }
  const scenario: Scenario = {
    ...(root.electricalReplay === "five-meter-demo" ? { electricalReplay: root.electricalReplay } : {}),
    id,
    title: r.text(root.title, "scenario.title", 80),
    description: r.text(root.description, "scenario.description", 600),
    author: r.text(root.author, "scenario.author", 80),
    assumptions: r.list(root.assumptions, "scenario.assumptions", 1, 12).map((entry, index) => r.text(entry, `scenario.assumptions[${index}]`, 300)),
    seed: r.number(root.seed, "scenario.seed", 0, 0xffffffff, true),
    start,
    end,
    stepMs,
    utcOffsetMinutes: r.number(root.utcOffsetMinutes, "scenario.utcOffsetMinutes", -720, 840, true),
    placeName: r.text(place.name, "place.name", 60),
    position: { latDeg: r.number(position.latDeg, "place.position.latDeg", -90, 90), lonDeg: r.number(position.lonDeg, "place.position.lonDeg", -180, 180) },
    map,
    shelter,
    initial: { physicalContext, intention },
    truth,
    battery,
    instruments,
    anchorWatch,
    traffic,
    sensor,
    models,
    forecasts,
    energy,
    water,
    fuel,
    passage,
    ...(root.routePlanning === undefined ? {} : { routePlanning: readRoutePlanning(r, root.routePlanning) }),
    ...(root.geographicStudy === undefined ? {} : { geographicStudy: readGeographicStudy(r,root.geographicStudy) }),
  };
  return r.errors.length ? { ok: false, errors: r.errors } : { ok: true, scenario };
}

const MAX_WH = 100_000;
const MAX_LITRES = 5000;

function readValidity(r: Reader, fields: Fields, path: string): { enteredAt: number; expiresAt: number } {
  const enteredAt = r.time(fields.enteredAt, `${path}.enteredAt`);
  const expiresAt = r.time(fields.expiresAt, `${path}.expiresAt`);
  if (expiresAt <= enteredAt) r.fail(`${path}.expiresAt`, "must be after enteredAt");
  return { enteredAt, expiresAt };
}

function readSolarCheck(r: Reader, value: unknown, path: string, sources: ChargingSource[] | null): SolarCheck {
  const fields = r.object(value, path, ["array", "sun", "harvest"]);
  const solar = (sources ?? []).filter(({ kind }) => kind === "solar").map(({ name }) => name);
  if (!solar.length) r.fail(path, "needs a solar entry in sources");
  if (new Set(solar).size !== solar.length) r.fail(path, "needs a different name for each solar source");
  let array: SolarCheck["array"] = null;
  if (fields.array !== null) {
    const at = `${path}.array`;
    const entry = r.object(fields.array, at, ["id", "source", "enteredAt", "expiresAt", "boundary", "controllers", "ratedWp", "retainedLow", "retainedHigh", "capW", "toleranceW", "minimumSignalW"]);
    const controllers = r.list(entry.controllers, `${at}.controllers`, 1, 8).map((name, index) => r.text(name, `${at}.controllers[${index}]`, 30));
    if ([...controllers].sort().join("\n") !== [...solar].sort().join("\n")) r.fail(`${at}.controllers`, "must name every solar source once");
    const capW = r.number(entry.capW, `${at}.capW`, 1, 50_000);
    const minimumSignalW = r.number(entry.minimumSignalW, `${at}.minimumSignalW`, 1, 50_000);
    array = {
      id: r.text(entry.id, `${at}.id`, 60), source: r.text(entry.source, `${at}.source`, 60), ...readValidity(r, entry, at), boundary: r.choice(entry.boundary, `${at}.boundary`, BOUNDARIES), controllers,
      ratedWp: r.number(entry.ratedWp, `${at}.ratedWp`, 1, 100_000), retainedLow: r.number(entry.retainedLow, `${at}.retainedLow`, 0, 1), retainedHigh: r.number(entry.retainedHigh, `${at}.retainedHigh`, 0, 1),
      capW, toleranceW: r.number(entry.toleranceW, `${at}.toleranceW`, 0, 50_000), minimumSignalW,
    };
    if (array.retainedLow > array.retainedHigh) r.fail(`${at}.retainedLow`, "must not be above retainedHigh");
    if (minimumSignalW > capW) r.fail(`${at}.minimumSignalW`, "must not be above capW");
    if (array.toleranceW >= minimumSignalW) r.fail(`${at}.toleranceW`, "must be below minimumSignalW");
  }
  const measured = (entry: Fields, at: string): Measured => {
    const result = { source: r.text(entry.source, `${at}.source`, 60), arrayId: r.text(entry.arrayId, `${at}.arrayId`, 60), observedAt: r.time(entry.observedAt, `${at}.observedAt`), receivedAt: r.time(entry.receivedAt, `${at}.receivedAt`), expiresAt: r.time(entry.expiresAt, `${at}.expiresAt`) };
    if (result.receivedAt < result.observedAt) r.fail(`${at}.receivedAt`, "must not be before observedAt");
    if (result.expiresAt <= result.observedAt) r.fail(`${at}.expiresAt`, "must be after observedAt");
    return result;
  };
  const MEASURED = ["source", "arrayId", "observedAt", "receivedAt", "expiresAt"];
  const sun = r.list(fields.sun, `${path}.sun`, 0, 400).map((value, index): SunReading => {
    const at = `${path}.sun[${index}]`;
    const entry = r.object(value, at, [...MEASURED, "poaWm2", "representative"]);
    if (typeof entry.representative !== "boolean") r.fail(`${at}.representative`, "must be true or false");
    return { ...measured(entry, at), poaWm2: r.optionalNumber(entry.poaWm2, `${at}.poaWm2`, 0, 2500), representative: entry.representative === true };
  });
  const harvest = r.list(fields.harvest, `${path}.harvest`, 0, 400).map((value, index): HarvestReading => {
    const at = `${path}.harvest[${index}]`;
    const entry = r.object(value, at, [...MEASURED, "boundary", "stage", "bms", "controller", "availableChargeW", "remainingLoadW"]);
    return {
      ...measured(entry, at), boundary: r.choice(entry.boundary, `${at}.boundary`, BOUNDARIES), stage: r.choice(entry.stage, `${at}.stage`, STAGES),
      bms: r.choice(entry.bms, `${at}.bms`, BMS_STATES), controller: r.choice(entry.controller, `${at}.controller`, CONTROLLER_STATES),
      availableChargeW: r.optionalNumber(entry.availableChargeW, `${at}.availableChargeW`, 0, 100_000), remainingLoadW: r.optionalNumber(entry.remainingLoadW, `${at}.remainingLoadW`, 0, 100_000),
    };
  });
  r.ascending(sun.map(({ observedAt }) => observedAt), `${path}.sun`);
  r.ascending(harvest.map(({ observedAt }) => observedAt), `${path}.harvest`);
  return { array, sun, harvest };
}

function readSources(r: Reader, value: unknown, path: string, start: number, end: number): ChargingSource[] {
  return r.list(value, path, 1, 8).map((entry, index): ChargingSource => {
    const at = `${path}[${index}]`;
    const fields = r.object(entry, at, ["name", "kind", "watts"]);
    const name = r.text(fields.name, `${at}.name`, 30);
    const kind = r.choice(fields.kind, `${at}.kind`, SOURCES);
    if (fields.watts === null) return { name, kind, watts: null };
    const watts = r.list(fields.watts, `${at}.watts`, 2, 400).map((point, slot) => {
      const values = r.object(point, `${at}.watts[${slot}]`, ["at", "watts"]);
      return { at: r.time(values.at, `${at}.watts[${slot}].at`), watts: r.number(values.watts, `${at}.watts[${slot}].watts`, 0, 50_000) };
    });
    r.ascending(watts.map((point) => point.at), `${at}.watts`);
    if (watts.length && (watts[0]!.at > start || watts.at(-1)!.at < end)) r.fail(`${at}.watts`, "must cover the whole run");
    return { name, kind, watts };
  });
}

function readEnergy(r: Reader, value: unknown, start: number, end: number): EnergyInputs {
  const path = "resources.energy";
  const fields = r.object(value, path, ["enteredAt", "expiresAt", "usableWh", "reserveWh", "essentialW", "activity", "forecasts", "sources", "solarArray", "solarCheck"]);
  const predictive = fields.solarArray !== undefined;
  let solarArray: SolarArray | null = null;
  if (predictive && fields.solarArray !== null) {
    const key = path + ".solarArray";
    const array = r.object(fields.solarArray, key, ["enteredAt", "expiresAt", "ratedWp", "retainedFraction", "chargeLimitW"]);
    solarArray = {
      ...readValidity(r, array, key),
      ratedWp: r.optionalNumber(array.ratedWp, key + ".ratedWp", 1, 100000),
      retainedFraction: r.optionalNumber(array.retainedFraction, key + ".retainedFraction", 0, 1),
      chargeLimitW: r.optionalNumber(array.chargeLimitW, key + ".chargeLimitW", 0, 100000),
    };
  }
  const usableWh = r.optionalNumber(fields.usableWh, `${path}.usableWh`, 1, MAX_WH);
  const reserveWh = r.optionalNumber(fields.reserveWh, `${path}.reserveWh`, 0, MAX_WH);
  if (usableWh !== null && reserveWh !== null && reserveWh > usableWh) r.fail(`${path}.reserveWh`, "must not be above usableWh");
  let activity: EnergyInputs["activity"] = null;
  if (fields.activity !== null) {
    const extra = r.object(fields.activity, `${path}.activity`, ["name", "wh", "localHour"]);
    activity = { name: r.text(extra.name, `${path}.activity.name`, 40), wh: r.number(extra.wh, `${path}.activity.wh`, 1, 20_000), localHour: r.number(extra.localHour, `${path}.activity.localHour`, 0, 23, true) };
  }
  const forecasts = r.list(fields.forecasts, `${path}.forecasts`, 0, 60).map((entry, index): SolarForecast => {
    const at = `${path}.forecasts[${index}]`;
    const quantities = predictive ? ["poaWm2", "lowPoaWm2"] : ["generationWh", "lowGenerationWh"];
    const forecast = r.object(entry, at, ["issuedAt", "receivedAt", "expiresAt", "startsAt", "stepHours", ...quantities]);
    const issuedAt = r.time(forecast.issuedAt, `${at}.issuedAt`);
    const receivedAt = r.time(forecast.receivedAt, `${at}.receivedAt`);
    const expiresAt = r.time(forecast.expiresAt, `${at}.expiresAt`);
    if (receivedAt < issuedAt) r.fail(`${at}.receivedAt`, "must not be before issuedAt");
    if (expiresAt <= receivedAt) r.fail(`${at}.expiresAt`, "must be after receivedAt");
    const values = (list: unknown, name: string) => r.list(list, `${at}.${name}`, 1, 200).map((v, slot) => r.optionalNumber(v, `${at}.${name}[${slot}]`, 0, predictive ? 2500 : MAX_WH));
    const timing = { issuedAt, receivedAt, expiresAt, startsAt: r.time(forecast.startsAt, at + ".startsAt"), stepHours: r.number(forecast.stepHours, at + ".stepHours", 1, 3, true) };
    if (predictive) {
      const poaWm2 = values(forecast.poaWm2, "poaWm2");
      const lowPoaWm2 = values(forecast.lowPoaWm2, "lowPoaWm2");
      if (poaWm2.length !== lowPoaWm2.length || lowPoaWm2.some((v,i) => v !== null && (poaWm2[i] == null || v > poaWm2[i]!)))
        r.fail(at + ".lowPoaWm2", "must match the baseline intervals and never exceed their irradiance");
      // Keep slot counts for the existing forecast notes. No precomputed Wh are available.
      return { ...timing, irradiance: { poaWm2, lowPoaWm2 }, generationWh: poaWm2.map(() => null), lowGenerationWh: lowPoaWm2.map(() => null) };
    }
    const generationWh = values(forecast.generationWh, "generationWh");
    const lowGenerationWh = forecast.lowGenerationWh === null ? null : values(forecast.lowGenerationWh, "lowGenerationWh");
    if (lowGenerationWh && lowGenerationWh.length !== generationWh.length) r.fail(`${at}.lowGenerationWh`, "must have as many entries as generationWh");
    if (lowGenerationWh?.some((wh, slot) => wh !== null && generationWh[slot] != null && wh > generationWh[slot]!)) r.fail(`${at}.lowGenerationWh`, "must not be above generationWh");
    // A daily total says nothing about the hours, so long intervals are refused instead of being spread out.
    return { ...timing, generationWh, lowGenerationWh };
  });
  r.ascending(forecasts.map((forecast) => forecast.issuedAt), `${path}.forecasts, issuedAt`);
  const sources = fields.sources === undefined ? null : readSources(r, fields.sources, `${path}.sources`, start, end);
  const solarCheck = fields.solarCheck === undefined ? undefined : readSolarCheck(r, fields.solarCheck, `${path}.solarCheck`, sources);
  return { ...readValidity(r, fields, path), ...(predictive ? { solarArray } : {}), ...(solarCheck ? { solarCheck } : {}), usableWh, reserveWh, essentialW: r.optionalNumber(fields.essentialW, `${path}.essentialW`, 0, 20_000), activity, forecasts, sources };
}

/** The bounds of the weather-window engine, or tighter, so it never has to refuse a scenario. */
function readCriteria(r: Reader, plan: Fields, path: string): Criteria {
  const at = `${path}.criteria`;
  const wanted = r.object(plan.criteria, at, ["revision", "preferredWindMinKn", "preferredWindMaxKn", "preferredAngleMinDeg", "preferredAngleMaxDeg", "maxGustKn", "maxWaveM", "minPeriodS"]);
  const criteria: Criteria = {
    revision: r.text(wanted.revision, `${at}.revision`, 40),
    preferredWindMinKn: r.number(wanted.preferredWindMinKn, `${at}.preferredWindMinKn`, 0, 200),
    preferredWindMaxKn: r.number(wanted.preferredWindMaxKn, `${at}.preferredWindMaxKn`, 0, 200),
    preferredAngleMinDeg: r.number(wanted.preferredAngleMinDeg, `${at}.preferredAngleMinDeg`, 0, 180),
    preferredAngleMaxDeg: r.number(wanted.preferredAngleMaxDeg, `${at}.preferredAngleMaxDeg`, 0, 180),
    maxGustKn: r.number(wanted.maxGustKn, `${at}.maxGustKn`, 0, 250),
    maxWaveM: r.number(wanted.maxWaveM, `${at}.maxWaveM`, 0, 40),
    minPeriodS: r.number(wanted.minPeriodS, `${at}.minPeriodS`, 0.1, 60),
  };
  if (criteria.preferredWindMinKn > criteria.preferredWindMaxKn) r.fail(`${at}.preferredWindMinKn`, "must not be above preferredWindMaxKn");
  if (criteria.preferredAngleMinDeg > criteria.preferredAngleMaxDeg) r.fail(`${at}.preferredAngleMinDeg`, "must not be above preferredAngleMaxDeg");
  return criteria;
}

function readField(r: Reader, forecast: Fields, path: string, legs: Set<string> | null, maxRows: number) {
  const [issuedAt, receivedAt, expiresAt] = [r.time(forecast.issuedAt, `${path}.issuedAt`), r.time(forecast.receivedAt, `${path}.receivedAt`), r.time(forecast.expiresAt, `${path}.expiresAt`)];
  if (receivedAt < issuedAt) r.fail(`${path}.receivedAt`, "must not be before issuedAt");
  if (expiresAt <= receivedAt) r.fail(`${path}.expiresAt`, "must be after receivedAt");
  const intervals = r.list(forecast.intervals, `${path}.intervals`, 0, maxRows).map((row, rowIndex): Conditions => {
    const at = `${path}.intervals[${rowIndex}]`;
    const values = r.object(row, at, ["segmentId", "from", "until", "windKn", "windFromDeg", "gustKn", "waveM", "waveFromDeg", "periodS"]);
    const interval = {
      segmentId: r.text(values.segmentId, `${at}.segmentId`, legs ? 40 : 100),
      from: r.time(values.from, `${at}.from`),
      until: r.time(values.until, `${at}.until`),
      windKn: r.optionalNumber(values.windKn, `${at}.windKn`, 0, 200),
      windFromDeg: readBearing(r, values.windFromDeg, `${at}.windFromDeg`),
      gustKn: r.optionalNumber(values.gustKn, `${at}.gustKn`, 0, 250),
      waveM: r.optionalNumber(values.waveM, `${at}.waveM`, 0, 40),
      waveFromDeg: readBearing(r, values.waveFromDeg, `${at}.waveFromDeg`),
      periodS: r.optionalNumber(values.periodS, `${at}.periodS`, 0.1, 60),
    };
    if (interval.until <= interval.from) r.fail(`${at}.until`, "must be after from");
    if (legs && interval.segmentId && !legs.has(interval.segmentId)) r.fail(`${at}.segmentId`, "is not a segment of any plan");
    return interval;
  });
  return {
    kind: "simulated-forecast" as const,
    source: r.text(forecast.source, `${path}.source`, 60), model: r.text(forecast.model, `${path}.model`, 40), routeRevision: r.text(forecast.routeRevision, `${path}.routeRevision`, 40),
    issuedAt, receivedAt, expiresAt, intervals,
  };
}

function readPassageWater(r: Reader, fields: Fields, path: string) {
  let water: PassageSupplies["water"] = null;
  if (fields.water !== null) {
    const use = r.object(fields.water, `${path}.water`, ["usualLPerDay", "higherLPerDay"]);
    water = { usualLPerDay: r.optionalNumber(use.usualLPerDay, `${path}.water.usualLPerDay`, 1, MAX_LITRES), higherLPerDay: r.optionalNumber(use.higherLPerDay, `${path}.water.higherLPerDay`, 1, MAX_LITRES) };
    if (water.usualLPerDay !== null && water.higherLPerDay !== null && water.higherLPerDay < water.usualLPerDay) r.fail(`${path}.water.higherLPerDay`, "must not be below usualLPerDay");
  }
  return water;
}

/** A single fictional graph and model entry, separate from fixed-duration ideas. */
function readRoutePlanning(r: Reader, value: unknown) {
  const root = r.object(value, "routePlanning", ["enteredAt","corridor","model","criteria","departures","forecasts","supplies"]);
  const point = (v: unknown, path: string): Place => {
    const pair = r.list(v,path,2,2);
    return [r.number(pair[0],path+"[0]",-1e6,1e6), r.number(pair[1],path+"[1]",-1e6,1e6)];
  };
  const cp = "routePlanning.corridor";
  const c = r.object(root.corridor,cp,["kind","revision","origin","destination","edges"]);
  const origin = point(c.origin,cp+".origin"), destination = point(c.destination,cp+".destination");
  if (origin[0] === destination[0] && origin[1] === destination[1]) r.fail(cp,"endpoints must differ");
  const edges = r.list(c.edges,cp+".edges",0,48).map((v,i) => {
    const path = cp+".edges["+i+"]";
    const e = r.object(v,path,["id","from","to","eligibility"]);
    const from = point(e.from,path+".from"), to = point(e.to,path+".to");
    if (from[0] === to[0] && from[1] === to[1]) r.fail(path,"endpoints must differ");
    return { id: r.text(e.id,path+".id",40), from, to,
      eligibility: r.choice(e.eligibility,path+".eligibility",["allowed","blocked","unknown"] as const) };
  });
  const ids = new Set(edges.map(e => e.id));
  if (ids.size !== edges.length) r.fail(cp+".edges","must have different ids");
  const corridor = { kind: r.choice(c.kind,cp+".kind",["fictional"] as const),
    revision: r.text(c.revision,cp+".revision",40), origin, destination, edges };
  return { corridor, ...readPlanningInputs(r,root,"routePlanning",ids) };
}

// Keep the synchronous reader independent of the lazy analytical coastline.
// The study module rechecks the envelope and verifies the actual asset.
function readGeographicStudy(r: Reader, value: unknown) {
  const name = "geographicStudy";
  const root = r.object(value,name,["enteredAt","geography","weatherBasis","model","criteria","departures","forecasts","supplies"]);
  const path = name+".geography";
  const g = r.object(root.geography,path,["revision","dataset","crs","origin","destination","bounds","marginM"]);
  const box = r.list(g.bounds,path+".bounds",4,4);
  const bounds = [
    r.number(box[0],path+".west",20.02,20.34), r.number(box[1],path+".south",39.10,39.36),
    r.number(box[2],path+".east",20.02,20.34), r.number(box[3],path+".north",39.10,39.36),
  ] as const;
  const [west,south,east,north] = bounds;
  if (west >= east || south >= north) r.fail(path+".bounds","must be a nonempty west, south, east, north box");
  const point = (key: "origin" | "destination") => {
    const pair = r.list(g[key],path+"."+key,2,2);
    return [r.number(pair[0],path+"."+key+"[0]",west,east),r.number(pair[1],path+"."+key+"[1]",south,north)] as const;
  };
  const origin = point("origin"), destination = point("destination");
  // Conservative lower bounds on metres per degree throughout this box.
  if (Math.hypot((origin[0]-destination[0])*86000,(origin[1]-destination[1])*111000) < 100)
    r.fail(path,"endpoints must be at least 100 metres apart");
  const geography = {
    origin, destination, bounds, marginM: r.number(g.marginM,path+".marginM",0,2000),
    revision: r.text(g.revision,path+".revision",40),
    crs: r.choice(g.crs,path+".crs",["OGC:CRS84"] as const),
    dataset: r.choice(g.dataset,path+".dataset",["osm-ionian-2026-12-13-1500-1e5"] as const),
  };
  const inputs = readPlanningInputs(r,root,name,null);
  for (const f of inputs.forecasts) for (const row of f.intervals) {
    // PLAN-04A binds weather to the exact ordered pair, never a lane index.
    let pair: unknown;
    try { pair = JSON.parse(row.segmentId); } catch { pair = null; }
    if (!Array.isArray(pair) || pair.length !== 2 || JSON.stringify(pair) !== row.segmentId ||
        !pair.every(p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
          p[0] >= west && p[0] <= east && p[1] >= south && p[1] <= north))
      r.fail(name+".forecasts","expected a canonical directed edge in the study box");
  }
  return { ...inputs, geography, weatherBasis: r.choice(root.weatherBasis,name+".weatherBasis",["synthetic-whole-edge"] as const) };
}

function readPlanningInputs(r: Reader, root: Fields, name: string, ids: Set<string> | null) {
  const time = (v: unknown, path: string) => {
    const at = r.time(v,path);
    if (at < 0 || at % MINUTE) r.fail(path,"must be a whole UTC minute since 1970");
    return at;
  };
  const enteredAt = time(root.enteredAt,name+".enteredAt");
  const departures = r.list(root.departures,name+".departures",1,48)
    .map((v,i) => time(v,`${name}.departures[${i}]`));
  r.ascending(departures,name+".departures");

  const mp = name+".model";
  const m = r.object(root.model,mp,["revision","polar","propulsion","current"]);
  const mode = r.object(m.propulsion,mp+".propulsion",["kind","motorKn"]);
  const kind = r.choice(mode.kind,mp+".propulsion.kind",["sail-only","motor-fallback"] as const);
  if (kind === "sail-only" && mode.motorKn !== undefined) r.fail(mp+".propulsion","sail-only excludes motor speed");
  const propulsion = kind === "sail-only" ? { kind } : { kind, motorKn: r.number(mode.motorKn,mp+".propulsion.motorKn",2,10) };
  const flow = m.current === null ? null : r.object(m.current,mp+".current",["speedKn","towardDeg"]);
  const current = flow && { speedKn: r.number(flow.speedKn,mp+".current.speedKn",0,20),
    towardDeg: r.number(flow.towardDeg,mp+".current.towardDeg",0,360) };
  if (current?.towardDeg === 360) r.fail(mp+".current.towardDeg","use 0 for north");
  const model = { revision: r.text(m.revision,mp+".revision",40), propulsion, current,
    polar: m.polar === null ? null : readRoutePolar(r,m.polar,mp+".polar") };

  const forecasts = r.list(root.forecasts,name+".forecasts",0,20).map((v,i) => {
    const path = `${name}.forecasts[${i}]`;
    const f = r.object(v,path,["revision","source","model","routeRevision","issuedAt","receivedAt","expiresAt","intervals"]);
    if (name === "geographicStudy" && f.source !== "synthetic") r.fail(path+".source","must be synthetic");
    const field = readField(r,f,path,ids,256);
    if (field.issuedAt < 0 || field.intervals.some(row => row.from < 0 || row.from % MINUTE || row.until % MINUTE))
      r.fail(path,"use nonnegative times and whole minutes for forecast intervals");
    return { ...field, revision: r.text(f.revision,path+".revision",40) };
  });
  r.ascending(forecasts.map(f => f.issuedAt),name+".forecasts.issuedAt");
  if (new Set(forecasts.map(f => f.revision)).size !== forecasts.length)
    r.fail(name+".forecasts","must have distinct revisions");

  const sp = name+".supplies";
  const use = root.supplies === undefined ? null : r.object(root.supplies,sp,["expiresAt","water","fuel"]);
  const fuel = use && use.fuel !== null ? r.object(use.fuel,sp+".fuel",["engineHours","engineOffLPerDay"]) : null;
  const supplies = use && {
    expiresAt: r.time(use.expiresAt,sp+".expiresAt"),
    water: readPassageWater(r,use,sp),
    fuel: fuel && {
      engineHours: r.choice(fuel.engineHours,sp+".fuel.engineHours",["modeled-motoring-only"] as const),
      engineOffLPerDay: r.optionalNumber(fuel.engineOffLPerDay,sp+".fuel.engineOffLPerDay",0,500),
    },
  };
  if (supplies && supplies.expiresAt <= enteredAt) r.fail(sp+".expiresAt","must follow entry");
  return { enteredAt, model, departures, forecasts, supplies, criteria: readCriteria(r,root,name) };
}

function readRoutePolar(r: Reader, value: unknown, path: string) {
  const table = r.object(value,path,["winds","rows"]);
  const winds = r.list(table.winds,path+".winds",2,32).map((w,i) => r.number(w,path+".winds["+i+"]",0,200));
  const rows = r.list(table.rows,path+".rows",2,32).map((v,i) => {
    const at = path+".rows["+i+"]";
    const row = r.object(v,at,["angle","speeds"]);
    return { angle: r.number(row.angle,at+".angle",0,180),
      speeds: r.list(row.speeds,at+".speeds",winds.length,winds.length)
        .map((s,j) => r.number(s,at+".speeds["+j+"]",0,100)) };
  });
  if (winds.some((w,i) => i > 0 && w <= winds[i-1]!) ||
      rows.some((row,i) => i > 0 && row.angle <= rows[i-1]!.angle)) r.fail(path,"winds and angles must increase");
  return { winds, rows };
}

function readPassage(r: Reader, value: unknown, start: number): PassageIdea {
  const fields = r.object(value, "passage", ["id", "name", "plans", "forecasts"]);
  const id = r.text(fields.id, "passage.id", 60);
  const legs = new Set<string>();
  const plans = r.list(fields.plans, "passage.plans", 1, 10).map((entry, index): PassagePlan => {
    const path = `passage.plans[${index}]`;
    const plan = r.object(entry, path, ["enteredAt", "routeRevision", "assumptionsRevision", "segments", "criteria", "departures", "supplies"]);
    const segments = r.list(plan.segments, `${path}.segments`, 1, 12).map((leg, legIndex): Segment => {
      const at = `${path}.segments[${legIndex}]`;
      const values = r.object(leg, at, ["id", "headingDeg", "durationMinutes", "assumedSpeedKn", "propulsion"]);
      return {
        id: r.text(values.id, `${at}.id`, 40),
        headingDeg: readBearing(r, values.headingDeg, `${at}.headingDeg`),
        durationMinutes: r.number(values.durationMinutes, `${at}.durationMinutes`, 1, 24 * 60, true),
        assumedSpeedKn: r.optionalNumber(values.assumedSpeedKn, `${at}.assumedSpeedKn`, 0.1, 100),
        propulsion: r.choice(values.propulsion, `${at}.propulsion`, ["sail", "motor"] as const),
      };
    });
    if (new Set(segments.map((leg) => leg.id)).size !== segments.length) r.fail(`${path}.segments`, "must have different ids");
    for (const leg of segments) legs.add(leg.id);
    const criteria = readCriteria(r, plan, path);
    // Older files list a few start times. They still have to be right, but every full hour is looked at instead.
    if (plan.departures !== undefined) r.ascending(r.list(plan.departures, `${path}.departures`, 1, 12).map((time, timeIndex) => r.time(time, `${path}.departures[${timeIndex}]`)), `${path}.departures`);
    return {
      enteredAt: r.time(plan.enteredAt, `${path}.enteredAt`),
      routeRevision: r.text(plan.routeRevision, `${path}.routeRevision`, 40),
      assumptionsRevision: r.text(plan.assumptionsRevision, `${path}.assumptionsRevision`, 40),
      segments, criteria,
      ...(plan.supplies === undefined ? {} : { supplies: readSupplies(r, plan.supplies, `${path}.supplies`, segments) }),
    };
  });
  r.ascending(plans.map(({ enteredAt }) => enteredAt), "passage.plans, enteredAt");
  if (plans.length && plans[0]!.enteredAt > start) r.fail("passage.plans[0].enteredAt", "must not be after the start");

  const forecasts = r.list(fields.forecasts, "passage.forecasts", 0, 20).map((entry, index): Screening["forecast"] => {
    const path = `passage.forecasts[${index}]`;
    const forecast = r.object(entry, path, ["source", "model", "routeRevision", "issuedAt", "receivedAt", "expiresAt", "intervals"]);
    return { ...readField(r, forecast, path, legs, 100), candidateId: id };
  });
  r.ascending(forecasts.map(({ issuedAt }) => issuedAt), "passage.forecasts, issuedAt");
  return { id, name: r.text(fields.name, "passage.name", 60), plans, forecasts };
}

function readSupplies(r: Reader, value: unknown, path: string, segments: Segment[]): PassageSupplies {
  const fields = r.object(value, path, ["expiresAt", "water", "fuel"]);
  const hours = (motoring: boolean) => segments.reduce((sum, leg) => sum + (motoring && leg.propulsion !== "motor" ? 0 : leg.durationMinutes / 60), 0);
  const water = readPassageWater(r, fields, path);
  let fuel: PassageSupplies["fuel"] = null;
  if (fields.fuel !== null) {
    const use = r.object(fields.fuel, `${path}.fuel`, ["engineHoursUsual", "engineHoursHigher", "engineOffLPerDay"]);
    // Never fewer than the motoring legs, and never longer than the passage.
    fuel = {
      engineHoursUsual: r.optionalNumber(use.engineHoursUsual, `${path}.fuel.engineHoursUsual`, hours(true), hours(false)),
      engineHoursHigher: r.optionalNumber(use.engineHoursHigher, `${path}.fuel.engineHoursHigher`, hours(true), hours(false)),
      engineOffLPerDay: r.optionalNumber(use.engineOffLPerDay, `${path}.fuel.engineOffLPerDay`, 0, 500),
    };
    if (fuel.engineHoursUsual !== null && fuel.engineHoursHigher !== null && fuel.engineHoursHigher < fuel.engineHoursUsual) r.fail(`${path}.fuel.engineHoursHigher`, "must not be below engineHoursUsual");
  }
  return { expiresAt: r.time(fields.expiresAt, `${path}.expiresAt`), water, fuel };
}

/** Degrees true from 0 up to but not including 360, or null. */
function readBearing(r: Reader, value: unknown, path: string): number | null {
  const bearing = r.optionalNumber(value, path, 0, 360);
  if (bearing === 360) r.fail(path, "must be below 360. Use 0 for north");
  return bearing;
}

function readFuel(r: Reader, value: unknown, start: number): FuelInputs {
  const path = "resources.fuel";
  const fields = r.object(value, path, ["enteredAt", "expiresAt", "capacityL", "reserveL", "engine", "otherLPerH", "reports"]);
  const validity = readValidity(r, fields, path);
  if (validity.enteredAt > start) r.fail(`${path}.enteredAt`, "must not be after the start");
  const capacityL = r.optionalNumber(fields.capacityL, `${path}.capacityL`, 1, MAX_LITRES);
  const reserveL = r.optionalNumber(fields.reserveL, `${path}.reserveL`, 0, MAX_LITRES);
  if (capacityL !== null && reserveL !== null && reserveL > capacityL) r.fail(`${path}.reserveL`, "must not be above capacityL");
  let engine: FuelInputs["engine"] = null;
  if (fields.engine !== null) {
    const at = `${path}.engine`;
    const values = r.object(fields.engine, at, ["operatingPoint", "usualLPerH", "higherLPerH"]);
    // An engine that runs burns something, so zero is refused.
    const usualLPerH = r.optionalNumber(values.usualLPerH, `${at}.usualLPerH`, 0.1, 500);
    const higherLPerH = r.optionalNumber(values.higherLPerH, `${at}.higherLPerH`, 0.1, 500);
    if (usualLPerH !== null && higherLPerH !== null && higherLPerH < usualLPerH) r.fail(`${at}.higherLPerH`, "must not be below usualLPerH");
    engine = { operatingPoint: r.text(values.operatingPoint, `${at}.operatingPoint`, 60), usualLPerH, higherLPerH };
  }
  const reports = r.list(fields.reports, `${path}.reports`, 0, 50).map((entry, index): FuelReport => {
    const at = `${path}.reports[${index}]`;
    const values = r.object(entry, at, ["at", "expiresAt", "litres"]);
    const report = { at: r.time(values.at, `${at}.at`), expiresAt: r.time(values.expiresAt, `${at}.expiresAt`), litres: r.number(values.litres, `${at}.litres`, 0, capacityL ?? MAX_LITRES) };
    if (report.expiresAt <= report.at) r.fail(`${at}.expiresAt`, "must be after at");
    return report;
  });
  r.ascending(reports.map(({ at }) => at), `${path}.reports`);
  return { ...validity, capacityL, reserveL, engine, otherLPerH: r.optionalNumber(fields.otherLPerH, `${path}.otherLPerH`, 0, 100), reports };
}

function readWater(r: Reader, value: unknown, start: number): WaterInputs & { truth: WaterTruth } {
  const path = "resources.water";
  const fields = r.object(value, path, ["enteredAt", "expiresAt", "tankL", "reserveL", "usualLPerDay", "higherLPerDay", "startL", "use"]);
  const optional = (name: string, min: number) => r.optionalNumber(fields[name], `${path}.${name}`, min, MAX_LITRES);
  const tankL = optional("tankL", 1);
  const [reserveL, usualLPerDay, higherLPerDay] = [optional("reserveL", 0), optional("usualLPerDay", 1), optional("higherLPerDay", 1)];
  if (usualLPerDay !== null && higherLPerDay !== null && higherLPerDay < usualLPerDay) r.fail(`${path}.higherLPerDay`, "must not be below usualLPerDay");
  if (tankL !== null && reserveL !== null && reserveL > tankL) r.fail(`${path}.reserveL`, "must not be above tankL");
  const startL = r.number(fields.startL, `${path}.startL`, 0, tankL ?? MAX_LITRES);
  const use = r.list(fields.use, `${path}.use`, 1, 200).map((entry, index) => {
    const at = `${path}.use[${index}]`;
    const values = r.object(entry, at, ["at", "litresPerDay"]);
    return { at: r.time(values.at, `${at}.at`), litresPerDay: r.number(values.litresPerDay, `${at}.litresPerDay`, 0, MAX_LITRES) };
  });
  r.ascending(use.map(({ at }) => at), `${path}.use`);
  if (use.length && use[0]!.at > start) r.fail(`${path}.use[0].at`, "must not be after the start");
  return { ...readValidity(r, fields, path), tankL, reserveL, usualLPerDay, higherLPerDay, truth: { startL, use } };
}
