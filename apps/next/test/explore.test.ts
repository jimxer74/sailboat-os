import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { readDraft, textsOf, writePlace, timesOfOrdered } from "../src/explore.js";
import type { Command, Report } from "../src/link.js";
import { waypointSession, practiceDraft } from "../src/passage-draft/index.js";
import { area, boxOf, ionian } from "../src/study.js";
const { project } = ionian;
import { clock, readLocal, writeLocal } from "../src/format.js";
import { flexible, timingSession } from "../src/passage-timing/index.js";
import { FLEXIBLE, fromFullHour, labelTimes, readTimes } from "../src/timing.js";
import { evidenceOf } from "../src/run.js";
import { mount } from "../src/view.js";
import { alternativesOf } from "../src/alternatives.js";
import { closestOf, windowsOf } from "../src/windows.js";
import { placesOnWays } from "../src/option-marks.js";
import type { Scenario } from "../src/scenario.js";
import type { DepartureMark } from "../src/timing.js";
import { ArchiveError, type ArchiveEntry, type ArchiveHour, type ArchiveReader } from "../src/weather-archive.js";
import { ASSISTED, CHANGING, CHOP, REEF, SAILING, SWELL, SAILING_LIGHT, TRIAL, WHOLE, assistTrialOf, changingTrialOf, chopTrialOf, reefTrialOf, sailingTrialOf, swellTrialOf, trialOf, wholeTrialOf } from "../src/trial.js";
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
  for (const [ends, text] of [[[FROM, [20, 78]], /Point 2 is farther north or south than 66°/], [[FROM, [25, 45]], /too far apart for one route/], [[FROM, FROM], /less than 100 m apart/]] as const) {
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
function open(name: string, practiceWeather = true, browser = store(), more: Scenario[] = [], archive: ArchiveReader | null = null) {
  const write = (action: () => void) => { if (browser.refuse) throw new Error("full"); action(); };
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: (key: string) => browser.kept.get(key) ?? null, setItem: (key: string, value: string) => write(() => browser.kept.set(key, value)), removeItem: (key: string) => write(() => browser.kept.delete(key)) }, configurable: true });
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, [supplied(name), supplied("passage-idea"), ...more], { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {}, { practiceWeather, trial: TRIAL, changingTrial: CHANGING, reefTrial: REEF, assistTrial: ASSISTED, swellTrial: SWELL, chopTrial: CHOP, wholeTrial: WHOLE, sailingTrial: { id: SAILING, daylight: SAILING_LIGHT }, archive });
  const get = (id: string) => document.getElementById(id)!;
  const fire = (element: Element, type: string, more: object = {}) => { const event = document.createEvent("Event"); event.initEvent(type, true, true); Object.assign(event, more); element.dispatchEvent(event); };
  fire(get("page-plan"), "click");
  const app = {
    get, send, fire,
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
    line: () => get("explore-map").querySelector(".route:not(.other-route)")?.getAttribute("d") ?? null,
    ready: () => until(() => get("explore-map").querySelector("svg") !== null),
    draw: async (...places: string[]) => { await app.ready(); for (const place of places) app.add(place); await app.settle(); },
    /** Hours from the start of the scenario, on the yacht's clock. */
    time: (field: string, hours: number | null) => { const { start, utcOffsetMinutes } = state!.run.scenario; (get(`time-${field}`) as HTMLInputElement).value = hours === null ? "" : writeLocal(start + hours * HOUR, utcOffsetMinutes); fire(get(`time-${field}`), "change"); },
    /** The blocks on the timeline, or nothing while they are not there. */
    blocks: () => (get("timeline").hidden || get("timeline").dataset.old === "true" ? [] : [...get("timeline-periods").children].map((block) => block.textContent)),
    open: (index: number) => fire(get("timeline-periods").children[index]!, "click"),
    told: () => [...get("timeline-chosen").children].map((item) => item.textContent!),
    options: () => [...get("timeline-chosen").querySelectorAll(".option-head")].map((line) => line.children[0]!.textContent + " " + line.children[1]!.textContent),
    /** The box on the card of an option. */
    /** Into Compare or out of it, in Compare itself. */
    pick: (letter: string) => { const back = get("compare").hidden; if (back) fire(get("view-compare"), "click"); fire([...get("compare-which").children].find((each) => (each as HTMLElement).dataset.letter?.split(" ")[0] === letter)!, "click"); if (back) fire(get("view-map"), "click"); },
    card: (letter: string) => fire(get("timeline-chosen").querySelectorAll(".option")[app.options().findIndex((text) => text.startsWith(letter + " "))]!, "click"),
    chosen: () => [...get("timeline-chosen").querySelectorAll(".option")].map((card) => card.getAttribute("aria-pressed")),
    picked: () => [...get("compare-which").children].map((each) => (each as HTMLElement).dataset.letter + (each.getAttribute("aria-pressed") === "true" ? "*" : "")),
    /** The letters on the map, and which of them are compared. */
    marks: () => [...get("explore-map").querySelectorAll(".option-mark")].map((mark) => mark.textContent + (mark.getAttribute("aria-pressed") === "true" ? "*" : "")),
    mark: (letter: string) => fire([...get("explore-map").querySelectorAll(".option-mark")].find((mark) => mark.textContent === letter)!, "click"),
    compared: () => [0, 1].map((side) => [get(`compare-letter-${side}`).hidden ? "" : app.text(`compare-letter-${side}`), app.text(`compare-when-${side}`)].join(" ").trim()),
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
  assert.match(app.text("explore-state"), /^[\d.]+ NM$/, "of the way that is drawn");
  assert.ok(app.line()!.split("L").length > 2, "the way goes round the land and not straight across it");
  assert.equal(app.get("compare").hidden, true, "nothing to compare before one is chosen");
  app.press("view-compare");
  assert.deepEqual([app.get("compare").hidden, app.get("compare-table").hidden, app.text("routes-state")], [false, true, "Choose one or two to compare"]);
  app.press("view-map");
  assert.equal(app.get("compare-rows").children.length, 0, "nothing is chosen for the crew");
  app.pick("A");

  // The same figures as the calculation gives by itself.
  const run = app.run();
  const { draft } = readDraft(run.scenario.start, [readPlace(WEST), readPlace(EAST)], textsOf(run.scenario.start));
  const view = (await timingSession().calculate({ evidence: evidenceOf(run), rules: { staleAfterMs: 600_000, waterSoonMs: HOUR, endsAt: run.scenario.end }, draft: draft! })).study!;
  const same = view.samples.find(({ departure, estimate }) => app.options()[0]!.endsWith(clock(departure, run.scenario.utcOffsetMinutes)) && `${Number(estimate?.distanceNm.toFixed(1))} NM` === app.row("Distance")![0])!;
  assert.equal(app.row("Arrive")![0], clock(same.estimate!.arrival, run.scenario.utcOffsetMinutes));
  assert.equal(app.text("explore-state").split(" · ")[0], app.row("Distance")![0], "the map shows the one that is chosen");

  app.press("view-simulate");
  assert.deepEqual([app.get("explore").hidden, app.get("inspect-chart").hidden], [true, false]);
  assert.doesNotMatch(app.text("inspect-basis") + app.text("routes-info"), /draft-|practice-1/);
  app.press("view-compare");

  app.move(1, "39.23 20.06");
  assert.deepEqual([app.get("compare").hidden, app.line()], [true, null], "what was worked out goes at once");
  app.move(0, "39.23 20.03");
  await app.settle();
  assert.equal(app.get("compare-rows").children.length, 0, "routes between other places are not kept");
  app.pick("A");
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
  assert.deepEqual([app.count(), app.get("explore-clear").hidden, app.get("explore-undo").hidden], [0, true, false]);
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

test("three points and more share one timed passage across Map, Compare and Simulate", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.23 20.03", "39.23 20.06", "39.23 20.09");
  assert.match(app.text("explore-state"), /^2\.8 NM$/);
  assert.match(app.text("explore-info"), / · 1 not wholly known/);
  assert.match(app.told()[0]!, /^Not known .*Water and fuel reserves unavailable/);
  assert.equal(app.get("compare").hidden, true);
  assert.match(app.text("explore-info"), /Water and fuel reserves are unavailable/);
  const points = [[20.03, 39.23], [20.06, 39.23], [20.09, 39.23]] as const;
  const run = app.run();
  const { draft } = readDraft(run.scenario.start, points, textsOf(run.scenario.start));
  const { candidates } = await timingSession().calculate({ evidence: evidenceOf(run), rules: { staleAfterMs: 600_000, waterSoonMs: HOUR, endsAt: run.scenario.end }, draft: draft!, points });
  const first = Math.min(...candidates.flatMap(({ arrival }) => arrival ?? []));
  assert.ok(app.told()[0]!.includes(`Arrive ${clock(first, run.scenario.utcOffsetMinutes)}`), "the calculated arrival");
  assert.deepEqual(app.marks(), ["A", "B"]);
  app.card("A");
  app.press("view-compare");
  app.pick("A");
  app.pick("B");
  assert.deepEqual(app.compared(), ["A Mon 07:00", "B Mon 19:00"]);
  assert.match(app.text("compare-rows"), /Water and fuel reserves unavailable/);
  app.press("view-simulate");
  assert.equal(app.get("inspect-chart").hidden, false);
  assert.equal(app.get("inspect-which").children.length, 2);
  app.press("view-map");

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
  app.move(1, "38.9 20");
  await app.settle();
  assert.deepEqual([app.line(), app.text("explore-state")], [null, "The coastline could not be read here, so no route is worked out"], "there is no server here to ask for it, and it is not taken for water");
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
  assert.match(app.text("explore-info"), / · \d+ not wholly known/);
});

