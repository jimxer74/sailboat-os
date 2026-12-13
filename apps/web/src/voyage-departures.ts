import type { Forecast } from "./ionian-forecast";
import { tracks, trackRows } from "./track-sampling";
import type { Passage } from "./voyage";
import { sampleCoverage } from "./voyage-coverage";
import { choices } from "./voyage-scenarios";

export function departureWindows(batch: Forecast[], plan: Passage, now: number) {
  return choices.departure.flatMap(departure => tracks.flatMap(track => {
    const rows = trackRows(track, batch, { ...plan, departure }, now);
    if (!rows.length) return [];
    return [{
      track: track.name, departure: rows[0].eta, arrival: rows[rows.length - 1].eta,
      selected: departure === plan.departure,
      coverage: sampleCoverage(rows),
      over: rows.filter(r => r.windOver || r.wavesOver).length,
    }];
  })).sort((a, b) => a.departure - b.departure || a.arrival - b.arrival);
}

const utc = (time: number) => new Date(time).toISOString().slice(5, 16).replace("T", " ");
const peak = (n: number | null) => n === null ? "Unknown" : n.toFixed(1);

export function departureTable(batch: Forecast[], plan: Passage, now: number) {
  const windows = departureWindows(batch, plan, now);
  if (!windows.length) return "";
  return `<section class="voyage-departures"><h2>Compare departure windows</h2>
    <p>Next occurrence of each departure time after download, using ${plan.speedKn} kn and limits of ${plan.windLimitKn} kn wind / ${plan.waveLimitM} m waves.
    Dates and times are UTC. ● marks the selected time. Scroll the table sideways on small screens.</p>
    <div tabindex="0" role="region" aria-label="Departure window comparison">
    <table><thead><tr><th>Departure</th><th>Track</th><th>Arrival</th><th>Wind kn</th><th>Waves m</th><th>Over limit</th><th>Complete</th></tr></thead>
    <tbody>${windows.map(w => {
      const { coverage: c } = w;
      const exposure = c.complete < c.total ? (w.over ? "≥ " + w.over : "Unknown") : String(w.over);
      return `<tr${w.selected ? ' class="selected"' : ""}><th>${w.selected ? "● " : ""}${utc(w.departure)}</th>
      <td>${w.track}</td><td>${utc(w.arrival)}</td><td>${peak(c.wind)}</td><td>${peak(c.waves)}</td>
      <td>${exposure}</td><td>${c.complete}/${c.total}</td></tr>`;
    }).join("")}</tbody></table></div>
    <p>Wind and wave maxima cover sampled stations only. Over limit counts stations, with ≥ indicating a minimum when coverage is incomplete.
    No conditions are inferred between stations. Earlier arrivals and lower sampled exposure can favour different departures.</p></section>`;
}
