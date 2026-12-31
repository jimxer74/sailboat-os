import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { mountControls } from "../src/controls.js";
import type { Command, Report } from "../src/link.js";
import { mount } from "../src/view.js";
import { scenarioText, supplied, SUPPLIED } from "./helpers.js";

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const controlsPage = readFileSync(new URL("../controls.html", import.meta.url), "utf8");

function open() {
  const { document, Event } = parseHTML(page) as unknown as { document: Document; Event: typeof globalThis.Event };
  const controls = (parseHTML(controlsPage) as unknown as { document: Document }).document;
  // Joined directly here. In the browser the two pages use a channel, which copies what it carries.
  let toApp = (_: Command) => {};
  let toControls = (_: Report) => {};
  let opened = 0;
  mount(document, SUPPLIED.map(supplied), { send: (message) => toControls(structuredClone(message)), listen: (hear) => (toApp = hear) }, () => (opened += 1));
  mountControls(controls, { send: (message) => toApp(structuredClone(message)), listen: (hear) => (toControls = hear) });
  const get = (id: string) => (document.getElementById(id) ?? controls.getElementById(id))!;
  const fire = (id: string, type: string, target: Record<string, unknown> = {}) => {
    const event = new Event(type);
    for (const [key, value] of Object.entries(target)) Object.defineProperty(get(id), key, { value, configurable: true, writable: true });
    get(id).dispatchEvent(event);
  };
  const text = (id: string) => get(id).textContent ?? "";
  const importFile = async (content: string) => {
    fire("import", "change", { files: [{ size: content.length, text: async () => content }], value: "" });
    await new Promise((done) => setTimeout(done, 0));
  };
  return { get, fire, text, importFile, document, close: () => toControls({ state: null }), opened: () => opened };
}

test("the page always says it is a simulation and not for navigation", () => {
  assert.match(page, /<header[\s\S]*aria-label="Simulation\. Open its controls"[\s\S]*>SIM<[\s\S]*<\/header>/);
  assert.match(page, /Not for navigation/);
});

test("the app itself holds no simulation controls, only the tag that opens them", () => {
  const app = open();
  for (const id of ["step", "play", "scenario", "intention", "import", "reset"]) assert.equal(app.document.getElementById(id), null, id);
  assert.doesNotMatch(app.document.body.textContent!, /Simulation controls/);
  app.fire("open-controls", "click");
  assert.equal(app.opened(), 1);
});

test("the controls follow the app, and are off when it closes", () => {
  const app = open();
  const off = () => (app.get("controls") as HTMLFieldSetElement).disabled;
  assert.deepEqual([off(), app.get("no-app").hidden], [false, true]);
  app.close();
  assert.deepEqual([off(), app.get("no-app").hidden], [true, false]);
  app.fire("hold-moored", "click");
  assert.equal(off(), false, "any change in the app brings them back");
  assert.match(app.text("events"), /You reported the yacht: at marina/);
});

test("play runs until it is paused", () => {
  const app = open();
  app.fire("play", "click");
  assert.equal(app.text("play"), "Pause");
  app.fire("intention", "focus");
  assert.equal(app.text("play"), "Play", "opening a menu stops time");
});

test("stepping time changes the outlook, and reset goes back", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  const start = app.text("headline");
  for (let n = 0; n < 5; n += 1) app.fire("step", "click");
  assert.match(app.text("headline"), /^S wind \d+ \(\d+\) kn/);
  assert.equal(app.get("outlook").dataset.tone, "review");
  assert.match(app.text("events"), /Model A forecast received/);
  app.fire("reset", "click");
  assert.equal(app.text("headline"), start);
});

test("a reported plan is recorded, shown and cleared by reset", () => {
  const app = open();
  app.fire("intention", "change", { value: "unknown" });
  assert.match(app.text("events"), /You reported the plan: not stated/);
  app.fire("reset", "click");
  assert.doesNotMatch(app.text("events"), /You reported/);
});

test("a rejected import leaves the run alone and an accepted one starts", async () => {
  const app = open();
  app.fire("step", "click");
  const before = [app.text("sim-time"), app.text("headline")];
  await app.importFile("{}");
  assert.match(app.text("import-result"), /Not imported/);
  assert.deepEqual([app.text("sim-time"), app.text("headline")], before);

  const hostile = "<img src=x onerror=alert(1)>";
  await app.importFile(JSON.stringify({ ...JSON.parse(scenarioText("interrupted-evidence")), title: hostile }));
  assert.match(app.text("scenario"), /\(imported\)/);
  assert.equal(app.get("import-result").querySelector("img"), null, "file text is never treated as HTML");
  assert.notEqual(app.text("headline"), before[1]);
});

