import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import type { Moment } from "../src/inspect.js";
import type { Command } from "../src/link.js";
import { apparentWind, eventsOf, lightOf, nameOf, phaseAt, phasesOf, stepFor, stopsOf, writeLight, type Leg } from "../src/sail-plan.js";
import { parseScenario, type Scenario } from "../src/scenario.js";
import { SAILING_LIGHT } from "../src/trial.js";
import { mount } from "../src/view.js";
import { scenarioText, supplied } from "./helpers.js";

const HOUR = 3_600_000;
const BEAM = "Beam, 60–120°", CLOSE = "Close, under 60°", DOWN = "Downwind, 120–180°", MOTOR = "Motor, calculated";
const base: Moment = { from: 0, until: 0, sail: BEAM, windAngleDeg: 90, windFromBowDeg: 90, windKn: 12, gustKn: 15, waveM: 1, waveSide: null, waveAngleDeg: 40, periodS: 6, over: [], gaps: [] };
const way = (...stretches: [hours: number, change?: Partial<Moment>][]): Moment[] => {
  let now = 0;
  return stretches.map(([hours, change]) => ({ ...base, ...change, from: now, until: (now += hours * HOUR) }));
};
const leg = (from: number, until: number, change: Partial<Leg> = {}): Leg => ({ from: from * HOUR, until: until * HOUR, headingDeg: 90, courseDeg: 90, stwKn: 6, sogKn: 6, windFromDeg: 180, waveFromDeg: 180, ...change });
const titles = (moments: Moment[], legs: Leg[] = [], arrives = true) => eventsOf(moments, legs, arrives).map(({ at, title }) => `${at / HOUR} ${title}`);

test("a phase is as long as she goes the same way, and together they are the passage", () => {
  const moments = way([1], [2, { windKn: 14 }], [1, { sail: MOTOR, windFromBowDeg: 5 }], [1, { sail: MOTOR, windFromBowDeg: -5 }], [3, { sail: null, windFromBowDeg: null }], [1, { windFromBowDeg: -90 }]);
  const phases = phasesOf(moments);
  assert.deepEqual(phases.map((phase) => [phase.from / HOUR, phase.until / HOUR, nameOf(phase)]), [[0, 3, "Beam, starboard tack"], [3, 5, "Motor"], [5, 8, "Not known"], [8, 9, "Beam, port tack"]]);
  assert.equal(phases.reduce((sum, { from, until }) => sum + until - from, 0), 9 * HOUR);
  assert.deepEqual([0, 2.9, 3, 9].map((hour) => phaseAt(phases, hour * HOUR)), [0, 0, 1, 3]);
});

test("time that nobody worked out is a phase of its own and never joined over", () => {
  const moments = [...way([1]), { ...base, from: 3 * HOUR, until: 4 * HOUR }];
  const phases = phasesOf(moments);
  assert.deepEqual(phases.map((phase) => [phase.from / HOUR, phase.until / HOUR, phase.mode, phase.moments.length]), [[0, 1, "sail", 1], [1, 3, null, 0], [3, 4, "sail", 1]]);
  assert.deepEqual(titles(moments), ["0 Leave", "1 Not known from here", "3 Known again", "4 Arrive"]);
});

test("a tack or a gybe is her own turn and never only a shift of the wind", () => {
  // The wind stays from the south, and she turns under it.
  const turn = (a: number, b: number, sail = CLOSE) => titles(way([1, { sail, windFromBowDeg: a }], [1, { sail, windFromBowDeg: b }]), [leg(0, 1, { headingDeg: (540 - a) % 360 }), leg(1, 2, { headingDeg: (540 - b) % 360 })])[1];
  const shift = (a: number, b: number, sail = CLOSE) => eventsOf(way([1, { sail, windFromBowDeg: a }], [1, { sail, windFromBowDeg: b }]), [leg(0, 1, { headingDeg: 0, windFromDeg: (a + 360) % 360 }), leg(1, 2, { headingDeg: 0, windFromDeg: (b + 360) % 360 })], true)[1]!;
  for (const [a, b] of [[45, -45], [150, -150]] as const) assert.deepEqual([shift(a, b).title, shift(a, b).kind], ["Wind from other side", "weather"], "at the same heading there is nothing for the crew to do");
  assert.equal(titles(way([1, { sail: CLOSE, windFromBowDeg: 45 }], [1, { sail: CLOSE, windFromBowDeg: -45 }]))[1], "1 Wind from other side", "nor without headings");
  assert.equal(turn(45, -45), "1 Tack");
  assert.equal(turn(-150, 150, DOWN), "1 Gybe");
  for (const [a, b] of [[90, -90], [45, -130], [175, -175], [5, -5]] as const) assert.equal(turn(a, b), "1 Wind from other side");
  assert.equal(turn(45, 50), "2 Arrive", "the same side is no event");
  assert.deepEqual(titles(way([1, { sail: MOTOR, windFromBowDeg: 45 }], [1, { sail: MOTOR, windFromBowDeg: -45 }])), ["0 Leave", "2 Arrive"], "nor is it a manoeuvre under engine");
  // A bend of the course alone is a new course and nothing more.
  assert.deepEqual(titles(way([1], [1]), [leg(0, 1), leg(1, 2, { courseDeg: 120, headingDeg: 120 })]), ["0 Leave", "1 Course 120°", "2 Arrive"]);
});

