import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { departuresOf, readDraft, readPlace, textsOf, timesFor, writePlace } from "../src/explore.js";
import type { Command, Report } from "../src/link.js";
import { draftSession, practiceDraft } from "../src/passage-draft/index.js";
import { evidenceOf } from "../src/run.js";
import { mount } from "../src/view.js";
import { supplied } from "./helpers.js";

const HOUR = 3_600_000;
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
  const read = (change = {}) => readDraft(START, { ...textsOf(START), ...change }, from, until);
  const draft = read().draft!;
  const practice = practiceDraft(START);
  assert.deepEqual({ ...draft, origin: 0, destination: 0, departures: 0 }, { ...practice, origin: 0, destination: 0, departures: 0 });
  for (const end of ["origin", "destination"] as const) draft[end].forEach((value, axis) => assert.ok(Math.abs(value - practice[end][axis]!) < 1e-9));
  assert.deepEqual([read({ current: "" }).draft!.current, read({ motor: "" }).draft!.propulsion], [null, { kind: "sail-only" }]);
  assert.equal(read({ wave: "1,5" }).draft!.criteria.maxWaveM, 1.5);
  for (const [change, field, text] of [
    [{ start: "here" }, "start", /write it like/], [{ start: "38 20" }, "start", /outside the known coastline/],
    [{ destination: textsOf(START).start }, "destination", /same place/], [{ gust: "" }, "gust", /0 to 250 kn/], [{ gust: "-3" }, "gust", /0 to/],
    [{ motor: "12" }, "motor", /2 to 10 kn/], [{ "wind-min": "19", "wind-max": "9" }, "wind-max", /at least 19/],
  ] as const) {
    const { draft: none, problem } = read(change);
    assert.equal(none, null);
    assert.equal(problem!.field, field);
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
    tap: (across: number, down: number) => { get("explore-map").getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect; fire(get("explore-map"), "click", { clientX: across, clientY: down }); },
    calculate: async () => { fire(get("explore-form"), "submit"); await app.settle(); },
    settle: () => until(() => !/Working/.test(app.text("routes-state") + app.text("compare-rows"))),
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

test("from an ordinary scenario a passage is tried out, compared, looked along and changed, and nothing is reported", async () => {
  const app = open("settled-anchorage");
  const before = [app.said(), app.run()];
  assert.deepEqual([app.get("explore").hidden, app.get("compare").hidden, app.get("no-passage").hidden], [false, true, true]);
  assert.match(app.text("explore-weather"), /^Practice weather until/);
  await app.calculate();
  assert.equal(app.get("compare").hidden, false);
  assert.equal(app.get("compare-rows").children.length, 0, "nothing is chosen for the crew");
  app.choose(0, 0);
  app.choose(1, 1);

  // The same figures as the calculation gives by itself.
  const run = app.run();
  const { from, until: last } = timesFor(run.scenario.start, run.now);
  const { draft } = readDraft(run.scenario.start, textsOf(run.scenario.start), from, last);
  const view = (await draftSession().calculate(evidenceOf(run), { staleAfterMs: 600_000, waterSoonMs: HOUR, endsAt: run.scenario.end }, draft!))!;
  assert.deepEqual(app.row("Distance"), view.samples.slice(0, 2).map(({ estimate }) => `${Number(estimate!.distanceNm.toFixed(1))} NM`));

  app.press("compare-inspect-0");
  assert.deepEqual([app.get("explore").hidden, app.get("inspect-chart").hidden], [true, false]);
  assert.doesNotMatch(app.text("inspect-basis") + app.text("routes-info"), /draft-|practice-1/);
  app.press("inspect-close");

  const distance = app.row("Distance")![0];
  app.type("destination", "39.23 20.06");
  assert.equal(app.get("compare").hidden, true, "what was calculated goes at once");
  app.type("start", "39.23 20.03");
  await app.calculate();
  assert.equal(app.get("compare-rows").children.length, 0, "routes between other places are not kept");
  app.choose(0, 0);
  assert.notEqual(app.row("Distance")![0], distance);
  const kept = app.row("Distance")![0];
  app.press("explore-until-less");
  await app.calculate();
  assert.equal(app.row("Distance")![0], kept, "the same route at the same time stays chosen");
  app.press("explore-reset");
  assert.deepEqual([app.value("start"), app.get("compare").hidden, app.text("explore-calculate")], [textsOf(START).start, true, "Calculate"]);
  app.press("page-stay");
  assert.deepEqual([app.said(), app.run()], before);
});

test("land, places outside, and times beyond the weather are said, and give no figures", async () => {
  const app = open("settled-anchorage");
  app.type("start", "39.2 20.17");
  await app.calculate();
  assert.match(app.text("routes-state"), /start is on land/);
  assert.equal(app.get("compare-table").hidden, true);
  app.type("start", "38 20");
  await app.calculate();
  assert.match(app.text("explore-error"), /outside the known coastline/);
  assert.deepEqual([app.get("compare").hidden, app.get("explore-start").getAttribute("aria-invalid")], [true, "true"]);
  app.press("explore-reset");
  app.type("start", "39.23 20.03");
  app.type("destination", "39.23 20.06");
  for (let n = 0; n < 38; n += 1) app.press("explore-until-more");
  await app.calculate();
  const last = app.get("compare-route-0").querySelectorAll("optgroup option").length - 1;
  app.choose(0, last);
  assert.match(app.text("compare-rows"), /No forecast|Forecast expired/);
  assert.equal(app.row("Distance")?.[0]?.match(/NM/) ?? null, null);
});

test("a time that has passed since gives no figures", async () => {
  const app = open("settled-anchorage");
  app.type("start", "39.23 20.03");
  app.type("destination", "39.23 20.06");
  await app.calculate();
  app.choose(0, 0);
  assert.match(app.row("Distance")![0]!, /NM/);
  const from = timesFor(START, START).from;
  while (app.run().now <= from) app.send({ kind: "step" });
  await app.settle();
  assert.match(app.text("compare-rows"), /This time has passed/);
  assert.doesNotMatch(app.row("Distance")?.[0] ?? "", /NM/);
});

test("a real forecast is said not to be there, and the practice result is not shown for it", async () => {
  const app = open("settled-anchorage");
  const mode = (label: string) => { const button = [...app.get("explore-mode").children].find((each) => each.textContent === label) as HTMLElement; const event = button.ownerDocument.createEvent("Event"); event.initEvent("click", true, true); button.dispatchEvent(event); };
  app.type("start", "39.23 20.03");
  await app.calculate();
  mode("Practice weather");
  assert.equal(app.get("compare").hidden, false, "pressing the current one does nothing");
  mode("Real forecast");
  assert.deepEqual([app.get("compare").hidden, app.get("explore-acts").hidden, app.text("explore-weather")], [true, true, "No real forecast can be used yet"]);
  await app.calculate();
  assert.equal(app.get("compare").hidden, true, "Enter does not calculate either");
  assert.doesNotMatch(app.text("explore-info"), /made up/);
  mode("Practice weather");
  assert.equal(app.value("start"), "39.23 20.03");
  await app.calculate();
  assert.equal(app.get("compare").hidden, false);
});

test("a tap on the map sets the chosen end, and one beyond the coastline does nothing", async () => {
  const app = open("settled-anchorage");
  await until(() => app.get("explore-map").querySelector("svg") !== null);
  const before = [app.value("start"), app.value("destination")];
  app.tap(50, 50);
  assert.deepEqual([app.value("start"), app.value("destination")], before, "looking around the map changes nothing");
  app.press("explore-pick-destination");
  app.tap(50, 50);
  assert.equal(app.value("start"), before[0]);
  const [lon, lat] = readPlace(app.value("destination"))!;
  assert.ok(Math.abs(lon - 20.18) < 0.001 && Math.abs(lat - 39.23) < 0.001);
  assert.equal(app.get("explore-map").querySelectorAll(".end-mark").length, 2);
  const kept = app.value("destination");
  app.tap(20, 20);
  assert.equal(app.value("destination"), kept, "one press is for one tap");
  app.press("explore-pick-destination");
  app.tap(0, 0);
  assert.equal(app.value("destination"), kept);
});

test("it stands beside a passage idea and a study, and a step works it out again while a replay clears it", async () => {
  const app = open("ionian-study");
  app.send({ kind: "step" });
  app.send({ kind: "step" });
  await app.settle();
  assert.deepEqual([...app.get("plan-kind").children].map(({ textContent }) => textContent), ["Map", "Routes"]);
  app.tab("Routes");
  await app.settle();
  app.choose(0, 0);
  app.tab("Map");
  await app.calculate();
  assert.equal(app.get("compare-rows").children.length, 0, "the choices of the study are its own");
  app.choose(0, 5);
  app.send({ kind: "step" });
  await app.settle();
  assert.match(app.row("Distance")![0]!, /NM/);
  app.tab("Routes");
  await app.settle();
  assert.match(app.row("Distance")![0]!, /NM/);
  app.send({ kind: "scenario", index: 1 });
  assert.equal(app.get("explore").hidden, false, "Plan starts on the map");
  assert.deepEqual([app.get("explore").hidden, app.get("compare").hidden, app.get("passage").hidden], [false, true, true]);
  app.send({ kind: "context", value: "underway" });
  assert.deepEqual([app.get("explore").hidden, app.get("no-passage").hidden], [true, false]);
});

test("the full map stays through time and a warning, and ends with Escape, its button or another page", () => {
  const app = open("settled-anchorage");
  const full = () => app.get("explore").dataset.full === "true";
  app.press("explore-full");
  assert.deepEqual([full(), app.get("explore-attention").hidden, app.text("explore-attention")], [true, false, app.text("headline")], "the warning is still in sight");
  app.send({ kind: "step" });
  app.type("start", "39.23 20.03");
  app.press("page-plan");
  assert.equal(full(), true);
  const key = app.get("explore").ownerDocument.createEvent("Event");
  key.initEvent("keydown", true, true);
  app.get("explore").dispatchEvent(Object.assign(key, { key: "Escape" }));
  assert.deepEqual([full(), app.get("explore-attention").hidden], [false, true]);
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
