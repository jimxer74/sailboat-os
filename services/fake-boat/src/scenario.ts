/**
 * A two-minute-and-forty-second loop of an anchored boat.
 * The position is open water in the Ionian, just outside the Preveza channel,
 * checked against the chart pack so the boat and the AIS tracks stay off the land.
 * It is not where the HR38 is lying ashore.
 *
 * Seconds 0–25     swing on the hook, healthy batteries, dry bilge
 * Seconds 25–45    house state of charge falls to 18%
 * Seconds 45–65    starter voltage falls to 11.85 V, house recovers
 * Seconds 65–85    bilge float closes
 * Seconds 85–115   still on the hook; position keeps updating every second
 * Seconds 115–145  the fix walks about 70 m south of the drop
 * Seconds 145–160  the fix returns to the swing circle, then the file loops
 */

export const LOOP_S = 160;
export const ANCHOR = { latitude: 38.933, longitude: 20.74, rodeOutM: 30 };
export const DEPTH_M = 6.5;
export const WATER_TEMP_C = 19.4;
export const LOG_EPOCH_MS = 1_700_000_000_000;

export const PATHS = {
  houseSoc: "electrical.batteries.house.capacity.stateOfCharge",
  houseVoltage: "electrical.batteries.house.voltage",
  houseCurrent: "electrical.batteries.house.current",
  starterVoltage: "electrical.batteries.starter.voltage",
  bilgeFloat: "sensors.bilge.float",
  awa: "environment.wind.angleApparent",
  aws: "environment.wind.speedApparent",
  twaWater: "environment.wind.angleTrueWater",
  tws: "environment.wind.speedTrue",
  stw: "navigation.speedThroughWater",
  sog: "navigation.speedOverGround",
  cog: "navigation.courseOverGroundTrue",
  heading: "navigation.headingTrue",
  depthBelowSurface: "environment.depth.belowSurface",
  mainFuel: "tanks.fuel.main.currentLevel",
  mainFuelCapacity: "tanks.fuel.main.capacity",
  dayFuel: "tanks.fuel.day.currentLevel",
  engineRoom: "environment.inside.engineRoom.temperature",
  houseBatteryTemp: "electrical.batteries.house.temperature",
  bowThrusterVoltage: "electrical.batteries.bowThruster.voltage",
  /** Spec 1.8 puts inverter temperature on the DC side, not on the inverter root. */
  inverterTemp: "electrical.inverters.main.dc.temperature",
} as const;

/** Simulated Renogy currents for the home playback. The app does not compute these. */
export const RENOGY_CURRENT_PATHS = [1, 2, 3, 4].map((index) => `electrical.batteries.renogy${index}.current`);

/** 200 L main diesel tank, published in cubic metres. */
export const MAIN_FUEL_CAPACITY_M3 = 0.2;

/** Transducer is this far below the waterline in the fake-boat log. */
export const TRANSDUCER_OFFSET_M = 0.55;

export type Sample = {
  t: number;
  latitude: number;
  longitude: number;
  gps: boolean;
  depthM: number;
  depthSurfaceM: number;
  waterTempC: number;
  soc: number;
  houseVoltage: number;
  houseCurrentA: number;
  renogyCurrentA: number[];
  starterVoltage: number;
  bilge: boolean;
  sogMps: number;
  stwMps: number;
  cogRad: number;
  headingRad: number;
  awaRad: number;
  awsMps: number;
  twaRad: number;
  twsMps: number;
  mainFuel: number;
  dayFuel: number;
  engineRoomK: number;
  houseBatteryK: number;
  bowThrusterV: number;
  inverterK: number;
};

