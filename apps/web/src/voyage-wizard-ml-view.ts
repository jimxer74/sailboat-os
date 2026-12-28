/**
 * Supported MapLibre voyage planner.
 * Reuses settings + results; MapLibre for step 1 and step 3 maps.
 * Does not replace or remove the SVG planner.
 * See docs/features/voyage-wizard-maplibre-migration.md.
 */
import type { MapLibreBench } from "./voyage-wizard-gust";
import { corridor, CorridorError, maxWaypoints, nearbyPoints, PointConflict, type Corridor } from "./voyage-corridor";
import type { Point } from "./ionian-forecast";
import { bindMapFullscreen } from "./voyage-wizard-map";
import {
  attachChartPacks, coverageNoteWithCatalog, createSailMap, fetchChartCatalog,
  mapViewportBbox, missingCatalogForBbox, setAttachedPackVisibility,
  type ChartPackCatalogEntry, type ChartPackInfo, type SailMapHost,
} from "./sail-map-host";
import { openChartPacksPanel } from "./sail-map-packs-ui";
import { attachWizardMlMap, type MlConflict, type WizardMlMap } from "./voyage-wizard-ml-map";
import { defaultSettingsDeps, renderSettingsStep, type SettingsDeps } from "./voyage-wizard-settings-view";
import { defaultResultsDeps, renderResultsStep, type ResultsDeps } from "./voyage-wizard-results-view";
import { describeSettings } from "./voyage-wizard-settings";
import {
  formatPoint, PointList, roleOf, routeErrorText, routeShape, routeSummary,
} from "./voyage-wizard-model";
import { wizardSteps, ENGINE_WAYPOINTS, ENGINE_DEFAULT_CLEARANCE } from "./voyage-wizard-view";
import "maplibre-gl/dist/maplibre-gl.css";
import { capturePassage, desktopStore, type Capture } from "./voyage-saved-passages";
import { savedPassagesView } from "./voyage-saved-passages-view";
import "./voyage-saved-passages.css";

export type WizardMlDeps = SettingsDeps & ResultsDeps & {
  gustBench?: MapLibreBench;
  desktopWeather?: import("./voyage-planner-weather").WeatherLoader;
  night?: () => boolean;
  createMap?: typeof createSailMap;
  attachPacks?: typeof attachChartPacks;
  holdMs?: number;
  route?: typeof corridor;
  nearby?: typeof nearbyPoints;
};

/**
 * Full planner with MapLibre on step 1.
 * Step 3 always uses the SVG options map (`wizardOptionsMap`): colour modes, wind arrows,
 * wave chevrons, numbered tracks. Override via `createOptionsMap` only for experiments.
 */
