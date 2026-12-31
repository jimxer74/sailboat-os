import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { readDraft, textsOf, writePlace, timesOfOrdered } from "../src/explore.js";
import type { Command, Report } from "../src/link.js";
import { waypointSession, practiceDraft } from "../src/passage-draft/index.js";
import { area, boxOf, project } from "../src/study.js";
import { exactly, readLocal, writeLocal } from "../src/format.js";
import { flexible, timingSession } from "../src/passage-timing/index.js";
import { FLEXIBLE, fromFullHour, labelTimes, readTimes } from "../src/timing.js";
import { evidenceOf } from "../src/run.js";
import { mount } from "../src/view.js";
import { alternativesOf } from "../src/alternatives.js";
import type { Scenario } from "../src/scenario.js";
import type { DepartureMark } from "../src/timing.js";
import { TRIAL, trialOf } from "../src/trial.js";
import { readRoute, writeRoute } from "../src/kept-route.js";
import { scenarioText, supplied } from "./helpers.js";

const HOUR = 3_600_000;
const [FROM, TO] = [[20.075, 39.2], [20.285, 39.2]] as const;
const START = supplied("settled-anchorage").start;

test("a place is written as a GPS shows it", () => {
  assert.equal(writePlace([20.075, 39.2]), "39°12.000′N 020°04.500′E");
});
/** The latitude first, as in the names of the places below. */
const readPlace = (text: string): [number, number] => { const [lat, lon] = text.split(" ").map(Number); return [lon!, lat!]; };

test("the untouched form is the practice draft, and what is wrong is said and not filled in", () => {
  const read = (change = {}, ends: readonly [readonly [number, number], readonly [number, number]] = [FROM, TO]) => readDraft(START, ends, { ...textsOf(START), ...change });
  const draft = read().draft!;
  const practice = practiceDraft(START);
  assert.deepEqual({ ...draft, departures: 0 }, { ...practice, departures: 0 });
  assert.deepEqual([read({ current: "" }).draft!.current, read({ motor: "" }).draft!.propulsion], [null, { kind: "sail-only" }]);
  assert.equal(read({ wave: "1,5" }).draft!.criteria.maxWaveM, 1.5);
  for (const [change, field, text] of [
    [{ gust: "" }, "gust", /0 to 250 kn/], [{ gust: "-3" }, "gust", /0 to/],
    [{ motor: "12" }, "motor", /2 to 10 kn/], [{ "wind-min": "19", "wind-max": "9" }, "wind-max", /at least 19/],
  ] as const) {
    const { draft: none, problem } = read(change);
    assert.equal(none, null);
    assert.equal(problem!.field, field);
    assert.match(problem!.text, text);
  }
  for (const [ends, text] of [[[FROM, [20, 38]], /Point 2 is outside the known coastline/], [[FROM, FROM], /less than 100 m apart/]] as const) {
    const { draft: none, problem } = read({}, ends);
    assert.deepEqual([none, problem!.field], [null, null]);
    assert.match(problem!.text, text);
  }
});

test("times are read on the yacht's clock, each by itself, and two that cannot both be kept are said", () => {
  assert.equal(readLocal("2026-07-06T09:00", 180), Date.UTC(2026, 6, 6, 6));
  assert.equal(writeLocal(Date.UTC(2026, 6, 6, 22), 180), "2026-07-07T01:00");
  for (const text of ["", "2026-07-06", "2026-07-06T9:00", "2026-13-06T09:00"]) assert.ok(Number.isNaN(readLocal(text, 0)), text);
  assert.deepEqual(readTimes(FLEXIBLE, 180), { constraints: flexible, problem: null });
  const [six, nine] = ["2026-07-06T06:00", "2026-07-06T09:00"];
  assert.deepEqual(readTimes({ ...FLEXIBLE, arrival: nine }, 0).constraints, { ...flexible, latestArrival: Date.UTC(2026, 6, 6, 9) });
  for (const [texts, field, text] of [[{ earliest: nine, latest: six }, "latest", /Before the earliest/], [{ earliest: nine, arrival: six }, "arrival", /Before the earliest/], [{ latest: "?" }, "latest", /Not a whole date/]] as const) {
    const { constraints, problem } = readTimes({ ...FLEXIBLE, ...texts }, 0);
    assert.deepEqual([constraints, problem!.field], [null, field]);
    assert.match(problem!.text, text);
  }
  const [now, day] = [Date.UTC(2026, 6, 6, 4), "2026-07-07T18:00"];
  const say = (texts: object, at = now) => { const { first, last } = labelTimes({ ...FLEXIBLE, ...texts }, at, 0); return [first, last].map((label) => label && (label.wrong ? "! " : "") + label.lines.join(" / ")); };
  assert.deepEqual(say({}), [null, null]);
  assert.deepEqual(say({ earliest: six, latest: nine, arrival: day }), ["Leave 6 Jul / 06:00 to 09:00", "Arrive by / 7 Jul 18:00"]);
  assert.deepEqual([say({ earliest: six })[0], say({ latest: six })[0], say({ earliest: six, latest: six })[0], say({ earliest: six, latest: day })[0]], ["Leave from / 6 Jul 06:00", "Leave by / 6 Jul 06:00", "Leave 6 Jul / 06:00", "Leave 6 Jul 06:00 / to 7 Jul 18:00"]);
  assert.deepEqual([say({ earliest: nine, latest: six })[0], say({ earliest: nine, arrival: six })[1], say({ latest: "?" })[0]], ["! Leave 6 Jul / 09:00 to 06:00", "! Arrive by / 6 Jul 06:00", "! Leave by / ?"]);
  assert.deepEqual([say({ earliest: six }, now + 9 * HOUR)[0], say({ latest: six }, now + 9 * HOUR)[0]], ["Leave from / 6 Jul 06:00", "! Leave by / 6 Jul 06:00"], "an earliest departure that has gone by is no trouble");
  assert.equal(say({ arrival: "2027-01-02T10:00" })[1], "Arrive by / 2 Jan 2027 10:00", "another year is said");
});