test("limits that a longer route breaks are said, and eight points are the most", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST, WEST);
  assert.match(app.text("explore-state"), /^21\.9 NM · time not worked out: it ends where it starts$/, "there and back again is a way too");
  assert.ok(app.line());
  app.add(EAST);
  await app.settle();
  assert.match(app.text("explore-state"), /^32\.8 NM$/);
  assert.match(app.told().join(), /^No window within your limitsAClosest .*Gusts 23 kn, limit 20/);
  assert.match(app.text("explore-info"), / · 0 within your limits/);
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
  await app.settle();
  assert.equal(app.text("explore-state"), "The coastline could not be read here, so no route is worked out", "it is not moved to where routes are known");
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
  app.pick("A");
  for (let n = 0; n < 60 && !app.get("compare-later-0").hasAttribute("disabled"); n += 1) app.press("compare-later-0");
  assert.match(app.text("compare-rows"), /no forecast/i);
  assert.equal(app.row("Distance")?.[0]?.match(/NM/) ?? null, null);
});

test("a time that has passed since gives no figures", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.23 20.03", "39.23 20.06");
  app.pick("A");
  assert.match(app.row("Distance")![0]!, /NM/);
  const from = START;
  while (app.run().now <= from) app.send({ kind: "step" });
  await app.settle();
  assert.match(app.text("compare-rows"), /^$/, "it is not chosen any more, and nothing is chosen instead");
});

test("the page has no made up weather, and nothing that would need weather", async () => {
  const app = open("settled-anchorage", false);
  const nothing = () => {
    assert.deepEqual([app.get("compare").hidden, app.get("timeline").hidden, app.blocks(), app.get("inspect").hidden], [true, true, [], true]);
    assert.doesNotMatch(app.get("planning").textContent!, /practice|made up/i);
  };
  await app.ready();
  nothing();
  assert.equal(app.get("explore-no-weather").hidden, true);
  await app.draw(WEST, EAST);
  assert.match(app.text("explore-state"), /^10\.9 NM$/, "a distance and no time");
  assert.deepEqual([app.text("explore-no-weather"), app.get("explore-no-weather").hidden, app.text("explore-practice")], ["No weather for departures yet", false, ""]);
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
  assert.deepEqual([...app.get("explore").querySelectorAll("input")].filter((input) => !input.closest(".map-strip[hidden]")).map(({ id }) => id), ["time-earliest", "time-latest", "time-arrival"], "only when");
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
  assert.deepEqual([...app.get("plan-kind").children].map(({ textContent }) => textContent), ["Your route", "Routes"]);
  app.tab("Routes");
  await app.settle();
  app.choose(0, 0);
  app.press("view-map");
  await app.draw(WEST, EAST);
  assert.equal(app.get("compare-rows").children.length, 0, "the choices of the study are its own");
  app.pick("A");
  app.press("compare-later-0");
  app.press("compare-later-0");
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

test("with no times set the windows come by themselves, and a departure is the same there, in Compare and in Inspect", async () => {
  const app = open("settled-anchorage");
  await app.ready();
  assert.deepEqual([app.get("timeline").hidden, app.text("time-earliest-note")], [true, ""]);
  await app.draw(WEST, EAST);
  assert.equal(app.text("timeline-scale"), "TodayTueWed", "whole days, as for a passage idea");
  assert.deepEqual(app.blocks(), ["Not known Mon 07:00–Wed 03:00", "Not known Wed 04:00–Thu 00:00"], "the fuel tank is not set up, and later there is no weather");
  assert.match(app.text("explore-info"), /48 of 49 hourly departures worked out · 44 within your weather limits · 4 not wholly known\./);
  assert.match(app.told().join(), /^Not known Mon 07:00–Wed 03:00Fuel on arrival not known/);
  assert.equal(app.get("timeline-periods").querySelector("[data-level]"), null, "so nothing has a colour");
  app.pick("A");
  assert.ok(app.options()[0]!.includes(app.text("compare-when-0")), "the same departure");
  assert.match(app.row("Limits")![0]!, /^Not known/);
  assert.equal(app.text("explore-state").split(" · ")[0], app.row("Distance")![0]);
  app.press("view-simulate");
  assert.equal(app.get("inspect-chart").hidden, false);
  app.press("view-compare");
  app.open(1);
  assert.deepEqual([app.told(), app.options()], [["Not known Wed 04:00–Thu 00:00No forecast"], []], "and no arrival is made up");
  assert.equal(app.get("compare").hidden, false, "what is compared stays");
});

test("each time counts by itself and together, the way stays, and what is compared stays when it is still there", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST);
  const depart = (hours: number) => clock(app.run().scenario.start + hours * HOUR, app.run().scenario.utcOffsetMinutes);
  app.pick("A");
  for (let n = 0; n < 4; n += 1) app.press("compare-later-0");
  assert.match(app.compared()[0]!, /^A \+4h /, "it says from which option it was moved, and how far");
  const line = app.line();
  assert.equal(app.text("compare-when-0"), depart(4));
  app.time("latest", 6);
  assert.deepEqual([app.line(), app.blocks()], [line, []], "the way stays, and the old windows go at once");
  await app.settle();
  assert.deepEqual([app.blocks(), app.text("compare-when-0")], [["Not known Mon 07:00–13:00"], depart(4)]);
  assert.match(app.names()[0]!, /^1 · Leave by 14 Jun \d\d:00$/);
  app.time("earliest", 2);
  await app.settle();
  assert.deepEqual([app.blocks(), app.text("compare-when-0")], [["Not known Mon 09:00–13:00"], depart(4)]);
  app.time("arrival", 6);
  await app.settle();
  assert.match(app.text("explore-info"), /5 departures .* · \d arrive in time/);
  assert.match(app.told()[0]!, /^Over your limits or late[A-Z]Leave Mon 1\d:00.*(late|limit)/, "kept, and said to be late or over");
  assert.ok(app.get("timeline-scale").querySelector(".deadline"));
  assert.match(app.row("To spare")![0]!, /late|--/);
  for (const field of ["earliest", "latest", "arrival"]) app.press(`time-${field}-clear`);
  await app.settle();
  assert.deepEqual([app.names(), app.blocks().length, app.line()], [["1", "2"], 2, line]);
});

