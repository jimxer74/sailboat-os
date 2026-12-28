import { cacheAge, type Forecast, type Point } from "./ionian-forecast";
import type { Passage } from "./voyage-saved-passages";
import type { ForecastCheck } from "./voyage-active-passage";
import { previewWeather } from "./voyage-weather";
import { daylight, daylightLeg, periodConflict } from "./voyage-restrictions";
import { instantOf } from "./voyage-wizard-settings";
import { line } from "./voyage-passage-progress";

/** Same change sensitivities as the forecast comparison before departure. They are not vessel limits. */
export const material = { windKn: 1, waveM: .2 };
/** Why a result no longer describes the passage. Undefined while it still does. */
export function outdated(c: Pick<ForecastCheck, "retrieved" | "delayMs">, delayMs: number | null, now: number) {
  if (c.retrieved !== null && (c.retrieved > now || now - c.retrieved >= cacheAge)) return "its forecast has expired";
  if (c.delayMs === undefined) return;
  if ((c.delayMs === null) !== (delayMs === null)) return delayMs === null ? "progress is unknown now" : "progress is known now";
  if (delayMs !== null && Math.abs(delayMs - c.delayMs!) >= 15 * 60000) return "the timing has changed";
}
export type Breach = { kind: string; text: string };
export type CheckResult = { check: Omit<ForecastCheck, "revisionId" | "at">; breaches: Breach[]; details: string[] };

const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";

/**
 * Samples a newer forecast along the rest of the saved track, moved by the current delay.
 * It never searches for a route and never changes the plan.
 */