test("the overview shows one card a day for three days, and nothing hourly", () => {
  const app = open();
  assert.equal(app.get("days").children.length, 3);
  assert.deepEqual([...app.get("front").querySelectorAll("table")].filter((table) => !app.get("planning").contains(table)).length, 0);
  assert.equal(app.get("suggestion").hidden, true);
  const today = app.get("days").children[0]!;
  assert.match(today.getAttribute("aria-label")!, /^Today\. sunny, up to \d+ degrees, wind NW \d+ \(\d+\) knots, gusts in brackets\. waves outside the bay \d\.\d metres from S?E\. NW \d+ \(\d+\), night 22–24\. Open details$/);
  assert.match(today.querySelector(".name")!.textContent!, /^Today\d\d°$/);
  assert.equal((today as HTMLElement).dataset.review, undefined, "a sheltered night breeze is shown but needs no review");
});

test("map cards draw the boat, wind and waves, and the simple style is one tap away", () => {
  const app = open();
  assert.equal(app.get("days").querySelectorAll(".scene").length, 3);
  assert.equal(app.get("days").querySelectorAll(".scene .land").length, 3);
  app.fire("style-simple", "click");
  assert.equal(app.get("days").querySelectorAll(".scene").length, 0);
});

test("the position follows the place name, and the context is chosen with three buttons", () => {
  const app = open();
  assert.match(app.text("place"), /^Petra Bay/);
  assert.match(app.text("position"), /^38°\d\d\.\d{3}′N 020°\d\d\.\d{3}′E$/);
  const pressed = () => [...app.get("pages").querySelectorAll('[aria-pressed="true"]')].map((button) => button.textContent!.trim());
  assert.deepEqual([...app.get("pages").querySelectorAll("button")].map((button) => button.textContent!.trim()), ["Stay", "Plan", "Sail"]);
  assert.deepEqual(pressed(), ["Stay"]);
  app.fire("page-sail", "click");
  assert.deepEqual([pressed(), app.text("sail-state")], [["Sail"], "No passage is active."]);
  assert.match(app.text("standing"), /not covered yet/);
  assert.match(app.text("place"), /^Petra Bay/, "looking at Sail does not take the yacht anywhere");
  assert.doesNotMatch(app.text("events"), /You reported/);
});

test("only a report says that the yacht has left, and it opens no page", () => {
  const app = open();
  assert.deepEqual([...app.get("yacht").querySelectorAll("option")].map((option) => option.textContent), ["at anchor", "at marina", "underway", "approaching"]);
  app.fire("yacht", "change", { value: "underway" });
  assert.deepEqual([app.get("page-stay").getAttribute("aria-pressed"), app.text("place"), app.get("plan").hidden], ["true", "Place not reported", true]);
  assert.equal(app.get("hold").querySelectorAll('[aria-pressed="true"]').length, 0);
  assert.equal(app.get("days").querySelectorAll(".land").length, 0, "the bay is not drawn once she has left");
  app.fire("page-sail", "click");
  assert.equal(app.text("sail-state"), "The yacht is reported under way.");
  app.fire("yacht", "change", { value: "underway" });
  assert.equal(app.text("events").match(/You reported the yacht/g)!.length, 1, "saying it again is no report");
  app.fire("page-stay", "click");
  app.fire("hold-at-anchor", "click");
  assert.match(app.text("place"), /^Petra Bay/);
});

test("only at anchor is the boat drawn bow to the wind", () => {
  const app = open();
  const turns = () => [...app.get("days").querySelectorAll(".scene")].map((scene) => scene.querySelector(".boat")!.parentElement!.parentElement!.getAttribute("transform"));
  assert.ok(new Set(turns()).size > 1, "turns with each day's wind");
  app.fire("hold-moored", "click");
  assert.equal(new Set(turns()).size, 1, "stays as she lies");
  app.fire("yacht", "change", { value: "underway" });
  assert.deepEqual(turns(), [null, null, null]);
});