test("times that cannot be kept, have passed or have no weather leave the way and give no departures", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST);
  app.time("earliest", 9);
  app.time("latest", 4);
  await app.settle();
  const line = app.line();
  assert.ok(line);
  assert.deepEqual([app.names()[0]!.slice(0, 5), app.text("time-latest-note"), app.get("time-latest").getAttribute("aria-invalid"), app.blocks(), app.line()], ["1 · !", "Before the earliest departure", "true", [], line]);
  assert.match(app.text("explore-state"), /^10\.9 NM · times cannot all be kept$/);
  app.time("latest", null);
  app.time("earliest", 60);
  await app.settle();
  assert.match(app.text("explore-state"), /^10\.9 NM · no weather for these times$/);
  assert.deepEqual([app.line(), app.get("timeline").hidden, app.get("compare").hidden], [line, true, true]);
  app.time("earliest", -5);
  await app.settle();
  assert.deepEqual([app.text("time-earliest-note"), app.names()[0]!.includes("!"), app.blocks().length], ["Before the simulated time, 14 Jun 2027 07:00", false, 2]);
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
  app.pick("A");
  app.press("compare-later-0");
  const picked = app.text("compare-when-0");
  assert.notEqual(picked, "");
  app.send({ kind: "step" });
  await app.settle();
  assert.equal(app.text("compare-when-0"), picked);
});

