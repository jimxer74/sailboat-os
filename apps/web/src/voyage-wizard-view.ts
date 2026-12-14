import { corridor, nearbyPoints, PointConflict } from "./voyage-corridor";
import type { Point } from "./ionian-forecast";
import { defaultMapDeps, wizardMap, type MapDeps, type MapHooks, type WizardMap } from "./voyage-wizard-map";
import { formatPoint, PointList, roleOf, routeShape, routeSummary } from "./voyage-wizard-model";

export type WizardDeps = MapDeps & { route: typeof corridor; nearby: typeof nearbyPoints };

export const wizardSteps = [
  { id: "passage", name: "Passage", note: "Departure and arrival" },
  { id: "step-2", name: "Step 2", note: "Upcoming" },
  { id: "step-3", name: "Step 3", note: "Upcoming" },
  { id: "step-4", name: "Step 4", note: "Upcoming" },
] as const;

/** Intermediate waypoints the routing engine accepts today. More points are allowed on the map, and the engine's answer is shown. */
export const ENGINE_WAYPOINTS = 2;
/** Mirrors the engine's default shore margin (corridor's `clearance = 0`); route calls omit it so the engine's own default applies. */
export const ENGINE_DEFAULT_CLEARANCE = 0;

export function renderVoyageWizard(doc: Document = document, overrides: Partial<WizardDeps> = {}) {
  const deps: WizardDeps = { ...defaultMapDeps(doc), route: corridor, nearby: nearbyPoints, ...overrides };
  const list = new PointList();
  let shape: ReturnType<typeof routeShape> | undefined;
  let conflict: { index: number; choices: Point[] } | undefined;
  let token = 0;

  const root = doc.createElement("section");
  root.className = "voyage-wizard";
  root.setAttribute("aria-labelledby", "wz-title");
  root.innerHTML = '<header class="wz-head"><h1 id="wz-title" tabindex="-1">Plan a passage</h1>' +
    '<nav aria-label="Planner steps"><ol class="wz-steps">' + wizardSteps.map((s, i) =>
      '<li ' + (i === 0 ? 'aria-current="step"' : 'aria-disabled="true"') + ' class="' + (i === 0 ? "active" : "upcoming") + '"><span class="wz-num">' + (i + 1) + '</span><span class="wz-step-name">' + s.name + '</span><small>' + s.note + "</small></li>").join("") + "</ol></nav>" +
    '<p class="wz-flag">Planning prototype · Advisory only · Never use for navigation. Land check only. Depths and restrictions are unavailable.</p></header>' +
    '<div class="wz-stage"></div>' +
    '<div class="wz-panel"><p class="wz-prompt"></p>' +
    '<div class="wz-actions"><button type="button" class="wz-undo">Undo</button><button type="button" class="wz-clear">Clear all</button><button type="button" class="wz-create">Create route</button></div>' +
    '<p class="wz-status" role="status"></p><div class="wz-choices"></div><p class="wz-limit" hidden></p>' +
    '<details class="wz-coords"><summary>Coordinates</summary><p>Read-only for now. Decimal degrees, negative south and west.</p><ol></ol></details>' +
    '<p class="wz-note">Bare route · Shortest mapped-water path through your points with a land check. No weather, dates, speed or limits yet. <a href="#voyage/demo">Open the debug bench ↗</a></p></div>' +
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

  function renderPanel() {
    const n = list.points.length;
    const waypoints = Math.max(0, n - 2);
    prompt.textContent = n === 0 ? "Press and hold on the map where the passage starts." :
      n === 1 ? "Departure set. Press and hold to place the arrival." :
      n + " points · Press and hold to add more. Tap a marker to remove it.";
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

  // Any change to the points clears the computed route, the engine's complaint and its suggestions.
  list.onChange(() => {
    token++;
    const had = !!shape || !!conflict || status.textContent !== "";
    shape = undefined;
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
      const grid = await deps.route(pts[0], pts[pts.length - 1], pts.slice(1, -1));
      if (mine !== token) return;
      shape = routeShape(grid);
      conflict = undefined;
      status.textContent = "Route created · " + routeSummary(shape);
      say("Route created, " + shape.miles.toFixed(1) + " NM.");
      const outside = shape.geometry.some(p => { const s = map.toScreen(p); return s.x < 0 || s.y < 0 || s.x > map.view.w || s.y > map.view.h; });
      if (outside) map.fit(); else map.redraw();
    } catch (error) {
      if (mine !== token) return;
      shape = undefined;
      status.textContent = error instanceof Error ? error.message : "Could not create the route.";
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
      } else if (pts.length - 2 > ENGINE_WAYPOINTS) status.textContent += " The map accepts more points than the engine does today.";
    } finally {
      if (mine === token) {
        create.removeAttribute("aria-busy");
        create.textContent = "Create route";
        create.disabled = list.points.length < 2;
      }
      map.redraw();
    }
  }
  create.addEventListener("click", () => { void createRoute(); });
  undo.addEventListener("click", () => { if (list.undo()) say("Undone. " + list.points.length + (list.points.length === 1 ? " point." : " points.")); });
  clear.addEventListener("click", () => { list.clear(); say("All points cleared. Undo restores them."); });

  renderPanel();
  return Object.defineProperties(Object.assign(root, { list, map, createRoute, addPoint: (p: Point) => hooks.add(p, "hold") }), {
    route: { get: () => shape },
    conflict: { get: () => conflict },
  }) as HTMLElement & { list: PointList; map: WizardMap; createRoute: () => Promise<void>; addPoint(p: Point): void; readonly route: ReturnType<typeof routeShape> | undefined; readonly conflict: PointConflict | undefined };
}