export function renderVoyageWizardMapLibre(doc: Document = document, overrides: Partial<WizardMlDeps> = {}) {
  const deps: WizardMlDeps = {
    ...defaultSettingsDeps(),
    ...defaultResultsDeps(),
    route: corridor,
    nearby: nearbyPoints,
    ...overrides,
    ...(overrides.gustBench ? { now: overrides.gustBench.now, fetch: overrides.gustBench.request } : {}),
  };
  const createMap = deps.createMap ?? createSailMap;
  const attachPacks = deps.attachPacks ?? attachChartPacks;
  const runRoute = deps.route ?? corridor;
  const runNearby = deps.nearby ?? nearbyPoints;
  const night = () => deps.night?.() ?? doc.documentElement.dataset.theme === "night";

  let step: 1 | 2 | 3 = 1;
  const list = new PointList();
  let shape: ReturnType<typeof routeShape> | undefined;
  let grid: Corridor | undefined;
  let conflict: MlConflict | undefined;
  let token = 0;

  const root = doc.createElement("section");
  root.className = "voyage-wizard voyage-wizard-ml";
  root.setAttribute("aria-labelledby", "wz-ml-title");
  root.innerHTML =
    '<header class="wz-head">' +
    '<h1 id="wz-ml-title" tabindex="-1">Plan a passage (MapLibre)</h1>' +
    '<nav aria-label="Planner steps"><ol class="wz-steps">' +
    wizardSteps.map((s, i) =>
      '<li ' + (i === 0 ? 'aria-current="step"' : 'aria-disabled="true"') + ' class="' + (i === 0 ? "active" : "upcoming") + '">' +
      '<span class="wz-num">' + (i + 1) + '</span><span class="wz-step-name">' + s.name + '</span><small>' + s.note + "</small></li>").join("") +
    "</ol></nav>" +
    '<p class="wz-flag">MapLibre planner · Advisory only · Never use for navigation. Land check only. Depths and restrictions are unavailable. ' +
    '<a href="#voyage/new">Optional SVG planner (deprecated and unsupported) ↗</a></p></header>' +
    '<div class="wz-step wz-step1" data-step="1"><div class="wz-stage">' +
    '<div class="wz-map wz-map-ml" role="group" aria-label="MapLibre planning map. Press and hold to add a point.">' +
    '<div class="wz-ml-canvas map-canvas"></div>' +
    '<p class="wz-hint" aria-hidden="true"></p>' +
    '<div class="wz-tools">' +
    '<button type="button" class="wz-zoom-in" aria-label="Zoom in">+</button>' +
    '<button type="button" class="wz-zoom-out" aria-label="Zoom out">−</button>' +
    '<button type="button" class="wz-fit">Fit</button>' +
    '<button type="button" class="wz-packs">Charts</button>' +
    '<button type="button" class="wz-full" aria-pressed="false">Full</button>' +
    "</div>" +
    '<p class="wz-info"></p>' +
    "</div></div>" +
    '<div class="wz-panel"><p class="wz-prompt"></p>' +
    '<div class="wz-actions">' +
    '<button type="button" class="wz-undo">Undo</button>' +
    '<button type="button" class="wz-clear" aria-label="Clear all points">Clear</button>' +
    '<button type="button" class="wz-create">Create route</button>' +
    "</div>" +
    '<p class="wz-status" role="status"></p><div class="wz-choices"></div><p class="wz-limit" hidden></p>' +
    '<details class="wz-coords"><summary>Coordinates</summary>' +
    '<p>Read-only for now. Decimal degrees, negative south and west.</p><ol></ol></details>' +
    '<p class="wz-note">Bare route · Shortest mapped-water path through your points with a land check. ' +
    'No weather, dates, speed or limits until later steps.</p></div></div>' +
    '<p class="wz-live visually-hidden" aria-live="polite"></p>';

  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const live = $(".wz-live"), status = $(".wz-status"), prompt = $(".wz-prompt");
  const choices = $(".wz-choices"), limit = $(".wz-limit"), hint = $(".wz-hint"), info = $(".wz-info");
  const create = $<HTMLButtonElement>(".wz-create");
  const undo = $<HTMLButtonElement>(".wz-undo");
  const clear = $<HTMLButtonElement>(".wz-clear");
  const frame = $<HTMLElement>(".wz-map-ml");
  const canvas = $<HTMLElement>(".wz-ml-canvas");
  const fullBtn = $<HTMLButtonElement>(".wz-full");
  const say = (text: string) => { live.textContent = ""; live.textContent = text; };

  let host: SailMapHost | undefined;
  let planMap: WizardMlMap | undefined;
  let toolsBound = false;
  let packNote = "Loading chart…";
  let installedPacks: ChartPackInfo[] = [];
  let catalogEntries: ChartPackCatalogEntry[] = [];
  let packMoveBound = false;

  function refreshPackCoverage() {
    if (!host) return;
    const view = mapViewportBbox(host.map);
    if (installedPacks.length) setAttachedPackVisibility(host.map, installedPacks, view);
    packNote = coverageNoteWithCatalog(installedPacks, catalogEntries, view);
    renderPanel();
  }

  function applyChoice(point: Point, label: string) {
    if (!conflict) return;
    const index = conflict.index;
    const role = roleOf(index, list.points.length);
    list.replace(index, point);
    say(role.label + " moved to " + label + ". Create the route again.");
  }

  // Settings + timing (same modules as SVG wizard).
  const settings = renderSettingsStep(doc, deps);
  settings.hidden = true;
  $(".wz-panel").append(settings.timing);
  const nextBar = doc.createElement("div");
  nextBar.className = "wz-actions wz-actions1-next";
  nextBar.innerHTML = '<button type="button" class="wz-next" aria-describedby="wz-ml-next-hint">Next</button>' +
    '<p class="wz-hint2" id="wz-ml-next-hint"></p>';
  settings.timing.append(nextBar);
  const next = nextBar.querySelector<HTMLButtonElement>(".wz-next")!;
  const nextHint = nextBar.querySelector<HTMLElement>("#wz-ml-next-hint")!;
  settings.enter();

  function renderPanel() {
    const n = list.points.length;
    const waypoints = Math.max(0, n - 2);
    hint.textContent = shape
      ? "Route created · " + shape.miles.toFixed(1) + " NM. Details below the map"
      : n === 0
        ? "Press and hold on the map to place the departure"
        : n === 1
          ? "Press and hold to place the arrival"
          : "Press and hold to add another point. The last one is the arrival";
    prompt.textContent = n === 0 ? "Press and hold on the map where the passage starts." :
      n === 1 ? "Departure set. Press and hold to place the arrival." :
      shape ? "Route created. Set date and timing below, then press Next for weather and safety." :
      n + " points · Press and hold to add more. Tap a marker to remove it. Create the route, then set timing and press Next.";
    const timeBad = !!settings.errors.time;
    next.disabled = !shape || timeBad;
    create.classList.toggle("wz-secondary", !!shape);
    nextHint.hidden = !(!shape || timeBad);
    nextHint.textContent = !shape ? "Next is available once a route has been created." :
      timeBad ? "Complete the date and timing before continuing." : "";
    undo.disabled = !list.canUndo;
    clear.disabled = n === 0;
    create.disabled = n < 2 || create.getAttribute("aria-busy") === "true";
    create.textContent = "Create route";
    limit.hidden = waypoints <= ENGINE_WAYPOINTS;
    limit.textContent = waypoints > ENGINE_WAYPOINTS
      ? "You have " + waypoints + " waypoints. The route engine currently accepts departure, arrival and up to " +
        ENGINE_WAYPOINTS + " waypoints between them. Create route will report this. Remove or undo points to continue."
      : "";
    const ol = $(".wz-coords ol");
    ol.replaceChildren();
    $(".wz-coords summary").textContent = "Coordinates" + (n ? " (" + n + ")" : "");
    list.points.forEach((p, i) => {
      const role = roleOf(i, n);
      const li = doc.createElement("li");
      const text = doc.createElement("span");
      text.textContent = role.label + " · " + formatPoint(p);
      const remove = doc.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + role.label);
      remove.addEventListener("click", () => { list.removeAt(i); say(role.label + " removed."); });
      li.append(text, remove);
      ol.append(li);
    });
    info.textContent = "North up · " + packNote + " · Never use for navigation";
  }
  settings.onChange(() => renderPanel());

  list.onChange(() => {
    token++;
    const had = !!shape || !!conflict || status.textContent !== "";
    shape = undefined;
    grid = undefined;
    conflict = undefined;
    choices.replaceChildren();
    create.removeAttribute("aria-busy");
    status.textContent = had && list.points.length >= 2 ? "Points changed. Create the route again." : "";
    renderPanel();
    planMap?.redraw();
  });

  async function createRoute() {
    const pts = list.points;
    if (pts.length < 2) return;
    const mine = ++token;
    create.disabled = true;
    create.setAttribute("aria-busy", "true");
    create.textContent = "Calculating…";
    status.textContent = "Checking the coastline…";
    choices.replaceChildren();
    try {
      const built = await runRoute(pts[0], pts[pts.length - 1], pts.slice(1, -1));
      if (mine !== token) return;
      grid = built;
      shape = routeShape(built);
      conflict = undefined;
      status.textContent = "Route created · " + routeSummary(shape);
      say("Route created, " + shape.miles.toFixed(1) + " NM.");
      planMap?.fit();
    } catch (error) {
      if (mine !== token) return;
      shape = undefined;
      grid = undefined;
      status.textContent = routeErrorText(error);
      say(status.textContent);
      if (error instanceof PointConflict) {
        conflict = { index: error.index, choices: [] };
        planMap?.redraw();
        try {
          const found = await runNearby([...pts], error, ENGINE_DEFAULT_CLEARANCE);
          if (mine !== token) return;
          conflict = { index: error.index, choices: found.map(c => c.point) };
          if (found.length) {
            const tip = doc.createElement("p");
            tip.textContent = "Nearby points pass the land check. Depth and access are unchecked. Pick one to replace the marked point, then create the route again.";
            choices.append(tip);
            found.forEach(({ point, nm, bearing }, i) => {
              const letter = String.fromCharCode(88 + i);
              const button = doc.createElement("button");
              button.type = "button";
              button.textContent = "Use " + letter + " · " + nm + " NM at " + bearing + "° · " + formatPoint(point);
              button.addEventListener("click", () => applyChoice(point, "choice " + letter));
              choices.append(button);
            });
            planMap?.fit();
          } else {
            status.textContent += " No nearby point within 4 NM passes the land check. Move the marker on the map.";
          }
        } catch {
          status.textContent += " Nearby point search is unavailable.";
        }
      } else if (error instanceof CorridorError && error.code === "too-many-waypoints") {
        status.textContent += " The map accepts more points than the engine does today.";
      }
    } finally {
      if (mine === token) {
        create.removeAttribute("aria-busy");
        create.textContent = "Create route";
        create.disabled = list.points.length < 2;
        renderPanel();
      }
      planMap?.redraw();
    }
  }

  create.addEventListener("click", () => { void createRoute(); });
  undo.addEventListener("click", () => {
    if (list.undo()) say("Undone. " + list.points.length + (list.points.length === 1 ? " point." : " points."));
  });
  clear.addEventListener("click", () => {
    list.clear();
    say("All points cleared. Undo restores them.");
  });

  const bar = doc.createElement("div");
  bar.className = "wz-actions wz-actions2";
  bar.innerHTML = '<button type="button" class="wz-back">Back</button>' +
    '<button type="button" class="wz-next2" aria-describedby="wz-ml-next2-hint">Next</button>';
  settings.append(bar);
  const hint2 = doc.createElement("p");
  hint2.id = "wz-ml-next2-hint";
  hint2.className = "wz-hint2";
  hint2.textContent = "Next opens route options and runs the calculation.";
  bar.before(hint2);
  const next2 = bar.querySelector<HTMLButtonElement>(".wz-next2")!;
  function syncNext2() {
    const e = settings.errors;
    const bad = !!(e.time || e.minSailingKn || e.maxWindKn || e.maxWaveM || e.minWavePeriodS);
    next2.disabled = bad;
    hint2.textContent = bad
      ? "Complete weather and safety settings before calculating options."
      : "Next opens route options and runs the calculation.";
  }
  settings.onChange(syncNext2);
  syncNext2();

  // Bind the desktop forecast by batch identity. Preserve the objects used
  // by reassessment, even when a cancelled calculation finishes late.
  const { desktopWeather, plan, compare } = deps;
  const playback = desktopWeather && !deps.gustBench && doc.defaultView;
  let capture: Capture | undefined;
  if (playback && desktopWeather) {
    const batches = new WeakMap<object, NonNullable<Capture["weather"]>>();
    deps.desktopWeather = async (...args) => {
      const loaded = await desktopWeather(...args);
      if (!args[3].aborted) batches.set(loaded.forecasts, loaded);
      return loaded;
    };
    function remember(result: Capture["result"], routeGrid: Corridor, batch?: object, signal?: AbortSignal) {
      if (signal?.aborted || routeGrid !== grid || step !== 3) return;
      capture = { result, grid: routeGrid, calculated: deps.now(), settings: { ...settings.settings },
        points: list.points.slice(), weather: batch && batches.get(batch) };
      signal?.addEventListener("abort", () => {
        if (capture?.result === result) {
          capture = undefined;
          library?.sync(false);
        }
      }, { once: true });
    }
    deps.plan = async (...args) => {
      const result = await plan(...args);
      const [routeGrid, request] = args;
      remember(result, routeGrid, request.weather === "forecast" ? request.batch : undefined, request.signal);
      return result;
    };
    deps.compare = async (routeGrid, request) => {
      const result = await compare(routeGrid, request);
      remember(result, routeGrid, request.batch, request.signal);
      return result;
    };
  }
  const results = renderResultsStep(doc, deps, { bench: deps.gustBench, weather: deps.desktopWeather });
  const library = playback ? savedPassagesView(doc, desktopStore(playback, deps.now), () => {
    if (step !== 3 || results.busy || !capture || !results.summary)
      throw Error("No calculated result selected. Nothing was saved.");
    return capturePassage(capture, results.summary);
  }, deps.now) : undefined;
  if (library) {
    root.querySelector(".wz-head")!.append(library.root);
    results.querySelector(".wz-s3-tools")!.append(library.save);
    results.onChange(() => {
      const selected = results.summary?.cards.find(card => card.selected);
      library.sync(step === 3 && !results.busy && !!capture && !!selected,
        selected && selected.label + " · " + selected.leaveUtc);
    });
  }
  results.hidden = true;
  const bar3 = doc.createElement("div");
  bar3.className = "wz-actions wz-actions3";
  bar3.innerHTML = '<button type="button" class="wz-back3">Back</button>';
  results.append(bar3);

  root.querySelector(".wz-live")!.before(settings, results);
  const items = Array.from(root.querySelectorAll(".wz-steps li"));
  const step1 = $(".wz-step1");

  function goTo(n: 1 | 2 | 3) {
    if ((n === 2 || n === 3) && !shape) return;
    if (n === 2 || n === 1) settings.enter();
    if (n === 2 && settings.errors.time) {
      settings.revealTimeErrors();
      renderPanel();
      return;
    }
    if (n === 3 && (settings.errors.time || settings.errors.minSailingKn || settings.errors.maxWindKn ||
        settings.errors.maxWaveM || settings.errors.minWavePeriodS)) {
      settings.revealErrors();
      syncNext2();
      return;
    }
    if (step === 3 && n !== 3) results.cancel();
    step = n;
    step1.hidden = n !== 1;
    settings.timing.hidden = n !== 1;
    settings.hidden = n !== 2;
    results.hidden = n !== 3;
    items.forEach((li, i) => {
      const state = i + 1 === n ? "active" : i + 1 < n ? "done" : "upcoming";
      li.className = state;
      if (state === "active") { li.setAttribute("aria-current", "step"); li.removeAttribute("aria-disabled"); }
      else {
        li.removeAttribute("aria-current");
        if (state === "upcoming") li.setAttribute("aria-disabled", "true");
        else li.removeAttribute("aria-disabled");
      }
    });
    if (n === 1) {
      host?.resize();
      planMap?.redraw();
      renderPanel();
    } else if (n === 2) {
      settings.setRecap("Route: " + (shape ? routeSummary(shape) : "") + " · " +
        describeSettings(settings.settings) + " · " +
        list.points.length + (list.points.length === 1 ? " point" : " points"));
      syncNext2();
    } else if (n === 3 && grid) {
      results.enter({ grid, settings: settings.settings });
    }
    say("Step " + n + " of " + wizardSteps.length + ": " + wizardSteps[n - 1].name + ".");
    const heading = n === 1 ? $("#wz-ml-title") : n === 2 ? $("#wz-s2-title") : $("#wz-s3-title");
    (heading as unknown as { focus?: () => void }).focus?.();
    try { doc.defaultView?.scrollTo?.(0, 0); } catch { /* optional */ }
  }

  next.addEventListener("click", () => goTo(2));
  settings.querySelector(".wz-back")!.addEventListener("click", () => goTo(1));
  next2.addEventListener("click", () => goTo(3));
  results.querySelector(".wz-back3")!.addEventListener("click", () => goTo(2));
  list.onChange(() => { if (step !== 1) goTo(1); });

  function mount() {
    if (host || !root.isConnected) return;
    host = createMap(canvas, {
      center: [20.2, 39.2],
      zoom: 8,
      night: night(),
    });
    const map = host.map;
    map.on("load", () => {
      host?.resize();
      void (async () => {
        const [attached, catalog] = await Promise.all([
          attachPacks(map, night()),
          fetchChartCatalog(),
        ]);
        installedPacks = attached.usable;
        catalogEntries = catalog.packs;
        refreshPackCoverage();
        if (!packMoveBound) {
          packMoveBound = true;
          map.on("moveend", () => refreshPackCoverage());
        }
        planMap ??= attachWizardMlMap(map, {
          points: () => list.points,
          route: () => shape,
          conflict: () => conflict,
        }, {
          add(point, how) {
            list.add(point);
            const count = list.points.length;
            const role = roleOf(count - 1, count);
            say(count > 2
              ? role.label + " added. The previous arrival is now " + roleOf(count - 2, count).label + "."
              : role.label + " added.");
            void how;
          },
          remove(index) {
            const role = roleOf(index, list.points.length);
            list.removeAt(index);
            say(role.label + " removed. " + list.points.length +
              (list.points.length === 1 ? " point" : " points") + " left.");
          },
          announce: say,
          pickChoice(point, letter) {
            applyChoice(point, "choice " + letter);
          },
        }, { holdMs: deps.holdMs, night });
        planMap.redraw();
      })();
    });

    if (!toolsBound) {
      toolsBound = true;
      root.querySelector(".wz-zoom-in")!.addEventListener("click", () => host?.map.zoomIn());
      root.querySelector(".wz-zoom-out")!.addEventListener("click", () => host?.map.zoomOut());
      root.querySelector(".wz-fit")!.addEventListener("click", () => {
        if (planMap) planMap.fit();
        else host?.map.jumpTo({ center: [20.2, 39.2], zoom: 8 });
      });
      root.querySelector(".wz-packs")!.addEventListener("click", () => {
        openChartPacksPanel(doc, {
          viewMissing: () => host
            ? missingCatalogForBbox(catalogEntries, installedPacks, mapViewportBbox(host.map))
            : [],
          onInstalled: (packs) => {
            installedPacks = packs;
            if (!host) return;
            void attachPacks(host.map, night()).then(async (attached) => {
              installedPacks = attached.usable;
              catalogEntries = (await fetchChartCatalog()).packs;
              refreshPackCoverage();
            });
          },
        });
      });
      bindMapFullscreen(frame, fullBtn, () => host?.resize());
    }
  }

  renderPanel();

  return Object.defineProperties(Object.assign(root, {
    list,
    remount: mount,
    createRoute,
    addPoint: (p: Point) => list.add(p),
    settingsStep: settings,
    resultsStep: results,
    goNext: () => goTo(step === 1 ? 2 : 3),
    goBack: () => goTo(step === 3 ? 2 : 1),
    destroy() {
      library?.destroy();
      planMap?.destroy();
      planMap = undefined;
      host?.destroy();
      host = undefined;
    },
  }), {
    map: { get: () => host?.map },
    route: { get: () => shape },
    corridor: { get: () => grid },
    conflict: { get: () => conflict },
    step: { get: () => step },
    settings: { get: () => settings.settings },
    results: { get: () => results.summary },
  }) as HTMLElement & {
    list: PointList;
    remount(): void;
    destroy(): void;
    createRoute(): Promise<void>;
    addPoint(p: Point): void;
    goNext(): void;
    goBack(): void;
    settingsStep: typeof settings;
    resultsStep: typeof results;
    readonly step: 1 | 2 | 3;
    readonly settings: typeof settings.settings;
    readonly route: ReturnType<typeof routeShape> | undefined;
    readonly corridor: Corridor | undefined;
    readonly conflict: MlConflict | undefined;
    readonly results: typeof results.summary;
    readonly map: ReturnType<typeof createSailMap>["map"] | undefined;
  };
}

export type VoyageWizardMapLibre = ReturnType<typeof renderVoyageWizardMapLibre>;

/** Re-export for callers that previously imported these from the ML shell. */
export { ENGINE_WAYPOINTS as ML_ENGINE_WAYPOINTS, ENGINE_DEFAULT_CLEARANCE as ML_ENGINE_DEFAULT_CLEARANCE, maxWaypoints };