test("a longer route has its departures too, and wind that is only liked less is no limit", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.23 20.03", "39.23 20.06", "39.23 20.09");
  assert.deepEqual(app.blocks().length, 2);
  assert.match(app.told().join(), /Wind not as you like it/, "said, and not taken for a limit");
  app.time("arrival", 3);
  await app.settle();
  assert.deepEqual(app.blocks(), ["Not known Mon 07:00–09:00"], "one that would be late is no window");
  assert.match(app.told().join(), / to spare/);
  assert.equal(app.get("compare").hidden, true);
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
  assert.match(old.text("explore-state"), /^The points are too far apart for one route$/);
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

test("told is a departure that is first or best in something, and there is no fixed number of them", () => {
  const pick = (...marks: DepartureMark[]) => { const { list, within } = alternativesOf(marks, {} as never); return [within, ...list.map(({ mark, best }) => `${mark.id}: ${best.join(", ")}`)]; };
  assert.deepEqual(pick(departure("a", 1, 5, 3), departure("b", 2, 5, 3), departure("c", 9, 6, 0)), [true, "a: Arrives first", "c: Most sailing"].map((each) => (each === "a: Arrives first" ? "a: Arrives first, Shortest" : each)));
  assert.deepEqual(pick(departure("a", 1, 5, 1), departure("b", 2, 5, 1), departure("c", 3, 5, 0.8)), [true, "a: Arrives first"], "a little better is not told");
  assert.deepEqual(pick(departure("a", 1, 5, 1)), [true, "a: "], "one is enough, and it is best at nothing");
  assert.deepEqual(pick(departure("a", 1, 5, 1), departure("b", 4, 5, 1, { waveM: 0.5 })), [true, "a: Arrives first", "b: Lowest waves"]);
  assert.deepEqual(pick(departure("a", 1, 5, 0, { kind: "outside" }), departure("b", 3, 5, 2)), [true, "b: "], "what breaks a limit is not beside one that keeps them");
  assert.deepEqual(pick(departure("a", 1, 5, 0, { kind: "outside" }))[0], false, "and is never taken for a good one");
  assert.deepEqual(pick(departure("a", 1, 5, 0, { kind: "unknown", arrives: false }), departure("b", 1, 5, 0, { waveM: null })), [false], "what is not known is not set beside others");
  assert.deepEqual(pick(), [false]);
});

test("departures in a row are one window, what is over is empty, and what is not known is apart", () => {
  const limits = { maxGustKn: 20, maxWaveM: 2, minPeriodS: 4 } as never;
  const at = (hour: number, level: "good" | "catch" | "unknown" | "none", more: { kind?: DepartureMark["kind"]; key?: string; gustKn?: number; late?: number } = {}): DepartureMark => {
    const mark = departure(`${hour}`, hour, 3, 0, { kind: more.kind ?? "within" });
    if (more.gustKn) mark.candidate.sample.steps.forEach((step) => Object.assign(step, { gustKn: more.gustKn }));
    Object.assign(mark.candidate, { marginMinutes: more.late ? -more.late : null });
    return { ...mark, judged: { level, notes: more.key ? [more.key] : [], key: `${level}${more.key ?? ""}`, reserves: null } };
  };
  const said = (marks: DepartureMark[], dark: { from: number; until: number }[] = []) => windowsOf(marks, dark, limits).map(({ kind, from, end, parts }) => `${kind} ${from / HOUR}-${end / HOUR}: ${parts.map((part) => `${part.level} ${part.from / HOUR}-${part.end / HOUR}`).join(", ")}`);
  assert.deepEqual(said([at(1, "good"), at(2, "good"), at(3, "catch", { key: "gusts" }), at(4, "catch", { key: "water" }), at(5, "none", { kind: "outside" }), at(6, "good")]), ["window 1-5: good 1-3, catch 3-4, catch 4-5", "window 6-7: good 6-7"], "each reason is a part of its own");
  assert.deepEqual(said([at(1, "good"), at(2, "unknown", { key: "fuel" }), at(3, "good")]), ["window 1-2: good 1-2", "unknown 2-3: unknown 2-3", "window 3-4: good 3-4"], "not known never joins or breaks into a colour");
  assert.deepEqual(said([at(1, "none")]), [], "a tank that runs out is no window either");
  assert.deepEqual(said([at(1, "good"), at(3, "good")]), ["window 1-4: good 1-4"], "one full hour left out between two that are alike");
  assert.deepEqual(windowsOf([at(1, "good"), at(3, "good")], [], limits)[0]!.parts[0]!.skipped, [{ from: 2 * HOUR, until: 3 * HOUR }], "and it is marked as not worked out");
  assert.deepEqual(said([at(1, "good"), at(3, "catch")]), ["window 1-2: good 1-2", "unknown 2-3: unknown 2-3", "window 3-4: catch 3-4"], "but not between two that differ");
  assert.deepEqual(said([at(1, "good"), at(8, "good")]), ["window 1-2: good 1-2", "unknown 2-8: unknown 2-8", "window 8-9: good 8-9"], "more than that was not worked out");
  assert.deepEqual(said([at(1, "good"), at(3, "good")], [{ from: 2 * HOUR, until: 3 * HOUR }]), ["window 1-2: good 1-2", "unknown 2-3: unknown 2-3", "window 3-4: good 3-4"], "nor over a hole in the weather");
  assert.deepEqual(said([at(1, "good")], [{ from: 2 * HOUR, until: 9 * HOUR }]), ["window 1-2: good 1-2", "unknown 2-9: unknown 2-9"]);
  assert.deepEqual(windowsOf([], [], limits), []);
  const [one, two] = windowsOf([at(1, "good"), at(2, "none", { kind: "outside" }), at(3, "good")], [], limits);
  assert.deepEqual([one!, two!].map(({ parts }) => parts[0]!.rows.map(({ mark }) => mark.id)), [["1"], ["3"]], "each window has its own departures");
  const worse = [at(1, "none", { kind: "outside", gustKn: 30 }), at(2, "none", { kind: "outside", gustKn: 22 }), at(3, "none", { kind: "outside", late: 120 })];
  assert.equal(closestOf(worse, limits)!.mark.id, "2", "the one that goes past the least");
  assert.equal(closestOf([at(1, "good")], limits), null);
});

test("in changing weather the rings of the options differ, add up, and name a limit that is broken", async () => {
  const app = open("settled-anchorage", false, store(), [changingTrialOf(supplied("passage-reserves"))]);
  app.send({ kind: "scenario", index: 2 });
  await app.settle();
  const rings = (name: string) => [...app.get("timeline-chosen").querySelectorAll(".donut")].filter((each) => each.getAttribute("title")!.startsWith(name));
  const seen = new Set<string>();
  const windows = app.blocks().length;
  let mixed = false;
  assert.ok(windows >= 2, "one before the strong wind and one after it");
  for (let index = 0; index < windows; index++) {
    app.open(index);
    for (const ring of [...rings("Wind"), ...rings("Waves:"), ...rings("Waves from"), ...rings("Sailing")]) {
      seen.add(ring.getAttribute("title")!);
      assert.equal([...ring.getAttribute("title")!.matchAll(/ (\d+)%/g)].reduce((sum, [, part]) => sum + Number(part), 0), 100);
      assert.equal(ring.querySelector(".donut-over"), null, "none in a window is over a limit");
      const arcs = [...ring.querySelectorAll("circle")];
      assert.equal(arcs.length, ring.getAttribute("title")!.split(", ").length);
      assert.ok(arcs.every((arc) => (arc as unknown as SVGElement).style.getPropertyValue("stroke") && !/^\s*$/.test(arc.getAttribute("data-kind")!)));
      mixed ||= arcs.length > 1;
      const [, following] = /^Waves from.*Following (\d+%)/.exec(ring.getAttribute("title")!) ?? [];
      if (ring.getAttribute("title")!.startsWith("Waves from")) assert.equal(ring.querySelector(".donut-most")!.textContent, following ?? "0%");
    }
    const key = app.text("timeline-key");
    for (const ring of rings("Wind")) for (const [, range] of ring.getAttribute("title")!.matchAll(/([\d–+]+ kn) /g)) assert.ok(key.includes(range!), "every colour is in the key");
  }
  app.press("view-compare");
  const offered = [...app.get("compare-which").children].map((each) => (each as HTMLElement).dataset.letter + " " + each.textContent);
  assert.equal(new Set(offered.map((each) => each.slice(2))).size, offered.length, "each departure once, with one letter");
  assert.ok(mixed && seen.size > 6, [...seen].join(" | "));

});

test("in light wind one departure with the engine beside the sails and one without are the same two passages in all three views", async () => {
  const app = open("settled-anchorage", false, store(), [assistTrialOf(supplied("passage-reserves"))]);
  app.send({ kind: "scenario", index: 2 });
  await app.settle();
  const names = app.options();
  assert.ok(/^A Arrives first/.test(names[0]!) && /^B No engine/.test(names[1]!), names.join(" | "));
  const lines = [...app.get("timeline-chosen").querySelectorAll(".option-sails")].map((line) => line.textContent);
  assert.deepEqual(lines.slice(0, 2), ["Full main and genoa all the way, with the engine for 2 h", "Full main and genoa all the way"]);
  assert.match(app.text("timeline-key"), /Sail \+ engine/);
  assert.ok(app.get("timeline-periods").querySelector('[data-letter="A B C"]'), "two hours apart they would cover each other");
  app.press("view-compare");
  for (const index of [0, 1]) app.fire(app.get("compare-which").children[index]!, "click");
  assert.deepEqual([...app.get("compare-which").children].slice(0, 2).map((each) => each.textContent!.replace(/^.*, /, "")), ["with engine", "full sail"]);
  const [engine, up, lasts, fuel] = ["Engine running", "Sails up", "Passage", "Fuel left"].map((name) => app.row(name)!) as [string[], string[], string[], string[]];
  assert.ok(/^2 h/.test(engine[0]!) && engine[1] === "None", engine.join(" | "));
  assert.deepEqual(up, lasts, "the sails are up all the way in both");
  assert.notEqual(lasts[0], lasts[1]);
  assert.match(fuel[0]!, /^23–24 L/, "3 L an hour for two hours out of 30, and 3.5 at most");
  assert.match(fuel[1]!, /\d L/);
  app.press("view-simulate");
  const phases = [...app.get("inspect-phases").children] as HTMLElement[];
  assert.equal(phases[0]!.dataset.mode, "assisted");
  assert.match(app.text("inspect-legend"), /Sail \+ engine.*Sail/);
  assert.match(app.text("inspect-figures"), /Boat speed3.8 knassumed with engine, [\d.]+ kn under sail alone/);
  assert.match(app.text("inspect-sails-note"), /^Made up for practice.*None of it was measured/);
});

test("one passage has its real tradeoffs in one scenario, and the same figures in every view", async () => {
  const app = open("settled-anchorage", false, store(), [wholeTrialOf(supplied("passage-reserves"))]);
  app.send({ kind: "scenario", index: 2 });
  await app.settle();
  const names = app.options();
  assert.deepEqual(names, ["A Arrives first Mon 05:00", "B Most sailing Mon 05:00", "C No sail change Mon 05:00", "D Lowest waves Mon 19:00", "E Under sail Mon 19:00"]);
  app.press("view-compare");
  const which = () => [...app.get("compare-which").children] as HTMLElement[];
  const both = (a: number, b: number) => { for (const each of which()) if (each.getAttribute("aria-pressed") === "true") app.fire(each, "click"); for (const index of [a, b]) app.fire(which()[index]!, "click"); };
  const SEA = "Head sea1 m or more, under 6 s";
  // The same hour: faster with fuel and less of the sea, or under sail with a reef before sunrise.
  both(0, 1);
  assert.deepEqual(["Arrive", "Passage", "Sails up", "Engine running", "Fuel left", SEA].map(app.row), [
    ["Mon 06:50", "Mon 07:18"], ["1 h 50 min", "2 h 18 min"], ["None", "2 h 18 min"], ["1 h 50 min05:00 to 06:50", "None"], ["24–25 L", "30 L"], ["55 minin one stretch", "1 h 15 minin one stretch"],
  ]);
  assert.deepEqual([app.row("Sail changes")![1], app.row("Night sail changes")![1]], ["1Mon 05:51, 9 min · Modelled underway", "1 start9 min in darkness"], "by the calculated sunrise");
  // Reefed from the start there is no work in the dark, and longer in the sea.
  both(1, 2);
  assert.deepEqual(["Passage", "Night sail changes", SEA].map((name) => app.row(name)![1]), ["2 h 33 min", "0 starts0 min in darkness", "1 h 30 minin one stretch"]);
  // Waiting for lower waves: with the engine before sunset, under sail after it.
  both(3, 4);
  assert.deepEqual(["Waves", SEA].map(app.row), [["0.7 m", "0.7 m"], ["None", "None"]]);
  assert.match(app.row("Arrival light")![0]!, /^DaylightAbout 16 min before sunset/);
  assert.match(app.row("Arrival light")![1]!, /^NightAbout 15 min after sunset/);
  // An hour later there is too much wind for full sail as she leaves. Nothing is made up for it, and the reason is there.
  both(0, 1);
  app.press("compare-later-1");
  await app.settle();
  assert.deepEqual([app.row("Arrive")![1], app.row(SEA)![1]!.startsWith("None")], ["--", false]);
  assert.ok(app.row("Limits")![1]!.includes("No time to reef before the stronger wind"), app.row("Limits")![1]!);
  app.press("compare-earlier-1");
  await app.settle();
  // The reefed one can leave then. It is worked out for that hour, and it is the same passage in Simulate.
  both(0, 2);
  app.press("compare-later-1");
  await app.settle();
  const arrive = app.row("Arrive")![1]!;
  assert.match(arrive, /^Mon 08:/);
  app.press("view-simulate");
  app.fire(app.get("inspect-which").children[2]!, "click");
  assert.ok(app.text("inspect-summary").includes(arrive), `${app.text("inspect-summary")} has ${arrive}`);
  app.press("inspect-leave-earlier");
  await app.settle();
  assert.match(app.text("inspect-summary"), /Mon 07:33/);
  app.fire(app.get("inspect-which").children[1]!, "click");
  assert.match(app.text("inspect-summary"), /Mon 07:18/);
  const cards = [...app.get("inspect-phases").children].map((each) => each.textContent!);
  assert.ok(cards.some((text) => /^Reefing.*9 min.*Night start/.test(text)), cards.join(" | "));
  app.fire(app.get("inspect-which").children[0]!, "click");
  assert.deepEqual([...app.get("inspect-phases").children].map((each) => (each as HTMLElement).dataset.mode), ["motor"], "nothing of the other option is on it");
});

test("as much of a short head sea is told apart when it is in one stretch and when it is in two", async () => {
  const app = open("settled-anchorage", false, store(), [chopTrialOf(supplied("passage-reserves"))]);
  app.send({ kind: "scenario", index: 2 });
  await app.settle();
  const names = app.options();
  assert.ok(/^A .*05:00/.test(names[0]!) && /^B .*Lowest waves.*09:00/.test(names[1]!), names.join(" | "));
  app.press("view-compare");
  assert.equal(app.get("sea-filter").hidden, true, "nothing is compared yet");
  for (const index of [0, 1]) app.fire(app.get("compare-which").children[index]!, "click");
  assert.equal(app.get("sea-filter").hidden, false);
  assert.deepEqual(app.row("Head sea1 m or more, under 6 s"), ["1 hin one stretch", "1 hlongest 30 min, in 2 stretches · 45 min of other sea between"]);
  const pick = (id: string, value: string) => { const all = [...app.get(id).querySelectorAll("option")] as HTMLOptionElement[]; for (const each of all) each.selected = false; all.find((each) => each.getAttribute("value") === value)!.selected = true; app.fire(app.get(id), "change"); };
  pick("sea-height", "1.5");
  assert.deepEqual(app.row("Head sea1.5 m or more, under 6 s"), ["None", "None"]);
  pick("sea-height", "1");
  app.press("view-simulate");
  app.fire(app.get("inspect-which").children[1]!, "click");
  const buttons = () => [...app.get("inspect-sea").querySelectorAll("button")];
  assert.match(app.text("inspect-sea"), /^Head sea 1 m or more, under 6 s: 1 h, longest 30 min/);
  assert.deepEqual(buttons().map((button) => button.textContent), ["09:00–09:30", "10:15–10:45"]);
  assert.equal(app.get("inspect-track").querySelectorAll(".strip-band").length, 2);
  app.fire(buttons()[1]!, "click");
  assert.match(app.text("inspect-at"), /10:15/);
  assert.match(app.text("inspect-figures"), /Waves1 m · 5\.8 s/);
  app.fire(app.get("inspect-which").children[0]!, "click");
  assert.deepEqual(buttons().map((button) => button.textContent), ["05:00–06:00"]);
});

test("without wind she motors with the sails down or the reefed main up over swell, and only with them down over flat water", async () => {
  const app = open("settled-anchorage", false, store(), [swellTrialOf(supplied("passage-reserves"))]);
  app.send({ kind: "scenario", index: 2 });
  await app.settle();
  const names = app.options();
  assert.ok(/^A .*sails down/i.test(names[0]!) && /^B .*main up/i.test(names[1]!), names.join(" | "));
  assert.ok([...app.get("timeline-chosen").querySelectorAll(".option")].some((card) => /^CLowest waves/.test(card.textContent!) && /Flat/.test(card.textContent!)), "flat water is no beam sea");
  assert.deepEqual(names.slice(3).map((name) => name.replace(/ [A-Z][a-z]+ \d\d:\d\d$/, "")), ["D Earliest, sails down", "E Earliest, main up"], "wherever there are waves, both are there");
  app.press("view-compare");
  for (const index of [0, 1]) app.fire(app.get("compare-which").children[index]!, "click");
  const [engine, up, lasts, arrive, fuel] = ["Engine running", "Sails up", "Passage", "Arrive", "Fuel left"].map((name) => app.row(name)!) as [string[], string[], string[], string[], string[]];
  assert.ok(engine[0]!.startsWith(lasts[0]!) && engine[1]!.startsWith(lasts[1]!), engine.join(" | "));
  assert.deepEqual(up, ["None", lasts[1]]);
  assert.equal(arrive[0], arrive[1]);
  assert.equal(fuel[0], fuel[1]);
  app.press("view-simulate");
  const phases = () => [...app.get("inspect-phases").children] as HTMLElement[];
  assert.ok(phases().every((card) => card.dataset.mode === "motor"));
  assert.match(app.text("inspect-figures"), /Sails setSails down/);
  app.fire(app.get("inspect-which").children[1]!, "click");
  assert.ok(phases().every((card) => card.dataset.mode === "steadied"));
  assert.match(app.text("inspect-legend"), /^Motor \+ reefed main$/);
  assert.match(app.text("inspect-figures"), /Boat speed6 knassumed.*Sails setMain with first reef/);
  assert.match(app.text("inspect-sails-note"), /How much it steadies her.*is not known/);
});

test("one departure with a reef on the way and one reefed before are the same two passages in all three views", async () => {
  const app = open("settled-anchorage", false, store(), [reefTrialOf(supplied("passage-reserves"))]);
  app.send({ kind: "scenario", index: 2 });
  await app.settle();
  const names = app.options();
  assert.ok(/^A Arrives first/.test(names[0]!) && /^B No sail change/.test(names[1]!), names.join(" | "));
  const lines = [...app.get("timeline-chosen").querySelectorAll(".option-sails")].map((line) => line.textContent);
  assert.match(lines[0]!, /^Full main and genoa, then first reef and reduced genoa from \d\d:\d\d$/);
  assert.equal(lines[1], "First reef and reduced genoa all the way");
  assert.ok(app.get("timeline-periods").querySelector('[data-letter="A B"]'), "neither covers the other");
  app.pick("A");
  app.pick("B");
  app.press("view-compare");
  assert.deepEqual([...app.get("compare-which").children].slice(0, 2).map((each) => each.textContent!.replace(/^.*, /, "")), ["reefs later", "reefed"]);
  const [changes, lasts] = [app.row("Sail changes")!, app.row("Passage")!];
  const from = lines[0]!.slice(-5);
  assert.ok(changes[0]!.includes(from) && /9 min/.test(changes[0]!) && changes[1] === "NoneModelled underway", changes.join(" | "));
  assert.deepEqual(app.row("Night sail changes"), ["1 start9 min in darkness", "0 starts0 min in darkness"]);
  assert.notEqual(lasts[0], lasts[1], "each has its own time");
  app.press("view-simulate");
  const phases = () => [...app.get("inspect-phases").children];
  const reef = phases().find((card) => /^Reefing/.test(card.getAttribute("aria-label")!))!;
  assert.match(reef.textContent!, /Night start/);
  app.fire(reef, "click");
  assert.match(app.text("inspect-phase-note"), /Modelled change from .* near .*9 min in darkness/);
  assert.ok(app.text("inspect-at").includes(from), "the same minute as on the card and in Compare");
  assert.match(app.text("inspect-figures"), /Boat speedNot counted.*Sails setFull main and genoachanging to first reef and reduced genoa/);
  assert.match(app.text("inspect-sails-note"), /^Made up for practice.*no advice/);
  app.fire(app.get("inspect-which").children[1]!, "click");
  assert.ok(phases().every((card) => !/^Reefing/.test(card.getAttribute("aria-label")!)));
  assert.match(app.text("inspect-figures"), /Sails setFirst reef and reduced genoa/);
  assert.match(app.text("inspect-phase-note"), /No modelled sail changes underway/);
  assert.doesNotMatch(app.text("inspect-phase-note"), /9 min in darkness/);
});

test("the scenario to try it out has its route and one window, and the same departure all the way to Inspect", async () => {
  const browser = store();
  const app = open("settled-anchorage", false, browser, [trialOf(supplied("passage-reserves"))]);
  await app.draw(WEST, EAST);
  const kept = browser.kept.get(KEY);
  assert.deepEqual([app.get("timeline").hidden, app.text("explore-practice")], [true, ""], "the usual map has none of it");
  app.send({ kind: "scenario", index: 2 });
  await app.settle();
  assert.match(app.text("explore-practice"), /^Practice weather until/);
  assert.deepEqual([app.count(), app.get("compare").hidden, app.get("inspect").hidden], [2, true, true]);
  assert.deepEqual(app.blocks(), ["Possible Mon 05:00–Wed 01:00", "Not known Wed 02:00–Thu 00:00"]);
  const levels = (id: string) => [...app.get(id).querySelectorAll("[data-level]")].map((part) => (part as HTMLElement).dataset.level);
  assert.deepEqual([levels("timeline-periods"), levels("timeline-chosen")], [["good", "catch"], ["good", "catch"]]);
  assert.match(app.told()[1]!, /^Leave Tue 21:00–Wed 01:00Water may be short/i, "amber says why");
  assert.deepEqual(app.options(), ["A Arrives first Mon 05:00", "B Most sailing Mon 17:00", "C Earliest Tue 21:00"]);
  assert.match(app.told()[0]!, /Tue \d\d:00 is not worked out/, "an hour without an answer is not green");
  assert.equal(app.get("timeline-periods").querySelectorAll(".skipped").length, 1);
  assert.match(app.told()[0]!, /BMost sailing Mon 17:003 h 16 min15kn gustWind: 10–20 kn 100%1 m\d\.\d%Waves: 1–1\.5 m 100%0%Following\. Waves from: Beam 100%100%Sailing: Sail 100%$/, "waves, time and sailing at a glance");
  assert.equal(app.get("timeline-periods").querySelectorAll(".dot").length, 3);
  assert.deepEqual(app.marks().sort(), ["A", "B", "C"]);
  assert.equal(app.get("timeline-chosen").querySelectorAll("input").length, 0, "nothing is compared from the map");
  app.card("B");
  assert.deepEqual([app.chosen(), app.marks().sort(), app.get("timeline-way").hidden, app.text("view-compare")], [["false", "true", "false"], ["A", "B*", "C"], false, "Compare"], "a card shows its way on the map");
  app.mark("C");
  assert.deepEqual([app.chosen(), app.marks().sort()], [["false", "false", "true"], ["A", "B", "C*"]], "and so does its letter");
  app.mark("C");
  assert.deepEqual([app.chosen(), app.get("timeline-way").hidden], [["false", "false", "false"], true], "and away again");
  app.press("view-compare");
  assert.deepEqual(app.picked(), ["A", "B", "C"], "every option, and none is compared yet");
  const limits = (id: string) => [...app.get(id).children].map((each) => (each as HTMLElement).dataset.level);
  assert.deepEqual(limits("compare-which"), ["good", "good", "catch"], "the same colours as on the map");
  app.pick("B");
  assert.deepEqual([app.compared(), app.text("view-compare")], [["B Mon 17:00", ""], "Compare (1)"]);
  assert.deepEqual([app.get("compare-route-0").hidden, app.get("compare-route-0").children.length], [true, 0], "no lists to choose from");
  app.pick("A");
  assert.deepEqual(app.compared(), ["B Mon 17:00", "A Mon 05:00"]);
  app.pick("C");
  assert.deepEqual([app.compared(), app.picked()], [["B Mon 17:00", "C Tue 21:00"], ["A", "B*", "C*"]], "the first one stays");
  assert.deepEqual(["earlier", "later"].map((name) => app.text(`compare-${name}-0`)), ["−1h", "+1h"]);
  app.press("compare-later-0");
  assert.deepEqual([app.compared()[0], app.picked()], ["B +1h Mon 18:00", ["A", "B +1h*", "C*"]]);
  assert.match(app.text("compare-rows"), /Arrival lightNightAbout \d+ min after sunset · Mon 21:/);
  assert.match(app.text("routes-info"), /Calculated sunrise/);
  app.press("view-simulate");
  assert.deepEqual(limits("inspect-which"), ["good", "good", "catch"]);
  const names = () => [...app.get("inspect-lanes").querySelectorAll(".along-head")].map((head) => head.children[0]!.textContent);
  assert.ok(names().includes("Apparent wind angle"));
  app.fire(app.get("inspect-from").children[1]!, "click");
  assert.ok(names().includes("Wind from, true") && names().includes("Waves from, true"));
  assert.match([...app.get("inspect-lanes").querySelectorAll(".value")][2]!.textContent!, /^\d{3}°$/);
  app.fire(app.get("inspect-which").children[1]!, "click");
  assert.match(app.text("inspect-at"), /^Mon 18:00/, "moved here as well");
  const bands = () => [...app.get("inspect-phases").querySelectorAll("[data-light]")].map((el) => el.getAttribute("data-light"));
  assert.deepEqual([...new Set(bands())], ["light", "dark"]);
  assert.match(app.text("inspect-basis"), /Calculated sunrise/);
  app.press("inspect-leave-earlier");
  assert.match(app.text("inspect-at"), /^Mon 17:00/);
  assert.equal(app.compared()[0], "B Mon 17:00", "and back in both");
  assert.deepEqual([...new Set(bands())], ["light"]);
  assert.match(app.text("compare-rows"), /Arrival lightDaylightAbout .* before sunset/);
  app.fire(app.get("inspect-which").children[0]!, "click");
  app.press("inspect-later");
  const along = app.text("inspect-at").replace(/^.* after/, "after");
  app.press("inspect-leave-later");
  assert.match(app.text("inspect-at"), /^Mon 06:/);
  assert.ok(app.text("inspect-at").endsWith(along), "as far along as before");
  assert.equal((app.get("inspect-which").children[0] as HTMLElement).dataset.letter, "A +1h");
  app.press("inspect-leave-earlier");
  app.fire(app.get("inspect-which").children[1]!, "click");
  app.press("view-simulate");
  assert.equal(app.get("inspect").hidden, false);
  const passages = () => [...app.get("inspect-which").children].map((button) => [(button as HTMLElement).dataset.letter, button.textContent, button.getAttribute("aria-pressed")]);
  assert.deepEqual(passages(), [["A", "Mon 05:00", "false"], ["B", "Mon 17:00", "true"], ["C", "Tue 21:00", "false"]], "every option, and the first that is compared");
  app.fire(app.get("inspect-which").children[0]!, "click");
  assert.match(app.text("inspect-at"), /^Mon 05:10/, "as far along the other one");
  app.press("view-map");
  assert.deepEqual([app.get("explore").hidden, app.get("compare").hidden, app.get("inspect").hidden, app.compared()], [false, true, true, ["B Mon 17:00", "C Tue 21:00"]], "looking at another one compares nothing");
  app.press("view-simulate");
  assert.deepEqual(passages().map(([, , pressed]) => pressed), ["true", "false", "false"], "the one that was looked at last");
  app.press("view-map");
  app.card("C");
  app.press("view-simulate");
  assert.deepEqual(passages().map(([, , pressed]) => pressed), ["false", "false", "true"], "or the one that was chosen on the map");
  app.press("view-compare");
  app.pick("B");
  assert.deepEqual(app.compared(), ["C Tue 21:00", ""], "and away again");
  app.pick("C");
  app.pick("B");
  app.press("view-simulate");
  app.fire(app.get("inspect-which").children[0]!, "click");
  for (let n = 0; n < 20 && !/^Mon 17:/.test(app.get("inspect-which").children[0]!.textContent!); n += 1) app.press("inspect-leave-later");
  assert.match(app.get("inspect-which").children[0]!.textContent!, /^Mon 17:/);
  app.press("view-compare");
  app.pick("A");
  assert.deepEqual(app.compared(), ["B Mon 17:00", "A Mon 05:00"], "never the same departure twice");
  assert.equal(app.run().reports.length, 0);
  assert.equal(browser.kept.get(KEY), kept, "the route to try is not kept");

  app.send({ kind: "scenario", index: 0 });
  await app.settle();
  assert.deepEqual([app.count(), app.get("timeline").hidden, app.get("compare").hidden, app.text("explore-practice")], [2, true, true, ""]);
  assert.equal(browser.kept.get(KEY), kept);
  app.send({ kind: "import", text: JSON.stringify({ ...JSON.parse(scenarioText("passage-idea")), id: TRIAL }) });
  assert.deepEqual([app.count(), app.text("explore-practice")], [0, ""], "an imported file cannot turn it on");
});

test("without a window the closest departure is told, with what it breaks, and no colour", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST);
  app.time("arrival", 1);
  await app.settle();
  assert.deepEqual([app.blocks(), app.told().length], [[], 1]);
  assert.match(app.told()[0]!, /^No window within your limitsAClosest Mon 07:00.* late/);
  assert.equal((app.get("timeline-chosen").children[0] as HTMLElement).dataset.level, "none");
  assert.match(app.text("explore-info"), / 0 within your limits/);
  app.pick("A");
  assert.deepEqual([app.told().length, app.text("view-compare")], [1, "Compare (1)"], "said once");
  app.time("arrival", -5);
  await app.settle();
  assert.equal(app.get("timeline").hidden, true);
});

