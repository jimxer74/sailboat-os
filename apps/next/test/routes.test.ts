import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { spreadOf } from "../src/distribution.js";
import { follow } from "../src/inspect.js";
import type { Command, Report } from "../src/link.js";
import { projectRoutes } from "../src/passage-planning/projection.js";
import { choiceOf, lookAtRoute, rememberRoutes, stepRoute } from "../src/routes.js";
import { evidenceOf, startRun, step } from "../src/run.js";
import { parseScenario } from "../src/scenario.js";
import { mount } from "../src/view.js";
import { scenarioText, supplied } from "./helpers.js";

const HOUR = 3_600_000;
type Raw = any;
const read = (change: (file: Raw) => void = () => {}) => {
  const file = JSON.parse(scenarioText("route-search"));
  change(file);
  const result = parseScenario(JSON.stringify(file));
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.scenario;
};
const RULES = { staleAfterMs: 600_000, waterSoonMs: HOUR };
const at = (steps: number, change?: (file: Raw) => void) => {
  let run = startRun(read(change));
  for (let n = 0; n < steps; n += 1) run = step(run);
  const evidence = evidenceOf(run);
  return { evidence, routes: projectRoutes(evidence, { ...RULES, endsAt: run.scenario.end })! };
};
const when = (time: number) => new Date(time).toISOString().slice(11, 16);

test("the engine hours are the calculated ones, and the wind the crew prefers does not change them", () => {
  // Every wind is outside what the crew likes, which would make a passage idea all motoring.
  const { routes } = at(2, (file) => (file.routePlanning.criteria.preferredWindMinKn = 15));
  const [direct, via] = routes.samples.map((sample) => lookAtRoute(routes, choiceOf(routes, sample), when));
  assert.deepEqual([direct!.route, via!.route], ["north", "out → back"]);
  assert.deepEqual([direct!.hour!.motoringMs, via!.hour!.motoringMs], [HOUR, 0]);
  const hours = (option: typeof direct) => Object.fromEntries(spreadOf(option!.trace!).sail.shares.filter(({ ms }) => ms).map(({ name, ms }) => [name, ms / HOUR]));
  assert.deepEqual(hours(direct), { "Motor, calculated": 1 });
  assert.equal(Object.values(hours(via)).reduce((sum, ms) => sum + ms, 0), 2);
  assert.ok(!Object.keys(hours(via)).some((name) => name.startsWith("Motor")));
  assert.deepEqual([direct!.hour!.level, direct!.over], ["none", ["Gusts 23 kn, limit 20"]]);
});

test("a route that stops on the way has no totals, and keeps what is known to be broken", () => {
  const { routes } = at(2, (file) => {
    const [first] = file.routePlanning.forecasts;
    first.intervals[1].gustKn = 25;
    first.intervals.pop();
  });
  const option = lookAtRoute(routes, choiceOf(routes, routes.samples[1]!), when);
  assert.deepEqual([option.hour, option.distanceNm, option.over], [null, null, ["Gusts 25 kn, limit 20"]]);
  assert.equal(option.problem, "Not worked out after 07:00: no forecast");
  assert.equal(option.trace!.arrival, option.departure + HOUR, "the stretches end where the calculation did");
  assert.equal(follow(option.trace!, routes.criteria).length, 1);
});

test("a route that is gone is said to be gone, and never replaced", () => {
  const { routes } = at(2);
  const choice = choiceOf(routes, routes.samples[0]!);
  const other = at(2, (file) => { file.routePlanning.corridor.revision = "triangle-2"; for (const forecast of file.routePlanning.forecasts) forecast.routeRevision = "triangle-2"; }).routes;
  const option = lookAtRoute(other, choice, when);
  assert.deepEqual([option.route, option.departure, option.hour, option.problem], [choice.route, choice.departure, null, "This route is not there any more"]);
  assert.equal(stepRoute(other, choice, 1, null), null);
});

test("a departure that has passed has no result left, though the forecast can still be used", () => {
  const { routes } = at(5, (file) => (file.routePlanning.forecasts[1].expiresAt = "2027-06-14T12:00Z"));
  const [past, , later] = routes.samples.map((sample) => lookAtRoute(routes, choiceOf(routes, sample), when));
  assert.deepEqual([past!.problem, past!.hour, past!.trace], ["This time has passed", null, null]);
  assert.notEqual(later!.problem, "This time has passed");
});

test("moving a time keeps the route, and passes over the one beside it", () => {
  const { routes } = at(2);
  const [early, , late] = routes.samples.map((sample) => choiceOf(routes, sample));
  assert.equal(stepRoute(routes, early!, 1, null)!.id, late!.id);
  assert.deepEqual([stepRoute(routes, early!, 1, late!.id), stepRoute(routes, early!, -1, null)], [null, null]);
});

