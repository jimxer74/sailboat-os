import { cacheAge, downloadCandidateGustBatch, hour, parseFixtureGustBatch, type Forecast, type Point } from "./ionian-forecast";
import { runGustReplay, type Context, type GustWindow } from "./voyage-gust-replay";
import type { Route } from "./voyage-planner";
import { reasons } from "./voyage-robustness";
import { maxSections } from "./voyage-detour";

// Only the isolated bench supplies this dependency. Never infer it from URL or storage.
export type VoyageBench = { request: typeof fetch; now: () => number };

export async function benchGustInput(points: Point[], bench: VoyageBench) {
  if (points.length > 21) return undefined;
  try {
    const result = await downloadCandidateGustBatch(points, bench.request, bench.now, 2);
    return JSON.parse(result.serialized) as unknown;
  } catch {
    return undefined;
  }
}

// Keep acquisition times independent. Compare every supplied run identifier across both wind responses.
function compatibleRuns(primary: unknown, candidate: unknown, count: number) {
  let run: string | undefined;
  for (const cells of [primary, candidate]) {
    if (!Array.isArray(cells) || cells.length !== count) return false;
    for (const cell of cells) {
      for (const id of [cell.model_run, cell.run_id, cell.runId]) {
        if (id === undefined) continue;
        if (typeof id !== "string" || !id.trim() || id.length > 128 || (run && id !== run)) return false;
        run = id;
      }
    }
  }
  return true;
}

export function matchGustInput(raw: unknown, points: Point[], primary: Forecast[], primaryWind: unknown, now: number, desktopWindow = false) {
  if (!raw || points.length > (desktopWindow ? 3 * (maxSections + 1) : 21)) return undefined;
  try {
    if (typeof raw !== "object" || !("wind" in raw) || !compatibleRuns(primaryWind, raw.wind, points.length))
      return undefined;
    const batch = parseFixtureGustBatch(raw, points, 2);
    const retrieved = primary[0].retrieved;
    const start = Math.floor(retrieved / (24 * hour)) * 24 * hour;
    const gustTime = batch[0].retrieved;
    if (!Number.isFinite(now) || gustTime < retrieved || gustTime > now || gustTime - retrieved > 12000 ||
        now - retrieved >= cacheAge || gustTime >= start + 24 * hour) return undefined;
    for (const [index, cell] of batch.entries()) {
      const base = primary[index];
      const gust = cell.gust;
      if (cell.retrieved !== gustTime || !gust || gust.quality === "invalid" ||
          gust.values.size !== 48 || !gust.values.has(start) || !gust.values.has(start + 47 * hour))
        return undefined;
      for (const field of ["wind", "waves"] as const) {
        const a = base[field], b = cell[field];
        if (a.latitude !== b.latitude || a.longitude !== b.longitude || b.values.size !== 48) return undefined;
        for (const t of gust.values.keys()) {
          if (!b.values.has(t) || a.values.get(t) !== b.values.get(t) ||
              a.direction?.get(t) !== b.direction?.get(t) || a.period?.get(t) !== b.period?.get(t))
            return undefined;
        }
      }
    }
    return { batch, start, retrieved, gustTime };
  } catch {
    return undefined;
  }
}

function describe(window: GustWindow) {
  if (window.reason) return "unknown · " + window.reason;
  if (window.coverageBasis === "unavailable") return "unknown · unavailable";
  const peak = window.peakKn === undefined ? "unknown" : window.peakKn.toFixed(1) + " kn";
  const prefix = window.coverageBasis === "completed-prefix" ? " · completed prefix only" : "";
  const coverage = window.covered ? "partial route coverage" : "unknown route coverage";
  return peak + " · " + coverage + " · " + window.covered + "/" + window.required + " sampled cell-intervals" + prefix;
}

export function gustAdvisory(route: Route, context: Context, midnight: number,
    input: ReturnType<typeof matchGustInput>, time: number, bench: boolean) {
  const unavailable = (reason: string) => '<p class="gust-advisory">Gusts unavailable · ' + reason + '</p>';
  if (!bench) return unavailable("Gust downloads are disabled.");
  if (!input) return unavailable("Missing or incompatible two-day bench data.");
  const age = time - input.retrieved;
  if (!Number.isFinite(age) || age < 0 || age >= cacheAge) return unavailable("Refresh expired bench data.");
  const last = input.start + 47 * hour;
  if (midnight < input.start || midnight + route.arrival * hour > last)
    return unavailable("Outside the two-day gust window.");
  try {
    const { rows } = runGustReplay(route, context, input.batch, midnight, context.grid?.position, undefined, input.start);
    const tests = rows.map(row => {
      const failure = row.firstFailure;
      const outcome = failure
        ? row.status + " · " + (reasons[failure.reason as keyof typeof reasons] ?? "unsupported") + " on leg " + failure.leg
        : row.arrival === undefined ? "unknown · outside gust horizon"
        : "completed · ETA " + new Date(midnight + row.arrival! * hour).toISOString().slice(5, 16).replace("T", " ") + " UTC";
      return "<li><b>" + row.scenario.label + "</b> · " + outcome +
        "<br>Original schedule " + describe(row.originalGust) + "<br>Retimed " + describe(row.retimedGust) + "</li>";
    }).join("");
    return '<section class="gust-advisory"><h3>Sampled gusts · simulated bench</h3>' +
      "<p>Maximum " + describe(rows[0].originalGust) + ". Preceding-hour maxima across sampled cells and leg times. " +
      "Coverage between samples and exact event times are unknown.</p>" +
      "<p>Open-Meteo / DWD ICON Global · <a href='https://creativecommons.org/licenses/by/4.0/'>CC BY 4.0</a> · synthetic input · retrieved " + Math.floor((time - input.gustTime) / 60000) +
      " min ago at calculation · two-day window through " + new Date(last).toISOString().slice(0, 16).replace("T", " ") +
      " UTC. Model run identity, age and native resolution unverified.</p>" +
      "<details><summary>Weather tests · gust sensitivity</summary><p>Independent assumptions. Completion describes route replay only. " +
      "Missing evidence cannot establish clearance.</p><ol>" + tests + "</ol></details></section>";
  } catch {
    return unavailable("Unsupported route, invalid data, replay budget or shifted forecast window.");
  }
}
