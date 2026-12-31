import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { distribute } from "../src/distribution.js";
import { boundaryFrom, lookAlong, momentAt, runs, ticks, writeOverAt } from "../src/inspect.js";
import type { Command, Report } from "../src/link.js";
import type { PassageHour } from "../src/passage.js";
import { waveColour, windColour } from "../src/ramp.js";
import type { PassagePlan, Scenario } from "../src/scenario.js";
import { mount } from "../src/view.js";
import { sailsFor } from "../src/sailing.js";
import { supplied } from "./helpers.js";

const HOUR = 3_600_000;
const plan = structuredClone(supplied("passage-idea").passage!.plans[0]!) as PassagePlan;
type Met = PassageHour["sample"]["encounters"][number];
const met = { segmentId: plan.segments[0]!.id, windKn: 14, gustKn: 18, windAngleDeg: 90, waveM: 0.6, periodS: 6, waveAngleDeg: 100, limits: [], unknown: [] };
function passage(...stretches: [hours: number, met?: Partial<Met>][]): PassageHour {
  let now = 0;
  const encounters = stretches.map(([hours, change]) => ({ ...met, ...change, from: now, until: (now += hours * HOUR) }));
  return { departure: 0, arrival: now, sample: { encounters } } as unknown as PassageHour;
}

test("the mainsail goes away from the wind, and downwind the sails are wing on wing", () => {
  assert.deepEqual(sailsFor("Close, under 60°", 40), { main: -12, jib: -14 });
  assert.deepEqual(sailsFor("Beam, 60–120°", -90), { main: 45, jib: 40 });
  assert.deepEqual([sailsFor("Downwind, 120–180°", 150), sailsFor("Downwind, 120–180°", -150)], [{ main: -80, jib: 65 }, { main: 80, jib: -65 }]);
  assert.deepEqual([sailsFor("Motor, estimated", 20), sailsFor("Motor, planned", null)], [{ main: null, jib: null }, { main: null, jib: null }]);
  assert.equal(sailsFor(null, 90), null);
});

test("the side of the wind comes from the forecast and the heading, and is not guessed", () => {
  const heading = plan.segments[0]!.headingDeg!;
  const side = (windFromDeg: number | null, windAngleDeg: number | null) => lookAlong(passage([1, { windAngleDeg }]), plan, [{ segmentId: met.segmentId, from: 0, until: HOUR, windFromDeg, windKn: 14, gustKn: 18, waveM: 1, waveFromDeg: 0, periodS: 6 }])[0]!.windFromBowDeg;
  assert.deepEqual([side((heading + 90) % 360, 90), side((heading + 270) % 360, 90), side(null, 90), side(heading, null), side(heading, 90)], [90, -90, null, null, null]);
  assert.equal(lookAlong(passage([1]), plan)[0]!.windFromBowDeg, null);
});

test("a boundary belongs to the stretch it starts, and nothing is worked out between two", () => {
  const moments = lookAlong(passage([2, { windKn: 10 }], [1.5, { windKn: 20 }], [0.5]), plan);
  const wind = (hours: number) => momentAt(moments, hours * HOUR).windKn;
  assert.deepEqual([0, 1.99, 2, 3.49, 3.5, 4].map(wind), [10, 10, 20, 20, 14, 14]);
  const next = (hours: number, by: -1 | 1) => { const at = boundaryFrom(moments, hours * HOUR, by); return at === null ? null : at / HOUR; };
  assert.deepEqual([next(0, -1), next(0, 1), next(2, 1), next(2, -1), next(2.5, -1), next(3.5, 1), next(4, 1), next(4, -1)], [null, 2, 3.5, 0, 2, 4, null, 3.5]);
});

test("the sequence has the names and the hours of the spread", () => {
  const hour = passage([1], [2, { windKn: 3 }], [1, { windAngleDeg: null }], [1, { windAngleDeg: 150 }], [1]);
  const lane = runs(lookAlong(hour, plan), ({ sail }) => sail);
  assert.deepEqual(lane.map(({ from, until, name }) => [from / HOUR, until / HOUR, name]), [[0, 1, "Beam, 60–120°"], [1, 3, "Motor, estimated"], [3, 4, null], [4, 5, "Downwind, 120–180°"], [5, 6, "Beam, 60–120°"]]);
  for (const { name, ms } of distribute(hour, plan).sail.shares)
    assert.equal(lane.filter((run) => (run.name ?? "Not known") === name).reduce((sum, { from, until }) => sum + until - from, 0), ms, name);
});

test("a known broken limit stays when something else is missing, and a preference is no limit", () => {
  const [gust, light, odd] = lookAlong(passage([1, { gustKn: 30, windKn: null, limits: ["Gust above limit"], unknown: ["Wind"] }], [1, { limits: ["Wind outside preference"] }], [1, { gustKn: 5, unknown: ["Inconsistent gust"] }]), plan);
  assert.deepEqual([gust!.windKn, gust!.over], [null, [`Gusts 30 kn, limit ${plan.criteria.maxGustKn}`]]);
  assert.deepEqual(light!.over, []);
  assert.deepEqual([odd!.windKn, odd!.gaps], [null, ["Gusts are given below the wind"]]);
});

