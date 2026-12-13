import type { Forecast, Point } from "./ionian-forecast";
import { stations, tracks, trackRows } from "./track-sampling";
import type { Passage } from "./voyage";

type Row = ReturnType<typeof trackRows>[number];

export function sampleCoverage(rows: Row[]) {
  const complete = rows.filter(r => r.wind !== null && r.waves !== null).length;
  const peak = (field: "wind" | "waves") => rows.length && rows.every(r => r[field] !== null)
    ? Math.max(...rows.map(r => r[field]!)) : null;
  return { complete, total: rows.length, wind: peak("wind"), waves: peak("waves") };
}

const point = (p: Point) => `${p.latitude.toFixed(4)}° N, ${p.longitude.toFixed(4)}° E`;

export function coverageDetails(batch: Forecast[], plan: Passage, now: number) {
  const summaries = tracks.map(track => {
    const coverage = sampleCoverage(trackRows(track, batch, plan, now));
    const peak = (value: number | null, unit: string) => value === null ? "Unknown" : value.toFixed(1) + " " + unit;
    return `<p><b>${track.name}</b> · ${coverage.complete}/${coverage.total} stations have both variables.
      Highest sampled wind ${peak(coverage.wind, "kn")}, waves ${peak(coverage.waves, "m")}.</p>`;
  });
  const locations = stations.map((requested, i) => {
    const forecast = batch[i];
    return `<li><b>Station ${i + 1}</b><br>Requested ${point(requested)}
      <br>Wind grid ${point(forecast.wind)}<br>Wave grid ${point(forecast.waves)}</li>`;
  });
  return `<section class="voyage-coverage"><h2>Sample coverage</h2>${summaries.join("")}
    <p>These are maxima among sampled stations. Conditions elsewhere along the tracks remain unknown.</p>
    <details><summary>Inspect forecast locations</summary>
    <p>Station order · East 1–2–3–4–5 · West 1–6–7–8–5.
    Several stations may use the same model grid cell.</p>
    <ol>${locations.join("")}</ol></details></section>`;
}