const until = async (ready: () => boolean) => {
  for (let n = 0; n < 400; n += 1) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("it never came");
};
/** What a browser keeps. Each app that is opened has its own, unless it is given one that was used before. */
type Store = { kept: Map<string, string>; refuse: boolean };
const store = (): Store => ({ kept: new Map(), refuse: false });
function open(name: string, practiceWeather = true, browser = store(), more: Scenario[] = []) {
  const write = (action: () => void) => { if (browser.refuse) throw new Error("full"); action(); };
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: (key: string) => browser.kept.get(key) ?? null, setItem: (key: string, value: string) => write(() => browser.kept.set(key, value)), removeItem: (key: string) => write(() => browser.kept.delete(key)) }, configurable: true });
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, [supplied(name), supplied("passage-idea"), ...more], { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {}, { practiceWeather, trial: TRIAL });
  const get = (id: string) => document.getElementById(id)!;
  const fire = (element: Element, type: string, more: object = {}) => { const event = document.createEvent("Event"); event.initEvent(type, true, true); Object.assign(event, more); element.dispatchEvent(event); };
  fire(get("page-plan"), "click");
  const app = {
    get, send,
    text: (id: string) => get(id).textContent!,
    press: (id: string) => fire(get(id), "click"),
    tab: (label: string) => fire([...get("plan-kind").children].find((button) => button.textContent === label)!, "click"),
    middle: () => { get("explore-map").getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect; fire(get("explore-add"), "click"); },
    /** Puts a point at a place, or the one that is open, so that no test has to wait for a hold. The button takes the middle of the map, which is said to be there. */
    put: (place: string) => {
      const [known, [x, y], [, , width, height]] = [boxOf(area), project(readPlace(place)), get("explore-map").querySelector("svg")!.getAttribute("viewBox")!.split(" ").map(Number)] as [ReturnType<typeof boxOf>, readonly [number, number], number[]];
      const [[west, south], [east, north]] = [known[0]!, known[2]!];
      const scale = (width! - 12) / (east - west);
      const [left, top] = [(((x - (west + east) / 2) * scale) / width! + 0.5) * 100, (0.5 - ((y - (south + north) / 2) * scale) / height!) * 100];
      let asked = 0;
      get("explore-map").getBoundingClientRect = () => (asked++ ? { left: 0, top: 0, width: 100, height: 100 } : { left, top, width: 0, height: 0 }) as DOMRect;
      fire(get("explore-add"), "click");
    },
    add: (place: string) => app.put(place),
    move: (index: number, place: string) => { app.tap(index); app.put(place); },
    /** On the still map, which the tests have, points are tapped where they are. */
    tap: (index: number) => { const mark = get("explore-map").querySelectorAll(".end-mark")[index]!; const [x, y] = mark.getAttribute("transform")!.match(/-?[\d.]+/g)!.map(Number); const box = get("explore-map").querySelector("svg")!.getAttribute("viewBox")!.split(" ").map(Number); fire(get("explore-map"), "click", { clientX: ((x! - box[0]!) / box[2]!) * 100, clientY: ((y! - box[1]!) / box[3]!) * 100 }); },
    count: () => get("explore-map").querySelectorAll(".end-mark").length,
    names: () => [...get("explore-map").querySelectorAll(".end-mark text")].map((name) => name.textContent),
    /** The times that the open point has. Null when no point is open. */
    fields: () => (get("explore-point").hidden ? null : ["earliest", "latest", "arrival"].filter((field) => !get(`time-${field}-row`).hidden)),
    line: () => get("explore-map").querySelector(".route")?.getAttribute("d") ?? null,
    ready: () => until(() => get("explore-map").querySelector("svg") !== null),
    draw: async (...places: string[]) => { await app.ready(); for (const place of places) app.add(place); await app.settle(); },
    /** Hours from the start of the scenario, on the yacht's clock. */
    time: (field: string, hours: number | null) => { const { start, utcOffsetMinutes } = state!.run.scenario; (get(`time-${field}`) as HTMLInputElement).value = hours === null ? "" : writeLocal(start + hours * HOUR, utcOffsetMinutes); fire(get(`time-${field}`), "change"); },
    marks: (kind?: string) => [...get("timeline-strip").querySelectorAll(".mark")].filter((mark) => !kind || (mark as HTMLElement).dataset.kind === kind).length,
    key: (key: string) => fire(get("timeline-strip"), "keydown", { key }),
    settle: () => until(() => get("explore").getAttribute("aria-busy") !== "true" && !/Working/.test(app.text("explore-state") + (get("compare").hidden ? "" : app.text("routes-state") + app.text("compare-rows")))),
    choose: (side: number, entry: number) => {
      const select = get(`compare-route-${side}`);
      const option = select.querySelectorAll("optgroup option")[entry] as HTMLOptionElement;
      for (const each of select.querySelectorAll("option")) each.selected = false;
      option.selected = true;
      fire(select, "change");
    },
    row: (label: string) => { const line = [...get("compare-rows").children].find((row) => row.children[0]!.textContent === label); return line ? [...line.children].slice(1).map((cell) => cell.textContent) : null; },
    run: () => state!.run,
    said: () => ["headline", "details", "anchor-status", "standing"].map(app.text).join("|"),
  };
  return app;
}

const [WEST, EAST] = ["39.2 20.075", "39.2 20.285"];

