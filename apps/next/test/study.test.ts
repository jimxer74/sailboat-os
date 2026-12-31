import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { placeAt } from "../src/chart.js";
import type { Command, Report } from "../src/link.js";
import { projectStudy } from "../src/passage-geography/projection.js";
import { choiceOf } from "../src/routes.js";
import { evidenceOf, startRun, step } from "../src/run.js";
import { parseScenario } from "../src/scenario.js";
import { chartOf, rememberStudy } from "../src/study.js";
import { mount } from "../src/view.js";
import { scenarioText, supplied } from "./helpers.js";

type Raw = any;
const HOUR = 3_600_000;
const read = (change: (file: Raw) => void = () => {}) => {
  const file = JSON.parse(scenarioText("ionian-study"));
  change(file);
  const result = parseScenario(JSON.stringify(file));
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.scenario;
};
const evidenceAt = (steps: number, change?: (file: Raw) => void) => {
  let run = startRun(read(change));
  for (let n = 0; n < steps; n += 1) run = step(run);
  return { evidence: evidenceOf(run), rules: { staleAfterMs: 600_000, waterSoonMs: HOUR, endsAt: run.scenario.end } };
};
const until = async (ready: () => boolean) => {
  for (let n = 0; n < 400; n += 1) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("it never came");
};
const routesAt = async (steps: number, change?: (file: Raw) => void, work?: typeof projectStudy) => {
  const { evidence, rules } = evidenceAt(steps, change);
  const study = rememberStudy(() => {}, work);
  study.read(evidence, rules);
  await until(() => study.read(evidence, rules)!.state !== "working");
  return study.read(evidence, rules)!;
};

test("the chart has the calculated stretches, and the yacht moves evenly along each and never beyond", async () => {
  const { routes } = await routesAt(2);
  const [first, other] = routes!.samples;
  const chart = chartOf(routes!, first!.id, other!.id)!;
  assert.equal(chart.route.length, first!.path.length + 1);
  assert.equal(chart.steps.length, first!.steps.length);
  const { from, until: end, start, end: finish } = chart.steps[0]!;
  assert.ok(!routes!.unassessed.some((text) => /real land/i.test(text)) && routes!.unassessed.some((text) => /^Depth/.test(text)), "the coastline was looked at, and the depth was not");
  assert.deepEqual(placeAt(chart.steps, from).place, start);
  const half = placeAt(chart.steps, (from + end) / 2).place;
  assert.ok(Math.abs(half[0] - (start[0] + finish[0]) / 2) < 1e-6 && Math.abs(half[1] - (start[1] + finish[1]) / 2) < 1e-6);
  const last = chart.steps.at(-1)!;
  for (const time of [last.until, last.until + HOUR]) assert.ok(Math.hypot(...placeAt(chart.steps, time).place.map((value, axis) => value - last.end[axis]!)) < 1e-6);
  assert.deepEqual(placeAt(chart.steps, from - HOUR).place, start);
  assert.ok(Math.hypot(last.end[0] - chart.route.at(-1)![0], last.end[1] - chart.route.at(-1)![1]) < 1, "she ends where the route does");
  assert.equal(new Set(routes!.search.paths.map(({ id }) => choiceOf(routes!, routes!.samples.find(({ pathId }) => pathId === id)!).route)).size, 3, "each has a name of its own");
});

test("without an arrival there is no chart", async () => {
  for (const steps of [1, 4]) {
    const { routes } = await routesAt(steps);
    assert.equal(chartOf(routes!, routes!.samples[0]!.id, null), null);
  }
  const { routes } = await routesAt(2);
  assert.equal(chartOf(routes!, "gone", null), null);
});

test("a coastline that could not be checked is said, and is not a closed route", async () => {
  const { routes } = await routesAt(2, undefined, (evidence, rules, options) => projectStudy(evidence, rules, { ...options, asset: null }));
  assert.equal(routes!.samples.length, 0);
  assert.match(routes!.trouble!, /coastline could not be checked/);
});

test("a newer time cancels the work, and a late result is not used", async () => {
  const signals: AbortSignal[] = [];
  const finish: (() => void)[] = [];
  let told = 0;
  const study = rememberStudy(() => (told += 1), async (evidence, rules, options) => {
    signals.push(options!.signal!);
    await new Promise<void>((resolve) => finish.push(resolve));
    return projectStudy(evidence, rules);
  });
  const [early, late] = [evidenceAt(2), evidenceAt(3)];
  assert.equal(study.read(early.evidence, early.rules)!.state, "working");
  study.read(early.evidence, early.rules);
  assert.equal(signals.length, 1, "asked once for the same evidence");
  study.read(late.evidence, late.rules);
  assert.deepEqual(signals.map(({ aborted }) => aborted), [true, false]);
  finish[1]!();
  await until(() => told === 1);
  finish[0]!();
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(told, 1);
  assert.equal(study.read(late.evidence, late.rules)!.routes!.asOf, late.evidence.now);
  study.forget();
  study.read(late.evidence, late.rules);
  study.pause();
  assert.equal(signals[2]!.aborted, true);
  const failing = rememberStudy(() => (told += 1), () => Promise.reject(new Error("no")));
  failing.read(late.evidence, late.rules);
  await until(() => told === 2);
  assert.deepEqual(failing.read(late.evidence, late.rules)!.state, "failed");
});