export function sampleAt(tSec: number): Sample {
  const t = wrap(tSec);
  const soc = t >= 25 && t < 45 ? 0.18 : 0.78;
  const starterVoltage = t >= 45 && t < 65 ? 11.85 : 12.72;
  const moved = offset(swingNorth(t) - dragSouthMeters(t), swingEast(t));
  const velocity = motion(t);
  const sogMps = Math.hypot(velocity.northMps, velocity.eastMps);
  const stwMps = 0.35 + 0.45 * sogMps;
  const wind = windAt(t, stwMps);
  const depthM = DEPTH_M + 0.35 * Math.sin(t / 7);
  const systems = systemsAt(t);
  return {
    t,
    latitude: moved.latitude,
    longitude: moved.longitude,
    gps: true,
    depthM,
    depthSurfaceM: depthM + TRANSDUCER_OFFSET_M,
    waterTempC: WATER_TEMP_C,
    soc,
    houseVoltage: soc > 0.5 ? 13.28 : 12.9,
    houseCurrentA: houseCurrentAt(t),
    renogyCurrentA: renogyCurrentsAt(houseCurrentAt(t)),
    starterVoltage,
    bilge: t >= 65 && t < 85,
    sogMps,
    stwMps,
    cogRad: Math.atan2(velocity.eastMps, velocity.northMps),
    headingRad: (8 * Math.sin(t / 6) + 14 * Math.sin(t / 2.4)) * (Math.PI / 180),
    ...wind,
    ...systems,
  };
}