test("letters stand on their own way, and where that is farthest from the others", () => {
  const [north, south] = [[[20, 39], [20.1, 39.1], [20.2, 39]], [[20, 39], [20.1, 38.9], [20.2, 39]]] as const;
  const [a, b] = placesOnWays([north, south]);
  assert.ok(a![1] > 39.05 && b![1] < 38.95);
  const [alone] = placesOnWays([[[20, 39], [20.2, 39]]]);
  assert.deepEqual(alone!.map((value) => value.toFixed(3)), ["20.100", "39.000"]);
  assert.deepEqual(placesOnWays([]), []);
});

test("which way to sail is looked at without a destination, and a place that is held becomes the route", async () => {
  const browser = store();
  const app = open("settled-anchorage", false, browser, [sailingTrialOf(supplied("passage-reserves"))]);
  await app.draw(WEST, EAST);
  const kept = browser.kept.get(KEY);
  assert.deepEqual([app.get("explore-sail-toggle").hidden, app.get("explore-sail").hidden], [true, true], "the usual map has none of it");
  app.send({ kind: "scenario", index: 2 });
  await app.settle();
  const fan = () => app.get("explore-map").querySelectorAll(".fan");
  const shape = () => [...fan()].map((part) => part.getAttribute("d")).join();
  let hour = 2;
  const leave = (to: number) => { for (; hour !== to; hour += Math.sign(to - hour)) app.press(to > hour ? "sail-later" : "sail-earlier"); };
  assert.deepEqual([app.count(), app.get("explore-sail").hidden, app.text("sail-when")], [0, false, "Mon 07:00–19:00"], "it begins when it is light, and lasts 12 hours at most");
  assert.ok(fan().length > 0);
  const morning = shape();
  const strip = app.get("sail-track");
  assert.deepEqual([...strip.querySelectorAll(".strip-day b")].map((each) => each.textContent), ["Mon 14", "Tue 15", "Wed 16"], "the same strip as in Simulate");
  assert.deepEqual([...strip.querySelectorAll(".strip-band")].map((each) => (each as HTMLElement).dataset.kind), ["dark", "light", "dark", "light", "dark", "unknown"]);
  app.press("sail-play");
  assert.equal(app.get("sail-play").getAttribute("aria-label"), "Pause");
  await new Promise((done) => setTimeout(done, 700));
  assert.match(app.text("sail-when"), /^Mon 08:00–/, "it plays one hour after the other");
  app.press("sail-earlier");
  assert.deepEqual([app.get("sail-play").getAttribute("aria-label"), app.text("sail-when")], ["Play through the hours", "Mon 07:00–19:00"], "a step by hand pauses it");
  leave(12);
  assert.equal(app.text("sail-when"), "Mon 17:00–20:05");
  assert.notEqual(shape(), morning, "the wind has turned");
  app.press("sail-more");
  assert.deepEqual([app.text("sail-hours"), app.text("sail-when")], ["2 h", "Mon 17:00–19:05"]);
  leave(18);
  assert.deepEqual([app.text("explore-state"), fan().length, app.text("sail-when")], ["It is dark then", 0, "Mon 23:00"]);
  app.fire([...app.get("sail-length").children][1]!, "click");
  assert.deepEqual([app.text("sail-hours"), app.text("explore-state")], ["4 h", "Dark by then"]);
  leave(47);
  assert.match(app.text("explore-state"), /Daylight not known · Weather not known after Wed 05:00/);
  leave(6);
  assert.deepEqual([app.count(), browser.kept.get(KEY)], [0, kept], "looking sets nothing and keeps nothing");
  app.put(EAST);
  await app.settle();
  assert.deepEqual([app.count(), app.get("explore-sail").hidden, fan().length, app.get("timeline").hidden], [2, true, 0, false], "from the yacht to the place, as any route");
  assert.deepEqual(["earliest", "latest", "arrival"].map((name) => (app.get(`time-${name}`) as HTMLInputElement).value), ["", "", ""], "the time that was looked at is not a wish");
  app.press("explore-undo");
  assert.deepEqual([app.count(), app.get("explore-sail").hidden, fan().length > 0], [0, false, true], "and back");
  app.press("explore-sail-toggle");
  assert.deepEqual([app.get("explore-sail").hidden, fan().length, app.text("explore-state")], [true, 0, ""]);
  app.put(WEST);
  app.press("explore-sail-toggle");
  assert.deepEqual([app.count(), fan().length > 0], [1, true], "from a place that was set");
  app.send({ kind: "scenario", index: 0 });
  await app.settle();
  assert.deepEqual([app.count(), browser.kept.get(KEY), fan().length, app.get("explore-sail-toggle").hidden], [2, kept, 0, true]);
});