test("the anchor map shows the yacht in her circle and boats heard on AIS", () => {
  const app = open();
  assert.match(app.get("anchor-scene").querySelector("svg")!.getAttribute("aria-label")!, /^26 m from the anchor, inside the circle of 44 m\. Thalia, 97 m SE$/);
  assert.deepEqual([...app.get("anchor-scene").querySelectorAll("text")].map((label) => label.textContent), ["44 m", "97 m", "26 m"]);
  assert.equal(app.get("anchor-scene").querySelectorAll(".other").length, 1);
  app.fire("hold-moored", "click");
  assert.equal(app.get("anchor").hidden, false, "at a marina it stays while the alarm is on");
  app.fire("anchor-power", "click");
  assert.equal(app.get("anchor").hidden, true, "and goes once the crew stops it");
  app.fire("hold-at-anchor", "click");
  assert.deepEqual([app.get("anchor").hidden, app.text("anchor-status")], [false, "Off"], "at anchor an alarm that is off is in sight");
});

test("how the yacht is held is reported on Stay, and the pages leave it as it is", () => {
  const app = open();
  const held = () => [...app.get("hold").querySelectorAll('[aria-pressed="true"]')].map((button) => button.textContent);
  app.fire("hold-moored", "click");
  for (const page of ["plan", "sail", "stay", "stay"]) {
    app.fire(`page-${page}`, "click");
    assert.deepEqual([app.get("hold").hidden, held()], [page !== "stay", ["At marina"]], page);
  }
  assert.equal(app.get("stay-icon").getAttribute("href"), "#context-moored");
  assert.equal(app.text("events").match(/You reported/g)!.length, 1, "only the choice itself is a report");
});

test("what is not known about the yacht stays so until it is reported", () => {
  const app = open();
  app.fire("scenario", "change", { value: "2" });
  const before = app.text("headline");
  for (const page of ["plan", "sail", "stay"]) app.fire(`page-${page}`, "click");
  assert.deepEqual([app.text("headline"), app.text("place"), app.get("hold").querySelectorAll('[aria-pressed="true"]').length], [before, "Place not reported", 0]);
  app.fire("hold-at-anchor", "click");
  assert.notEqual(app.text("place"), "Place not reported");
});

test("dragging out of the circle is shown on the map and in the headline", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  for (let n = 0; n < 32; n += 1) app.fire("step", "click");
  assert.equal(app.get("outlook").dataset.level, "alert");
  assert.equal(app.text("tone"), "Alert");
  assert.equal(app.text("headline"), "The yacht is outside the anchor circle");
  assert.equal(app.get("anchor-scene").querySelector(".circle")!.getAttribute("data-state"), "outside");
});

test("the anchor alarm is managed behind the gear", () => {
  const app = open();
  const circle = () => app.get("anchor-scene").querySelector(".circle")?.getAttribute("data-state");
  const land = () => app.get("anchor-scene").querySelector(".land")!.getAttribute("d");
  assert.equal(app.get("anchor-panel").hidden, true);
  app.fire("anchor-toggle", "click");
  assert.equal(app.get("anchor-panel").hidden, false);
  assert.deepEqual([app.text("anchor-power"), app.text("anchor-pause"), app.text("radius"), app.text("anchor-status")], ["Stop", "Pause", "44 m", "Active"]);
  app.fire("radius-more", "click");
  app.fire("radius-more", "click");
  assert.equal(app.text("radius"), "50 m");
  assert.equal(app.text("events").match(/anchor alarm/g)!.length, 1, "one entry for one adjustment");
  app.fire("radius-less", "click");
  app.fire("radius-less", "click");
  app.fire("radius-less", "click");
  app.fire("radius-less", "click");
  app.fire("radius-less", "click");
  assert.equal(app.text("anchor-status"), "Alarm");
  assert.equal(circle(), "outside", "a radius smaller than the distance raises the alert");
  assert.equal(app.text("tone"), "Alert");
  app.fire("anchor-pause", "click");
  assert.deepEqual([circle(), app.text("anchor-pause"), app.text("tone")], ["paused", "Resume", "Warning"]);
  assert.match(app.text("headline"), /^Water reserve/, "no longer the anchor");
  assert.equal(app.text("anchor-status"), "Paused");
  app.fire("anchor-pause", "click");
  app.fire("radius-auto", "click");
  assert.deepEqual([circle(), app.text("radius")], ["inside", "44 m"]);
  app.fire("anchor-power", "click");
  assert.deepEqual([circle(), app.text("anchor-power"), app.text("radius")], [undefined, "Start", "--"]);
  assert.equal(app.text("anchor-status"), "Off");
  app.fire("anchor-power", "click");
  assert.equal(circle(), "inside");
  const before = land();
  app.fire("anchor-here", "click");
  assert.notEqual(land(), before, "the land keeps its place, so it moves on a map centred on the anchor");
  assert.match(app.get("anchor-scene").querySelector("svg")!.getAttribute("aria-label")!, /^0 m from the anchor/);
});

