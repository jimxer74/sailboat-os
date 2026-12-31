import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { departuresOf, readDraft, readPlace, textsOf, timesFor, writePlace, timesOfOrdered } from "../src/explore.js";
import type { Command, Report } from "../src/link.js";
import { draftSession, waypointSession, practiceDraft } from "../src/passage-draft/index.js";
import { exactly } from "../src/format.js";
import { evidenceOf } from "../src/run.js";
import { mount } from "../src/view.js";
import { supplied } from "./helpers.js";

const HOUR = 3_600_000;
const [FROM, TO] = [[20.075, 39.2], [20.285, 39.2]] as const;
const START = supplied("settled-anchorage").start;

test("a place is read as it is written, and never guessed", () => {
  for (const text of ["39°12.000′N 020°04.500′E", "39 12 N 20 4.5 E", "39.2 20.075", "39.2, 20.075", "39.2,20.075", "39,2 20,075"]) {
    const [lon, lat] = readPlace(text)!;
    assert.ok(Math.abs(lon - 20.075) < 1e-9 && Math.abs(lat - 39.2) < 1e-9, text);
  }
  assert.equal(writePlace([20.075, 39.2]), "39°12.000′N 020°04.500′E");
  assert.ok(readPlace("39 12 S 20 4.5 W")!.every((value) => value < 0));
  for (const text of ["", "39.2", "39°72′N 20°4′E", "north 20", "99 20", "39.2 20.075 3"]) assert.equal(readPlace(text), null, text);
});