test("an event says all that changes there, and a new stretch with nothing new is none", () => {
  const moments = way([1], [1], [1, { sail: MOTOR, windKn: 8, gustKn: null, waveM: null }]);
  const [, engine, end] = eventsOf(moments, [leg(0, 1), leg(1, 2), leg(2, 3, { windFromDeg: 90 })], false);
  assert.deepEqual(engine, { at: 2 * HOUR, kind: "engine", title: "Engine on", details: ["Engine on", "Wind 8 kn from E", "Waves not known"] });
  assert.equal(end!.title, "Worked out to here", "no arrival where there is none");
  assert.doesNotMatch(JSON.stringify(eventsOf(moments, [], true)), /reef|genoa|sail change/i);
});

test("apparent wind is the wind and her own way together", () => {
  const felt = (wind: number | null, change: Partial<Leg> = {}) => apparentWind(wind, leg(0, 1, change));
  // North at 10 kn, and she goes east at 6.
  const beam = felt(10, { windFromDeg: 0 })!;
  assert.ok(Math.abs(beam.kn - Math.hypot(10, 6)) < 1e-9 && Math.abs(beam.deg! + (Math.atan2(10, 6) * 180) / Math.PI) < 1e-9, "forward of the true wind, to port");
  assert.ok(Math.abs(felt(10, { windFromDeg: 90 })!.kn - 16) < 1e-9 && Math.abs(felt(10, { windFromDeg: 270 })!.kn - 4) < 1e-9);
  assert.equal(felt(6, { windFromDeg: 270 })!.deg, null, "no direction without any wind");
  assert.deepEqual([felt(null), felt(10, { windFromDeg: null }), apparentWind(10, null)], [null, null, null]);
});

test("light is cut where it changes, and is not known without daylight times", () => {
  const [day] = SAILING_LIGHT.days;
  const parts = lightOf(day!.until - HOUR, day!.until + 2 * HOUR, SAILING_LIGHT);
  assert.deepEqual(parts.map(({ kind, from, until }) => [kind, (until - from) / HOUR]), [["light", 1], ["dark", 2]]);
  assert.equal(writeLight(parts), "Daylight, then night");
  assert.equal(writeLight(lightOf(SAILING_LIGHT.until, SAILING_LIGHT.until + HOUR, SAILING_LIGHT)), "Daylight not known");
  assert.equal(writeLight(lightOf(0, HOUR, null)), "Daylight not known");
});

test("the time rests on steps of the yacht's clock, every event, the start and the end", () => {
  assert.deepEqual([2, 6, 30, 72].map((hours) => stepFor(hours * HOUR) / 60_000), [5, 10, 60, 60]);
  const at = 90 * 60_000 + 7;
  const stops = stopsOf(0, 40 * HOUR, [{ at, kind: "course", title: "", details: [] }], 30);
  assert.deepEqual(stops.slice(0, 4), [0, HOUR / 2, at - 7, at], "on the full hour half an hour ahead of UTC");
  assert.equal(stops.at(-1), 40 * HOUR);
});