test("area selection clears consent and a stale quote cannot be used", async t => {
  const calls: string[] = [];
  const app = open("settled-anchorage", false, store(), [], {
    list: async () => [], hour: async () => null,
    quote: async (area, _, token) => {
      calls.push(token ?? area);
      return { area, units: 18, covered: 1, entry: null, first: Date.now(), last: Date.now() + 119 * 3600000,
        message: "Not cached", token: "whole-token", until: Date.now() + 60000 };
    },
  });
  await app.draw(WEST, EAST);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2027, 0, 1) });
  const choose = (name: string, index: number) => {
    const el = app.get(name);
    (el.children[index] as HTMLOptionElement).selected = true;
    app.fire(el, "change");
  };
  app.press("explore-archive-toggle");
  choose("archive-title", 1);
  choose("area-choice", 3);
  assert.deepEqual(calls, []);
  app.press("area-check");
  await new Promise(resolve => setImmediate(resolve));
  assert.match(app.text("area-result"), /1 of 9/);
  app.press("area-obtain");
  assert.deepEqual(calls, ["whole"]);
  const consent = app.get("area-consent") as HTMLInputElement;
  consent.checked = true;
  app.fire(consent, "change");
  choose("area-choice", 2);
  assert.ok(!consent.checked && app.get("area-offer").hidden);
  app.press("area-check");
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(60000);
  assert.match(app.text("area-result"), /expired/);
  assert.deepEqual(calls, ["whole", "east"]);
});

