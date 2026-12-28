import { desktopReassessment } from "./voyage-reassessment";
import { reviewPanel } from "./voyage-reassessment-view";
import { fiveDayGustPanel } from "./voyage-five-day-gust-replay-view";
import { forecastHistory } from "./voyage-forecast-history";
import { forecastHistoryPanel } from "./voyage-forecast-history-view";
import { renderVoyageWizardMapLibre } from "./voyage-wizard-ml-view";
import { attachChartPacks, packsCoveringPoint } from "./sail-map-host";
import { coastline } from "./voyage-corridor";
import { desktopBudget, desktopWeather } from "./voyage-desktop-weather";
import "./voyage-desktop-weather.css";
import "./voyage-five-day-gust-replay.css";
import "./voyage-forecast-history.css";
import { revisionGustPanel } from "./voyage-revision-gust-replay-view";
import "./voyage-revision-gust-replay.css";

// The full service keeps its usual navigation and chart manager. Detect the
// local Windows playback service at runtime, even with a cached app shell.
export async function servicePlanner() {
  if (!["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) return renderVoyageWizardMapLibre();
  const response = await fetch("/weather-budget", {
    mode: "same-origin", credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000),
  }).catch(() => undefined);
  if (response?.status === 204) return desktopPlanner(true);
  if (response?.status === 403 || response?.status === 404) return renderVoyageWizardMapLibre();
  // Never switch to the ordinary automatic downloader after an ambiguous probe.
  return desktopPlanner(true, false);
}

export function desktopPlanner(fullService = false, enabled = true) {
  const note = document.createElement("p");
  note.className = "desktop-info";
  note.setAttribute("role", "status");
  note.textContent = "Press and hold on the map to place your route. Weather downloads require your permission.";
  let downloadRequested = false;
  function withDownload(run: () => void) {
    downloadRequested = true;
    try { run(); } finally { downloadRequested = false; }
  }
  const credit = document.createElement("div");
  credit.className = "desktop-info";
  credit.innerHTML = 'Five-day forecast · Derived from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> / DWD ICON Global, GWAM, optional ICON-EU ensemble and Marine currents · ' +
    '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. ' +
    (fullService && enabled ? 'Experimental five-day gusts · Tap a wind arrow for the local hourly maximum. Exact timing is uncertain. Gusts do not affect route selection. ' : 'Two-day gusts where available. ') +
    'Coastal currents are approximate. Unknown conditions cannot establish safe passage.';
  if (fullService && enabled) credit.prepend("Boat data is simulated. Weather comes from real forecasts. ");
  let deadline = 0;
  let timer: number | undefined;
  function expire() {
    if (!deadline || Date.now() < deadline) return;
    deadline = 0;
    review.expire();
    gustReplay.reset();
    // Past expiry this clears the revisions but keeps known breaches readable.
    historyPanel.sync();
    revisionReplay.sync();
    wizard.resultsStep.cancel();
    refresh.disabled = !enabled;
    refresh.textContent = "Download weather from Open-Meteo and calculate";
    note.hidden = false;
    note.textContent = "The saved forecast expired. Weather results cleared.";
  }
  document.addEventListener("visibilitychange", expire);
  window.addEventListener("pageshow", expire);
  const history = forecastHistory(() => (wizard.resultsStep.summary?.cards ?? []).map(card => binding.selected(card)), Date.now);
  const binding = desktopReassessment(
    history.wrap(desktopWeather({
      experimentalGusts: fullService && enabled,
      storage: localStorage, budget: desktopBudget, now: Date.now, request: fetch.bind(window),
      waitForQuota(until, signal) {
        clearTimeout(timer);
        deadline = 0;
        const status = wizard.resultsStep.querySelector<HTMLElement>(".wz-s3-status")!;
        return new Promise<boolean>(resolve => {
          let tick: number;
          const finish = (ready: boolean) => {
            clearTimeout(tick);
            signal.removeEventListener("abort", cancel);
            document.removeEventListener("visibilitychange", cancel);
            resolve(ready);
          };
          const cancel = () => finish(false);
          const update = () => {
            const remaining = until - Date.now();
            if (signal.aborted || document.hidden || !wizard.isConnected || wizard.step !== 3 ||
                !navigator.onLine || remaining < -5000 || remaining > 90000) return cancel();
            if (remaining <= 0) {
              status.textContent = "Checking weather allowance…";
              return finish(true);
            }
            status.textContent = "Waiting for weather allowance · " + Math.ceil(remaining / 1000) +
              " s. Keep this page open. Back cancels the download.";
            tick = window.setTimeout(update, Math.min(1000, remaining));
          };
          signal.addEventListener("abort", cancel, { once: true });
          document.addEventListener("visibilitychange", cancel, { once: true });
          update();
        });
      },
      consent() {
        const requested = enabled && downloadRequested && navigator.onLine;
        downloadRequested = false;
        return requested;
      },
      note(text, expiresAt) {
        clearTimeout(timer);
        deadline = expiresAt ?? 0;
        if (deadline) timer = window.setTimeout(expire, Math.max(0, deadline - Date.now()));
        note.hidden = !deadline;
        note.textContent = text;
      },
    })));
  const wizard = renderVoyageWizardMapLibre(document, {
    ...binding.deps,
    attachPacks: fullService ? attachChartPacks : async (map, night) => {
      const coverage = document.createElement("p");
      coverage.className = "desktop-info";
      wizard.querySelector(".wz-step1")!.append(coverage);
      map.addSource("desktop-land", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "desktop-land", type: "fill", source: "desktop-land", paint: { "fill-color": "#55746a" } });
      const installed = await attachChartPacks(map, night);
      let sequence = 0;
      async function redraw() {
        const mine = ++sequence;
        const center = map.getCenter().wrap();
        const bounds = map.getBounds();
        const scale = Math.max(.1, Math.cos(center.lat * Math.PI / 180));
        const radius = Math.max(bounds.getNorth() - center.lat, center.lat - bounds.getSouth(),
          (bounds.getEast() - bounds.getWest()) * scale / 2);
        const source = map.getSource<import("maplibre-gl").GeoJSONSource>("desktop-land");
        if (!source) return;
        source.setData({ type: "FeatureCollection", features: [] });
        const names = packsCoveringPoint(installed.attached, center.lng, center.lat).map(pack => pack.name);
        if (names.length) {
          coverage.textContent = "Installed chart at map center · " + names.join(" · ") +
            ". Detail ends at pack boundaries. Blank areas do not establish clearance.";
          return;
        }
        if (!Number.isFinite(radius) || radius > 5 || Math.abs(center.lng) + radius / scale > 180) {
          coverage.textContent = "Zoom in and center the passage for local coastline detail.";
          return;
        }
        coverage.textContent = "Loading coastline…";
        try {
          const rings = await coastline({ mid: { latitude: center.lat, longitude: center.lng }, radius, scale });
          if (mine !== sequence) return;
          source.setData({ type: "FeatureCollection",
            features: rings.filter(r => r.length >= 3).map(r => ({
              type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...r, r[0]]] },
            })) });
          coverage.textContent = "Local coastline overview only. Blank areas do not establish clearance.";
        } catch {
          if (mine === sequence) coverage.textContent = "Coastline unavailable here. Land clearance unknown.";
        }
      }
      map.on("moveend", redraw);
      void redraw();
      return installed;
    },
  });
  const selectedPassage = () => binding.selected(wizard.resultsStep.summary?.cards.find(c => c.selected));
  const review = reviewPanel(document, selectedPassage, Date.now);
  wizard.resultsStep.querySelector(".wz-s3-tools")!.after(review.element);
  const gustReplay = fiveDayGustPanel(document, selectedPassage, Date.now);
  review.element.after(gustReplay.element);
  const historyPanel = forecastHistoryPanel(document, history, selectedPassage, Date.now);
  gustReplay.element.after(historyPanel.element);
  const revisionReplay = revisionGustPanel(document, history, selectedPassage, Date.now);
  historyPanel.element.after(revisionReplay.element);
  wizard.addEventListener("click", event => {
    if ((event.target as Element).closest(".wz-back, .wz-back3")) {
      clearTimeout(timer);
      deadline = 0;
      review.reset();
      gustReplay.reset();
      historyPanel.reset();
      revisionReplay.reset();
      note.hidden = true;
    }
  });
  const saved = wizard.querySelector<HTMLButtonElement>(".wz-next2")!;
  const download = document.createElement("button");
  download.type = "button";
  download.className = "desktop-download";
  download.textContent = "Download weather and calculate";
  download.setAttribute("aria-describedby", "wz-ml-next2-hint");
  saved.after(download);
  function syncActions() {
    const weather = wizard.settings.weather;
    saved.textContent = weather ? "Use saved forecast" : "Calculate timing only";
    download.hidden = !weather;
    download.disabled = !enabled || saved.disabled;
    if (!saved.disabled) {
      wizard.querySelector("#wz-ml-next2-hint")!.textContent = !weather
        ? "Weather routing is off. Only travel time will be calculated."
        : (enabled ? "Downloading sends route samples to Open-Meteo and saves the forecast in this browser. "
          : "Weather service unavailable. Reload to reconnect. ") +
          "Use saved forecast only for a matching route and layers less than six hours old.";
    }
  }
  wizard.settingsStep.onChange(syncActions);
  wizard.querySelector(".wz-next")!.addEventListener("click", syncActions);
  wizard.querySelector(".wz-back3")!.addEventListener("click", syncActions);
  syncActions();
  download.addEventListener("click", () => {
    if (wizard.step === 2 && wizard.settings.weather && !download.disabled) withDownload(() => wizard.goNext());
  });

  wizard.list.onChange(() => {
    review.reset();
    gustReplay.reset();
    historyPanel.reset();
    revisionReplay.reset();
    clearTimeout(timer);
    deadline = 0;
    note.hidden = false;
    note.textContent = "Route changed. Choose how to calculate in step 2.";
  });
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.className = "desktop-refresh";
  refresh.textContent = "Send route to Open-Meteo and refresh weather";
  refresh.addEventListener("click", () => {
    if (!enabled || wizard.step !== 3 || wizard.resultsStep.busy || !wizard.settings.weather || !wizard.corridor) return;
    if (selectedPassage()) {
      refresh.disabled = true;
      withDownload(() => {
        void review.refresh().finally(() => {
          if (wizard.resultsStep.summary) syncRefresh();
        });
      });
      return;
    }
    const grid = wizard.corridor;
    withDownload(() => wizard.resultsStep.enter({ grid, settings: wizard.settings }));
  });
  function syncRefresh() {
    review.sync();
    gustReplay.sync();
    historyPanel.sync();
    revisionReplay.sync();
    refresh.disabled = !enabled || wizard.resultsStep.busy || review.busy;
    refresh.hidden = !wizard.settings.weather;
    const passage = selectedPassage();
    refresh.textContent = passage ? (passage.route && passage.context ? "Refresh and compare forecast" : "Why comparison is unavailable") : wizard.resultsStep.summary
      ? "Refresh weather from Open-Meteo" : "Download weather from Open-Meteo and calculate";
  }
  wizard.resultsStep.onChange(syncRefresh);
  wizard.resultsStep.querySelector(".wz-s3-tools")!.prepend(refresh);
  wizard.prepend(note);
  wizard.append(credit);
  return wizard;
}