test("no limit is said to hold when something that has one is missing", () => {
  const said = (change: Partial<Met>) => writeOverAt(lookAlong(passage([1, change]), plan)[0]!);
  assert.equal(said({}), "No");
  assert.deepEqual([{ gustKn: null }, { waveM: null }, { periodS: null }, { gustKn: 5, unknown: ["Inconsistent gust"] }].map(said), [null, null, null, null]);
  assert.equal(said({ windKn: null }), "No", "the wind itself has no limit");
  assert.match(said({ gustKn: 30, waveM: null, limits: ["Gust above limit"] })!, /^Gusts 30 kn/);
});

test("the row of broken limits is not known in a gap, and still says what is broken before it", () => {
  const app = open("passage-idea", (scenario) => {
    // Too much gust from 07:00 to 08:00 on Tuesday, and nothing after it.
    const [gusty, until] = [scenario.start + 26 * HOUR, scenario.start + 27 * HOUR];
    for (const forecast of scenario.passage!.forecasts)
      forecast.intervals = forecast.intervals.flatMap((row) => [{ ...row, until: Math.min(row.until, gusty) }, { ...row, from: Math.max(row.from, gusty), until: Math.min(row.until, until), gustKn: 30 }].filter(({ from, until: end }) => from < end));
  });
  for (let n = 0; n < 40 && app.get("compare-when-0").textContent !== "Tue 06:00"; n += 1) app.press(app.get("compare-when-0").textContent! < "Tue 06:00" ? "compare-later-0" : "compare-earlier-0");
  assert.equal(app.get("compare-when-0").textContent, "Tue 06:00");
  app.press("compare-inspect-0");
  assert.equal(app.lanes()["Over your limits"], "No");
  app.key("ArrowRight");
  assert.match(app.lanes()["Over your limits"]!, /^Gusts 30 kn/);
  app.key("End");
  assert.equal(app.lanes()["Over your limits"], "--");
  assert.match(app.get("inspect-lanes").getAttribute("aria-valuetext")!, /Over your limits: not known/);
  assert.equal(app.get("inspect-lanes").querySelectorAll('[data-kind="over"] ~ [data-kind="unknown"]').length, 1);
});

test("the marks are on local hours and midnights, never too many", () => {
  const at = Date.UTC(2027, 5, 15, 21);
  assert.deepEqual(ticks(at, at + 72 * HOUR, 180).map(({ at: time, day }) => [(time - at) / HOUR, day]), [[0, true], [24, true], [48, true]]);
  assert.deepEqual(ticks(at - 1.5 * HOUR, at + 1.5 * HOUR, 180).map(({ at: time, day }) => [(time - at) / HOUR, day]), [[-1, false], [0, true], [1, false]]);
  for (const hours of [0.5, 3, 7, 26, 100, 336]) assert.ok(ticks(at, at + hours * HOUR, 180).length <= 6, String(hours));
});