test("two points are a route, which is worked out by itself, compared, looked along and changed, and nothing is reported", async () => {
  const app = open("settled-anchorage");
  const before = [app.said(), app.run()];
  await app.ready();
  assert.deepEqual([app.get("compare").hidden, app.get("no-passage").hidden, app.text("explore-state"), app.get("explore-undo").hidden], [true, true, "", true]);
  assert.equal(app.get("explore-form").querySelectorAll('[type="submit"]').length, 0, "nothing to press for it");
  await app.draw(WEST);
  assert.deepEqual([app.text("explore-state"), app.line(), app.get("compare").hidden], ["", null, true], "one point is not a route");
  await app.draw(EAST);
  assert.match(app.text("explore-state"), /^[\d.]+ NM · shortest of \d+ ways$/);
  assert.ok(app.line()!.split("L").length > 2, "the way goes round the land and not straight across it");
  assert.equal(app.get("compare").hidden, true, "nothing to compare before one is chosen");
  assert.equal(app.get("compare-rows").children.length, 0, "nothing is chosen for the crew");
  app.choose(0, 0);
  app.choose(1, 1);

  // The same figures as the calculation gives by itself.
  const run = app.run();
  const { draft } = readDraft(run.scenario.start, [readPlace(WEST), readPlace(EAST)], textsOf(run.scenario.start));
  const view = (await timingSession().calculate({ evidence: evidenceOf(run), rules: { staleAfterMs: 600_000, waterSoonMs: HOUR, endsAt: run.scenario.end }, draft: draft! })).study!;
  assert.deepEqual(app.row("Distance"), view.samples.slice(0, 2).map(({ estimate }) => `${Number(estimate!.distanceNm.toFixed(1))} NM`));
  assert.equal(app.text("explore-state").split(" · ")[0], app.row("Distance")![0], "the map shows the one that is chosen");

  app.press("compare-inspect-0");
  assert.deepEqual([app.get("explore").hidden, app.get("inspect-chart").hidden], [true, false]);
  assert.doesNotMatch(app.text("inspect-basis") + app.text("routes-info"), /draft-|practice-1/);
  app.press("inspect-close");

  app.move(1, "39.23 20.06");
  assert.deepEqual([app.get("compare").hidden, app.line()], [true, null], "what was worked out goes at once");
  app.move(0, "39.23 20.03");
  await app.settle();
  assert.equal(app.get("compare-rows").children.length, 0, "routes between other places are not kept");
  app.choose(0, 0);
  const kept = app.row("Distance")![0];
  app.time("latest", 20);
  await app.settle();
  assert.equal(app.row("Distance")![0], kept, "the same route at the same time stays chosen");
  app.press("page-stay");
  assert.deepEqual([app.said(), app.run()], before);
});

test("a point is moved, removed, cleared and brought back", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST);
  const line = app.line();
  app.tap(1);
  assert.deepEqual([app.get("explore-point").hidden, app.text("explore-point-name"), app.text("explore-state")], [false, "2", app.text("explore-state")]);
  assert.equal(app.text("explore-point-at"), writePlace(readPlace(EAST)), "to read, and not to write");
  app.press("explore-add");
  await app.settle();
  assert.deepEqual([app.count(), app.get("explore-point").hidden], [2, true], "it moved, and is let go");
  app.press("explore-undo");
  await app.settle();
  assert.equal(app.line(), line, "as it was");
  app.tap(0);
  app.press("explore-point-remove");
  assert.deepEqual([app.count(), app.line(), app.text("explore-state")], [1, null, ""]);
  app.press("explore-undo");
  app.press("explore-clear");
  assert.deepEqual([app.count(), app.get("explore-clear").hidden], [0, true]);
  app.press("explore-undo");
  await app.settle();
  assert.equal(app.line(), line);
});

test("the times are at the first and the last point, and nothing opens by itself", async () => {
  const app = open("settled-anchorage", false);
  await app.ready();
  app.add(WEST);
  assert.deepEqual([app.count(), app.fields()], [1, null], "nothing is in the way of the next hold");
  app.tap(0);
  assert.deepEqual(app.fields(), ["earliest", "latest"]);
  app.tap(0);
  app.add(EAST);
  app.tap(1);
  assert.deepEqual([app.count(), app.fields()], [2, ["arrival"]]);
  app.time("arrival", 30);
  await app.settle();
  assert.deepEqual(app.names(), ["1", "2"], "an open point has it in its panel");
  assert.equal(app.get("time-arrival").getAttribute("min"), "2027-06-14T07:00", "the picker starts at the yacht's time");
  app.tap(1);
  app.add("39.25 20.09");
  assert.equal(app.count(), 3);
  assert.deepEqual([app.names()[1], app.names()[2]!.replace(/\d\d:/, "")], ["2", "3 · Arrive by 15 Jun 00"], "the arrival goes with where she goes");
  app.tap(1);
  assert.deepEqual(app.fields(), [], "a point on the way has no times");
  app.tap(0);
  app.time("earliest", 8);
  app.time("latest", 6);
  assert.deepEqual(app.fields(), ["earliest", "latest"], "setting a time leaves the point open");
  assert.equal(app.get("time-arrival").getAttribute("min"), "2027-06-14T15:00");
  app.tap(0);
  assert.equal(app.fields(), null);
  assert.equal(app.names()[0], "1 · ! Leave 14 Jun 15:00 to 13:00");
  app.press("explore-clear");
  assert.equal((app.get("time-earliest") as HTMLInputElement).value, "", "the times go with the route");
  app.press("explore-undo");
  assert.deepEqual([app.count(), app.names()[0]], [3, "1 · ! Leave 14 Jun 15:00 to 13:00"], "and come back with it");
});

test("three points and more are one whole route in their order, with its time, and no comparison", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.23 20.03", "39.23 20.06", "39.23 20.09");
  assert.match(app.text("explore-state"), /^2\.8 NM$/);
  assert.match(app.text("timeline-search"), / · 1 not wholly known · /);
  assert.equal(app.get("compare").hidden, true);
  assert.match(app.text("explore-info"), /Water and fuel .* only between two points/);
  const points = [[20.03, 39.23], [20.06, 39.23], [20.09, 39.23]] as const;
  const run = app.run();
  const { draft } = readDraft(run.scenario.start, points, textsOf(run.scenario.start));
  const { candidates } = await timingSession().calculate({ evidence: evidenceOf(run), rules: { staleAfterMs: 600_000, waterSoonMs: HOUR, endsAt: run.scenario.end }, draft: draft!, points });
  const spans = candidates.flatMap(({ arrival, departure }) => (arrival === null ? [] : [arrival - departure]));
  assert.ok(app.text("alternatives").includes(exactly(Math.min(...spans))), "the calculated time");

  const line = app.line();
  app.add("39.25 20.09");
  assert.equal(app.line(), null, "what was worked out goes at once");
  await app.settle();
  assert.ok(app.line()!.startsWith(line!), "a further point comes after the others");
  app.press("explore-undo");
  await app.settle();
  assert.equal(app.line(), line);
  app.send({ kind: "step" });
  assert.equal(app.line(), line, "the way stays while its times are worked out again");
  await app.settle();
  assert.match(app.text("explore-state"), /^2\.8 NM$/);
});

