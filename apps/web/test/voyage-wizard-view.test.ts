import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { corridor } from "../src/voyage-corridor.ts";
import { routeShape, routeSummary } from "../src/voyage-wizard-model.ts";
import { ENGINE_WAYPOINTS, renderVoyageWizard, type WizardDeps } from "../src/voyage-wizard-view.ts";

const start = { latitude: 38.93, longitude: 20.68 };
const sea = { latitude: 39.43, longitude: 20.2 };
const land = { latitude: 39.65, longitude: 19.88 };
const timers = { set: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number, clear: (id: unknown) => clearTimeout(id as never) };

function setup(overrides: Partial<WizardDeps> = {}) {
  const { document, Event } = parseHTML("<html></html>");
  const view = renderVoyageWizard(document, { timers, reducedMotion: () => false, loadLand: async () => [], ...overrides });
  document.body.append(view);
  const $ = <T extends Element = HTMLElement>(s: string) => view.querySelector<T>(s)!;
  const create = () => $<HTMLButtonElement>(".wz-create");
  const status = () => $(".wz-status").textContent!;
  const wait = async (check: () => unknown, label: string) => {
    for (let i = 0; i < 400 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(check(), "timed out waiting for " + label);
  };
  const letters = () => Array.from(view.querySelectorAll(".wz-marker"), m => m.querySelector("text")!.textContent).join("");
  return { document, Event, view, $, create, status, wait, letters };
}

test("the first screen is step 1 of a wizard: later steps stay inert until a route exists, the warning is shown, coordinates are hidden", () => {
  const { view, $, create } = setup();
  const steps = Array.from(view.querySelectorAll(".wz-steps li"));
  assert.equal(steps.length, 3, "passage, date and weather, route options");
  assert.equal(steps[0].getAttribute("aria-current"), "step");
  assert.match(steps[0].textContent!, /Passage/);
  assert.match(steps[1].textContent!, /Weather and Safety/);
  assert.match(steps[2].textContent!, /Route options/);
  for (const later of steps.slice(1)) {
    assert.equal(later.getAttribute("aria-disabled"), "true");
    assert.equal(later.querySelector("a, button"), null, "upcoming steps are not interactive");
  }
  assert.match($(".wz-flag").textContent!, /Advisory only · Never use for navigation/);
  assert.equal(view.querySelectorAll("button.wz-departure, .wz-departure-button, .wz-arrival-button").length, 0, "no separate departure or arrival buttons");
  const coords = $("details.wz-coords");
  assert.equal(coords.hasAttribute("open"), false, "the coordinates panel starts closed");
  assert.equal(create().disabled, true);
  assert.match($(".wz-prompt").textContent!, /hold/i);
  assert.match($(".wz-head").textContent!, /SVG planner · Deprecated.*Optional and unsupported/);
  assert.equal($(".wz-head a").getAttribute("href"), "#voyage/maplibre");
  assert.equal($(".wz-note a").getAttribute("href"), "#voyage/demo");
});

test("roles are assigned by order and update as points are added and removed, in the markers, the list and the live region", () => {
  const { view, $, letters, Event } = setup();
  view.addPoint(start);
  assert.equal(letters(), "D");
  assert.match($(".wz-live").textContent!, /Departure added/);
  view.addPoint(sea);
  assert.equal(letters(), "DA");
  assert.match($(".wz-live").textContent!, /Arrival added/);
  view.addPoint({ latitude: 39.2, longitude: 20.0 });
  assert.equal(letters(), "D1A");
  view.addPoint({ latitude: 39.3, longitude: 20.1 });
  assert.equal(letters(), "D12A");
  const rows = () => Array.from(view.querySelectorAll(".wz-coords li"), li => li.querySelector("span")!.textContent!);
  assert.match(rows()[0], /^Departure · 38\.93000, 20\.68000$/);
  assert.match(rows()[2], /^Waypoint 2 · /);
  assert.match(rows()[3], /^Arrival · /);
  // Remove waypoint 1 from the marker popover.
  const svg = $("svg");
  const at = view.map.toScreen(view.list.points[1]);
  const fire = (type: string) => svg.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerId: 1, clientX: at.x, clientY: at.y, button: 0, pointerType: "mouse" }));
  const target = view.querySelector('.wz-marker[data-index="1"] .hit')!;
  target.dispatchEvent(Object.assign(new Event("pointerdown", { bubbles: true, cancelable: true }), { pointerId: 1, clientX: at.x, clientY: at.y, button: 0, pointerType: "mouse" }));
  fire("pointerup");
  const popover = $(".wz-popover");
  assert.equal(popover.hasAttribute("hidden"), false);
  assert.match(popover.textContent!, /Waypoint 1/);
  $<HTMLButtonElement>(".wz-remove").click();
  assert.equal(letters(), "D1A", "the old waypoint 2 is now waypoint 1");
  assert.equal(view.list.points.length, 3);
  assert.match($(".wz-live").textContent!, /removed/i);
  // Remove from the coordinates list too, then undo and clear.
  view.querySelector<HTMLButtonElement>(".wz-coords li:nth-child(2) button")!.click();
  assert.equal(letters(), "DA");
  $<HTMLButtonElement>(".wz-undo").click();
  assert.equal(letters(), "D1A");
  $<HTMLButtonElement>(".wz-clear").click();
  assert.equal(letters(), "");
  assert.equal($<HTMLButtonElement>(".wz-undo").disabled, false, "clear all can be undone");
  $<HTMLButtonElement>(".wz-undo").click();
  assert.equal(letters(), "D1A");
});

