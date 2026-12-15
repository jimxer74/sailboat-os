import type { Point } from "./ionian-forecast";

export type Restrictions = {
  minWavePeriodS?: number;
  noNightSailing?: boolean;
  noNightArrival?: boolean;
};

const rad = Math.PI / 180;
const day = 86400000;

// NOAA solar position approximation, UTC, east-positive longitude.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
export function daylight(point: Point, ms: number) {
  const year = new Date(ms).getUTCFullYear();
  const jan = Date.UTC(year, 0, 1);
  const g = 2 * Math.PI * (ms - jan - day / 2) / (Date.UTC(year + 1, 0, 1) - jan);
  const { cos, sin } = Math;
  const eq = 229.18 * (.000075 + .001868 * cos(g) - .032077 * sin(g) - .014615 * cos(2*g) - .040849 * sin(2*g));
  const dec = .006918 - .399912 * cos(g) + .070257 * sin(g) - .006758 * cos(2*g) +
    .000907 * sin(2*g) - .002697 * cos(3*g) + .00148 * sin(3*g);
  const lat = point.latitude * rad;
  const angle = ((ms % day / 60000 + eq) / 4 + point.longitude - 180) * rad;
  return sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(angle) >= cos(90.833 * rad);
}

export function daylightLeg(a: Point, b: Point, start: number, end: number) {
  const steps = Math.max(1, Math.ceil((end - start) / 300000));
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    if (!daylight({ latitude: a.latitude + f * (b.latitude - a.latitude),
      longitude: a.longitude + f * (b.longitude - a.longitude) }, start + f * (end - start))) return false;
  }
  return true;
}

export function periodConflict(height: number, period: number, maximum: number, minimum?: number) {
  return minimum !== undefined && height >= maximum && period < minimum;
}