function open(name: string, change: (scenario: Scenario) => void = () => {}) {
  const scenario = structuredClone(supplied(name)) as Scenario;
  change(scenario);
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, [scenario], { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const fire = (element: Element, type: string, more: object = {}) => { const event = document.createEvent("Event"); event.initEvent(type, true, true); Object.assign(event, more); element.dispatchEvent(event); };
  const press = (id: string) => fire(get(id), "click");
  press("page-plan");
  fire(get("plan-kind").querySelector('[data-value="idea"]')!, "click");
  return {
    get, press, send,
    key: (key: string) => fire(get("inspect-lanes"), "keydown", { key }),
    other: (side: number) => fire(get("inspect-which").children[side]!, "click"),
    steps: (count: number) => { for (let n = 0; n < count; n += 1) send({ kind: "step" }); },
    run: () => state!.run,
    at: () => get("inspect-at").textContent,
    lanes: () => Object.fromEntries([...get("inspect-lanes").querySelectorAll(".along-head")].map((head) => [head.children[0]!.textContent!.split(", limit")[0], head.children[1]!.textContent])),
    seen: () => ["compare", "departure", "headline", "details", "anchor-status"].map((id) => get(id).textContent).join("|"),
  };
}

test("both alternatives can be looked along, and going back finds everything as it was", () => {
  const app = open("passage-long");
  for (const name of ["sail", "wind"]) app.press(`compare-open-${name}`);
  app.press("compare-choose-0");
  const before = [app.seen(), app.run()];
  app.press("compare-inspect-0");
  assert.deepEqual(["inspect", "compare", "passage", "departure"].map((id) => app.get(id).hidden), [false, true, true, true]);
  assert.deepEqual([app.at(), app.get("inspect-earlier").hasAttribute("disabled")], ["Wed 16 00:00 leave", true]);
  assert.deepEqual(app.lanes(), { "Sail / Motor": "Beam, 90°", "Wind (gusts)": "14 (18) kn", Waves: "0.6 m", "Waves from": "Beam, 50°", "Wave period": "7 s" });
  // The third day has light wind for half of it.
  while (!/^6 /.test(app.lanes()["Wind (gusts)"]!)) app.press("inspect-later");
  assert.deepEqual([app.at(), app.lanes()["Sail / Motor"]], ["Fri 18 00:00 after 48 h", "Motor, estimated"]);
  app.key("ArrowLeft");
  assert.deepEqual([app.at(), app.lanes()["Sail / Motor"]], ["Thu 17 23:00 after 47 h", "Beam, 90°"]);
  app.other(1);
  assert.match(app.at()!, / after 47 h$/);
  app.key("End");
  assert.deepEqual([app.at(), app.get("inspect-later").hasAttribute("disabled")], ["Thu 24 18:00 arrive after 72 h", true]);
  app.press("inspect-close");
  assert.deepEqual([app.seen(), app.run()], before);
  assert.deepEqual(["inspect", "compare", "passage", "departure"].map((id) => app.get(id).hidden), [true, false, false, false]);
});

test("the boat has her sails set as the lane says, and none under engine or in a gap", () => {
  const app = open("passage-long");
  app.press("compare-inspect-0");
  const boat = () => app.get("inspect-lanes").querySelector(".water .yacht") as unknown as SVGElement;
  const sails = () => [...boat().querySelectorAll(".sail")].map((sail) => (sail as SVGElement).dataset.set);
  assert.deepEqual([boat().dataset.known, sails(), boat().dataset.motor], ["true", ["true", "true"], "false"]);
  assert.deepEqual([...app.get("inspect-lanes").querySelectorAll('[data-kind="leg"]')].map((leg) => leg.textContent), ["Beam", "Motor", "Beam"]);
  for (let hour = 0; hour < 48; hour += 1) app.key("ArrowRight");
  assert.deepEqual([app.lanes()["Sail / Motor"], sails(), boat().dataset.motor], ["Motor, estimated", ["false", "false"], "true"]);
});

test("the bars have the colours of the shared scales", () => {
  const app = open("passage-long");
  app.press("compare-inspect-0");
  const colours = new Set([...app.get("inspect-lanes").querySelectorAll('[data-kind="magnitude"],[data-kind="peak"]')].map((bar) => (bar as HTMLElement).style.getPropertyValue("background-color")));
  assert.deepEqual([...colours].sort(), [windColour(14), windColour(18), windColour(6), windColour(8), waveColour(0.6), waveColour(0.3)].sort());
});

test("a new forecast keeps the time and changes its lanes, an expired one leaves none, and a replay starts again", () => {
  const app = open("passage-idea");
  app.press("compare-inspect-0");
  assert.equal(app.lanes()["Over your limits"], undefined);
  app.steps(5);
  assert.deepEqual([app.at(), app.lanes()["Over your limits"], app.lanes()["Wind (gusts)"]], ["Tue 06:00 leave", "Gusts 27 kn, limit 22. Waves 1.1 m, limit 1", "20 (27) kn"]);
  app.steps(6);
  assert.deepEqual([app.get("inspect").hidden, app.get("inspect-body").hidden, app.get("inspect-problem").textContent], [false, true, "Forecast expired"]);
  app.send({ kind: "replay" });
  app.send({ kind: "pause" });
  assert.deepEqual([app.get("inspect").hidden, app.get("compare").hidden], [true, false]);
});

test("a gap is striped and said, never calm", () => {
  const app = open("passage-idea", (scenario) => {
    // Nothing from 08:00 on Tuesday.
    const until = scenario.start + 27 * HOUR;
    for (const forecast of scenario.passage!.forecasts) forecast.intervals = forecast.intervals.flatMap((row) => (row.from >= until ? [] : [{ ...row, until: Math.min(row.until, until) }]));
  });
  for (let n = 0; n < 40 && app.get("compare-when-0").textContent !== "Tue 06:00"; n += 1) app.press(app.get("compare-when-0").textContent! < "Tue 06:00" ? "compare-later-0" : "compare-earlier-0");
  assert.equal(app.get("compare-when-0").textContent, "Tue 06:00");
  app.press("compare-inspect-0");
  app.key("End");
  assert.deepEqual([app.lanes()["Wind (gusts)"], app.lanes().Waves, app.lanes()["Sail / Motor"], app.get("inspect-gaps").textContent], ["--", "--", "--", "No forecast for this time"]);
  assert.ok(app.get("inspect-lanes").querySelectorAll('[data-kind="unknown"]').length >= 5);
  assert.equal((app.get("inspect-lanes").querySelector(".water .yacht") as unknown as SVGElement).dataset.known, "false", "no boat where nothing is known");
  assert.match(app.get("inspect-lanes").getAttribute("aria-valuetext")!, /Waves, limit 1: not known/);
});