test("the anchor alarm is never shown as active without a current position", async () => {
  const app = open();
  const scenario = JSON.parse(scenarioText("settled-anchorage"));
  scenario.sensor.faults = [{ sensor: "navigation", kind: "silent", from: scenario.start, to: new Date(Date.parse(scenario.start) + 6 * 3_600_000).toISOString().replace(":00.000Z", "Z") }];
  await app.importFile(JSON.stringify(scenario));
  assert.doesNotMatch(app.text("import-result"), /Not imported/);
  assert.equal(app.text("anchor-status"), "No position");
  assert.equal(app.get("anchor-scene").querySelector(".circle")!.getAttribute("data-state"), "no-position");
});

test("the area the boat has covered is drawn, and can be reset", () => {
  const app = open();
  const area = () => app.get("anchor-scene").querySelector(".covered")?.getAttribute("d");
  assert.equal(area(), undefined, "she has not moved yet");
  for (let n = 0; n < 12; n += 1) app.fire("step", "click");
  assert.match(area()!, /^M.*L.*Z$/);
  assert.match(app.get("anchor-scene").querySelector("svg")!.getAttribute("aria-label")!, /covered an area \d+ m across/);
  app.fire("area-reset", "click");
  assert.equal(area(), undefined);
  assert.match(app.text("events"), /You reset the area covered/);
  app.fire("step", "click");
  assert.ok(area());
});

test("an alarm can be started where none was set", () => {
  const app = open();
  app.fire("scenario", "change", { value: "2" });
  app.fire("hold-at-anchor", "click");
  app.fire("anchor-power", "click");
  assert.equal(app.text("radius"), "40 m");
  assert.equal(app.get("radius-auto").hidden, true, "the rode is not known");
  assert.equal(app.get("anchor-scene").querySelector(".circle")!.getAttribute("data-state"), "inside");
});

test("without a watch or AIS the anchor map says so and draws no circle", () => {
  const app = open();
  app.fire("scenario", "change", { value: "2" });
  app.fire("hold-at-anchor", "click");
  assert.equal(app.get("anchor-scene").querySelector(".circle"), null);
  assert.equal(app.get("anchor-scene").querySelectorAll(".other").length, 1);
  assert.doesNotMatch(app.text("anchor-scene"), /AIS/);
  for (let n = 0; n < 6; n += 1) app.fire("step", "click");
  assert.match(app.text("anchor-scene"), /AIS --/);
});

test("a card opens that day hour by hour, and Back returns to the overview", () => {
  const app = open();
  app.get("days").children[1]!.dispatchEvent(new (app.get("days").ownerDocument.defaultView as any).Event("click"));
  assert.equal(app.get("front").hidden, true);
  assert.equal(app.get("weather").hidden, false);
  assert.equal(app.get("forecast-rows").children.length, 24);
  assert.equal(app.get("model-names").children.length, 3);
  const click = (id: string, index: number) => app.get(id).children[index]!.dispatchEvent(new (app.get(id).ownerDocument.defaultView as any).Event("click", { bubbles: true }));
  const chosen = (id: string) => app.get(id).querySelector("[aria-pressed='true']")!.textContent;
  assert.deepEqual([chosen("day"), chosen("model")], ["Tue", "Model A"]);
  const kept = app.get("model").children[1];
  click("day", 2);
  click("model", 1);
  assert.deepEqual([chosen("day"), chosen("model")], ["Wed", "Model B"]);
  assert.equal(app.get("model").children[1], kept, "the button is kept, so keyboard focus is too");
  assert.equal(app.get("rules-panel").hidden, true);
  app.fire("rules-toggle", "click");
  assert.equal(app.get("rules-panel").hidden, false);
  app.fire("close-weather", "click");
  assert.equal(app.get("front").hidden, false);
});