test("where a longer route fails it is said by number, and no part of it is drawn", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, "39.2 20.17", EAST);
  assert.deepEqual([app.line(), app.text("explore-state")], [null, "Point 2 is on land or too close to it"]);
  app.move(1, "38 20");
  assert.match(app.text("explore-state"), /Point 2 is outside the known coastline/);
  app.press("explore-undo");
  app.move(1, EAST);
  assert.match(app.text("explore-state"), /Points 2 and 3 are less than 100 m apart/);
  assert.equal(app.line(), null);
});

test("every limit that a longer route breaks at any time is said, with the worst figure", async () => {
  const now = START;
  const draft = { ...practiceDraft(now), departures: [2, 4, 6].map((hours) => now + hours * HOUR) };
  const found = await waypointSession().calculate([[20.03, 39.23], [20.06, 39.23], [20.09, 39.23]], 150, { now, draft });
  const change = (...changes: { gustKn?: number; waveM?: number; limits: string[]; stop?: boolean }[]) => ({ ...found, comparison: { ...found.comparison!, samples: found.comparison!.samples.map((sample, index) => {
    const { stop, ...values } = changes[index]!;
    return { ...sample, limits: values.limits, steps: sample.steps.map((step) => ({ ...step, ...values })), ...(stop ? { estimate: null, failure: { ...sample.failure, reason: "forecast-gap" } } : {}) };
  }) } }) as unknown as typeof found;
  const [gust, wave] = ["Gust above limit", "Wave height above limit"];
  const said = (...changes: Parameters<typeof change>) => timesOfOrdered(change(...changes)).slice(1);
  assert.deepEqual(said({ limits: [] }, { limits: [] }, { limits: [] }), []);
  assert.deepEqual(said({ gustKn: 23, limits: [gust] }, { gustKn: 31, limits: [gust] }, { waveM: 2.7, limits: [wave] }), ["Gusts 31 kn, limit 20, Waves 2.7 m, limit 2"], "not only those of the first departure");
  assert.deepEqual(said({ limits: [] }, { limits: [] }, { waveM: 2.7, limits: [wave] }), ["Waves 2.7 m, limit 2, at 1 of 3 departures"]);
  assert.deepEqual(said({ limits: [] }, { limits: [] }, { gustKn: 31, limits: [gust], stop: true }), ["Gusts 31 kn, limit 20, at 1 of 3 departures", "no time for 1 of 3 departures: no forecast"], "also from a route that stopped on the way");
  assert.deepEqual(timesOfOrdered(change(...[1, 2, 3].map(() => ({ gustKn: 31, limits: [gust], stop: true })))), ["time not worked out: no forecast", "Gusts 31 kn, limit 20"]);
});

test("departures that give no time are counted beside the times of the others", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.23 20.03", "39.23 20.06", "39.23 20.09");
  assert.match(app.text("explore-state"), /^2\.8 NM$/);
  assert.match(app.text("timeline-search"), / · \d+ not wholly known · /);
});

test("limits that a longer route breaks are said, and eight points are the most", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST, WEST);
  assert.match(app.text("explore-state"), /^21\.9 NM · time not worked out: it ends where it starts$/, "there and back again is a way too");
  assert.ok(app.line());
  app.add(EAST);
  await app.settle();
  assert.match(app.text("explore-state"), /^32\.8 NM$/);
  assert.match(app.text("alternatives"), /Gusts 23 kn, limit 20/);
  assert.match(app.text("timeline-search"), / · 0 within your limits · /, "a card does not make it a good one");
  for (const place of [WEST, EAST, WEST, EAST]) app.add(place);
  await app.settle();
  assert.match(app.text("explore-state"), /NM · time not worked out: too many turns$/);
  assert.ok(app.line());
  assert.deepEqual([app.count(), app.get("explore-add").hasAttribute("disabled")], [8, true]);
  app.press("explore-add");
  assert.equal(app.count(), 8);
});

test("the yacht's own place is a start only when it is asked for", async () => {
  const app = open("settled-anchorage");
  await app.ready();
  const run = app.run();
  assert.deepEqual([app.count(), app.get("explore-from-yacht").hidden], [0, false]);
  app.press("explore-from-yacht");
  assert.deepEqual([app.get("explore-from-yacht").hidden, app.text("explore-state")], [true, ""]);
  app.middle();
  assert.match(app.text("explore-state"), /Point 1 is outside the known coastline/, "it is not moved to where routes are known");
  assert.equal(app.run(), run);
});

test("land and times beyond the weather are said, and give no figures", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.2 20.17", EAST);
  assert.match(app.text("explore-state"), /start is on land/);
  assert.deepEqual([app.get("compare").hidden, app.line()], [true, null]);
  app.move(0, "39.23 20.03");
  app.move(1, "39.23 20.06");
  await app.settle();
  const last = app.get("compare-route-0").querySelectorAll("optgroup option").length - 1;
  app.choose(0, last);
  assert.match(app.text("compare-rows"), /no forecast/i);
  assert.equal(app.row("Distance")?.[0]?.match(/NM/) ?? null, null);
});

test("a time that has passed since gives no figures", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.23 20.03", "39.23 20.06");
  app.choose(0, 0);
  assert.match(app.row("Distance")![0]!, /NM/);
  const from = START;
  while (app.run().now <= from) app.send({ kind: "step" });
  await app.settle();
  assert.match(app.text("compare-rows"), /^$/, "it is not chosen any more, and nothing is chosen instead");
});

