import { corridor, CorridorError, maxWaypoints, nearbyPoints, PointConflict, type Corridor } from "./voyage-corridor";
import type { Point } from "./ionian-forecast";
import { defaultMapDeps, wizardMap, type MapDeps, type MapHooks, type WizardMap } from "./voyage-wizard-map";
import { defaultSettingsDeps, renderSettingsStep, type SettingsDeps } from "./voyage-wizard-settings-view";
import { defaultResultsDeps, renderResultsStep, type ResultsDeps } from "./voyage-wizard-results-view";
import { describeSettings } from "./voyage-wizard-settings";
import { formatPoint, PointList, roleOf, routeErrorText, routeShape, routeSummary } from "./voyage-wizard-model";

export type WizardDeps = MapDeps & SettingsDeps & ResultsDeps & { route: typeof corridor; nearby: typeof nearbyPoints };

export const wizardSteps = [
  { id: "passage", name: "Passage", note: "Route, date and timing" },
  { id: "settings", name: "Weather and Safety", note: "Limits and travel mode" },
  { id: "options", name: "Route options", note: "Calculate and compare" },
] as const;

/** Intermediate waypoints the routing engine accepts today. More points are allowed on the map, and the engine's answer is shown. */
export const ENGINE_WAYPOINTS = maxWaypoints;
/** Mirrors the engine's default shore margin (corridor's `clearance = 0`); route calls omit it so the engine's own default applies. */
export const ENGINE_DEFAULT_CLEARANCE = 0;