test("a card shows a warning that only the other model gives", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  for (let n = 0; n < 3; n += 1) app.fire("step", "click");
  assert.equal(app.text("headline"), "The forecast models do not agree");
  const card = app.get("days").children[1]!;
  assert.match(card.textContent!, /21 \(30\).*Model B/);
  assert.equal(card.querySelector(".name use")!.getAttribute("href"), "#sky-thunder", "thunder is the header picture");
  assert.doesNotMatch(card.textContent!, /Thunder/, "and has no box of its own");
  assert.match(card.getAttribute("aria-label")!, /Model B: Thunderstorm possible, 12–18/);
});

test("the header starts with apparent wind, depth and house battery, and can be changed", () => {
  const app = open();
  const labels = () => [...app.get("readings").querySelectorAll("dt")].map((item) => item.textContent);
  assert.deepEqual(labels(), ["AWS", "Depth", "House"]);
  assert.match(app.text("readings"), /AWS\d+ kn.*Depth6\.2 m.*House82%/);
  app.fire("edit-readings", "click");
  assert.equal(app.get("readings-panel").hidden, false);
  assert.equal(app.get("reading-choices").children.length, 9);
  app.fire("choose-sog", "click");
  app.fire("move-sog-earlier", "click");
  app.fire("choose-aws", "click");
  assert.deepEqual(labels(), ["Depth", "SOG", "House"]);
});

test("a header reading that stops is shown as missing, not as its last value", () => {
  const app = open();
  app.fire("scenario", "change", { value: "2" });
  for (let n = 0; n < 5; n += 1) app.fire("step", "click");
  assert.match(app.text("readings"), /Depth-- no current reading/);
  assert.match(app.text("readings"), /House\d+%/);
});

test("without a usable forecast no forecast is drawn", () => {
  const app = open();
  app.fire("scenario", "change", { value: "2" });
  for (let n = 0; n < 17; n += 1) app.fire("step", "click");
  assert.equal(app.get("days").children.length, 0);
  assert.equal(app.get("days").children.length, 0);
  assert.match(app.text("forecast-source"), /Too old, so not used/);
  assert.equal(app.get("hours").hidden, true);
});

test("the weather remarks open and close with the i button, and nothing unknown means no such section", () => {
  const app = open();
  assert.equal(app.get("remarks").hidden, true);
  assert.equal(app.get("unknowns").hidden, true);
  app.fire("remarks-toggle", "click");
  assert.equal(app.get("remarks").hidden, false);
  assert.match(app.text("days-note"), /^Typical daytime wind in knots, gusts in brackets/);
  app.fire("remarks-toggle", "click");
  assert.equal(app.get("remarks").hidden, true);
});

const pressed = (app: ReturnType<typeof open>, id: string, value: string) => {
  const button = app.get(id).querySelector(`[data-value="${value}"]`) as HTMLElement;
  const event = app.document.createEvent("Event");
  event.initEvent("click", true, true);
  button.dispatchEvent(event);
};
const steps = (app: ReturnType<typeof open>, count: number) => {
  for (let n = 0; n < count; n += 1) app.fire("step", "click");
};

test("the battery can be read in kWh or percent, and nothing but the writing changes", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  steps(app, 5);
  const picture = () => app.get("energy-trend").querySelector(".usual")!.getAttribute("d");
  const before = [app.text("headline"), app.text("details"), app.text("energy-status"), app.text("energy-summary"), picture()];
  assert.equal(app.text("energy-charge"), "4.0 kWh");
  assert.match(app.text("energy-trend"), /Reserve 1\.5 kWh/);
  app.fire("energy-charge", "click");
  assert.equal(app.text("energy-charge"), "78%");
  assert.match(app.text("readings"), /House78%/, "the same figure as the header");
  assert.match(app.text("energy-trend"), /Reserve 30%/);
  assert.deepEqual([app.text("headline"), app.text("details"), app.text("energy-status"), app.text("energy-summary"), picture()], before);
  app.fire("energy-charge", "click");
  assert.equal(app.text("energy-charge"), "4.0 kWh");
});

