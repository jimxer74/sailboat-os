import { cacheAge, downloadForecast, forecastKey, parseForecast, rowsAt, type Forecast } from "./ionian-forecast";

type Store = Pick<Storage, "getItem" | "setItem">;
const utc = (time: number) => new Date(time).toISOString().slice(0, 16).replace("T", " ");
const reading = (value: number | null) => value === null ? "Missing" : value.toFixed(1);

export function forecastView(doc: Document, store?: Store, request = fetch, clock = Date.now) {
  const panel = doc.createElement("details");
  panel.className = "ionian-forecast";
  panel.innerHTML = `
    <summary>Real forecast · Ionian test point</summary>
    <p>One point at 39.27° N, 20.33° E. Independent of the simulated routes. For bench testing only.</p>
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
  let forecast: Forecast | undefined;
  try {
    store ??= doc.defaultView?.localStorage;
    const raw = store?.getItem(forecastKey);
    if (raw) forecast = parseForecast(JSON.parse(raw));
  } catch {
    status.textContent = "Could not read the local forecast. Refresh to try again.";
  }

  function paint() {
    if (!forecast) {
      result.textContent = "No forecast loaded.";
      return;
    }
    const now = clock();
    const { retrieved, wind, waves } = forecast;
    const rows = rowsAt(forecast, now);
    result.innerHTML = `<p>Downloaded ${utc(retrieved)} UTC · Model issue times unavailable.</p>`;
    if (!rows.length || !rows.some(row => row.wind !== null && row.waves !== null)) {
      const message = now < retrieved ? "Check device time. Download is dated in the future." :
        now - retrieved >= cacheAge ? "Cache expired after six hours." : "No matching hours remain.";
      const warning = doc.createElement("p");
      warning.className = "voyage-flag";
      warning.textContent = message + " Refresh to see data.";
      result.append(warning);
      return;
    }
    const point = (s: typeof wind) => s.latitude.toFixed(3) + "° N, " + s.longitude.toFixed(3) + "° E";
    result.innerHTML += `
      <p>Cache expires ${utc(retrieved + cacheAge)} UTC.</p>
      <table><thead><tr><th>UTC</th><th>Wind (kn)</th><th>Waves (m)</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th>${utc(r.time).slice(5)}</th><td>${reading(r.wind)}</td><td>${reading(r.waves)}</td></tr>`).join("")}</tbody></table>
      <p>10 m wind · ICON Global · ${point(wind)}<br>Significant wave height · GWAM · ${point(waves)}</p>`;
  }
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "Requesting wind and waves…";
    try {
      const next = await downloadForecast(request, clock);
      forecast = next.forecast;
      try {
        store?.setItem(forecastKey, next.serialized);
        status.textContent = store ? "Downloaded and stored in this browser." : "Downloaded for this tab only.";
      } catch {
        status.textContent = "Downloaded for this tab only. Could not update local storage.";
      }
    } catch {
      status.textContent = forecast ? "Refresh failed. Previous download retained." : "Refresh failed. Check connectivity and retry.";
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
  return panel;
}