test("the page has no made up weather, and nothing that would need weather", async () => {
  const app = open("settled-anchorage", false);
  const nothing = () => {
    assert.deepEqual([app.get("compare").hidden, app.get("timeline").hidden, app.marks(), app.get("inspect").hidden], [true, true, 0, true]);
    assert.doesNotMatch(app.get("planning").textContent!, /practice|made up/i);
  };
  await app.ready();
  nothing();
  assert.equal(app.get("explore-no-weather").hidden, true);
  await app.draw(WEST, EAST);
  assert.match(app.text("explore-state"), /^10\.9 NM$/, "a distance and no time");
  assert.deepEqual([app.text("explore-no-weather"), app.get("explore-no-weather").hidden, app.text("explore-weather")], ["No weather for departures yet", false, ""]);
  nothing();
  const line = app.line();
  assert.ok(line);
  app.time("latest", 6);
  await app.settle();
  assert.match(app.names()[0]!, /^1 · Leave by 14 Jun \d\d:00$/);
  app.time("earliest", 9);
  await app.settle();
  assert.equal(app.text("time-latest-note"), "Before the earliest departure");
  assert.equal(app.line(), line);
  assert.match(app.text("explore-state"), /^10\.9 NM · times cannot all be kept$/);
  app.time("earliest", null);
  nothing();
  assert.deepEqual([...app.get("explore").querySelectorAll("input")].map(({ id }) => id), ["time-earliest", "time-latest", "time-arrival"], "only when");
  assert.match(app.text("explore-info"), new RegExp(`at least ${practiceDraft(START).marginM} m from land`), "the distance that is really used");
  app.add(WEST);
  await app.settle();
  assert.match(app.text("explore-state"), /^21\.9 NM$/, "a longer route gives its distance too");
  nothing();
});

test("it stands beside a study, a step works it out again, and another scenario clears it", async () => {
  const app = open("ionian-study");
  app.send({ kind: "step" });
  app.send({ kind: "step" });
  await app.settle();
  assert.deepEqual([...app.get("plan-kind").children].map(({ textContent }) => textContent), ["Map", "Routes"]);
  app.tab("Routes");
  await app.settle();
  app.choose(0, 0);
  app.tab("Map");
  await app.draw(WEST, EAST);
  assert.equal(app.get("compare-rows").children.length, 0, "the choices of the study are its own");
  app.choose(0, 5);
  app.send({ kind: "step" });
  await app.settle();
  assert.match(app.row("Distance")![0]!, /NM/);
  app.tab("Routes");
  await app.settle();
  assert.match(app.row("Distance")![0]!, /NM/);
  app.send({ kind: "scenario", index: 1 });
  assert.deepEqual([app.get("explore").hidden, app.get("compare").hidden, app.get("passage").hidden, app.count()], [false, true, true, 0]);
  app.send({ kind: "context", value: "underway" });
  assert.deepEqual([app.get("explore").hidden, app.get("no-passage").hidden], [true, false]);
});

test("the full map stays through time, a warning and drawing, and ends with Escape, its button or another page", async () => {
  const app = open("settled-anchorage");
  const full = () => app.get("explore").dataset.full === "true";
  await app.ready();
  app.press("explore-full");
  assert.deepEqual([full(), app.get("explore-attention").hidden, app.text("explore-attention")], [true, false, app.text("headline")], "the warning is still in sight");
  app.send({ kind: "step" });
  await app.draw(WEST, EAST);
  app.press("page-plan");
  assert.equal(full(), true);
  const key = app.get("explore").ownerDocument.createEvent("Event");
  key.initEvent("keydown", true, true);
  app.get("explore").dispatchEvent(Object.assign(key, { key: "Escape" }));
  assert.deepEqual([full(), app.get("explore-attention").hidden, app.count()], [false, true, 2]);
  app.press("explore-full");
  app.press("explore-full");
  assert.equal(full(), false);
  app.press("explore-full");
  app.press("explore-attention");
  assert.equal(full(), false, "pressing the warning leads to it");
  app.press("explore-full");
  app.press("page-stay");
  assert.equal(full(), false);
});

test("with no times set the departures come by themselves, and one is the same in the strip, Compare and Inspect", async () => {
  const app = open("settled-anchorage");
  await app.ready();
  assert.deepEqual([app.get("timeline").hidden, app.text("time-earliest-note")], [true, ""]);
  await app.draw(WEST, EAST);
  assert.deepEqual([app.get("timeline").hidden, app.marks(), app.text("timeline-picked")], [false, 48, ""]);
  assert.match(app.text("timeline-search"), /^48 of 49 hourly departures worked out · 44 within your weather limits · 4 not wholly known · UTC\+3$/);
  assert.deepEqual([app.marks("within"), app.marks("unknown"), app.marks("outside")], [44, 4, 0], "one way round keeps to the limits");
  app.get("timeline-strip").getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect;
  const event = app.get("timeline-strip").ownerDocument.createEvent("Event");
  event.initEvent("click", true, true);
  app.get("timeline-strip").dispatchEvent(Object.assign(event, { clientX: 0 }));
  assert.match(app.text("timeline-picked"), /^Mon \d\d:00 to Mon \d\d:\d\d · 3 h/);
  assert.equal(app.text("timeline-picked").slice(0, 9), app.text("compare-when-0"), "the same departure");
  app.key("ArrowRight");
  assert.equal(app.text("timeline-picked").slice(0, 9), app.text("compare-when-0"));
  assert.equal(app.get("timeline-strip").getAttribute("aria-valuenow"), "1");
  assert.equal(app.text("explore-state").split(" · ")[0], app.row("Distance")![0]);
  app.press("compare-inspect-0");
  assert.equal(app.get("inspect-chart").hidden, false);
  app.press("inspect-close");
  app.key("End");
  assert.match(app.text("timeline-picked"), /No forecast|not worked out/i, "and no arrival is made up");
  assert.equal(app.get("timeline-strip").querySelector(".span"), null);
});

test("each time counts by itself and together, the way stays, and what is chosen stays when it is still there", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST);
  const shortest = app.line();
  app.key("Home");
  const line = app.line();
  assert.notEqual(line, shortest, "the way of the chosen departure is on the map");
  for (let n = 0; n < 4; n += 1) app.key("ArrowRight");
  const picked = app.text("timeline-picked");
  app.time("latest", 6);
  assert.deepEqual([app.line(), app.marks(), app.text("timeline-picked")], [line, 0, ""], "the way stays, and the old times go at once");
  await app.settle();
  assert.deepEqual([app.marks(), app.text("timeline-picked")], [7, picked]);
  assert.match(app.names()[0]!, /^1 · Leave by 14 Jun \d\d:00$/);
  app.time("earliest", 2);
  await app.settle();
  assert.deepEqual([app.marks(), app.text("timeline-picked")], [5, picked]);
  app.time("arrival", 6);
  await app.settle();
  assert.match(app.text("timeline-search"), /^5 departures .* · \d arrive in time · UTC/);
  assert.match(app.text("timeline-picked"), /\d+ min late/, "kept, and said to be late");
  assert.ok(app.get("timeline-strip").querySelector(".deadline"));
  app.key("Home");
  assert.match(app.text("timeline-picked"), / \d+ min to spare/);
  for (const field of ["earliest", "latest", "arrival"]) app.press(`time-${field}-clear`);
  await app.settle();
  assert.deepEqual([app.names(), app.marks(), app.line()], [["1", "2"], 48, line]);
});