test("Now shows where power comes from and goes, and keeps the warning", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  steps(app, 6);
  const warning = [app.text("energy-status"), app.text("energy-summary"), app.text("headline")];
  assert.equal(warning[0], "Low ahead");
  assert.equal(app.get("energy-mode").parentElement!.lastElementChild!.id, "energy-mode", "the views come after what they show");
  pressed(app, "energy-mode", "now");
  assert.deepEqual([app.get("energy-trend").hidden, app.get("energy-now").hidden], [true, false]);
  assert.deepEqual([app.text("energy-status"), app.text("energy-summary"), app.text("headline")], warning);
  const flows = () => [...app.get("energy-now").querySelectorAll<HTMLElement>(".branch")].map((row) => `${row.querySelector(".branch-label span")!.textContent} ${row.dataset.flow}`);
  assert.deepEqual(flows(), ["Solar in", "Wind generator in", "Use out", "Battery charging out"]);
  steps(app, 9);
  assert.deepEqual(flows(), ["Solar none", "Wind generator in", "Use out", "Battery discharging in"]);
  assert.match(app.text("energy-now"), /Battery discharging−\d+ W/);
});

test("changing the view keeps a choice being tried, and Now does not show it as real", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  steps(app, 5);
  app.fire("energy-toggle", "click");
  pressed(app, "activity", "1");
  const tried = app.text("energy-summary");
  assert.equal(app.text("energy-status"), "What if");
  pressed(app, "energy-mode", "now");
  assert.equal(app.text("energy-status"), "Low ahead");
  assert.equal(app.get("energy-panel").hidden, true);
  pressed(app, "energy-mode", "trend");
  assert.deepEqual([app.text("energy-status"), app.text("energy-summary"), app.get("energy-panel").hidden], ["What if", tried, false]);
});

test("energy and water stand on their own, wherever they are placed", () => {
  const app = open();
  app.fire("scenario", "change", { value: "2" });
  app.fire("hold-at-anchor", "click");
  steps(app, 9);
  assert.deepEqual([app.text("energy-status"), app.text("water-status"), app.text("water-level")], ["Incomplete", "Incomplete", "--"]);
  assert.match(app.text("energy-charge"), /kWh$/, "missing water does not hide the battery");
  const names = () => [...app.get("front").querySelectorAll<HTMLElement>("[data-component]")].map((part) => part.dataset.component);
  assert.deepEqual(names(), ["weather", "anchor-alarm", "energy", "water", "fuel"]);
  app.get("front").prepend(app.get("water-tank"));
  app.fire("scenario", "change", { value: "0" });
  assert.deepEqual(names(), ["water", "weather", "anchor-alarm", "energy", "fuel"]);
  assert.deepEqual([app.text("water-level"), app.text("water-status"), app.text("energy-status")], ["360 L", "Low ahead", "Above reserve"]);
  app.fire("water-toggle", "click");
  app.fire("water-more", "click");
  assert.deepEqual([app.text("water-status"), app.text("energy-status")], ["What if", "Above reserve"]);
});