function open(change?: (file: Raw) => void) {
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, [read(change), supplied("passage-idea")], { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const fire = (element: Element, type: string, more: object = {}) => { const event = document.createEvent("Event"); event.initEvent(type, true, true); Object.assign(event, more); element.dispatchEvent(event); };
  fire(get("page-plan"), "click");
  // Plan opens on the map. The tab of the routes comes with them.
  const toRoutes = () => { const tab = get("plan-kind").querySelector('[data-value="routes"]'); if (tab?.getAttribute("aria-pressed") === "false") fire(tab, "click"); };
  toRoutes();
  const app = {
    get, send,
    press: (id: string) => fire(get(id), "click"),
    settle: () => until(() => get("inspect-body").getAttribute("aria-busy") !== "true" && !/Working/.test(get("routes-state").textContent! + get("compare-rows").textContent)),
    steps: async (count: number) => { for (let n = 0; n < count; n += 1) send({ kind: "step" }); toRoutes(); await app.settle(); },
    choose: (side: number, entry: number) => {
      const select = get(`compare-route-${side}`);
      const option = select.querySelectorAll("optgroup option")[entry] as HTMLOptionElement;
      for (const each of select.querySelectorAll("option")) each.selected = false;
      option.selected = true;
      fire(select, "change");
    },
    row: (name: string) => { const line = [...get("compare-rows").children].find((row) => row.children[0]!.textContent === name); return line ? [...line.children].slice(1).map((cell) => cell.textContent) : null; },
    key: (key: string) => fire(get("inspect-lanes"), "keydown", { key }),
    tab: (index: number) => fire(get("inspect-which").children[index]!, "click"),
    boat: () => get("inspect-chart").querySelector(".on-chart")!.getAttribute("transform"),
    run: () => state!.run,
    said: () => ["headline", "details", "anchor-status", "standing"].map((id) => get(id).textContent).join("|"),
  };
  return app;
}

test("two routes on the coastline are compared and looked along, with the yacht on the chart", async () => {
  const app = open();
  await app.steps(2);
  app.choose(0, 0);
  app.choose(1, 1);
  const before = [app.said(), app.run(), app.get("compare-rows").textContent];
  assert.equal(app.row("Distance")!.filter((text) => /^\d+(\.\d)? NM$/.test(text!)).length, 2);
  app.press("compare-inspect-0");
  assert.equal(app.get("inspect-chart").hidden, false);
  assert.equal(app.get("inspect-chart").querySelectorAll(".route").length, 2);
  assert.match(app.get("inspect-chart").textContent!, /OpenStreetMap/);
  const start = app.boat();
  app.key("End");
  const [end, title] = [app.boat(), app.get("inspect-title").textContent];
  assert.notEqual(end, start);
  app.key("Home");
  assert.equal(app.boat(), start);
  app.tab(1);
  assert.notEqual(app.get("inspect-title").textContent, title);
  assert.equal(app.get("inspect-chart").hidden, false);
  app.press("inspect-close");
  assert.deepEqual([app.said(), app.run(), app.get("compare-rows").textContent], before);
});

test("a new forecast redraws it, and an expired one takes it away and keeps the choice", async () => {
  const app = open();
  await app.steps(2);
  app.choose(0, 0);
  app.press("compare-inspect-0");
  const title = app.get("inspect-title").textContent;
  app.send({ kind: "step" });
  assert.equal(app.get("inspect-body").getAttribute("aria-busy"), "true", "the earlier figures are not to be seen");
  assert.equal(app.get("inspect-chart").children.length, 0);
  await app.settle();
  assert.match(app.get("inspect-basis").textContent!, /east/);
  assert.equal(app.get("inspect-chart").children.length, 1);
  await app.steps(1);
  assert.deepEqual([app.get("inspect-title").textContent, app.get("inspect-chart").hidden, app.get("inspect-problem").textContent, app.get("inspect-body").hidden], [title, true, "Forecast expired", true]);
  app.press("inspect-close");
  assert.equal(app.row("Arrive")![0], "--");
});

test("a start on land is said, and leaving or changing scenario leaves nothing behind", async () => {
  const land = open((file) => (file.geographicStudy.geography.origin = [20.14, 39.20]));
  await land.steps(2);
  assert.equal(land.get("routes-state").textContent, "The start is on land or too close to it");
  assert.equal(land.get("compare-table").hidden, true);
  const app = open();
  await app.steps(2);
  app.choose(0, 0);
  app.press("compare-inspect-0");
  app.send({ kind: "context", value: "underway" });
  assert.equal(app.get("inspect").hidden, true);
  app.send({ kind: "context", value: "at-anchor" });
  await app.settle();
  assert.deepEqual([app.get("inspect").hidden, app.get("compare").hidden], [true, false], "it does not open again by itself");
  app.send({ kind: "step" });
  app.send({ kind: "scenario", index: 1 });
  await new Promise((resolve) => setTimeout(resolve, 150));
  { const tab = app.get("plan-kind").querySelector('[data-value="idea"]')!; const event = tab.ownerDocument.createEvent("Event"); event.initEvent("click", true, true); tab.dispatchEvent(event); }
  assert.deepEqual([app.get("compare-title").textContent, app.get("inspect-chart").children.length, app.get("compare-route-0").hidden], ["Compare", 0, true]);
});
