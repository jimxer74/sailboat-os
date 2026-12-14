import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { corridor, CorridorError } from "../src/voyage-corridor.ts";
import { routeErrorText, routeShape, RouteNotShown } from "../src/voyage-wizard-model.ts";
import { toEngineOptions, defaultSettings } from "../src/voyage-wizard-settings.ts";
import { renderVoyageWizard } from "../src/voyage-wizard-view.ts";

const P = (latitude: number, longitude: number) => ({ latitude, longitude });
const start = P(38.93, 20.68), sea = P(39.43, 20.2);
const timers = { set: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number, clear: (id: unknown) => clearTimeout(id as never) };

function setup() {
  const { document } = parseHTML("<html></html>");
  const view = renderVoyageWizard(document, { timers, reducedMotion: () => false, loadLand: async () => [], now: () => Date.UTC(2026, 11, 14, 10, 20), deviceZone: () => "Europe/Helsinki" });
  document.body.append(view);
  const $ = <T extends Element = HTMLElement>(s: string) => view.querySelector<T>(s)!;
  const status = () => $(".wz-status").textContent!;
  const wait = async (check: () => unknown, label: string) => {
    for (let i = 0; i < 600 && !check(); i++) await new Promise(r => setTimeout(r, 10));
    assert.ok(check(), "timed out waiting for " + label);
  };
  return { view, $, status, wait };
}

test("engine coverage: short Ionian route is covered, open water inside the detailed area is reported unknown (engine issue), outside coverage is unknown", async () => {
  const short = await corridor(start, sea);
  assert.equal(short.coverage.covered, true);
  const open = await corridor(P(38.55, 20.3), P(38.75, 20.25));
  assert.equal(open.land.length, 0);
  // Documents the current engine behaviour. When Codex fixes routeCoverage, this flips to true and the wizard shows the route.
  assert.equal(open.coverage.covered, false);
  assert.match(open.coverage.reason!, /No coastline polygons/);
  const outside = await corridor(P(42.5, 16.0), P(42.7, 16.2));
  assert.equal(outside.coverage.covered, false);
  assert.match(outside.coverage.reason!, /does not cover/);
});

test("a coverage-unknown result reaches the user as a clear status message and leaves Next disabled", async () => {
  const ui = setup();
  ui.view.addPoint(P(38.55, 20.3)); ui.view.addPoint(P(38.75, 20.25));
  await ui.view.createRoute();
  await ui.wait(() => !/Checking/.test(ui.status()), "answer");
  assert.match(ui.status(), /^Route not shown: coastline coverage is unknown, so land clearance cannot be confirmed\. No coastline polygons returned/);
  assert.equal(ui.view.route, undefined);
  assert.equal(ui.view.querySelector(".wz-route"), null);
  assert.equal(ui.$<HTMLButtonElement>(".wz-next").disabled, true);
  assert.equal(ui.view.list.points.length, 2, "pins are not moved");
  const adriatic = setup();
  adriatic.view.addPoint(P(42.5, 16.0)); adriatic.view.addPoint(P(42.7, 16.2));
  await adriatic.view.createRoute();
  await adriatic.wait(() => !/Checking/.test(adriatic.status()), "answer");
  assert.match(adriatic.status(), /^Route not shown: .*Detailed coastline does not cover the entire route/);
});

test("typed corridor failures get clear wizard wording and keep the engine's own text", async () => {
  const cases: [string, () => Promise<unknown>, RegExp][] = [
    ["too-many-waypoints", () => corridor(start, sea, Array.from({ length: 9 }, (_, i) => P(39 + i * .04, 20.3))), /^Too many waypoints for the route engine\. Choose up to 8 intermediate waypoints\./],
    ["too-close", () => corridor(start, P(38.9305, 20.68)), /^Two successive points are too close together\. Keep successive points at least 0\.1 NM apart\./],
    ["too-long", () => corridor(P(36, 15), P(41.4, 23.9)), /^The passage is longer than the route engine allows\. .*\(limit 300 NM, requested \d+\.\d NM\)$/],
  ];
  for (const [code, call, re] of cases) {
    const err = await call().then(() => null, e => e);
    assert.ok(err instanceof CorridorError, code);
    assert.equal(err.code, code);
    assert.match(routeErrorText(err), re);
  }
  const noPassage = new CorridorError("no-passage", "No continuous passage found around mapped land on section 1.");
  assert.equal(routeErrorText(noPassage), "The route engine found no continuous passage around mapped land. No continuous passage found around mapped land on section 1.");
  assert.equal(routeErrorText(new Error("Network down")), "Network down");
  assert.equal(routeErrorText("x"), "Could not create the route.");
  assert.match(routeErrorText(new RouteNotShown("why")), /^Route not shown: .*why$/);
});