export function renderVoyageWizard(doc: Document = document, overrides: Partial<WizardDeps> = {}) {
  const deps: WizardDeps = { ...defaultMapDeps(doc), ...defaultSettingsDeps(), ...defaultResultsDeps(), route: corridor, nearby: nearbyPoints, ...overrides };
  let step: 1 | 2 | 3 = 1;
  const list = new PointList();
  let shape: ReturnType<typeof routeShape> | undefined;
  let grid: Corridor | undefined;
  let conflict: { index: number; choices: Point[] } | undefined;
  let token = 0;

  const root = doc.createElement("section");
  root.className = "voyage-wizard";
  root.setAttribute("aria-labelledby", "wz-title");
  root.innerHTML = '<header class="wz-head"><h1 id="wz-title" tabindex="-1">SVG planner · Deprecated</h1><p>Optional and unsupported.<br><a href="#voyage/maplibre">Open the MapLibre planner ↗</a></p>' +
    '<nav aria-label="Planner steps"><ol class="wz-steps">' + wizardSteps.map((s, i) =>
      '<li ' + (i === 0 ? 'aria-current="step"' : 'aria-disabled="true"') + ' class="' + (i === 0 ? "active" : "upcoming") + '"><span class="wz-num">' + (i + 1) + '</span><span class="wz-step-name">' + s.name + '</span><small>' + s.note + "</small></li>").join("") + "</ol></nav>" +
    '<p class="wz-flag">Planning prototype · Advisory only · Never use for navigation. Land check only. Depths and restrictions are unavailable.</p></header>' +
    '<div class="wz-step wz-step1" data-step="1"><div class="wz-stage"></div>' +
    '<div class="wz-panel"><p class="wz-prompt"></p>' +
    '<div class="wz-actions"><button type="button" class="wz-undo">Undo</button><button type="button" class="wz-clear" aria-label="Clear all points">Clear</button><button type="button" class="wz-create">Create route</button></div>' +
    '<p class="wz-status" role="status"></p><div class="wz-choices"></div><p class="wz-limit" hidden></p>' +
    '<details class="wz-coords"><summary>Coordinates</summary><p>Read-only for now. Decimal degrees, negative south and west.</p><ol></ol></details>' +
    '<p class="wz-note">Bare route · Shortest mapped-water path through your points with a land check. No weather, dates, speed or limits yet. <a href="#voyage/demo">Voyage demo (deprecated) ↗</a></p></div></div>' +
    '<p class="wz-live visually-hidden" aria-live="polite"></p>';
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const live = $(".wz-live"), status = $(".wz-status"), prompt = $(".wz-prompt"), choices = $(".wz-choices"), limit = $(".wz-limit");
  const create = $<HTMLButtonElement>(".wz-create"), undo = $<HTMLButtonElement>(".wz-undo"), clear = $<HTMLButtonElement>(".wz-clear");
  const say = (text: string) => { live.textContent = ""; live.textContent = text; };

  const hooks: MapHooks = {
    add(point, how) {
      list.add(point);
      const count = list.points.length;
      const role = roleOf(count - 1, count);
      say((count > 2 ? role.label + " added. The previous arrival is now " + roleOf(count - 2, count).label + "." : role.label + " added."));
      if (how === "keyboard") map.element.focus();
    },
    remove(index) {
      const role = roleOf(index, list.points.length);
      list.removeAt(index);
      say(role.label + " removed. " + list.points.length + (list.points.length === 1 ? " point" : " points") + " left.");
    },
    announce: say,
  };
  const map = wizardMap(doc, {
    points: () => list.points,
    route: () => shape,
    conflict: () => conflict,
  }, hooks, deps);
  $(".wz-stage").append(map.element);

  // Steps 2 (weather/safety) and timing (on step 1) share one settings model.
  const settings = renderSettingsStep(doc, deps);
  settings.hidden = true;
  $(".wz-panel").append(settings.timing);
  // Next sits under date & timing at the bottom of step 1.
  const nextBar = doc.createElement("div");
  nextBar.className = "wz-actions wz-actions1-next";
  nextBar.innerHTML = '<button type="button" class="wz-next" aria-describedby="wz-next-hint">Next</button>' +
    '<p class="wz-hint2" id="wz-next-hint"></p>';
  settings.timing.append(nextBar);
  const next = nextBar.querySelector<HTMLButtonElement>(".wz-next")!;
  const nextHint = nextBar.querySelector<HTMLElement>("#wz-next-hint")!;
  settings.enter();

  function renderPanel() {
    const n = list.points.length;
    const waypoints = Math.max(0, n - 2);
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
    create.disabled = n < 2;
    create.textContent = "Create route";
    limit.hidden = waypoints <= ENGINE_WAYPOINTS;
    limit.textContent = waypoints > ENGINE_WAYPOINTS ? "You have " + waypoints + " waypoints. The route engine currently accepts departure, arrival and up to " + ENGINE_WAYPOINTS + " waypoints between them. Create route will report this. Remove or undo points to continue." : "";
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
  }
  settings.onChange(() => renderPanel());

  // Any change to the points clears the computed route, the engine's complaint and its suggestions.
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
    map.redraw();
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
      const built = await deps.route(pts[0], pts[pts.length - 1], pts.slice(1, -1));
      if (mine !== token) return;
      grid = built;
      shape = routeShape(built);
      conflict = undefined;
      status.textContent = "Route created · " + routeSummary(shape);
      say("Route created, " + shape.miles.toFixed(1) + " NM.");
      const outside = shape.geometry.some(p => { const s = map.toScreen(p); return s.x < 0 || s.y < 0 || s.x > map.view.w || s.y > map.view.h; });
      if (outside) map.fit(); else map.redraw();
    } catch (error) {
      if (mine !== token) return;
      shape = undefined;
      grid = undefined;
      status.textContent = routeErrorText(error);
      say(status.textContent);
      if (error instanceof PointConflict) {
        conflict = { index: error.index, choices: [] };
        map.redraw();
        try {
          const found = await deps.nearby([...pts], error, ENGINE_DEFAULT_CLEARANCE);
          if (mine !== token) return;
          conflict = { index: error.index, choices: found.map(c => c.point) };
          if (found.length) {
            const hint = doc.createElement("p");
            hint.textContent = "Nearby points pass the land check. Depth and access are unchecked. Pick one to replace the marked point, then create the route again.";
            choices.append(hint);
            found.forEach(({ point, nm, bearing }, i) => {
              const button = doc.createElement("button");
              button.type = "button";
              button.textContent = "Use " + String.fromCharCode(88 + i) + " · " + nm + " NM at " + bearing + "° · " + formatPoint(point);
              button.addEventListener("click", () => {
                const role = roleOf(error.index, pts.length);
                list.replace(error.index, point);
                say(role.label + " moved to the chosen point. Create the route again.");
              });
              choices.append(button);
            });
          } else status.textContent += " No nearby point within 4 NM passes the land check. Move the marker on the map.";
        } catch { status.textContent += " Nearby point search is unavailable."; }
      } else if (error instanceof CorridorError && error.code === "too-many-waypoints") status.textContent += " The map accepts more points than the engine does today.";
    } finally {
      if (mine === token) {
        create.removeAttribute("aria-busy");
        create.textContent = "Create route";
        create.disabled = list.points.length < 2;
        renderPanel();
      }
      map.redraw();
    }
  }
  create.addEventListener("click", () => { void createRoute(); });
  undo.addEventListener("click", () => { if (list.undo()) say("Undone. " + list.points.length + (list.points.length === 1 ? " point." : " points.")); });
  clear.addEventListener("click", () => { list.clear(); say("All points cleared. Undo restores them."); });

  const bar = doc.createElement("div");
  bar.className = "wz-actions wz-actions2";
  bar.innerHTML = '<button type="button" class="wz-back">Back</button><button type="button" class="wz-next2" aria-describedby="wz-next2-hint">Next</button>';
  settings.append(bar);
  const hint2 = doc.createElement("p");
  hint2.id = "wz-next2-hint";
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

  const results = renderResultsStep(doc, deps);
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
    if (n === 2 || n === 1) settings.enter(); // refresh untouched timing before validating or showing step 1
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
      else { li.removeAttribute("aria-current"); if (state === "upcoming") li.setAttribute("aria-disabled", "true"); else li.removeAttribute("aria-disabled"); }
    });
    if (n === 1) {
      map.remeasure();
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
    const heading = n === 1 ? $("#wz-title") : n === 2 ? $("#wz-s2-title") : $("#wz-s3-title");
    (heading as unknown as { focus?: () => void }).focus?.();
    try { doc.defaultView?.scrollTo?.(0, 0); } catch { /* not every environment scrolls */ }
  }
  next.addEventListener("click", () => goTo(2));
  settings.querySelector(".wz-back")!.addEventListener("click", () => goTo(1));
  next2.addEventListener("click", () => goTo(3));
  results.querySelector(".wz-back3")!.addEventListener("click", () => goTo(2));
  // If the route is lost while later in the wizard, fall back to step 1.
  list.onChange(() => { if (step !== 1) goTo(1); });

  renderPanel();
  return Object.defineProperties(Object.assign(root, {
    list, map, createRoute, addPoint: (p: Point) => hooks.add(p, "hold"),
    settingsStep: settings, resultsStep: results,
    goNext: () => goTo(step === 1 ? 2 : 3), goBack: () => goTo(step === 3 ? 2 : 1),
  }), {
    route: { get: () => shape },
    corridor: { get: () => grid },
    conflict: { get: () => conflict },
    step: { get: () => step },
    settings: { get: () => settings.settings },
    results: { get: () => results.summary },
  }) as HTMLElement & {
    list: PointList; map: WizardMap; settingsStep: typeof settings; resultsStep: typeof results;
    createRoute: () => Promise<void>; addPoint(p: Point): void; goNext(): void; goBack(): void;
    readonly step: 1 | 2 | 3; readonly settings: typeof settings.settings;
    readonly route: ReturnType<typeof routeShape> | undefined; readonly corridor: Corridor | undefined;
    readonly conflict: PointConflict | undefined; readonly results: typeof results.summary;
  };
}