export function checkForecast(p: Passage, forecasts: Forecast[], delayMs: number, from: number, now: number, diagnostic = ""): CheckResult {
  const none = (summary: string, retrieved: number | null = null): CheckResult =>
    ({ check: { retrieved, status: "not-assessed", summary, windKn: null, waveM: null, unknownLegs: p.legs.length }, breaches: [], details: [] });
  const retrieved = forecasts[0]?.retrieved;
  if (!retrieved) return none(diagnostic || "No saved forecast covers this track.");
  if (forecasts.some(f => f.retrieved !== retrieved) || retrieved > now || now - retrieved >= cacheAge) return none("The forecast is expired or mixed. Nothing was assessed.");
  if (p.forecast && retrieved < p.forecast.retrieved) return none("The saved forecast is older than the plan's own forecast.", retrieved);
  // With weather off the skipper set no wind or wave limits, whatever is left in the fields.
  const s = p.settings, limit = (raw: string) => s.weather && raw ? Number(raw) : Infinity;
  const maxWind = limit(s.maxWindKn), maxWave = limit(s.maxWaveM), minPeriod = s.weather && s.minWavePeriodS ? Number(s.minWavePeriodS) : undefined;
  const breaches = new Map<string, string>();
  const add = (kind: string, text: string) => { if (!breaches.has(kind)) breaches.set(kind, text); };
  let wind: number | null = null, wave: number | null = null, unknown = 0, legs = 0, unplanned = 0, windRise = 0, waveRise = 0, lastKnown = 0;
  for (const [i, leg] of p.legs.entries()) {
    const start = leg.start + delayMs, end = leg.end + delayMs;
    if (end <= from) continue;
    legs++;
    const a = p.track[i], b = p.track[i + 1];
    let legWind: number | null = null, legWave: number | null = null, gap = false;
    for (let k = 0; k <= 4; k++) {
      const f = k / 4, at = Math.round(start + f * (end - start));
      if (at < from) continue;
      const point: Point = { latitude: a.latitude + f * (b.latitude - a.latitude), longitude: a.longitude + f * (b.longitude - a.longitude) };
      const v = previewWeather(forecasts, point, at, false);
      if (v.wind === null || v.wave === null || (minPeriod !== undefined && v.period === null)) gap = true;
      else lastKnown = Math.max(lastKnown, at);
      if (v.wind !== null) legWind = Math.max(legWind ?? 0, v.wind);
      if (v.wave !== null) legWave = Math.max(legWave ?? 0, v.wave);
      // Known values still count when another field is missing.
      if (v.wave !== null && v.period !== null && Number.isFinite(maxWave) && periodConflict(v.wave, v.period, maxWave, minPeriod))
        add("period", "Short waves near " + utc(at) + ": " + v.wave.toFixed(1) + " m every " + v.period.toFixed(0) + " s");
    }
    if (gap) unknown++;
    if (legWind !== null) {
      wind = Math.max(wind ?? 0, legWind);
      if (legWind > maxWind) add("wind", "Forecast wind " + legWind.toFixed(1) + " kn near " + utc(start) + ", over your " + s.maxWindKn + " kn trip limit");
      if (leg.windKn !== null) windRise = Math.max(windRise, legWind - leg.windKn);
    }
    if (legWave !== null) {
      wave = Math.max(wave ?? 0, legWave);
      if (legWave > maxWave) add("waves", "Forecast waves " + legWave.toFixed(1) + " m near " + utc(start) + ", over your " + s.maxWaveM + " m trip limit");
      if (leg.waveM !== null) waveRise = Math.max(waveRise, legWave - leg.waveM);
    }
    if (leg.windKn === null || leg.waveM === null) unplanned++;
    if (s.noNightSailing && !daylightLeg(a, b, Math.max(start, from), end)) add("night", "Sailing in the dark near " + utc(start) + ", against your trip setting");
  }
  if (!legs) return none("No part of the plan lies ahead. Finish the passage or plan the rest.", retrieved);
  const arrival = p.arrival + delayMs;
  if (s.noNightArrival && !daylight(p.track[p.track.length - 1], arrival)) add("night-arrival", "Arrival " + utc(arrival) + " is in the dark, against your trip setting");
  const deadline = s.timeKind === "arrive" && s.timingMode === "exact" ? instantOf(s) : undefined;
  if (deadline !== undefined && arrival > deadline) add("deadline", "Arrival " + utc(arrival) + " is after your " + utc(deadline) + " deadline");
  const worse = windRise >= material.windKn || waveRise >= material.waveM;
  const same = p.forecast?.retrieved === retrieved;
  const details = [
    same ? "Same forecast as the plan. Only the timing has changed." : "",
    windRise >= material.windKn ? "Wind up to " + windRise.toFixed(1) + " kn above the plan." : "",
    waveRise >= material.waveM ? "Waves up to " + waveRise.toFixed(1) + " m above the plan." : "",
    unknown ? unknown + " of " + legs + " legs ahead are not fully covered" + (lastKnown ? " (last known " + utc(lastKnown) + ")" : "") + "." : "",
    unplanned ? "The plan has no weather for " + unplanned + " of these legs, so change is unknown there." : "",
  ].filter(Boolean);
  const status = breaches.size || worse ? "review" : unknown || unplanned ? "not-assessed" : "no-change";
  const summary = breaches.size ? [...breaches.values()].join(". ") + "." : worse ? "Rougher than planned. Review the plan." :
    status === "not-assessed" ? "Not fully assessed." : "No material change on the rest of this track.";
  return { check: { retrieved, status, summary, windKn: wind, waveM: wave, unknownLegs: unknown }, breaches: Array.from(breaches, ([kind, text]) => ({ kind, text })), details };
}

const peak = (values: (number | null)[]) => values.some(v => v !== null) ? Math.max(...values.map(v => v ?? 0)) : null;
/** One row per saved figure, current plan against the proposed one. Missing stays Unknown. */
export function compareRevisions(a: Passage, b: Passage) {
  const value = (n: number | null, unit: string) => n === null ? "Unknown" : n.toFixed(1) + " " + unit;
  const missing = (p: Passage) => p.legs.filter(l => l.windKn === null || l.waveM === null).length;
  const row = (label: string, of: (p: Passage) => string) => [label, of(a), of(b)] as const;
  return [
    row("Departure", p => utc(p.departure)),
    row("Arrival", p => utc(p.arrival)),
    row("Distance", p => line(p).total.toFixed(1) + " NM"),
    row("Highest planned wind", p => value(peak(p.legs.map(l => l.windKn)), "kn")),
    row("Highest planned waves", p => value(peak(p.legs.map(l => l.waveM)), "m")),
    row("Legs without weather", p => missing(p) + " of " + p.legs.length),
    row("Forecast retrieved", p => p.forecast ? utc(p.forecast.retrieved) : "Unknown"),
  ];
}