test("the untouched form is the practice draft, and what is wrong is said and not filled in", () => {
  const { from, until } = timesFor(START, START);
  const read = (change = {}, ends: readonly [readonly [number, number], readonly [number, number]] = [FROM, TO]) => readDraft(START, ends, { ...textsOf(START), ...change }, from, until);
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

test("departure times are even, never many, and never start in the past", () => {
  assert.deepEqual(departuresOf(0, 3 * HOUR), [0, 1, 2, 3].map((hour) => hour * HOUR));
  for (let hours = 1; hours <= 48; hours += 1) {
    const times = departuresOf(0, hours * HOUR);
    assert.ok(times.length <= 10 && times[0] === 0 && times.at(-1) === hours * HOUR && times.every((at, index) => !index || at > times[index - 1]!));
  }
  assert.equal(timesFor(START, START).from, START + 2 * HOUR);
  assert.equal(timesFor(START, START + 5.5 * HOUR).from, START + 6 * HOUR);
});

const until = async (ready: () => boolean) => {
  for (let n = 0; n < 400; n += 1) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("it never came");
};
function open(name: string) {
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, [supplied(name), supplied("passage-idea")], { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const fire = (element: Element, type: string, more: object = {}) => { const event = document.createEvent("Event"); event.initEvent(type, true, true); Object.assign(event, more); element.dispatchEvent(event); };
  fire(get("page-plan"), "click");
  const app = {
    get, send,
    text: (id: string) => get(id).textContent!,
    press: (id: string) => fire(get(id), "click"),
    tab: (label: string) => fire([...get("plan-kind").children].find((button) => button.textContent === label)!, "click"),
    type: (field: string, value: string) => { (get(`explore-${field}`) as HTMLInputElement).value = value; fire(get(`explore-${field}`), "input"); },
    value: (field: string) => (get(`explore-${field}`) as HTMLInputElement).value,
    /** Puts a point in the middle and then writes where it is, so that no test has to wait for a hold. */
    middle: () => { get("explore-map").getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect; fire(get("explore-add"), "click"); },
    add: (place: string) => { app.middle(); app.move(app.count() - 1, place); },
    move: (index: number, place: string) => { app.tap(index); app.write(place); if (!get("explore-point").hidden) fire(get("explore-map"), "click", { clientX: 1, clientY: 1 }); },
    write: (place: string) => { (get("explore-point-at") as HTMLInputElement).value = place; fire(get("explore-point-at"), "change"); },
    /** On the still map, which the tests have, points are tapped where they are. */
    tap: (index: number) => { const mark = get("explore-map").querySelectorAll(".end-mark")[index]!; const [x, y] = mark.getAttribute("transform")!.match(/-?[\d.]+/g)!.map(Number); const box = get("explore-map").querySelector("svg")!.getAttribute("viewBox")!.split(" ").map(Number); fire(get("explore-map"), "click", { clientX: ((x! - box[0]!) / box[2]!) * 100, clientY: ((y! - box[1]!) / box[3]!) * 100 }); },
    count: () => get("explore-map").querySelectorAll(".end-mark").length,
    line: () => get("explore-map").querySelector(".route")?.getAttribute("d") ?? null,
    ready: () => until(() => get("explore-map").querySelector("svg") !== null),
    draw: async (...places: string[]) => { await app.ready(); for (const place of places) app.add(place); await app.settle(); },
    change: (field: string, value: string) => { app.type(field, value); fire(get(`explore-${field}`), "change"); },
    settle: () => until(() => !/Working/.test(app.text("explore-state") + app.text("routes-state") + app.text("compare-rows"))),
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
  assert.deepEqual([app.get("compare").hidden, app.get("no-passage").hidden, app.text("explore-state"), app.get("explore-undo").hidden], [true, true, "Hold on the map to set where you start", true]);
  assert.equal(app.get("explore-form").querySelectorAll('[type="submit"]').length, 0, "nothing to press for it");
  await app.draw(WEST);
  assert.deepEqual([app.text("explore-state"), app.line(), app.get("compare").hidden], ["Hold again to set where you go", null, true], "one point is not a route");
  await app.draw(EAST);
  assert.match(app.text("explore-state"), /^[\d.]+ NM · .+ · shortest of \d+ ways$/);
  assert.ok(app.line()!.split("L").length > 2, "the way goes round the land and not straight across it");
  assert.equal(app.get("compare").hidden, false);
  assert.equal(app.get("compare-rows").children.length, 0, "nothing is chosen for the crew");
  app.choose(0, 0);
  app.choose(1, 1);

  // The same figures as the calculation gives by itself.
  const run = app.run();
  const { from, until: last } = timesFor(run.scenario.start, run.now);
  const { draft } = readDraft(run.scenario.start, [readPlace(WEST)!, readPlace(EAST)!], textsOf(run.scenario.start), from, last);
  const view = (await draftSession().calculate(evidenceOf(run), { staleAfterMs: 600_000, waterSoonMs: HOUR, endsAt: run.scenario.end }, draft!))!;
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
  app.press("explore-until-less");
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
  assert.deepEqual([app.get("explore-point").hidden, app.text("explore-point-name"), app.text("explore-state")], [false, "2", "Hold on the map to move point 2"]);
  assert.deepEqual(readPlace(app.value("point-at"))!.map((value) => value.toFixed(3)), ["20.285", "39.200"]);
  app.press("explore-add");
  await app.settle();
  assert.deepEqual([app.count(), app.get("explore-point").hidden], [2, true], "it moved, and is let go");
  app.press("explore-undo");
  await app.settle();
  assert.equal(app.line(), line, "as it was");
  app.tap(0);
  app.write("nowhere");
  assert.equal(app.get("explore-point-at").getAttribute("aria-invalid"), "true");
  assert.equal(app.line(), line, "what cannot be read changes nothing");
  app.press("explore-point-remove");
  assert.deepEqual([app.count(), app.line(), app.text("explore-state")], [1, null, "Hold again to set where you go"]);
  app.press("explore-undo");
  app.press("explore-clear");
  assert.deepEqual([app.count(), app.get("explore-clear").hidden], [0, true]);
  app.press("explore-undo");
  await app.settle();
  assert.equal(app.line(), line);
});

test("three points and more are one whole route in their order, with its time, and no comparison", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.23 20.03", "39.23 20.06", "39.23 20.09");
  assert.match(app.text("explore-state"), /^2\.8 NM · [^·]+$/);
  assert.equal(app.get("compare").hidden, true);
  assert.match(app.text("explore-info"), /Water and fuel .* only between two points/);
  const points = [[20.03, 39.23], [20.06, 39.23], [20.09, 39.23]] as const;
  const run = app.run();
  const { from, until: last } = timesFor(run.scenario.start, run.now);
  const { draft } = readDraft(run.scenario.start, points, textsOf(run.scenario.start), from, last);
  const { comparison } = await waypointSession().calculate(points, draft!.marginM, { now: run.now, draft: draft! });
  const spans = comparison!.samples.map(({ estimate, departure }) => estimate!.arrival - departure);
  assert.ok(app.text("explore-state").includes(exactly(Math.min(...spans))), "the calculated time");

  const line = app.line();
  app.add("39.25 20.09");
  assert.equal(app.line(), null, "what was worked out goes at once");
  await app.settle();
  assert.ok(app.line()!.startsWith(line!), "a further point comes after the others");
  app.press("explore-undo");
  app.press("explore-undo");
  await app.settle();
  assert.equal(app.line(), line);
  app.send({ kind: "step" });
  assert.equal(app.line(), line, "the way stays while its times are worked out again");
  await until(() => app.text("explore-state").includes("·"));
  assert.match(app.text("explore-state"), /^2\.8 NM · \d/);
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
  for (let n = 0; n < 38; n += 1) app.press("explore-until-more");
  await app.settle();
  assert.match(app.text("explore-state"), /^2\.8 NM · \d.+ · no time for \d of \d+ departures: (no forecast|forecast expired)/);
});

test("limits that a longer route breaks are said, and eight points are the most", async () => {
  const app = open("settled-anchorage");
  await app.draw(WEST, EAST, WEST);
  assert.match(app.text("explore-state"), /^21\.9 NM · time not worked out: it ends where it starts$/, "there and back again is a way too");
  assert.ok(app.line());
  app.add(EAST);
  await app.settle();
  assert.match(app.text("explore-state"), /^32\.8 NM · .+ · Gusts 23 kn, limit 20$/);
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
  assert.deepEqual([app.get("explore-from-yacht").hidden, app.text("explore-state")], [true, "Hold again to set where you go"]);
  app.middle();
  assert.match(app.text("explore-state"), /Point 1 is outside the known coastline/, "it is not moved to where routes are known");
  assert.equal(app.run(), run);
});

test("land, limits that make no sense, and times beyond the weather are said, and give no figures", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.2 20.17", EAST);
  assert.match(app.text("explore-state"), /start is on land/);
  assert.deepEqual([app.get("compare").hidden, app.line()], [true, null]);
  app.move(0, "39.23 20.03");
  app.move(1, "39.23 20.06");
  app.change("gust", "x");
  assert.deepEqual([app.get("compare").hidden, app.get("explore-gust").getAttribute("aria-invalid"), app.text("explore-state")], [true, "true", "The route is not worked out"]);
  app.press("explore-reset");
  for (let n = 0; n < 38; n += 1) app.press("explore-until-more");
  await app.settle();
  const last = app.get("compare-route-0").querySelectorAll("optgroup option").length - 1;
  app.choose(0, last);
  assert.match(app.text("compare-rows"), /No forecast|Forecast expired/);
  assert.equal(app.row("Distance")?.[0]?.match(/NM/) ?? null, null);
});

test("a time that has passed since gives no figures", async () => {
  const app = open("settled-anchorage");
  await app.draw("39.23 20.03", "39.23 20.06");
  app.choose(0, 0);
  assert.match(app.row("Distance")![0]!, /NM/);
  const from = timesFor(START, START).from;
  while (app.run().now <= from) app.send({ kind: "step" });
  await app.settle();
  assert.match(app.text("compare-rows"), /This time has passed/);
  assert.doesNotMatch(app.row("Distance")?.[0] ?? "", /NM/);
});

test("without a real forecast there is the way round the land, and no time or comparison", async () => {
  const app = open("settled-anchorage");
  const mode = (label: string) => { const button = [...app.get("explore-mode").children].find((each) => each.textContent === label) as HTMLElement; const event = button.ownerDocument.createEvent("Event"); event.initEvent("click", true, true); button.dispatchEvent(event); };
  await app.draw(WEST, EAST);
  const line = app.line();
  mode("Real forecast");
  await app.settle();
  assert.deepEqual([app.get("compare").hidden, app.line(), app.text("explore-weather")], [true, line, "No real forecast can be used yet"]);
  assert.match(app.text("explore-state"), /^[\d.]+ NM · shortest/, "a distance and no time");
  assert.doesNotMatch(app.text("explore-info"), /made up/);
  mode("Practice weather");
  await app.settle();
  assert.equal(app.get("compare").hidden, false);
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
