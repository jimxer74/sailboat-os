import { cacheAge, hour, type Forecast, type Point } from "./ionian-forecast";
import type { Passage } from "./voyage";

// Local approximation for short synthetic Ionian segments only.
function lengthNm(a: Point, b: Point) {
  const mean = (a.latitude + b.latitude) * Math.PI / 360;
  return 60 * Math.hypot(b.latitude - a.latitude, (b.longitude - a.longitude) * Math.cos(mean));
}

export function sampleTrack(vertices: Point[]) {
  if (vertices.length < 2) throw new Error("Track needs two distinct points");
  const distances = [0];
  for (let i = 1; i < vertices.length; i++) {
    const length = lengthNm(vertices[i - 1], vertices[i]);
    if (!(length > 0 && Number.isFinite(length))) throw new Error("Invalid track segment");
    distances.push(distances[i - 1] + length);
  }
  const total = distances[distances.length - 1];
  return [0, 0.25, 0.5, 0.75, 1].map(fraction => {
    const nm = total * fraction;
    const end = distances.findIndex((distance, i) => i > 0 && distance >= nm);
    const a = vertices[end - 1], b = vertices[end];
    const ratio = (nm - distances[end - 1]) / (distances[end] - distances[end - 1]);
    const mix = (x: number, y: number) => Number((x + ratio * (y - x)).toFixed(4));
    return { nm, latitude: mix(a.latitude, b.latitude), longitude: mix(a.longitude, b.longitude) };
  });
}

// Arbitrary test geometry. No chart or navigability checks. Never export as a route.
const start = { latitude: 38.93, longitude: 20.68 };
const finish = { latitude: 39.62, longitude: 19.96 };
const east = sampleTrack([start, { latitude: 39.23, longitude: 20.32 }, { latitude: 39.43, longitude: 20.2 }, finish]);
const west = sampleTrack([start, { latitude: 39.04, longitude: 20.03 }, { latitude: 39.33, longitude: 19.93 }, finish]);
export const stations = [...east, ...west.slice(1, -1)].map(({ latitude, longitude }) => ({ latitude, longitude }));
export const tracks = [
  { name: "East", samples: east, ids: [0, 1, 2, 3, 4] },
  { name: "West", samples: west, ids: [0, 5, 6, 7, 4] },
];

export function trackRows(track: typeof tracks[number], forecasts: Forecast[], plan: Passage, now: number) {
  const retrieved = forecasts[0]?.retrieved;
  if (!retrieved || now < retrieved || now - retrieved >= cacheAge) return [];
  const day = 24 * hour;
  const today = Math.floor(retrieved / day) * day + plan.departure * 60000;
  const departure = today < retrieved ? today + day : today;
  return track.samples.map(({ nm }, i) => {
    const eta = departure + Math.round(nm / plan.speedKn * 60) * 60000;
    const valid = Math.round(eta / hour) * hour;
    const forecast = forecasts[track.ids[i]];
    const wind = forecast?.wind.values.get(valid) ?? null;
    const waves = forecast?.waves.values.get(valid) ?? null;
    return { nm, eta, valid, wind, waves,
      windOver: wind !== null && wind > plan.windLimitKn,
      wavesOver: waves !== null && waves > plan.waveLimitM };
  });
}
