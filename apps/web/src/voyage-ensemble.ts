import { memberCount, type Forecast } from "./ionian-forecast";
import type { Route, WeatherField, planTrip } from "./voyage-planner";
import { replayRoute, reasons } from "./voyage-robustness";
import { forecastField } from "./voyage-weather";

export function ensembleFields(batch: Forecast[], midnight: number, now: number): WeatherField[] {
  if (!batch.length || !batch.every(f => f.members?.length === memberCount))
    throw new Error("Refresh with the wind ensemble enabled to compare members.");
  return Array.from({ length: memberCount }, (_, id) =>
    forecastField(batch.map(f => ({ ...f, wind: f.members![id] })), midnight, now));
}

function range(values: number[]) {
  if (!values.length) return undefined;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return { low: values[0], median, high: values[values.length - 1] };
}

export function compareMembers(route: Route, replay: ReturnType<typeof planTrip>["replay"], members: WeatherField[]) {
  const runs = members.map((field, id) => replayRoute(route, { ...replay, field }, { label: String(id) }));
  const complete = runs.filter(r => r.status === "met");
  const unknown = runs.filter(r => r.status === "unknown").length;
  const failures = new Map<string, number>();
  for (const run of runs) {
    if (run.status !== "failed") continue;
    const reason = reasons[run.reason];
    failures.set(reason, (failures.get(reason) ?? 0) + 1);
  }
  return {
    total: runs.length, met: complete.length, unknown, failed: runs.length - complete.length - unknown, failures,
    arrival: range(complete.map(r => r.arrival)),
    wind: range(complete.map(r => r.peakWind)),
    motor: range(complete.map(r => r.motorHours)),
    longest: replay.comfort ? range(complete.map(r => r.stretch.longest)) : undefined,
    withinPreferences: replay.comfort ? complete.filter(r => !r.stretch.total).length : undefined,
  };
}
