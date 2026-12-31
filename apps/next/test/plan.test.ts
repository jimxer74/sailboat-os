import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { resourceRules } from "../src/assess.js";
import { lookAt, stepFrom, suggestPair } from "../src/comparison.js";
import { clock } from "../src/format.js";
import type { Command, Report } from "../src/link.js";
import { viewPassage } from "../src/passage.js";
import { evidenceOf, startRun, step } from "../src/run.js";
import { mount } from "../src/view.js";
import { supplied } from "./helpers.js";

const HOUR = 3_600_000;
const [IDEA, NONE, RESERVES, LONG, UNKNOWN] = [0, 1, 2, 3, 4];
const NAMES = ["passage-idea", "settled-anchorage", "passage-reserves", "passage-long", "interrupted-evidence"];
const write = (time: number) => clock(time, 180);

function open() {
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, NAMES.map(supplied), { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const text = (id: string) => get(id).textContent ?? "";
  const click = (element: Element) => { const event = document.createEvent("Event"); event.initEvent("click", true, true); element.dispatchEvent(event); };
  const idea = () => { const tab = get("plan-kind").querySelector('[data-value="idea"]'); if (tab && !get("planning").hidden) click(tab); };
  return {
    get, text, click,
    // These are about the passage idea, which has a tab of its own beside the map.
    press: (id: string) => { click(get(id)); if (id === "page-plan") idea(); },
    pick: (index: number) => { send({ kind: "scenario", index }); idea(); },
    send: (command: Command) => send(command),
    steps: (count: number) => { for (let n = 0; n < count; n += 1) send({ kind: "step" }); },
    run: () => state!.run,
    times: () => [text("compare-when-0"), text("compare-when-1")],
    row: (name: string) => { const line = [...get("compare-rows").children].find((row) => row.children[0]!.textContent === name) as HTMLElement | undefined; return line ? [...line.children].slice(1).map((cell) => cell.textContent) : null; },
    comparers: () => [...get("passage-chosen").querySelectorAll("button")],
  };
}

test("the pair starts from the best time and another window, and a step passes over the time beside it", () => {
  const evidence = evidenceOf(startRun(supplied("passage-idea")));
  const view = viewPassage(evidence, null, resourceRules(evidence).staleAfterMs)!;
  const pair = suggestPair(view)!;
  assert.deepEqual(pair.map((time) => write(time!)), ["Tue 06:00", write(view.windows[1]!.best.departure)]);
  assert.equal(stepFrom(view, pair[0], 1, pair[0] + HOUR), pair[0] + 2 * HOUR);
  assert.equal(stepFrom(view, evidence.now, -1, null), null, "nothing before now");
  assert.equal(lookAt(view, evidence.now - HOUR, evidence.now).problem, "This time has passed");
});

test("Plan opens without a chosen time, compares two, and reports nothing", () => {
  const app = open();
  const stay = () => ["place", "headline", "details", "limits", "anchor-status", "hold"].map(app.text).join("|");
  const before = [stay(), app.run()];
  app.press("page-plan");
  assert.deepEqual([app.get("planning").hidden, app.get("departure").hidden, app.get("compare").hidden, app.text("passage-title")], [false, true, false, "East to Vathy Cove (fictional)"]);
  assert.equal(app.times()[0], "Tue 06:00");
  assert.deepEqual([app.row("Limits"), app.row("Wait")![0], app.row("Arrive")![0], app.row("Passage")], [["Within", "Within"], "25 h", "Tue 09:00", ["3 h", "3 h"]]);
  app.press("compare-later-1");
  app.press("compare-earlier-0");
  assert.equal(app.times()[0], "Tue 05:00");
  app.click(app.comparers()[0]!);
  app.click(app.comparers()[2]!);
  assert.deepEqual(app.times(), ["Tue 04:00", "Tue 14:00"]);
  assert.deepEqual(app.comparers().map((button) => button.getAttribute("aria-pressed")), ["true", "false", "true"]);
  assert.deepEqual([app.row("Limits"), app.row("Sail / Motor"), app.row("Wind"), app.row("Waves")], [["Within", "CloseGusts 21 kn, limit 22"], ["1 h / 2 h", "3 h / 0 h"], ["14 (18) kn", "17 (21) kn"], ["0.6 m", "0.8 m"]]);
  app.press("page-sail");
  app.press("page-stay");
  assert.deepEqual([stay(), app.run()], before, "the run, the yacht and the messages are as they were");
  app.press("page-plan");
  assert.deepEqual(app.times(), ["Tue 04:00", "Tue 14:00"], "what was compared is still there");
});

test("a time is prepared for only when it is chosen, and comparing others leaves it", () => {
  const app = open();
  app.press("page-plan");
  app.press("compare-choose-0");
  assert.deepEqual([app.get("departure").hidden, app.text("departure-status"), app.text("departure-time"), app.text("compare-choose-0")], [false, "Tentative", "Leave Tue 06:00arrive Tue 09:00Up to14 (18) knWaves 0.6 mSail3 h", "Chosen"]);
  assert.equal(app.text("departure-open-title"), "Still to settle: 6");
  assert.deepEqual([...app.get("departure-items").children].map((item) => item.textContent), ["Water and fuel for the passage", "Daylight on arrival Tue 09:00", "Route, land and depth", "Traffic", "Crew and equipment", "Battery use on the passage"]);
  assert.match(app.text("departure-notes"), /not a decision to go.*never moved to another time.*full hours.*does not mean safe/s);
  app.press("compare-later-0");
  assert.deepEqual([app.text("compare-choose-0"), app.text("departure-chosen")], ["Choose", "Tue 06:00"]);
  app.press("page-stay");
  assert.equal(app.text("suggestion-text"), "East to Vathy Cove (fictional) · chosen Tue 06:00");
  assert.deepEqual(app.run().reports.map(({ kind }) => kind), ["departure-choice"]);
  assert.deepEqual([app.run().reports[0]!.at, evidenceOf(app.run()).physicalContext.value, app.text("anchor-status")], [app.run().now, "at-anchor", "Active"]);
});

test("a new forecast changes what the times come to, not the times or the choice", () => {
  const app = open();
  app.press("page-plan");
  app.press("compare-choose-0");
  const times = app.times();
  app.steps(5);
  assert.deepEqual(app.times(), times);
  assert.equal(app.row("Limits")![0], "OverGusts 27 kn, limit 22. Waves 1.1 m, limit 1");
  assert.equal(app.row("Forecast")![0], "No longer possible");
  assert.deepEqual([app.text("departure-status"), app.text("departure-time")], ["Needs review", "Leave Tue 06:00"]);
  assert.deepEqual([...app.get("departure-reasons").children].map((item) => item.textContent), ["New forecast since you chose", "Not possible any more", "Gusts 27 kn, limit 22", "Waves 1.1 m, limit 1"]);
  app.press("departure-toggle");
  app.press("departure-later");
  assert.deepEqual([app.text("departure-status"), app.text("departure-chosen")], ["Tentative", "Tue 12:00"]);
  app.press("departure-clear");
  assert.equal(app.get("departure").hidden, true);
  assert.deepEqual([(app.get("compare-choose-0") as HTMLButtonElement).disabled, app.text("compare-choose-0")], [true, "Choose"], "over a limit cannot be chosen");
  app.steps(6);
  assert.deepEqual([app.times(), app.row("Limits"), app.row("Wind"), app.row("Arrive")], [times, ["Not knownForecast expired", "Not knownForecast expired"], ["--", "--"], ["--", "--"]]);
});

test("water and fuel come from the same estimate, with the wait counted", () => {
  const app = open();
  app.pick(RESERVES);
  app.press("page-plan");
  assert.deepEqual([app.times()[0], app.row("Water left")![0], app.row("Fuel left")![0]], ["Mon 23:00", "65–75 L", "13–23 Lbelow reserve at higher use"]);
  assert.notEqual(app.row("Water left")![1], app.row("Water left")![0], "waiting uses water");
  app.pick(LONG);
  assert.equal(app.times()[0], "Wed 16 00:00");
  assert.deepEqual([app.row("Passage")![0], app.row("Sail / Motor")![0]], ["72 h", "60 h / 12 h"]);
});

test("without an idea, or without knowing how the yacht lies, Plan says so and offers nothing", () => {
  const app = open();
  app.press("page-plan");
  const empty = () => [app.get("no-passage").hidden, app.get("passage").hidden, app.get("compare").hidden, app.get("departure").hidden];
  app.pick(NONE);
  assert.deepEqual([empty(), app.get("explore").hidden], [[true, true, true, true], false], "there is one to try out instead");
  app.pick(UNKNOWN);
  assert.deepEqual([empty(), app.get("explore").hidden], [[false, true, true, true], true]);
  app.pick(IDEA);
  assert.deepEqual(empty(), [true, false, false, true]);
  app.send({ kind: "context", value: "underway" });
  assert.match(app.text("no-passage"), /reported under way/);
});

test("a replay knows nothing of what was compared or chosen later", () => {
  const app = open();
  app.steps(5);
  app.press("page-plan");
  app.press("compare-choose-1");
  assert.equal(app.times()[1], "Tue 12:00");
  const { reports } = app.run();
  app.send({ kind: "replay" });
  app.send({ kind: "pause" });
  assert.deepEqual([app.times()[0], app.get("departure").hidden, app.run().reports], ["Tue 06:00", true, reports]);
  app.steps(5);
  assert.deepEqual([app.text("departure-chosen"), app.times()[0]], ["Tue 12:00", "Tue 06:00"]);
});

test("evidence alone decides, whatever page is open", () => {
  const seen = ["stay", "plan", "sail"].map((page) => {
    const app = open();
    app.press(`page-${page}`);
    app.steps(8);
    return [evidenceOf(app.run()), app.text("headline"), app.text("limits")];
  });
  assert.deepEqual(seen[1], seen[0]);
  assert.deepEqual(seen[2], seen[0]);
  let run = startRun(supplied("passage-idea"));
  for (let n = 0; n < 8; n += 1) run = step(run);
  assert.deepEqual(seen[0]![0], evidenceOf(run));
});