test("times that cannot be kept, have passed or have no weather leave the way and give no departures", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST);
  const line = app.line();
  app.time("earliest", 9);
  app.time("latest", 4);
  await app.settle();
  assert.deepEqual([app.names()[0]!.slice(0, 5), app.text("time-latest-note"), app.get("time-latest").getAttribute("aria-invalid"), app.marks(), app.line()], ["1 · !", "Before the earliest departure", "true", 0, line]);
  assert.match(app.text("explore-state"), /^10\.9 NM · times cannot all be kept$/);
  app.time("latest", null);
  app.time("earliest", 60);
  await app.settle();
  assert.match(app.text("explore-state"), /^10\.9 NM · no weather for these times$/);
  assert.deepEqual([app.line(), app.get("timeline").hidden, app.get("compare").hidden], [line, true, true]);
  app.time("earliest", -5);
  await app.settle();
  assert.deepEqual([app.text("time-earliest-note"), app.names()[0]!.includes("!"), app.marks()], ["Before the simulated time, 14 Jun 2027 07:00", false, 48]);
  app.time("earliest", null);
  app.time("latest", -5);
  await app.settle();
  assert.match(app.text("explore-state"), /these times have passed$/);
  app.send({ kind: "scenario", index: 1 });
  assert.deepEqual(["earliest", "latest", "arrival"].map((field) => (app.get(`time-${field}`) as HTMLInputElement).value), ["", "", ""], "another scenario starts without them");
});

test("a chosen departure stays as time goes on, until it has passed", async () => {
  const [now, hour] = [Date.UTC(2026, 6, 6, 6, 20), HOUR];
  assert.equal(fromFullHour(flexible, now, 180).earliestDeparture, now + 40 * 60_000);
  assert.equal(fromFullHour(flexible, now, 330).earliestDeparture, now + 10 * 60_000, "a full hour where the yacht is");
  assert.equal(fromFullHour({ ...flexible, earliestDeparture: now - hour }, now, 0).earliestDeparture, now + 40 * 60_000);
  for (const kept of [{ ...flexible, latestDeparture: now + 60_000 }, { ...flexible, latestArrival: now + 60_000 }, { ...flexible, earliestDeparture: now + 60_000 }]) assert.deepEqual(fromFullHour(kept, now, 0), kept, "never past what the crew asked for");
  const app = open("ionian-study");
  await app.draw(WEST, EAST);
  app.key("Home");
  for (let n = 0; n < 9; n += 1) app.key("ArrowRight");
  const picked = app.text("timeline-picked");
  app.send({ kind: "step" });
  await app.settle();
  assert.equal(app.text("timeline-picked"), picked);
});

test("a longer route has its departures too, and wind that is only liked less is no limit", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.23 20.03", "39.23 20.06", "39.23 20.09");
  assert.deepEqual([app.marks("within"), app.marks("unknown"), app.marks("outside")], [47, 1, 0], "what is not known looks like neither");
  app.key("Home");
  assert.doesNotMatch(app.text("timeline-picked"), /as you like it/);
  for (let n = 0; n < 20; n += 1) app.key("ArrowRight");
  assert.match(app.text("timeline-picked"), /wind not as you like it$/, "said, and not taken for a limit");
  app.time("arrival", 3);
  await app.settle();
  app.key("Home");
  assert.match(app.text("timeline-picked"), /to spare$/);
  assert.equal(app.get("compare").hidden, true);
  app.key("End");
  assert.match(app.text("timeline-picked"), /late$/);
  assert.match(app.names()[2]!, /^3 · Arrive by/, "at the last point");
});

const KEY = "sailboat-next-route";
const CAMERA = { centre: [20.2, 39.2], zoom: 11 } as const;
const written = (more: object = {}) => ({ version: 1, kind: "hypothetical-route", workspace: "plan-map", points: [[20.075, 39.2], [20.285, 39.2]], times: { earliest: null, latest: null, arrival: null }, camera: null, ...more });

test("a kept route is read back exactly, as UTC, whatever the offset, and has nothing that was worked out", () => {
  const points = [[20.07512345678, 39.2], [-0.5, -12.25]] as const;
  const times = { ...FLEXIBLE, earliest: "2027-06-15T08:00", arrival: "2027-06-16T20:30" };
  const text = writeRoute({ points, times, camera: CAMERA }, 180)!;
  assert.deepEqual(Object.keys(JSON.parse(text)), ["version", "kind", "workspace", "points", "times", "camera"]);
  assert.equal(JSON.parse(text).times.earliest, Date.UTC(2027, 5, 15, 5));
  assert.deepEqual(readRoute(text, 180), { route: { points, times, camera: CAMERA }, damaged: false });
  assert.equal(readRoute(text, 0).route!.times.earliest, "2027-06-15T05:00", "the same instant on another clock");
  assert.equal(writeRoute({ points: [], times, camera: CAMERA }, 0), null);
  assert.deepEqual(JSON.parse(writeRoute({ points, times: { earliest: "?", latest: "0002-06-15T08:00", arrival: "" }, camera: null }, 0)!).times, { earliest: null, latest: null, arrival: null }, "half a date is not kept");
  assert.equal(JSON.parse(writeRoute({ points, times, camera: { centre: [380, 39], zoom: 4 } }, 0)!).camera.centre[0], 20);
});

