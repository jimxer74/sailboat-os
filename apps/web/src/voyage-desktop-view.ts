import { recordUsage } from "./voyage-weather-usage";
import { usagePanel } from "./voyage-weather-usage-view";
import { instantOf, instantEndOf } from "./voyage-wizard-settings";
import { acquisition } from "./voyage-weather-cache";
import { accessPanel, browserForecasts } from "./voyage-weather-access-view";
import type { Access } from "./voyage-weather-contract";
import { serviceWeather, weatherService, type Consent, type WeatherService } from "./voyage-weather-service";
import { budgetText, weatherQuote } from "./voyage-weather-quote";
import { samplingPoints } from "./voyage-weather";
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
import "./voyage-active-passage.css";
import { activePassagePanel } from "./voyage-active-passage-view";
import { sharedPassageRuntime } from "./voyage-passage-runtime";
import { corridor } from "./voyage-corridor";
import { instantToLocal, nextFullHour } from "./voyage-wizard-settings";
import type { Passage } from "./voyage-saved-passages";

// The server says which planner applies, for the laptop and for phones alike. The page address does not.
export async function servicePlanner() {
  const service = weatherService();
  let access: Access | undefined;
  try {
    const found = await service.access();
    if (found === "absent" || found.service === "off") return renderVoyageWizardMapLibre();
    access = found;
  } catch { /* Never switch to the ordinary downloader after an unclear answer. */ }
  return desktopPlanner(service, access);
}