test("the energy view and unit are remembered", () => {
  const kept = new Map<string, string>();
  const store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) };
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
  try {
    const app = open();
    app.fire("energy-charge", "click");
    pressed(app, "energy-mode", "now");
    const again = open();
    assert.equal(again.text("energy-charge"), "82%");
    assert.equal(again.get("energy-now").hidden, false);
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test("the context menu is on every page, and leads back from the hourly page without changing what was reported", () => {
  const app = open();
  assert.equal(app.document.querySelector("main .pages"), null);
  const openDay = () => app.get("days").querySelector<HTMLElement>(".day")!.click();
  openDay();
  assert.equal(app.get("front").hidden, true);
  app.fire("page-stay", "click");
  assert.deepEqual([app.get("front").hidden, app.get("weather").hidden, app.get("page-stay").getAttribute("aria-pressed")], [false, true, "true"]);
  openDay();
  app.fire("open-pages", "click");
  assert.deepEqual([app.get("menu").dataset.open, app.get("open-pages").getAttribute("aria-expanded"), app.get("open-pages").getAttribute("aria-label")], ["true", "true", "Stay. Change page"]);
  app.fire("page-sail", "click");
  assert.deepEqual([app.get("menu").dataset.open, app.get("open-pages").getAttribute("aria-label"), app.get("page-icon").getAttribute("href")], ["false", "Sail. Change page", "#context-underway"], "a choice folds it, and its button shows the page");
  assert.deepEqual([app.get("front").hidden, app.get("page-sail").getAttribute("aria-pressed")], [false, "true"]);
});

test("at marina shows weather, energy and water, and counts shore power as unknown", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  steps(app, 6);
  const atAnchor = app.text("energy-summary");
  app.fire("hold-moored", "click");
  assert.deepEqual([app.get("energy").hidden, app.get("water-tank").hidden], [false, false]);
  assert.deepEqual([app.text("energy-status"), app.text("energy-summary")], ["Low ahead", atAnchor]);
  assert.match(app.text("details"), /Battery below reserve by .* if there is less sun/);
  assert.match(app.text("limits"), /Whether shore power is connected is not known\. The battery outlook assumes it is not/);
  assert.match(app.text("energy-notes"), /without shore power/);
  pressed(app, "energy-mode", "now");
  const row = [...app.get("energy-now").querySelectorAll<HTMLElement>(".branch")].map((part) => `${part.querySelector(".branch-label span")!.textContent} ${part.querySelector("strong")!.textContent}`);
  assert.deepEqual([row[2], row[3]], ["Shore power --", "Use --"]);
  assert.match(row[0]!, /^Solar \d+ W$/);
  assert.match(row[4]!, /^Battery charging \+\d+ W$/, "what is measured stays");
  app.fire("hold-at-anchor", "click");
  assert.doesNotMatch(app.text("energy-now"), /Shore power/);
  assert.match(app.text("energy-now"), /Use\d+ W/);
  assert.doesNotMatch(app.text("limits"), /shore power/);
});

test("the anchor alarm stays as the crew left it through every context, and in sight except on Plan", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  steps(app, 32);
  assert.equal(app.text("headline"), "The yacht is outside the anchor circle");
  app.fire("anchor-toggle", "click");
  app.fire("radius-less", "click");
  const state = () => [app.text("headline"), app.get("outlook").dataset.level, app.text("anchor-status"), app.text("radius"), app.get("anchor").hidden, app.get("anchor-panel").hidden];
  const before = state();
  assert.deepEqual(before.slice(1, 3), ["alert", "Alarm"]);
  for (const button of ["page-sail", "page-stay", "hold-moored", "hold-at-anchor"]) {
    app.fire(button, "click");
    assert.deepEqual(state(), before, button);
  }
  app.fire("page-plan", "click");
  assert.equal(app.get("anchor").hidden, true);
  assert.deepEqual(state().slice(0, 2), before.slice(0, 2), "but the alert is as active as anywhere");
  assert.match(app.text("details"), /The controls of the anchor alarm are under Stay/);
  app.fire("page-stay", "click");
  assert.deepEqual(state(), before, "as it was left");
  app.fire("page-sail", "click");
  app.fire("anchor-pause", "click");
  assert.deepEqual([app.text("anchor-status"), app.get("anchor").hidden], ["Paused", false], "paused is still in sight");
  app.fire("anchor-power", "click");
  assert.equal(app.get("anchor").hidden, true, "stopped by the crew");
  app.fire("page-stay", "click");
  assert.deepEqual([app.text("anchor-status"), app.get("anchor").hidden], ["Off", false]);
  app.fire("anchor-power", "click");
  assert.deepEqual([app.text("anchor-status"), app.text("radius")], ["Alarm", before[3]], "and it starts again as it was");
});

test("a choice being tried survives going to the berth and back", () => {
  const app = open();
  app.fire("water-toggle", "click");
  app.fire("water-more", "click");
  const tried = [app.text("water-status"), app.text("water-rate"), app.text("water-summary")];
  assert.equal(tried[0], "What if");
  for (const context of ["moored", "at-anchor"]) {
    app.fire(`hold-${context}`, "click");
    assert.deepEqual([app.text("water-status"), app.text("water-rate"), app.text("water-summary")], tried);
  }
});

test("the hourly page carries the same alert or warning", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  steps(app, 6);
  app.get("days").querySelector<HTMLElement>(".day")!.click();
  assert.equal(app.get("front").hidden, true);
  assert.deepEqual([app.get("weather-message").hidden, app.get("weather-message").dataset.level], [false, "warning"]);
  steps(app, 26);
  assert.equal(app.text("weather-message"), "Alert: The yacht is outside the anchor circle");
});
