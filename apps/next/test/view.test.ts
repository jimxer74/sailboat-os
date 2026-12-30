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
  app.fire("context-button-moored", "click");
  assert.equal(off(), false, "any change in the app brings them back");
  assert.match(app.text("events"), /You reported the yacht: moored/);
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
  assert.equal(app.get("front").querySelectorAll("table").length, 0);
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

test("the position follows the place name, and the context is chosen with five buttons", () => {
  const app = open();
  assert.match(app.text("place"), /^Petra Bay/);
  assert.match(app.text("position"), /^38°\d\d\.\d{3}′N 020°\d\d\.\d{3}′E$/);
  const pressed = () => [...app.get("contexts").querySelectorAll('[aria-pressed="true"]')].map((button) => button.textContent!.trim());
  assert.deepEqual([...app.get("contexts").querySelectorAll("button")].map((button) => button.textContent!.trim()), ["At anchor", "Moored", "Departure", "Underway", "Approach"]);
  assert.deepEqual(pressed(), ["At anchor"]);
  app.fire("context-button-underway", "click");
  assert.deepEqual(pressed(), ["Underway"]);
  assert.match(app.text("standing"), /not covered yet/);
  assert.equal(app.get("plan").hidden, true);
  assert.equal(app.get("days").querySelectorAll(".land").length, 0, "the bay is not drawn once she has left");
  app.fire("context-button-underway", "click");
  assert.deepEqual(pressed(), [], "pressing it again clears the report");
});

test("only at anchor is the boat drawn bow to the wind", () => {
  const app = open();
  const turns = () => [...app.get("days").querySelectorAll(".scene")].map((scene) => scene.querySelector(".boat")!.parentElement!.getAttribute("transform"));
  assert.ok(new Set(turns()).size > 1, "turns with each day's wind");
  app.fire("context-button-moored", "click");
  assert.equal(new Set(turns()).size, 1, "stays as she lies");
  app.fire("context-button-departure", "click");
  assert.deepEqual(turns(), [null, null, null]);
});

test("the anchor map shows the yacht in her circle and boats heard on AIS", () => {
  const app = open();
  assert.match(app.get("anchor-scene").querySelector("svg")!.getAttribute("aria-label")!, /^26 m from the anchor, inside the circle of 44 m\. Thalia, 97 m SE$/);
  assert.deepEqual([...app.get("anchor-scene").querySelectorAll("text")].map((label) => label.textContent), ["44 m", "97 m", "26 m"]);
  assert.equal(app.get("anchor-scene").querySelectorAll(".other").length, 1);
  app.fire("context-button-moored", "click");
  assert.equal(app.get("anchor").hidden, true);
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
  assert.deepEqual([circle(), app.text("anchor-pause"), app.text("tone")], ["paused", "Resume", "Notification"]);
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
  app.fire("context-button-at-anchor", "click");
  app.fire("anchor-power", "click");
  assert.equal(app.text("radius"), "40 m");
  assert.equal(app.get("radius-auto").hidden, true, "the rode is not known");
  assert.equal(app.get("anchor-scene").querySelector(".circle")!.getAttribute("data-state"), "inside");
});

test("without a watch or AIS the anchor map says so and draws no circle", () => {
  const app = open();
  app.fire("scenario", "change", { value: "2" });
  app.fire("context-button-at-anchor", "click");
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
