/**
 * A two-minute-and-forty-second loop of an anchored boat.
 * The position is a simulated Saronic anchorage for the fake boat.
 * It is not where the HR38 is lying ashore.
 *
 * Seconds 0–25     swing on the hook, healthy batteries, dry bilge
 * Seconds 25–45    house state of charge falls to 18%
 * Seconds 45–65    starter voltage falls to 11.85 V, house recovers
 * Seconds 65–85    bilge float closes
 * Seconds 85–115   GPS sentences stop; depth and electrical data continue
 * Seconds 115–145  the fix walks about 70 m south of the drop
 * Seconds 145–160  the fix returns to the swing circle, then the file loops
 */

export const LOOP_S = 160;
export const ANCHOR = { latitude: 37.7, longitude: 23.4, rodeOutM: 30 };
export const DEPTH_M = 6.5;
export const WATER_TEMP_C = 19.4;
export const LOG_EPOCH_MS = 1_700_000_000_000;

export const PATHS = {
  houseSoc: "electrical.batteries.house.capacity.stateOfCharge",
  houseVoltage: "electrical.batteries.house.voltage",
  starterVoltage: "electrical.batteries.starter.voltage",
  bilgeFloat: "sensors.bilge.float",
} as const;

export type Sample = {
  t: number;
  latitude: number;
  longitude: number;
  gps: boolean;
  depthM: number;
  waterTempC: number;
  soc: number;
  houseVoltage: number;
  starterVoltage: number;
  bilge: boolean;
};

export function sampleAt(tSec: number): Sample {
  const t = wrap(tSec);
  const soc = t >= 25 && t < 45 ? 0.18 : 0.78;
  const starterVoltage = t >= 45 && t < 65 ? 11.85 : 12.72;
  const moved = offset(swingNorth(t) - dragSouthMeters(t), swingEast(t));
  return {
    t,
    latitude: moved.latitude,
    longitude: moved.longitude,
    gps: t < 85 || t >= 115,
    depthM: DEPTH_M + 0.1 * Math.sin(t / 5),
    waterTempC: WATER_TEMP_C,
    soc,
    houseVoltage: soc > 0.5 ? 13.28 : 12.9,
    starterVoltage,
    bilge: t >= 65 && t < 85,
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
  const sog = sample.t >= 115 && sample.t < 145 ? "2.7" : "0.1";
  return nmea(
    `GPRMC,${hms},A,${lat.field},${lat.hem},${lon.field},${lon.hem},${sog},180.0,210626,,,A`,
  );
}

function dpt(sample: Sample): string {
  return nmea(`SDDPT,${sample.depthM.toFixed(1)},0.0`);
}

function mtw(sample: Sample): string {
  return nmea(`SDMTW,${sample.waterTempC.toFixed(1)},C`);
}

function delta(sample: Sample) {
  return {
    context: "vessels.self",
    updates: [
      {
        values: [
          { path: PATHS.houseSoc, value: round(sample.soc, 2) },
          { path: PATHS.houseVoltage, value: round(sample.houseVoltage, 2) },
          { path: PATHS.starterVoltage, value: round(sample.starterVoltage, 2) },
          { path: PATHS.bilgeFloat, value: sample.bilge ? 1 : 0 },
        ],
      },
    ],
  };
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