test("the search runs once for the same evidence", () => {
  let count = 0;
  const remembered = rememberRoutes((...input) => { count += 1; return projectRoutes(...input); });
  const run = step(step(startRun(read())));
  const rules = { ...RULES, endsAt: run.scenario.end };
  const first = remembered(evidenceOf(run), rules);
  assert.equal(remembered(evidenceOf(run), rules), first);
  assert.equal(count, 1);
  remembered(evidenceOf(step(run)), rules);
  assert.equal(count, 2);
});

function open(change?: (file: Raw) => void) {
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, [read(change), supplied("passage-idea")], { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const fire = (element: Element, type: string, more: object = {}) => { const event = document.createEvent("Event"); event.initEvent(type, true, true); Object.assign(event, more); element.dispatchEvent(event); };
  const press = (id: string) => fire(get(id), "click");
  press("page-plan");
  // Plan opens on the map. The tab of the routes comes with them.
  const toRoutes = () => { const tab = get("plan-kind").querySelector('[data-value="routes"]'); if (tab?.getAttribute("aria-pressed") === "false") fire(tab, "click"); };
  toRoutes();
  return {
    get, press, send,
    steps: (count: number) => { for (let n = 0; n < count; n += 1) send({ kind: "step" }); toRoutes(); },
    entries: (side: number) => [...get(`compare-route-${side}`).querySelectorAll("optgroup")].map((group) => [group.getAttribute("label"), ...[...group.querySelectorAll("option")].map((entry) => entry.textContent)]),
    choose: (side: number, group: number, entry: number) => {
      const select = get(`compare-route-${side}`) as HTMLSelectElement;
      const option = select.querySelectorAll("optgroup")[group]!.querySelectorAll("option")[entry]!;
      for (const entry of select.querySelectorAll("option")) entry.selected = false;
      option.selected = true;
      fire(select, "change");
    },
    row: (name: string) => { const line = [...get("compare-rows").children].find((row) => row.children[0]!.textContent === name); return line ? [...line.children].slice(1).map((cell) => cell.textContent) : null; },
    key: (key: string) => fire(get("inspect-lanes"), "keydown", { key }),
    lanes: () => Object.fromEntries([...get("inspect-lanes").querySelectorAll(".along-head")].map((head) => [head.children[0]!.textContent!.split(", limit")[0], head.children[1]!.textContent])),
    run: () => state!.run,
    said: () => ["headline", "details", "anchor-status", "standing"].map((id) => get(id).textContent).join("|"),
  };
}

test("the app shows what each moment of the scenario allows, and keeps both choices through it", () => {
  const app = open();
  assert.equal(app.get("explore").hidden, false);
  assert.equal(app.get("compare").hidden, true, "nothing is entered yet");
  app.steps(1);
  assert.deepEqual([app.get("compare").hidden, app.get("routes-state").textContent, app.entries(0)], [false, "No forecast received yet", [["Mon 06:00", "north", "out → back"], ["Mon 09:00", "north", "out → back"]]]);
  assert.equal(app.get("compare-rows").children.length, 0, "nothing is chosen for the crew");
  app.steps(1);
  app.choose(0, 0, 0);
  app.choose(1, 0, 1);
  assert.deepEqual([0, 1].map((side) => app.get(`compare-when-${side}`).textContent), ["Mon 06:00", "Mon 06:00"]);
  assert.deepEqual(["Limits", "Wait", "Arrive", "Passage", "Distance", "Sail / Motor"].map(app.row), [["OverGusts 23 kn, limit 20", "Within"], ["30 min", "30 min"], ["Mon 07:00", "Mon 08:00"], ["1 h", "2 h"], ["6 NM", "10 NM"], ["0 h / 1 h", "2 h / 0 h"]]);
  assert.deepEqual(app.row("Water left")!.map((text) => /L/.test(text!)), [true, true]);
  assert.match(app.row("Fuel left")![1]!, /^30 L/);
  assert.equal(app.get("compare-choose-0").hidden, true, "a route cannot be prepared for");
  app.steps(1);
  assert.deepEqual(["Limits", "Arrive", "Passage", "Sail / Motor"].map((name) => app.row(name)![0]), ["Within", "Mon 07:12", "1 h 12 min", "1 h 12 min / 0 h"]);
  assert.match(app.row("Fuel left")![0]!, /^30 L/);
  assert.match(app.get("routes-basis").textContent!, /run-2/);
  app.steps(1);
  assert.deepEqual([app.get("routes-state").hidden, app.row("Arrive"), app.row("Fuel left"), app.row("Limits")![0]], [true, ["--", "--"], ["--", "--"], "Not knownForecast expired"]);
  assert.deepEqual([0, 1].map((side) => app.get(`compare-when-${side}`).textContent), ["Mon 06:00", "Mon 06:00"]);
  app.send({ kind: "replay" });
  app.send({ kind: "pause" });
  app.steps(2);
  assert.equal(app.get("compare-rows").children.length, 0, "a replay starts without a choice");
});

test("two routes at one time are looked along, and nothing is reported by it", () => {
  const app = open();
  app.steps(2);
  app.choose(0, 0, 0);
  app.choose(1, 0, 1);
  const before = [app.said(), app.run(), app.get("compare-rows").textContent];
  app.press("compare-inspect-0");
  assert.deepEqual([app.get("inspect-title").textContent, app.get("inspect-at").textContent, app.lanes()["Sail / Motor"], app.lanes()["Over your limits"]], ["north", "Mon 06:00 leave", "Motor, calculated", "Gusts 23 kn, limit 20"]);
  app.key("End");
  assert.equal(app.get("inspect-at").textContent, "Mon 07:00 arrive after 1 h");
  app.press("inspect-later");
  const [, second] = app.get("inspect-which").children;
  const event = second!.ownerDocument.createEvent("Event");
  event.initEvent("click", true, true);
  second!.dispatchEvent(event);
  assert.deepEqual([app.get("inspect-title").textContent, app.get("inspect-at").textContent], ["out → back", "Mon 07:00 after 1 h"]);
  assert.match(app.lanes()["Sail / Motor"]!, /^(Close|Beam|Downwind), \d+°$/);
  app.press("inspect-close");
  assert.deepEqual([app.said(), app.run(), app.get("compare-rows").textContent], before);
});

test("a stopped route is looked along only as far as it goes, without an arrival", () => {
  const app = open((file) => file.routePlanning.forecasts[0].intervals.pop());
  app.steps(2);
  app.choose(0, 0, 1);
  assert.deepEqual([app.row("Limits")![0], app.row("Arrive")![0], app.row("Distance")![0], app.row("Sail / Motor")![0]], ["Not knownNot worked out after Mon 07:00: no forecast", "--", "--", "--"]);
  app.press("compare-inspect-0");
  app.key("End");
  assert.deepEqual([app.get("inspect-at").textContent, app.get("inspect-problem").textContent], ["Mon 07:00 after 1 h", "Not worked out after Mon 07:00: no forecast"]);
});

test("no open route, a search that was cut short and a tank that is short now are all said", () => {
  const closed = open((file) => { for (const edge of file.routePlanning.corridor.edges) edge.eligibility = "blocked"; });
  closed.steps(2);
  assert.deepEqual([closed.get("routes-state").textContent, closed.get("compare-table").hidden], ["No route is open", true]);
  const cut = open((file) => file.routePlanning.corridor.edges.push(...Array.from({ length: 13 }, (_, index) => ({ ...file.routePlanning.corridor.edges[0], id: `parallel-${index}` }))));
  cut.steps(2);
  assert.match(cut.get("routes-state").textContent!, /^Not every route was looked at: there are more than 12/);
  const short = open((file) => (file.resources.fuel.reports[0].litres = 10));
  short.steps(4);
  short.choose(0, 0, 0);
  assert.equal(short.row("Fuel left")![0], "--at or below reserve now");
});

test("routes are worked out only from where the yacht lies, and the page says why", () => {
  const app = open();
  app.steps(2);
  app.send({ kind: "context", value: "underway" });
  assert.deepEqual([app.get("compare").hidden, app.get("no-passage").hidden], [true, false]);
  assert.match(app.get("no-passage").textContent!, /under way/);
});

test("a passage idea is shown as before after a scenario with routes", () => {
  const app = open();
  app.steps(2);
  app.choose(0, 0, 0);
  app.send({ kind: "scenario", index: 1 });
  { const tab = app.get("plan-kind").querySelector('[data-value="idea"]')!; const event = tab.ownerDocument.createEvent("Event"); event.initEvent("click", true, true); tab.dispatchEvent(event); }
  assert.deepEqual(["passage", "compare", "compare-route-0", "routes-info-toggle", "routes-basis", "compare-choose-0"].map((id) => app.get(id).hidden), [false, false, true, true, true, false]);
  assert.deepEqual([app.get("compare-title").textContent, app.get("compare-when-0").textContent, app.row("Distance")], ["Compare", "Tue 06:00", null]);
});