const until = async (ready: () => boolean) => { for (let n = 0; n < 600; n += 1) { if (ready()) return; await new Promise((resolve) => setTimeout(resolve, 10)); } assert.fail("it never came"); };
function open(scenario: Scenario, more: object = {}) {
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  mount(document, [scenario], { send: () => {}, listen: (hear) => (send = hear) }, () => {}, more);
  const get = (id: string) => document.getElementById(id)!;
  const fire = (element: Element, type: string, extra: object = {}) => { const event = document.createEvent("Event"); event.initEvent(type, true, true); Object.assign(event, extra); element.dispatchEvent(event); };
  fire(get("page-plan"), "click");
  return { document, get, fire, send: (command: Command) => send(command), press: (id: string) => fire(get(id), "click"), text: (id: string) => get(id).textContent!, cards: () => [...get("inspect-phases").children] as HTMLElement[], figure: (name: string) => [...get("inspect-figures").children].find((line) => line.children[0]!.textContent === name)!.children[1]!.textContent!, active: () => [...get("inspect-phases").children].findIndex((card) => card.getAttribute("aria-pressed") === "true") };
}
async function study() {
  const file = parseScenario(scenarioText("ionian-study"));
  if (!file.ok) throw new Error();
  const app = open(file.scenario);
  for (let n = 0; n < 2; n += 1) app.send({ kind: "step" });
  const tab = app.get("plan-kind").querySelector('[data-value="routes"]')!;
  app.fire(tab, "click");
  await until(() => !/Working/.test(app.text("routes-state") + app.text("compare-rows")) && app.get("compare-route-0").querySelectorAll("optgroup option").length > 0);
  const select = app.get("compare-route-0"), option = select.querySelector("optgroup option") as HTMLOptionElement;
  for (const each of select.querySelectorAll("option")) (each as HTMLOptionElement).selected = false;
  option.selected = true;
  app.fire(select, "change");
  app.press("view-simulate");
  return app;
}

test("one time moves the phases, the detail, the strip and the yacht, and Compare finds the same passage", async () => {
  const app = await study();
  assert.deepEqual([app.get("inspect").hidden, app.get("inspect-frame").hidden, app.active()], [false, false, 0]);
  assert.equal(app.get("inspect-chart").querySelectorAll(".way-part").length > 0, true, "the way is in the colours of how she goes");
  assert.equal(app.figure("Sails set"), "Not known");
  assert.match(app.figure("Apparent wind"), /^\d+ kn\d+° (port|starboard|ahead)/);
  assert.match(app.text("inspect-phase-note"), /^Phase 1 of \d+ · .*Daylight not known$/);
  const start = app.text("inspect-at"), boat = () => app.get("inspect-chart").querySelector(".on-chart")!.getAttribute("transform");
  const first = boat();
  app.fire(app.get("inspect-strip"), "keydown", { key: "End" });
  assert.match(app.text("inspect-at"), / arrive after /);
  assert.notEqual(boat(), first);
  assert.equal(app.active(), app.cards().length - 1);
  app.fire(app.cards()[0]!, "click");
  assert.deepEqual([app.text("inspect-at"), boat()], [start, first]);
  app.press("inspect-later");
  const [title, there] = [app.text("inspect-title"), app.text("inspect-at")];
  app.press("view-compare");
  assert.equal(app.get("compare").hidden, false);
  app.press("view-simulate");
  assert.deepEqual([app.text("inspect-title"), app.text("inspect-at")], [title, there], "the same candidate at the same time");
});

test("play goes on in steps, stops for a hand and at the arrival, and does not begin again by itself", async (t) => {
  const app = await study();
  const asked = t.mock.method(globalThis, "fetch", () => Promise.reject(new Error("nothing may be asked for")));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const playing = () => app.get("inspect-play").getAttribute("aria-label") === "Pause";
  app.press("inspect-play");
  const start = app.text("inspect-at");
  t.mock.timers.tick(500);
  assert.ok(playing() && app.text("inspect-at") !== start);
  app.fire(app.cards()[0]!, "click");
  assert.deepEqual([playing(), app.text("inspect-at")], [false, start], "a phase that is chosen stops it");
  app.press("inspect-play");
  for (let n = 0; n < 80; n += 1) t.mock.timers.tick(500);
  const end = app.text("inspect-at");
  assert.deepEqual([playing(), / arrive after /.test(end)], [false, true]);
  t.mock.timers.tick(5000);
  assert.equal(app.text("inspect-at"), end);
  assert.equal(asked.mock.callCount(), 0);
});

test("without a route on the coastline there is no map, and the sail plan is there all the same", () => {
  const app = open(structuredClone(supplied("passage-long")) as Scenario);
  app.fire(app.get("plan-kind").querySelector('[data-value="idea"]')!, "click");
  app.press("view-simulate");
  assert.equal(app.get("inspect-frame").hidden, true);
  assert.deepEqual(app.cards().map((card) => card.querySelector("b")!.textContent), ["Beam", "Motor", "Beam"]);
  assert.deepEqual(["Apparent wind", "Boat speed", "Heading"].map(app.figure), ["Not known", "Not known", "Not known"]);
});