test("damaged, unsupported or oversized data gives no route, and a damaged view only loses the view", () => {
  const read = (value: unknown) => readRoute(typeof value === "string" ? value : JSON.stringify(value), 0);
  assert.equal(read(written()).damaged, false);
  assert.deepEqual(readRoute(null, 0), { route: null, damaged: false });
  const none = { earliest: null, latest: null, arrival: null };
  for (const bad of ["", "null", "{", "[]", written({ version: 2 }), written({ kind: "active-passage" }), written({ workspace: "other" }), written({ points: [] }), written({ points: Array(9).fill([20, 39]) }),
    written({ points: [[20, 91]] }), written({ points: [[181, 39]] }), written({ points: [["20", 39]] }), written({ points: [[20, null]] }), written({ points: [[20, 39, 1]] }), written({ times: null }), written({ times: {} }),
    written({ times: { ...none, latest: "2027-06-15" } }), written({ times: { ...none, latest: 1 } }), written({ times: { ...none, latest: 9e15 } }), JSON.stringify(written()) + " ".repeat(2000)])
    assert.deepEqual(read(bad), { route: null, damaged: true }, JSON.stringify(bad));
  for (const camera of [{}, { centre: [20, 39] }, { centre: [20, 99], zoom: 3 }, { centre: [20, 39], zoom: 99 }]) assert.equal(read(written({ camera })).route!.camera, null);
});