test("the current forecast clears at the selected hour and at cache expiry, even during a read", async t => {
  const first = Date.UTC(2027, 0, 2, 12), second = first + 3_600_000;
  const entry: ArchiveEntry = { id: "a", retrieved: first - 1000, expiresAt: first + 1000, hours: [first, second], bounds: [19, 36, 22, 40] };
  const reads: AbortSignal[] = [];
  const reader: ArchiveReader = {
    list: async (_, current) => current ? [{ ...entry, hours: entry.hours.filter(hour => hour > Date.now()) }] : [],
    hour: async (id, at, signal) => {
      reads.push(signal);
      if (at === second) return new Promise(() => {});
      return { acquisition: { id, expiresAt: entry.expiresAt }, validAt: at, layers: [{ layer: "wind", cells: [] }] } as unknown as ArchiveHour;
    },
  };
  const app = open("settled-anchorage", false, store(), [], reader);
  await app.draw(WEST, EAST);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: first - 500 });
  app.press("explore-archive-toggle");
  const mode = app.get("archive-title");
  (mode.children[1] as HTMLOptionElement).selected = true;
  app.fire(mode, "change");
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));
  await settle();
  t.mock.timers.tick(100);
  await settle();
  assert.equal(app.get("archive-time").hidden, false);
  t.mock.timers.tick(400);
  assert.match(app.text("archive-spot"), /hour has passed/);
  assert.equal(app.get("archive-time").hidden, true);
  assert.equal(reads.length, 1, "no automatic jump to another hour");
  app.press("archive-recheck");
  await settle();
  t.mock.timers.tick(100);
  await settle();
  assert.match(app.text("archive-when"), /13:00/);
  t.mock.timers.tick(900);
  assert.equal(reads[1]!.aborted, true);
  assert.match(app.text("archive-spot"), /Forecast expired/);
  assert.equal(app.text("archive-source"), "");
});