/** Without a service this is the older standalone --weather trial, which downloads in the browser. */
export function desktopPlanner(service?: WeatherService, access?: Access) {
  const fullService = !!service;
  const now = service?.now ?? Date.now;
  const mayDownload = () => !service || !!access?.download;
  const note = document.createElement("p");
  note.className = "desktop-info";
  note.setAttribute("role", "status");
  note.textContent = "Press and hold on the map to place your route. Weather downloads require your permission.";
  const storage = {
    getItem: (key: string) => localStorage.getItem(key),
    setItem: (key: string, value: string) => localStorage.setItem(key, value),
  };
  const quote = service && weatherQuote(document, service, mayDownload);
  let downloadRequested = false;
  let refreshing = false;
  let pairId: string | undefined;
  // The cost last shown beside the download buttons. The server refuses to exceed it.
  let units = 0;
  let approved = { units: 0, known: 0 };
  let selectedAcquisition: string | undefined;
  function withDownload(run: () => void) {
    downloadRequested = true;
    approved = { units, known: quote?.newest() ?? 0 };
    try { run(); } finally { downloadRequested = false; }
  }
  const credit = document.createElement("div");
  credit.className = "desktop-info";
  credit.innerHTML = 'Five-day forecast · Derived from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> / DWD ICON Global, GWAM, optional ICON-EU ensemble and Marine currents · ' +
    '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. ' +
    (fullService ? 'Experimental five-day gusts · Tap a wind arrow for the local hourly maximum. Exact timing is uncertain. Gusts do not affect route selection. ' : 'Two-day gusts where available. ') +
    'Coastal currents are approximate. Unknown conditions cannot establish safe passage.';
  if (fullService) credit.prepend("Boat data is simulated. Weather comes from real forecasts. ");
  let deadline = 0;
  let timer: number | undefined;
  function expire() {
    if (!deadline || now() < deadline) return;
    deadline = 0;
    review.expire();
    gustReplay.reset();
    // Past expiry this clears the revisions but keeps known breaches readable.
    historyPanel.sync();
    revisionReplay.sync();
    wizard.resultsStep.cancel();
    syncRefresh();
    note.hidden = false;
    note.textContent = "The saved forecast expired. Weather results cleared.";
  }
  document.addEventListener("visibilitychange", expire);
  // Another device may have downloaded meanwhile. This only reads the shared service.
  document.addEventListener("visibilitychange", () => { if (service && !document.hidden && wizard.isConnected && wizard.step === 2) syncActions(); });
  window.addEventListener("pageshow", expire);
  const history = forecastHistory(() => (wizard.resultsStep.summary?.cards ?? []).map(card => binding.selected(card)), now);
  const binding = desktopReassessment(
    history.wrap(service ? serviceWeather({ service, waitForQuota, note: showNote, selection: () => selectedAcquisition,
      refreshUnits: () => units,
      refused: () => void recheck(),
      consent(): Consent | undefined {
        const requested = mayDownload() && downloadRequested;
        downloadRequested = false;
        if (!requested) return;
        if (pairId) return { kind: "pair", units: samplingPoints(wizard.corridor!.position).length * 2, base: pairId };
        // On the results page a refresh is always deliberate, even right after another device's download.
        return { kind: "batch", units: approved.units, ...(refreshing ? {} : { known: approved.known }) };
      },
    }) : desktopWeather({
      record: recordUsage, storage, budget: desktopBudget, now, request: fetch.bind(window), waitForQuota, note: showNote,
      consent() {
        const requested = downloadRequested && navigator.onLine;
        downloadRequested = false;
        return requested;
      },
    })));
  function waitForQuota(until: number, signal: AbortSignal) {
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
        const remaining = until - now();
        if (signal.aborted || document.hidden || !wizard.isConnected || wizard.step !== 3 ||
            (!service && !navigator.onLine) || remaining < -5000 || remaining > 90000) return cancel();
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
  }
  function showNote(text: string, expiresAt?: number) {
    clearTimeout(timer);
    deadline = expiresAt ?? 0;
    if (deadline) timer = window.setTimeout(expire, Math.max(0, deadline - now()));
    note.hidden = !deadline;
    note.textContent = text;
  }
  // The same track rebuilt from its own points gives the same forecast locations, so saved weather matches.
  const passagePlan = async ({ waypoints, settings }: Passage) => {
    const grid = await corridor(waypoints[0], waypoints[waypoints.length - 1], waypoints.slice(1, -1));
    return { points: samplingPoints(grid.position), currents: settings.currents, ensemble: false, window: true };
  };
  const passages = service && activePassagePanel(document, {
    runtime: sharedPassageRuntime(),
    async weather(passage, cost) {
      if (cost !== undefined && !mayDownload()) throw Error("Downloads are off for this device.");
      const { points, currents } = await passagePlan(passage);
      return serviceWeather({ service, note() {}, selection: () => undefined, refreshUnits: () => 0, refused: () => void recheck(),
        consent: () => cost === undefined ? undefined : { kind: "batch", units: cost } })(points, currents, false, new AbortController().signal, true);
    },
    async cost(passage) {
      if (!mayDownload()) return null;
      return (await service.quote(await passagePlan(passage), new AbortController().signal)).cost.units;
    },
    planRest(passage, from, passed) {
      const { waypoints, settings } = passage, end = waypoints[waypoints.length - 1];
      const rest = waypoints.slice(1 + passed);
      wizard.list.clear();
      for (const point of [from, ...(rest.length ? rest : [end])]) wizard.addPoint(point);
      // An arrival deadline stays. Otherwise plan from the next full hour.
      const deadline = settings.timingMode === "exact" && settings.timeKind === "arrive" && instantOf(settings)! > now();
      wizard.settingsStep.change({ ...settings, ensemble: false, timingMode: "exact", timeKind: deadline ? "arrive" : "depart",
        local: deadline ? settings.local : instantToLocal(nextFullHour(now()), settings.zone) });
    },
  });
  const wizard = renderVoyageWizardMapLibre(document, {
    ...binding.deps, now,
    activePassage: passages && { start: passages.start, next: (plan, index) => void passages.next(plan, index), changed: () => passages.paint() },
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
  wizard.settingsStep.change({ ensemble: false });
  const usage = service ? usagePanel(document, service.usage) : usagePanel(document);
  const devices = service && accessPanel(document, service, recheck);
  // Below the step header, which stays on screen and would cover a phone's settings.
  wizard.querySelector(".wz-head")!.after(...(passages ? [passages.element] : []), ...(devices ? [devices.panel] : []), usage);
  const selectedPassage = () => binding.selected(wizard.resultsStep.summary?.cards.find(c => c.selected));
  const review = reviewPanel(document, selectedPassage, now);
  wizard.resultsStep.querySelector(".wz-s3-tools")!.after(review.element);
  const gustReplay = fiveDayGustPanel(document, selectedPassage, now);
  review.element.after(gustReplay.element);
  const historyPanel = forecastHistoryPanel(document, history, selectedPassage, now);
  gustReplay.element.after(historyPanel.element);
  const revisionReplay = revisionGustPanel(document, history, selectedPassage, now);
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
  quote?.pair.addEventListener("click", () => {
    if (wizard.step !== 2 || !mayDownload() || download.disabled || quote.pair.hidden) return;
    pairId = quote.selection();
    if (!pairId) return;
    try { withDownload(() => wizard.goNext()); } finally { pairId = undefined; }
  });
  // Capture before the results step clears the quote while starting a calculation.
  saved.addEventListener("click", () => { selectedAcquisition = quote?.selection(); }, true);
  if (quote) wizard.querySelector("#wz-ml-next2-hint")!.before(quote.panel);
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let earlier = 0;
  if (service) void browserForecasts().then(count => { earlier = count; if (count) syncActions(); });
  let checkingAccess: Promise<void> | undefined;
  /** Ask the server again what this device may do. Results already on screen stay. */
  function recheck() {
    return checkingAccess ??= (async () => {
      let reason = "";
      try {
        const found = await service!.access();
        if (found === "absent" || found.service === "off") throw Error("The weather service is off. Reload the page.");
        access = found;
      } catch (error) {
        access = undefined;
        reason = error instanceof Error ? error.message : "";
      }
      showAccess(reason);
      syncActions();
      syncRefresh();
    })().finally(() => { checkingAccess = undefined; });
  }
  function showAccess(reason = "") {
    devices?.show(access, reason);
    usage.hidden = !!service && !access?.read;
  }
  showAccess();
  function clockNote() {
    const minutes = Math.round((service?.clockAhead() ?? 0) / 60000);
    return Math.abs(minutes) < 2 ? "" : "This device's clock is " + Math.abs(minutes) + " min " + (minutes > 0 ? "ahead of" : "behind") +
      " the SailboatOS computer. Weather times use the computer's clock. Check both. ";
  }
  function syncActions() {
    selectedAcquisition = undefined;
    const weather = wizard.settings.weather;
    saved.textContent = weather ? "Use saved forecast" : "Calculate timing only";
    download.hidden = !weather;
    download.disabled = !mayDownload() || saved.disabled || fullService;
    clearTimeout(debounce);
    quote?.reset();
    if (quote && weather && wizard.step === 2 && wizard.corridor) {
      const points = samplingPoints(wizard.corridor.position);
      const { currents, ensemble, timingMode } = wizard.settings;
      const window = timingMode === "window";
      saved.textContent = "Use cached weather · 0 units";
      download.textContent = mayDownload() ? "Checking download cost…" : "Download not available on this device";
      if (access?.read) debounce = setTimeout(async () => {
        if (wizard.step !== 2) return;
        const mine = debounce;
        const cost = await quote.show({ points, currents, ensemble, window },
          window ? instantEndOf(wizard.settings) : instantOf(wizard.settings));
        if (mine !== debounce || wizard.step !== 2 || !mayDownload()) return;
        // No download can start before its cost has been shown.
        if (cost) units = cost.units;
        download.disabled = !cost || saved.disabled;
        download.textContent = cost ? "Download full fresh batch and calculate · " + cost.units + " units" : "Download cost unavailable";
      }, 120);
    }
    if (!saved.disabled) {
      wizard.querySelector("#wz-ml-next2-hint")!.textContent = !weather
        ? "Weather routing is off. Only travel time will be calculated."
        : (!service ? "Downloading sends route samples to Open-Meteo and saves the forecast in this browser. "
          : !access ? "Weather service unavailable. Reconnect above. "
          : !access.read ? "Pair this device above to use weather. "
          : clockNote() + "Downloading sends route samples to Open-Meteo. The forecast is saved on the SailboatOS computer for every paired device. " +
            (earlier ? earlier + " older forecasts in this browser stay here and are not shared. The first shared download is new. " : "")) +
          "Cached weather never downloads. New or incompatible points need one full batch. No mixing forecast runs.";
    }
  }
  wizard.settingsStep.onChange(syncActions);
  wizard.querySelector(".wz-back")!.addEventListener("click", () => quote?.reset());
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
    if (!mayDownload() || wizard.step !== 3 || wizard.resultsStep.busy || !wizard.settings.weather || !wizard.corridor) return;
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
    refreshing = true;
    try { withDownload(() => wizard.resultsStep.enter({ grid, settings: wizard.settings })); } finally { refreshing = false; }
  });
  function syncRefresh() {
    review.sync();
    gustReplay.sync();
    historyPanel.sync();
    revisionReplay.sync();
    refresh.disabled = !mayDownload() || wizard.resultsStep.busy || review.busy;
    refresh.hidden = !wizard.settings.weather;
    const passage = selectedPassage();
    refresh.textContent = passage ? (passage.route && passage.context ? "Refresh and compare forecast" : "Why comparison is unavailable") : wizard.resultsStep.summary
      ? "Refresh weather from Open-Meteo" : "Download weather from Open-Meteo and calculate";
    checkQuota.hidden = refresh.hidden || !access?.read;
    if (fullService && !mayDownload()) refresh.textContent = "Refresh not available on this device";
    else if (fullService && !refresh.hidden && wizard.corridor) {
      const comparison = !!passage;
      const { currents, ensemble, timingMode } = wizard.settings;
      const count = samplingPoints(wizard.corridor.position).length;
      units = acquisition(count, currents, !comparison && ensemble, comparison || timingMode === "window").units;
      if (!comparison || passage?.context)
        refresh.textContent += " · " + units + " units";
    }
  }
  const refreshCost = document.createElement("small");
  const checkQuota = document.createElement("button");
  checkQuota.type = "button";
  checkQuota.textContent = "Check local quota";
  let checking: AbortController | undefined;
  checkQuota.addEventListener("click", async () => {
    checking?.abort();
    checking = new AbortController();
    const { signal } = checking;
    const detail = await service!.budget(units, signal).then(budgetText, error => error instanceof Error ? error.message : "");
    if (!signal.aborted) refreshCost.textContent = detail;
  });
  wizard.resultsStep.onChange(() => {
    syncRefresh();
    quote?.reset();
    checking?.abort();
    refreshCost.textContent = "";
  });
  wizard.resultsStep.querySelector(".wz-s3-tools")!.append(checkQuota, refreshCost);
  wizard.resultsStep.querySelector(".wz-s3-tools")!.prepend(refresh);
  wizard.prepend(note);
  wizard.append(credit);
  return wizard;
}