test("the route and its times are there after a reload and worked out again, and clear and undo are kept as well", async () => {
  const browser = store();
  const first = open("settled-anchorage", false, browser);
  await first.draw(WEST, EAST);
  first.tap(0);
  first.time("earliest", 30);
  first.tap(0);
  const [line, state, names] = [first.line(), first.text("explore-state"), first.names()];
  assert.match(state, /^[\d.]+ NM$/);
  assert.doesNotMatch(browser.kept.get(KEY)!, /NM|route"?:|sample|forecast|latDeg/);

  const again = open("settled-anchorage", false, browser);
  await again.ready();
  await again.settle();
  assert.deepEqual([again.line(), again.text("explore-state"), again.names()], [line, state, names]);
  assert.equal(again.fields(), null, "no panel opens by itself");
  assert.equal(again.get("explore-undo").hidden, true);
  assert.equal(again.run().reports.length, 0, "nothing is reported");

  again.press("explore-clear");
  assert.equal(browser.kept.has(KEY), false);
  again.press("explore-undo");
  await again.settle();
  assert.deepEqual([again.line(), again.names()], [line, names]);
  assert.ok(browser.kept.has(KEY));
  again.press("explore-clear");
  const empty = open("settled-anchorage", false, browser);
  await empty.ready();
  assert.deepEqual([empty.count(), empty.text("explore-state")], [0, ""]);
});

test("another scenario and a replay neither show the kept route nor change it, and it is back after them", async () => {
  const browser = store();
  const app = open("settled-anchorage", false, browser);
  await app.draw(WEST, EAST);
  const kept = browser.kept.get(KEY);
  app.send({ kind: "scenario", index: 1 });
  assert.equal(app.count(), 0);
  app.add("39.25 20.1");
  assert.equal(app.count(), 1);
  assert.equal(browser.kept.get(KEY), kept, "what is drawn there is not kept");
  app.press("explore-clear");
  assert.equal(browser.kept.get(KEY), kept, "nor does clearing there remove it");
  app.send({ kind: "scenario", index: 0 });
  await app.settle();
  assert.equal(app.count(), 2);
  app.send({ kind: "step" });
  app.send({ kind: "step" });
  assert.equal(app.count(), 2, "time goes on with it");
  app.send({ kind: "replay" });
  app.send({ kind: "pause" });
  assert.equal(app.count(), 0);
  app.add("39.25 20.1");
  assert.equal(browser.kept.get(KEY), kept);
  app.send({ kind: "step" });
  app.send({ kind: "step" });
  await app.settle();
  assert.deepEqual([app.count(), browser.kept.get(KEY)], [2, kept], "the replay has caught up");
  app.send({ kind: "reset" });
  assert.equal(app.count(), 2);
});

test("trouble with keeping it is said in few words, and nothing of the crew's is moved or lost", async () => {
  const browser = store();
  browser.kept.set(KEY, "{broken");
  const app = open("settled-anchorage", false, browser);
  await app.ready();
  assert.equal(app.text("explore-state"), "Your saved route cannot be read");
  assert.equal(browser.kept.get(KEY), "{broken", "it is left alone");
  browser.refuse = true;
  await app.draw(WEST, EAST);
  assert.match(app.text("explore-state"), /^[\d.]+ NM · not saved in this browser$/);
  browser.refuse = false;
  app.press("explore-undo");
  assert.equal(app.text("explore-state"), "");
  browser.refuse = true;
  app.press("explore-clear");
  assert.equal(app.text("explore-state"), "Your saved route could not be removed");

  const past = Date.UTC(2020, 0, 1);
  const other = store();
  other.kept.set(KEY, JSON.stringify(written({ points: [[20.075, 39.2], [25, 45]], times: { earliest: null, latest: past, arrival: null } })));
  const old = open("settled-anchorage", false, other);
  await old.ready();
  await old.settle();
  assert.match(old.text("explore-state"), /^Point 2 is outside the known coastline$/);
  assert.match(old.names()[0]!, /! Leave by 1 Jan 2020/);
  assert.deepEqual([JSON.parse(other.kept.get(KEY)!).points[1], JSON.parse(other.kept.get(KEY)!).times.latest], [[25, 45], past]);
});

/** A calculated departure of so many hours, some of them under engine. */
const departure = (id: string, at: number, hours: number, motor: number, more: { waveM?: number | null; kind?: DepartureMark["kind"]; arrives?: boolean } = {}): DepartureMark => {
  const { waveM = 1, kind = "within", arrives = true } = more;
  const step = (from: number, until: number, propulsion: string) => ({ from: from * HOUR, until: until * HOUR, propulsion, windAngleDeg: 90, waveAngleDeg: 90, windKn: 10, gustKn: 14, periodS: 6, waveM, limits: [], unknown: [] });
  const steps = [step(at, at + hours - motor, "sail"), step(at + hours - motor, at + hours, "motor")].filter(({ from, until }) => until > from);
  const estimate = arrives ? { arrival: (at + hours) * HOUR, distanceNm: 10 } : null;
  return { id, departure: at * HOUR, arrival: estimate && estimate.arrival, kind, candidate: { sample: { departure: at * HOUR, steps, limits: [] }, estimate, unknown: arrives ? [] : ["forecast-gap"], marginMinutes: null } } as unknown as DepartureMark;
};

test("a card is for a departure that is first or best in something, and there is no fixed number of them", () => {
  const pick = (...marks: DepartureMark[]) => { const { list, within } = alternativesOf(marks, {} as never); return [within, ...list.map(({ mark, best }) => `${mark.id}: ${best.join(", ")}`)]; };
  assert.deepEqual(pick(departure("a", 1, 5, 3), departure("b", 2, 5, 3), departure("c", 9, 6, 0)), [true, "a: Arrives first", "c: Most sailing"].map((each) => (each === "a: Arrives first" ? "a: Arrives first, Shortest" : each)));
  assert.deepEqual(pick(departure("a", 1, 5, 1), departure("b", 2, 5, 1), departure("c", 3, 5, 0.8)), [true, "a: Arrives first"], "a little better is not another card");
  assert.deepEqual(pick(departure("a", 1, 5, 1)), [true, "a: "], "one is enough, and it is best at nothing");
  assert.deepEqual(pick(departure("a", 1, 5, 1), departure("b", 4, 5, 1, { waveM: 0.5 })), [true, "a: Arrives first", "b: Lowest waves"]);
  assert.deepEqual(pick(departure("a", 1, 5, 0, { kind: "outside" }), departure("b", 3, 5, 2)), [true, "b: "], "what breaks a limit is not beside one that keeps them");
  assert.deepEqual(pick(departure("a", 1, 5, 0, { kind: "outside" }))[0], false, "and is never taken for a good one");
  assert.deepEqual(pick(departure("a", 1, 5, 0, { kind: "unknown", arrives: false }), departure("b", 1, 5, 0, { waveM: null })), [false], "what is not known has no card");
  assert.deepEqual(pick(), [false]);
});

const cards = (app: ReturnType<typeof open>) => [...app.get("alternatives").children].map((item) => [...item.querySelectorAll(".alternative > *")].map((part) => part.textContent));

test("the scenario to try it out has its route, the strip and the cards, and the same departure all the way to Inspect", async () => {
  const browser = store();
  const app = open("settled-anchorage", false, browser, [trialOf(supplied("passage-reserves"))]);
  await app.draw(WEST, EAST);
  const kept = browser.kept.get(KEY);
  assert.deepEqual([app.get("timeline").hidden, app.get("alternatives").children.length, app.text("explore-weather")], [true, 0, ""], "the usual map has none of it");
  app.send({ kind: "scenario", index: 2 });
  await app.settle();
  assert.match(app.text("explore-weather"), /^Practice weather until/);
  assert.deepEqual([app.count(), app.marks(), app.get("compare").hidden, app.get("inspect").hidden], [2, 48, true, true]);
  assert.deepEqual(cards(app).map(([best, , , sailing]) => [best, sailing]), [["Arrives first", "58% sail · 42% motor"], ["Most sailing", "All sailing"]]);
  assert.equal([...app.get("timeline-strip").querySelectorAll('[data-card="true"]')].length, 2);
  assert.deepEqual([...app.get("alternatives").children].map((item) => (item as HTMLElement).dataset.level), ["good", "good"]);
  assert.match(app.text("timeline-search"), / within your limits /);
  const ways = app.line();
  app.press("alternative-1");
  assert.equal(app.get("alternative-1").getAttribute("aria-pressed"), "true");
  assert.equal(app.get("timeline-picked").hidden, true, "the card says it already");
  assert.notEqual(app.line(), ways);
  assert.deepEqual([app.text("compare-when-0"), app.get("compare").hidden], [cards(app)[1]![1], false]);
  assert.deepEqual([app.text("alternative-act-0"), app.text("alternative-act-1")], ["Compare", "Inspect"]);
  app.press("alternative-act-0");
  assert.deepEqual([app.text("compare-when-1"), app.get("alternative-act-0").getAttribute("aria-pressed")], [cards(app)[0]![1], "true"]);
  app.press("alternative-act-1");
  assert.equal(app.get("inspect").hidden, false);
  assert.match(app.text("inspect-which"), new RegExp(cards(app)[1]![1]!));
  app.press("inspect-close");
  app.press("alternative-act-0");
  assert.equal(app.text("compare-when-1"), "", "and away again");
  app.key("Home");
  app.key("ArrowRight");
  assert.equal(app.get("timeline-picked").hidden, false, "a departure without a card has a line");
  assert.equal(app.run().reports.length, 0);
  assert.equal(browser.kept.get(KEY), kept, "the route to try is not kept");

  app.send({ kind: "scenario", index: 0 });
  await app.settle();
  assert.deepEqual([app.count(), app.get("timeline").hidden, app.get("compare").hidden, app.text("explore-weather")], [2, true, true, ""]);
  assert.equal(browser.kept.get(KEY), kept);
  app.send({ kind: "import", text: JSON.stringify({ ...JSON.parse(scenarioText("passage-idea")), id: TRIAL }) });
  assert.deepEqual([app.count(), app.text("explore-weather")], [0, ""], "an imported file cannot turn it on");
});

test("a tank that is not known leaves the strip and the cards without a colour, as in Compare", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST);
  assert.equal(app.get("timeline-strip").querySelector('.mark[data-level="good"]'), null);
  const card = app.get("alternatives").children[0] as HTMLElement;
  assert.deepEqual([card.dataset.level, /Fuel on arrival not known/.test(card.textContent!)], ["unknown", true]);
  app.press("alternative-0");
  assert.match(app.row("Limits")![0]!, /^Not known/);
});

test("cards go while something else is worked out, say what is late or over, and need an answer", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST);
  app.time("latest", 6);
  assert.equal(app.get("alternatives").dataset.old, "true", "the earlier ones are out of sight at once");
  await app.settle();
  assert.equal(app.get("alternatives").dataset.old, "false");
  assert.equal(cards(app).length, 1, "one is enough");
  app.time("arrival", 1);
  app.time("latest", null);
  await app.settle();
  assert.match(app.text("timeline-search"), / 0 within your limits/);
  assert.match(app.text("alternatives"), / late/);
  assert.equal(app.get("alternatives").querySelector('[data-level="good"],[data-level="catch"]'), null);
  app.time("arrival", -5);
  await app.settle();
  assert.equal(app.get("timeline").hidden, true);
});
