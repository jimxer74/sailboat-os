import { cacheAge, downloadBatch, forecastKey, hour, parseBatch, rowsAt, centre, type Forecast } from "./ionian-forecast";
import { stations, tracks, trackRows } from "./track-sampling";
import type { Passage } from "./voyage";
import { coverageDetails } from "./voyage-coverage";
import { departureTable } from "./voyage-departures";

type Store = Pick<Storage, "getItem" | "setItem">;
const utc = (time: number) => new Date(time).toISOString().slice(0, 16).replace("T", " ");
const reading = (value: number | null) => value === null ? "Missing" : value.toFixed(1);

function samplingTables(batch: Forecast[], plan: Passage, now: number) {
  const samples = tracks.map(track => trackRows(track, batch, plan, now));
  const departure = samples[0][0].eta;
  const day = (t: number) => Math.floor(t / (24 * hour));
  const time = (t: number) => utc(t).slice(11) + (day(t) > day(departure) ? "+1" : "");
  const cell = (value: number | null, over: boolean) => over ?
    `<strong class="voyage-flag">${reading(value)} ↑</strong>` : reading(value);
  const tables = tracks.map((track, i) => {
    const rows = samples[i];
    const gaps = rows.filter(r => r.wind === null || r.waves === null).length;
    const over = rows.filter(r => r.windOver || r.wavesOver).length;
    return `<table class="track-samples">
      <caption><b>${track.name}</b> · ${over} over limit · ${gaps} incomplete</caption>
      <thead><tr><th>NM</th><th>ETA</th><th>Hour</th><th>Wind<br>kn</th><th>Waves<br>m</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th>${r.nm.toFixed(1)}</th>
        <td>${time(r.eta)}</td><td>${time(r.valid)}</td>
        <td>${cell(r.wind, r.windOver)}</td><td>${cell(r.waves, r.wavesOver)}</td></tr>`).join("")}</tbody>
      </table>`;
  });
  return `<p>Departure ${utc(departure)} UTC at ${plan.speedKn} kn. First occurrence of the selected time at or after download. +1 means the next day.</p>
    <p>Each ETA uses the nearest forecast hour. ↑ exceeds ${plan.windLimitKn} kn wind or ${plan.waveLimitM} m waves. Conditions between samples are unknown.</p>
    ${tables.join("")}
    ${coverageDetails(batch, plan, now)}
    ${departureTable(batch, plan, now)}
    <p>10 m wind · ICON Global. Significant wave height · GWAM. Grid cells may differ between models.</p>`;
}

export function forecastView(doc: Document, store?: Store, request = fetch, clock = Date.now, getPlan?: () => Passage) {
  const panel = doc.createElement("details");
  panel.className = "ionian-forecast";
  const key = getPlan ? "sailboat-ionian-tracks-v1" : forecastKey;
  const points = getPlan ? stations : [centre];
  panel.innerHTML = `
    <summary>${getPlan ? "Real forecasts · Synthetic tracks" : "Real forecast · Ionian test point"}</summary>
    <p>${getPlan ? "Eight fixed test locations. East and West are unverified example lines with different distances from the itineraries above. Never use for navigation." :
      "One point at 39.27° N, 20.33° E. Independent of the simulated routes. For bench testing only."}</p>
    <button type="button">Refresh from Open-Meteo</button>
    <p role="status"></p>
    <div></div>
    <small>Forecasts by <a href="https://www.dwd.de/" target="_blank" rel="noopener noreferrer">DWD</a>
    via <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> ·
    <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.
    Matched by UTC hour and rounded. Non-commercial bench use.</small>`;
  const button = panel.querySelector("button")!;
  const status = panel.querySelector("p[role]")!;
  const result = panel.querySelector("div")!;
  let batch: Forecast[] = [];
  try {
    store ??= doc.defaultView?.localStorage;
    const raw = store?.getItem(key);
    if (raw) batch = parseBatch(JSON.parse(raw), points);
  } catch {
    status.textContent = "Could not read the local forecast. Refresh to try again.";
  }

  function paint() {
    const forecast = batch[0];
    if (!forecast) {
      result.textContent = "No forecast loaded.";
      return;
    }
    const now = clock();
    const { retrieved, wind, waves } = forecast;
    const rows = rowsAt(forecast, now);
    result.innerHTML = `<p>Downloaded ${utc(retrieved)} UTC · Model issue times unavailable.</p>`;
    if (!rows.length || (!getPlan && !rows.some(row => row.wind !== null && row.waves !== null))) {
      const message = now < retrieved ? "Check device time. Download is dated in the future." :
        now - retrieved >= cacheAge ? "Cache expired after six hours." : "No matching hours remain.";
      const warning = doc.createElement("p");
      warning.className = "voyage-flag";
      warning.textContent = message + " Refresh to see data.";
      result.append(warning);
      return;
    }
    result.innerHTML += `<p>Cache expires ${utc(retrieved + cacheAge)} UTC.</p>`;
    if (getPlan) {
      result.innerHTML += samplingTables(batch, getPlan(), now);
      return;
    }
    const point = (s: typeof wind) => s.latitude.toFixed(3) + "° N, " + s.longitude.toFixed(3) + "° E";
    result.innerHTML += `
      <table><thead><tr><th>UTC</th><th>Wind (kn)</th><th>Waves (m)</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th>${utc(r.time).slice(5)}</th><td>${reading(r.wind)}</td><td>${reading(r.waves)}</td></tr>`).join("")}</tbody></table>
      <p>10 m wind · ICON Global · ${point(wind)}<br>Significant wave height · GWAM · ${point(waves)}</p>`;
  }
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "Requesting wind and waves…";
    try {
      const next = await downloadBatch(points, request, clock);
      batch = next.forecasts;
      try {
        store?.setItem(key, next.serialized);
        status.textContent = store ? "Downloaded and stored in this browser." : "Downloaded for this tab only.";
      } catch {
        status.textContent = "Downloaded for this tab only. Could not update local storage.";
      }
    } catch {
      status.textContent = batch.length ? "Refresh failed. Previous download retained." : "Refresh failed. Check connectivity and retry.";
    } finally {
      button.disabled = false;
      paint();
    }
  });
  let timer: ReturnType<typeof setInterval> | undefined;
  panel.addEventListener("toggle", () => {
    clearInterval(timer);
    if (panel.open) {
      paint();
      timer = setInterval(paint, 30000);
    }
  });
  paint();
  return Object.assign(panel, { repaint: paint });
}