test("Create route needs two or more points and draws the corridor geometry with a summary", async () => {
  const { view, $, create, status, wait } = setup();
  view.addPoint(start);
  assert.equal(create().disabled, true);
  view.addPoint(sea);
  assert.equal(create().disabled, false);
  assert.equal(view.querySelector(".wz-route"), null, "nothing is drawn as a route before Create route");
  assert.ok($(".wz-preview"), "only the dashed preview");
  create().click();
  assert.equal(create().getAttribute("aria-busy"), "true");
  await wait(() => view.querySelector(".wz-route"), "route");
  const grid = await corridor(start, sea, [], 0);
  const shape = routeShape(grid);
  const drawn = view.querySelector(".wz-route")!.getAttribute("points")!.trim().split(/\s+/).map(pair => pair.split(",").map(Number));
  assert.equal(drawn.length, shape.geometry.length);
  assert.ok(drawn.length >= 2);
  shape.geometry.forEach((point, i) => {
    const at = view.map.toScreen(point);
    assert.ok(Math.abs(drawn[i][0] - at.x) < 0.6 && Math.abs(drawn[i][1] - at.y) < 0.6, "vertex " + i + " is the engine position, not a straight line between the pins");
  });
  assert.equal(view.querySelectorAll(".wz-turn").length, shape.detours.length);
  assert.equal(status(), "Route created · " + routeSummary(shape));
  assert.match(status(), /^Route created · \d+(\.\d)? NM · \d+ legs?/);
  assert.match($(".wz-live").textContent!, /Route created, \d+(\.\d)? NM/);
  assert.equal(create().getAttribute("aria-busy"), null);
  assert.deepEqual(view.route && Number(view.route.miles.toFixed(1)), Number(grid.routeNm.toFixed(1)));
});

test("an engine error is shown as the engine worded it, the pin is not moved, and nearby points are offered not applied", async () => {
  const { view, $, create, status, wait } = setup();
  view.addPoint(start);
  view.addPoint(land);
  create().click();
  await wait(() => /touches mapped land/.test(status()), "engine reason");
  assert.match(status(), /^Arrival touches mapped land\. Choose an offshore point\./);
  assert.deepEqual(view.list.points[1], land, "the pin stays where the skipper put it");
  assert.equal(view.querySelector(".wz-route"), null);
  assert.ok(view.querySelector(".wz-conflict"), "the offending marker is flagged on the map");
  assert.match($(".wz-live").textContent!, /touches mapped land/);
  await wait(() => view.querySelector(".wz-choices button"), "nearby choices");
  const button = $<HTMLButtonElement>(".wz-choices button");
  assert.match(button.textContent!, /^Use X · [\d.]+ NM at \d+° · -?\d+\.\d{5}, -?\d+\.\d{5}$/);
  assert.deepEqual(view.list.points[1], land, "offering a choice does not apply it");
  button.click();
  assert.notDeepEqual(view.list.points[1], land);
  assert.equal(view.list.points.length, 2);
  assert.equal(view.querySelector(".wz-conflict"), null);
  assert.equal(view.querySelector(".wz-choices button"), null);
});

test("editing the points clears the computed route and any engine message", async () => {
  const { view, $, create, status, wait } = setup();
  view.addPoint(start);
  view.addPoint(sea);
  create().click();
  await wait(() => view.querySelector(".wz-route"), "route");
  view.addPoint({ latitude: 39.5, longitude: 20.1 });
  assert.equal(view.querySelector(".wz-route"), null);
  assert.equal(view.route, undefined);
  assert.match(status(), /Points changed/);
  assert.equal(view.querySelectorAll(".wz-turn").length, 0);
  assert.ok($(".wz-preview"));
  // Undo also counts as an edit.
  create().click();
  await wait(() => view.querySelector(".wz-route"), "route again");
  $<HTMLButtonElement>(".wz-undo").click();
  assert.equal(view.querySelector(".wz-route"), null);
});

test("a result that arrives after the points changed is discarded", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const slow: WizardDeps["route"] = async (...args) => { await gate; return corridor(...args); };
  const { view, create, wait, status } = setup({ route: slow });
  view.addPoint(start);
  view.addPoint(sea);
  create().click();
  assert.match(status(), /Checking/);
  view.addPoint({ latitude: 39.5, longitude: 20.1 });
  release();
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.equal(view.querySelector(".wz-route"), null);
  assert.equal(view.route, undefined);
  await wait(() => !create().hasAttribute("aria-busy") || create().getAttribute("aria-busy") !== "true", "idle");
  assert.doesNotMatch(status(), /Route created/);
});

test("more than eight waypoints are explained in the interface and the engine's own error is shown", async () => {
  const { view, $, create, status, wait } = setup();
  assert.equal(ENGINE_WAYPOINTS, 8);
  assert.equal($(".wz-limit").hasAttribute("hidden"), true);
  for (const p of [start, ...Array.from({ length: 9 }, (_, i) => ({ latitude: 39 + i * .04, longitude: 20.3 })), sea]) view.addPoint(p);
  assert.equal(view.list.points.length, 11);
  assert.equal($(".wz-limit").hasAttribute("hidden"), false);
  assert.match($(".wz-limit").textContent!, /9 waypoints.*up to 8/);
  assert.equal(create().disabled, false, "the engine decides, the interface does not pre-reject");
  create().click();
  await wait(() => status().length > 0 && !/Checking/.test(status()), "engine answer");
  assert.match(status(), /waypoint/i);
  assert.equal(view.querySelector(".wz-route"), null);
  assert.equal(view.list.points.length, 11, "nothing was dropped to make it fit");
});