test("the wizard shows the mapped wording for too many waypoints and too close, and a land conflict keeps the engine text", async () => {
  const ui = setup();
  for (const p of [start, ...Array.from({ length: 9 }, (_, i) => P(39 + i * .04, 20.3)), sea]) ui.view.addPoint(p);
  await ui.view.createRoute();
  await ui.wait(() => !/Checking/.test(ui.status()) && ui.status().length > 0, "answer");
  assert.match(ui.status(), /^Too many waypoints for the route engine\. Choose up to 8 intermediate waypoints\. The map accepts more points/);
  const close = setup();
  close.view.addPoint(start); close.view.addPoint(P(38.9305, 20.68));
  await close.view.createRoute();
  await close.wait(() => !/Checking/.test(close.status()) && close.status().length > 0, "answer");
  assert.match(close.status(), /^Two successive points are too close together\. Keep successive points/);
  const land = setup();
  land.view.addPoint(start); land.view.addPoint(P(39.65, 19.88));
  await land.view.createRoute();
  await land.wait(() => /touches mapped land/.test(land.status()), "land");
  assert.match(land.status(), /^Arrival touches mapped land/);
});

test("a route with three waypoints is drawn, turns around land are counted, and the Coordinates panel lists the user's points", async () => {
  const ui = setup();
  const via = [P(39.0, 20.4), P(39.15, 20.3), P(39.3, 20.25)];
  for (const p of [start, ...via, sea]) ui.view.addPoint(p);
  await ui.view.createRoute();
  await ui.wait(() => /Route created|not shown|waypoint/i.test(ui.status()) && !/Checking/.test(ui.status()), "answer");
  assert.match(ui.status(), /^Route created/);
  const g = await corridor(start, sea, via);
  const shape = routeShape(g);
  assert.deepEqual(shape.geometry, g.route.map(v => v.position));
  assert.equal(shape.detours.length, g.route.filter(v => v.kind === "turn").length);
  assert.equal(g.route.filter(v => v.kind === "waypoint").length, 3, "user waypoints are not counted as turns");
  assert.equal(shape.legs, g.legs.length);
  assert.equal(shape.miles, g.routeNm);
  const rows = Array.from(ui.view.querySelectorAll(".wz-coords li"), li => li.querySelector("span")!.textContent!);
  assert.equal(rows.length, 5);
  assert.match(rows[0], /^Departure/); assert.match(rows[1], /^Waypoint 1/); assert.match(rows[2], /^Waypoint 2/); assert.match(rows[3], /^Waypoint 3/); assert.match(rows[4], /^Arrival/);
  assert.match(ui.view.querySelector("details.wz-coords summary")!.textContent!, /Coordinates \(5\)/);
  assert.ok(ui.view.querySelector(".wz-route"));
  // Step 2 still opens and the mapping still works.
  assert.equal(ui.$<HTMLButtonElement>(".wz-next").disabled, false);
  ui.view.goNext();
  assert.equal(ui.view.step, 2);
  const mapped = toEngineOptions(ui.view.settings, { now: Date.UTC(2026, 11, 14, 10, 20) });
  assert.equal(mapped.ok, true);
  assert.equal(toEngineOptions(defaultSettings(Date.UTC(2026, 11, 14, 10, 20), "Europe/Helsinki"), { now: Date.UTC(2026, 11, 14, 10, 20) }).ok, true);
});