test("a saved forecast is only looked at: on request, with its own time, and never one that is out of turn", async () => {
  const H = 3_600_000, T = Date.UTC(2026, 11, 28, 18);
  const entry = (id: string): ArchiveEntry => ({ id, retrieved: T + 1, expiresAt: T + 6 * H, hours: [T, T + H, T + 2 * H], bounds: [19, 36, 22, 40] });
  const view = (id: string, at: number) => ({ status: "archived-forecast", mode: "historical-inspection", validAt: at, expired: true, routeEligible: false, attribution: "By Open-Meteo.com", acquisition: { id }, layers: [{ layer: "wind", cells: [] }, { layer: "waves", cells: [] }] }) as unknown as ArchiveHour;
  const asked: { id: string; at: number; signal: AbortSignal; answer: (view: ArchiveHour | null) => void; fail: (error: Error) => void }[] = [];
  let entries: ArchiveEntry[] = [entry("a"), entry("b")], lists = 0;
  const archive: ArchiveReader = { list: async () => (lists++, entries), hour: (id, at, signal) => new Promise((answer, fail) => asked.push({ id, at, signal, answer, fail })) };
  const browser = store();
  const app = open("settled-anchorage", false, browser, [trialOf(supplied("passage-reserves"))], archive);
  await app.draw(WEST, EAST);
  const before = () => JSON.stringify([app.line(), app.names(), browser.kept.get(KEY), app.text("explore-state")]);
  const was = before();
  assert.deepEqual([lists, asked.length, app.get("explore-archive").hidden], [0, 0, true], "nothing is asked for by itself");
  const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
  app.press("explore-archive-toggle");
  await settle();
  assert.deepEqual([lists, asked.map(({ id, at }) => [id, at]), app.text("archive-when")], [1, [["a", T + H]], "Mon 28 Dec 2026 19:00 UTC"]);
  let index = 1;
  const move = (to: number) => { for (; index !== to; index += Math.sign(to - index)) app.fire(app.get("archive-strip"), "keydown", { key: to > index ? "ArrowRight" : "ArrowLeft" }); };
  move(2);
  assert.ok(asked[0]!.signal.aborted);
  await settle();
  asked[0]!.answer(view("a", T + H));
  await settle();
  assert.doesNotMatch(app.text("explore-credit"), /Open-Meteo/, "the answer that came too late is not shown");
  asked[1]!.answer(view("a", T + 2 * H));
  await settle();
  assert.deepEqual([app.text("archive-when"), app.text("archive-source")], ["Mon 28 Dec 2026 20:00 UTC", "Retrieved Mon 28 Dec 2026 18:00 UTC, out of date since Tue 29 Dec 2026 00:00 UTC"]);
  move(1);
  asked[2]!.answer(null);
  await settle();
  assert.equal(app.text("archive-spot"), "Nothing is known for this hour");
  move(0);
  asked[3]!.fail(new ArchiveError("Saved forecasts cannot be read"));
  await settle();
  assert.equal(app.text("archive-spot"), "Saved forecasts cannot be read");
  assert.equal(before(), was, "the route and what is kept stay as they were");
  app.fire(app.get("archive-strip"), "keydown", { key: "ArrowLeft" });
  assert.equal(app.get("archive-strip").getAttribute("aria-valuenow"), "0", "nothing before the first hour");
  move(1);
  move(0);
  move(1);
  await settle();
  assert.deepEqual(asked.slice(4).map(({ at }) => at), [T + H, T + H], "the hours between are not asked for");
  app.press("explore-archive-toggle");
  assert.deepEqual([asked[4]!.signal.aborted, app.get("explore-archive").hidden], [true, true]);
  entries = [];
  app.press("explore-archive-toggle");
  await settle();
  assert.deepEqual([app.text("archive-spot"), app.get("archive-time").hidden, app.get("archive-which").hidden], ["No saved forecast on this computer", true, true]);
  const mode = app.get("archive-title") as HTMLSelectElement;
  (mode.children[1] as HTMLOptionElement).selected = true;
  app.fire(mode, "change");
  await settle();
  assert.match(app.text("archive-spot"), /No current forecast/);
  assert.equal(asked.length, 6, "a miss never triggers a download or a historical fallback");
  const next = Math.ceil(Date.now() / H) * H + H;
  entries = [{ ...entry("now"), retrieved: Date.now(), expiresAt: Date.now() + 6 * H, hours: [next - 3 * H, next, next + H] }];
  app.fire(mode, "change");
  await settle();
  assert.deepEqual([asked[6]!.id, asked[6]!.at, app.get("archive-strip").getAttribute("aria-valuenow")], ["now", next, "0"], "no step back to an hour that has passed");
  assert.match(app.text("archive-when"), / UTC$/);
  app.fire(app.get("archive-strip"), "keydown", { key: "ArrowRight" });
  await settle();
  assert.deepEqual([asked[6]!.signal.aborted, asked[7]!.at], [true, next + H], "the same steps for the current forecast");
  asked[7]!.answer({ ...view("now", next + H), acquisition: { id: "now", expiresAt: Date.now() - 1 } } as unknown as ArchiveHour);
  await settle();
  assert.match(app.text("archive-spot"), /expired/);
  assert.ok(app.get("archive-time").hidden);
  app.send({ kind: "scenario", index: 2 });
  assert.deepEqual([app.get("explore-archive").hidden, app.get("weather-menu").hidden], [true, true], "not among made up weather");
});

test("play goes through the hours, waits for a slow one, keeps what is shown until then, and stops by hand and at the end", async (t) => {
  const H = 3_600_000, T = Date.UTC(2026, 11, 28, 22);
  const entry: ArchiveEntry = { id: "a", retrieved: T, expiresAt: T + 6 * H, hours: [T, T + H, T + 2 * H, T + 4 * H], bounds: [19, 36, 22, 40] };
  const asked: { at: number; answer: () => void }[] = [];
  const wind = (at: number) => ({ layer: "wind", speedKn: 10, gustKn: 20 + (at - T) / H, fromDeg: 0, vector: null });
  const archive: ArchiveReader = { list: async () => [entry], hour: (id, at) => new Promise((answer) => asked.push({ at, answer: () => answer({ status: "archived-forecast", validAt: at, expired: true, attribution: "By Open-Meteo.com", acquisition: { id }, layers: [{ layer: "wind", cells: [{ returned: { longitude: 20, latitude: 39 }, requests: [], sample: wind(at), limitation: null }] }, { layer: "waves", cells: [] }] } as unknown as ArchiveHour) })) };
  const app = open("settled-anchorage", false, store(), [], archive);
  await app.draw(WEST, EAST);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: T + 9 * H });
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  const last = () => asked.at(-1)!;
  const old = () => app.get("explore-map").dataset.old;
  app.press("explore-archive-toggle");
  await settle();
  app.fire(app.get("archive-strip"), "keydown", { key: "Home" });
  t.mock.timers.tick(80);
  last().answer();
  await settle();
  assert.deepEqual([last().at, old()], [T, "false"]);
  app.press("archive-play");
  t.mock.timers.tick(500);
  assert.deepEqual([last().at, old()], [T + H, "true"], "the hour before is marked as such");
  const shown = () => [app.text("archive-when"), app.text("archive-next")];
  assert.deepEqual(shown(), ["Mon 28 Dec 2026 22:00 UTC", "→ 23:00"], "the time is that of the arrows, from the first moment");
  assert.match(app.get("archive-strip").getAttribute("aria-valuetext")!, /23:00 UTC is being read, .*22:00 UTC is shown/);
  const count = asked.length;
  t.mock.timers.tick(1500);
  assert.equal(asked.length, count, "it waits");
  last().answer();
  await settle();
  assert.equal(old(), "false");
  assert.deepEqual(shown(), ["Mon 28 Dec 2026 23:00 UTC", ""]);
  t.mock.timers.tick(500);
  assert.equal(last().at, T + 2 * H);
  last().answer();
  await settle();
  app.fire(app.get("archive-strip"), "touchstart");
  t.mock.timers.tick(2000);
  assert.deepEqual([last().at, app.get("archive-play").getAttribute("aria-label")], [T + 2 * H, "Play through the hours"], "a hand on it stops it");
  app.press("archive-play");
  t.mock.timers.tick(500);
  assert.equal(last().at, T + 4 * H, "an hour that is not there is passed over");
  last().answer();
  await settle();
  t.mock.timers.tick(500);
  assert.equal(app.get("archive-play").getAttribute("aria-label"), "Play through the hours", "the end");
  assert.deepEqual([...app.get("archive-layer").children].map((button) => button.textContent), ["Wind, kn", "Gusts, kn", "Waves, m"]);
  assert.equal(app.get("archive-track").querySelectorAll("[data-missing]").length, 1, "the gap is seen on the strip");
});
