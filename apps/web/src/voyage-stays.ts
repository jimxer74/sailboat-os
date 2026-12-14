import { cacheAge, hour, type Forecast, type Point } from "./ionian-forecast";

type Stay = Point & {
  name: string; id: string; navily: string; source: string;
  // Broad compass sectors to review, never a complete shelter model.
  sectors?: string[];
};

export const stays: Stay[] = [
  { id: "garitsa", name: "Garitsa Bay · Old Citadel", latitude: 39.621, longitude: 19.928,
    navily: "fr/mouillage/corfu-old-citadel/14858", sectors: ["E", "SE", "S"],
    source: "https://sailgreeceguide.com/ionian/corfu/" },
  { id: "gouvia", name: "D-Marin Gouvia", latitude: 39.649, longitude: 19.853,
    navily: "port/186a157b2992e7daed3677ce8e9fe40f/1404",
    source: "https://www.d-marin.com/en/marinas/gouvia/" },
  { id: "kalami", name: "Ormos Kalami", latitude: 39.743, longitude: 19.935,
    navily: "mouillage/ormos-kalami/16856", sectors: ["E", "SE"],
    source: "https://calmbeach.gr/beaches/corfu/3103-kalami/" },
];

function compass(degrees: number | null | undefined) {
  return degrees == null ? undefined : ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(degrees / 45) % 8];
}

export function stayHours(place: Stay, forecast: Forecast, arrival: number, duration: number, now: number) {
  if (now < forecast.retrieved || now >= forecast.retrieved + cacheAge || arrival < now ||
      !Number.isSafeInteger(arrival) || !Number.isInteger(duration) || duration < 1 || duration > 24) return [];
  // Include both bracketing hours for fractional arrival times.
  const start = Math.floor(arrival / hour) * hour;
  const end = Math.ceil(arrival / hour + duration) * hour;
  return Array.from({ length: 1 + (end - start) / hour }, (_, i) => {
    const time = start + i * hour;
    const wind = forecast.wind.values.get(time);
    const waves = forecast.waves.values.get(time);
    const windFrom = compass(forecast.wind.direction?.get(time));
    const waveFrom = compass(forecast.waves.direction?.get(time));
    const review = [];
    if (place.sectors && wind && windFrom && place.sectors.includes(windFrom)) review.push("wind");
    if (place.sectors && waves && waveFrom && place.sectors.includes(waveFrom)) review.push("waves");
    const gap = wind == null || waves == null || (wind > 0 && !windFrom) || (waves > 0 && !waveFrom);
    return { time, wind, waves, windFrom, waveFrom, gap, review };
  });
}