export function renderLog(): string {
  const lines: string[] = [];
  for (let t = 0; t < LOOP_S; t += 1) {
    const sample = sampleAt(t);
    const stamp = LOG_EPOCH_MS + t * 1000;
    if (sample.gps) lines.push(`${stamp};N;${rmc(sample)}`);
    lines.push(`${stamp};N;${dpt(sample)}`);
    lines.push(`${stamp};N;${mtw(sample)}`);
    lines.push(`${stamp};I;${JSON.stringify(delta(sample))}`);
    if (t === 0) lines.push(`${stamp};I;${JSON.stringify(systemsMeta())}`);
    if (t % 5 === 0) {
      for (const target of aisTargetsAt(sample.t)) lines.push(`${stamp};I;${JSON.stringify(target)}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function nmeaChecksum(body: string): string {
  let xor = 0;
  for (let i = 0; i < body.length; i += 1) xor ^= body.charCodeAt(i);
  return xor.toString(16).toUpperCase().padStart(2, "0");
}

export function nmea(body: string): string {
  return `$${body}*${nmeaChecksum(body)}`;
}

function wrap(tSec: number): number {
  const t = tSec % LOOP_S;
  return t < 0 ? t + LOOP_S : t;
}

function dragSouthMeters(t: number): number {
  if (t < 115) return 0;
  if (t < 145) return ((t - 115) / 30) * 70;
  return ((LOOP_S - t) / 15) * 70;
}

function swingNorth(t: number): number {
  return 8 * Math.sin(t / 4);
}

function swingEast(t: number): number {
  return 6 * Math.cos(t / 5);
}

function offset(northM: number, eastM: number): { latitude: number; longitude: number } {
  return {
    latitude: ANCHOR.latitude + northM / 111_320,
    longitude:
      ANCHOR.longitude +
      eastM / (111_320 * Math.cos((ANCHOR.latitude * Math.PI) / 180)),
  };
}

function rmc(sample: Sample): string {
  const lat = nmeaCoord(sample.latitude, true);
  const lon = nmeaCoord(sample.longitude, false);
  const total = 9 * 3600 + sample.t;
  const hms = `${pad(Math.floor(total / 3600) % 24)}${pad(Math.floor(total / 60) % 60)}${pad(total % 60)}.00`;
  const sogKn = (sample.sogMps * 3600) / 1852;
  const cogDeg = ((sample.cogRad * 180) / Math.PI + 360) % 360;
  return nmea(
    `GPRMC,${hms},A,${lat.field},${lat.hem},${lon.field},${lon.hem},${sogKn.toFixed(1)},${cogDeg.toFixed(1)},210626,,,A`,
  );
}

function dpt(sample: Sample): string {
  return nmea(`SDDPT,${sample.depthM.toFixed(1)},0.0`);
}

function mtw(sample: Sample): string {
  return nmea(`SDMTW,${sample.waterTempC.toFixed(1)},C`);
}

const AIS_SEEDS = [
  { mmsi: "240111222", name: "Aegean Star", northNm: -0.14, eastNm: -0.3, cogDeg: 60, sogKn: 5.5 },
  { mmsi: "240333444", name: "Blue Heron", northNm: -0.05, eastNm: -0.7, cogDeg: 85, sogKn: 4.5 },
  { mmsi: "239555666", name: "Olympic", northNm: 0.15, eastNm: -0.1, cogDeg: 330, sogKn: 4 },
  { mmsi: "241777888", name: "Katerina", northNm: -0.1, eastNm: 0.3, cogDeg: 0, sogKn: 0 },
  { mmsi: "244123456", northNm: 0.12, eastNm: -0.42, cogDeg: 120, sogKn: 3 },
] as const;

export function playbackFixes(): { label: string; latitude: number; longitude: number }[] {
  const fixes: { label: string; latitude: number; longitude: number }[] = [];
  for (let t = 0; t < LOOP_S; t += 1) {
    const sample = sampleAt(t);
    if (sample.gps) fixes.push({ label: `own ${t}`, latitude: sample.latitude, longitude: sample.longitude });
    for (const target of aisTargetsAt(t)) {
      const position = target.updates[0]?.values.find((item) => item.path === "navigation.position")?.value as
        | { latitude: number; longitude: number }
        | undefined;
      if (!position) continue;
      fixes.push({ label: `${target.context} ${t}`, latitude: position.latitude, longitude: position.longitude });
    }
  }
  return fixes;
}

export type PlaybackContact = {
  id: string;
  name: string | null;
  mmsi: string;
  latitude: number;
  longitude: number;
  cogRad: number;
  sogMps: number;
};

/** Positions the playback log already publishes. Read-only. */
export function contactsAt(tSec: number): PlaybackContact[] {
  return AIS_SEEDS.map((seed) => {
    const cogRad = (seed.cogDeg * Math.PI) / 180;
    const sogMps = (seed.sogKn * 1852) / 3600;
    const northM = seed.northNm * 1852 + sogMps * Math.cos(cogRad) * tSec;
    const eastM = seed.eastNm * 1852 + sogMps * Math.sin(cogRad) * tSec;
    const position = metersToAnchor(northM, eastM);
    return {
      id: `vessels.urn:mrn:imo:mmsi:${seed.mmsi}`,
      name: "name" in seed ? seed.name : null,
      mmsi: seed.mmsi,
      latitude: position.latitude,
      longitude: position.longitude,
      cogRad: round(cogRad, 4),
      sogMps: round(sogMps, 3),
    };
  });
}

function aisTargetsAt(tSec: number) {
  return contactsAt(tSec).map((contact) => {
    const values: Array<{ path: string; value: unknown }> = [
      { path: "navigation.position", value: { latitude: contact.latitude, longitude: contact.longitude } },
      { path: "navigation.courseOverGroundTrue", value: contact.cogRad },
      { path: "navigation.speedOverGround", value: contact.sogMps },
    ];
    if (contact.name !== null) values.push({ path: "name", value: contact.name });
    return { context: contact.id, updates: [{ values }] };
  });
}

function metersToAnchor(northM: number, eastM: number): { latitude: number; longitude: number } {
  const lat = (ANCHOR.latitude * Math.PI) / 180;
  return {
    latitude: round(ANCHOR.latitude + northM / 111_320, 6),
    longitude: round(ANCHOR.longitude + eastM / (111_320 * Math.cos(lat)), 6),
  };
}

function delta(sample: Sample) {
  const values: Array<{ path: string; value: number }> = [
    { path: PATHS.houseSoc, value: round(sample.soc, 2) },
    { path: PATHS.houseVoltage, value: round(sample.houseVoltage, 2) },
    { path: PATHS.houseCurrent, value: sample.houseCurrentA },
    ...sample.renogyCurrentA.map((value, index) => ({ path: RENOGY_CURRENT_PATHS[index] ?? "", value })),
    { path: PATHS.starterVoltage, value: round(sample.starterVoltage, 2) },
    { path: PATHS.bilgeFloat, value: sample.bilge ? 1 : 0 },
    { path: PATHS.awa, value: round(sample.awaRad, 4) },
    { path: PATHS.aws, value: round(sample.awsMps, 3) },
    { path: PATHS.twaWater, value: round(sample.twaRad, 4) },
    { path: PATHS.tws, value: round(sample.twsMps, 3) },
    { path: PATHS.stw, value: round(sample.stwMps, 3) },
    { path: PATHS.heading, value: round(sample.headingRad, 4) },
    { path: PATHS.depthBelowSurface, value: round(sample.depthSurfaceM, 2) },
    { path: PATHS.mainFuel, value: sample.mainFuel },
    { path: PATHS.mainFuelCapacity, value: MAIN_FUEL_CAPACITY_M3 },
    { path: PATHS.dayFuel, value: sample.dayFuel },
    { path: PATHS.engineRoom, value: sample.engineRoomK },
    { path: PATHS.houseBatteryTemp, value: sample.houseBatteryK },
    { path: PATHS.bowThrusterVoltage, value: sample.bowThrusterV },
    { path: PATHS.inverterTemp, value: sample.inverterK },
  ];
  if (sample.gps) {
    values.push(
      { path: PATHS.sog, value: round(sample.sogMps, 3) },
      { path: PATHS.cog, value: round(sample.cogRad, 4) },
    );
  }
  return { context: "vessels.self", updates: [{ values }] };
}

/** Closed over the 160 s loop so the wrap does not jump. Temperatures are kelvin. */
export function systemsAt(t: number): Pick<
  Sample,
  "mainFuel" | "dayFuel" | "engineRoomK" | "houseBatteryK" | "bowThrusterV" | "inverterK"
> {
  const wave = Math.sin((2 * Math.PI * t) / LOOP_S);
  const other = Math.sin((2 * Math.PI * t) / LOOP_S + 1.3);
  return {
    mainFuel: round(0.7 - 0.012 * wave, 4),
    dayFuel: round(0.85 + 0.008 * other, 4),
    engineRoomK: round(celsiusToKelvin(37.5 + 7.5 * wave), 2),
    houseBatteryK: round(celsiusToKelvin(21 + 3 * other), 2),
    bowThrusterV: round(12.7 + 0.1 * wave, 3),
    inverterK: round(celsiusToKelvin(42.5 + 7.5 * other), 2),
  };
}

function celsiusToKelvin(celsius: number): number {
  return celsius + 273.15;
}

/** Positive while the bank is charging, negative while the low-SoC window is discharging. */
export function houseCurrentAt(t: number): number {
  if (t >= 25 && t < 45) return -12.5;
  return round(3.5 + 1.5 * Math.sin((2 * Math.PI * t) / LOOP_S), 2);
}

/** A fixed simulated split of the shunt current. Not used by the app. */
export function renogyCurrentsAt(houseA: number): number[] {
  const first = [0.22, 0.27, 0.24].map((share) => round(houseA * share, 2));
  const used = round(first[0]! + first[1]! + first[2]!, 2);
  return [...first, round(houseA - used, 2)];
}

function systemsMeta() {
  const zone = (lower: number, upper: number, state: "warn" | "alarm", message: string) => ({
    lower,
    upper,
    state,
    message,
  });
  const meta = [
    levelMeta(PATHS.mainFuel, "Main fuel", [
      zone(0, 0.1, "alarm", "Main fuel low"),
      zone(0.1, 0.25, "warn", "Main fuel getting low"),
    ]),
    { path: PATHS.mainFuelCapacity, value: { units: "m3", displayName: "Main fuel capacity", description: "Total capacity of the main fuel tank" } },
    levelMeta(PATHS.dayFuel, "Day fuel", [
      zone(0, 0.1, "alarm", "Day fuel low"),
      zone(0.1, 0.25, "warn", "Day fuel getting low"),
    ]),
    tempMeta(PATHS.engineRoom, "Engine room temperature", 55, 65),
    tempMeta(PATHS.houseBatteryTemp, "House battery temperature", 45, 55),
    {
      path: PATHS.houseCurrent,
      value: {
        units: "A",
        displayName: "House current",
        description: "SmartShunt current for the whole house bank. Positive is charging.",
      },
    },
    ...RENOGY_CURRENT_PATHS.map((path, index) => ({
      path,
      value: {
        units: "A",
        displayName: `Renogy ${index + 1} current (simulated)`,
        description: "Simulated home-playback value. Not a measurement and not derived by the app.",
      },
    })),
    {
      path: PATHS.bowThrusterVoltage,
      value: {
        units: "V",
        displayName: "Bow thruster battery",
        description: "Bow thruster battery voltage",
        zones: [zone(0, 11.8, "alarm", "Bow thruster battery low"), zone(11.8, 12.2, "warn", "Bow thruster battery low")],
      },
    },
    tempMeta(PATHS.inverterTemp, "Inverter temperature", 65, 75),
  ];
  return { context: "vessels.self", updates: [{ meta }] };
}

function levelMeta(path: string, displayName: string, zones: unknown[]) {
  return { path, value: { units: "ratio", displayName, description: displayName, zones } };
}

function tempMeta(path: string, displayName: string, warnC: number, alarmC: number) {
  return {
    path,
    value: {
      units: "K",
      displayName,
      description: displayName,
      zones: [
        { lower: celsiusToKelvin(alarmC), upper: celsiusToKelvin(120), state: "alarm", message: `${displayName} high` },
        { lower: celsiusToKelvin(warnC), upper: celsiusToKelvin(alarmC), state: "warn", message: `${displayName} warm` },
      ],
    },
  };
}

function motion(t: number): { northMps: number; eastMps: number } {
  return {
    northMps: 2 * Math.cos(t / 4) + northFromDrag(t),
    eastMps: -1.2 * Math.sin(t / 5),
  };
}

function northFromDrag(t: number): number {
  if (t >= 115 && t < 145) return -(70 / 30);
  if (t >= 145) return 70 / 15;
  return 0;
}

/**
 * A shifting breeze, boat-relative, plus the apparent wind that breeze makes
 * at the current speed through the water. Same vector split as the display's
 * true-wind helper: apparent velocity is true velocity minus boat velocity.
 */
function windAt(t: number, stwMps: number): Pick<Sample, "awaRad" | "awsMps" | "twaRad" | "twsMps"> {
  const twaDeg = 55 * Math.sin(t / 8) + 18 * Math.sin(t / 2.7);
  const twaRad = (twaDeg * Math.PI) / 180;
  const twsMps = 5.4 + 1.3 * Math.sin(t / 6);
  const appX = -twsMps * Math.cos(twaRad) - stwMps;
  const appY = -twsMps * Math.sin(twaRad);
  const awsMps = Math.hypot(appX, appY);
  const awaRad = awsMps === 0 ? 0 : Math.atan2(-appY, -appX);
  return { awaRad, awsMps, twaRad, twsMps };
}

function nmeaCoord(degrees: number, latitude: boolean): { field: string; hem: string } {
  const hem = latitude ? (degrees >= 0 ? "N" : "S") : degrees >= 0 ? "E" : "W";
  const absolute = Math.abs(degrees);
  const whole = Math.floor(absolute);
  const minutes = (absolute - whole) * 60;
  return {
    field: `${whole.toString().padStart(latitude ? 2 : 3, "0")}${minutes.toFixed(4).padStart(7, "0")}`,
    hem,
  };
}

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
