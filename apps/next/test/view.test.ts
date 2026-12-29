import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { mount } from "../src/view.js";
import { scenarioText, supplied, SUPPLIED } from "./helpers.js";

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function open() {
  const { document, Event } = parseHTML(page) as unknown as { document: Document; Event: typeof globalThis.Event };
  mount(document, SUPPLIED.map(supplied));
  const get = (id: string) => document.getElementById(id)!;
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
  return { get, fire, text, importFile };
}

test("the page always says it is a simulation and that it raises no alarms", () => {
  assert.match(page, /<strong>Simulation<\/strong>/);
  assert.match(page, /It raises no alarms/);
});

test("stepping time changes the outlook, and reset goes back", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  const start = app.text("headline");
  for (let n = 0; n < 5; n += 1) app.fire("step", "click");
  assert.match(app.text("headline"), /^S wind, gusts/);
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

test("the overview shows a morning and an afternoon for three days, and nothing hourly", () => {
  const app = open();
  assert.equal(app.get("days").children.length, 3);
  assert.equal(app.get("days").querySelectorAll(".half").length, 6);
  assert.equal(app.get("front").querySelectorAll("table").length, 0);
  assert.match(app.get("days").querySelector("button")!.getAttribute("aria-label")!, /^Mon morning: sunny, wind NW \d+ knots, gusts \d+ knots\. Open details$/);
});

test("a tile opens that day hour by hour, and Back returns to the overview", () => {
  const app = open();
  (app.get("days").querySelectorAll("button")[3] as HTMLElement).dispatchEvent(new (app.get("days").ownerDocument.defaultView as any).Event("click"));
  assert.equal(app.get("front").hidden, true);
  assert.equal(app.get("weather").hidden, false);
  assert.equal(app.get("forecast-rows").children.length, 24);
  assert.equal(app.get("model-names").children.length, 3);
  app.fire("close-weather", "click");
  assert.equal(app.get("front").hidden, false);
});

test("a tile shows a warning that only the other model gives", () => {
  const app = open();
  app.fire("scenario", "change", { value: "1" });
  for (let n = 0; n < 3; n += 1) app.fire("step", "click");
  assert.equal(app.text("headline"), "The forecast models do not agree");
  assert.match(app.get("days").querySelector('[data-state="differs"]')!.textContent!, /Model B: \d+/);
});

test("without a usable forecast no forecast is drawn", () => {
  const app = open();
  app.fire("scenario", "change", { value: "2" });
  for (let n = 0; n < 17; n += 1) app.fire("step", "click");
  assert.equal(app.get("days").children.length, 0);
  assert.match(app.text("days-note"), /no current forecast/);
  assert.match(app.text("forecast-source"), /Too old, so not used/);
});
