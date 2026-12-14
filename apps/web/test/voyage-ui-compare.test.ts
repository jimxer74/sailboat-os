import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { plannerView } from "../src/voyage-planner-view.ts";
import { hour } from "../src/ionian-forecast.ts";
import { plannerPoints } from "../src/voyage-weather.ts";

const start = Date.UTC(2026, 11, 13);

function setup(request: typeof fetch = async () => assert.fail("unexpected download")) {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document, request, () => start);
  document.body.append(view);
  const $ = (selector: string) => view.querySelector<HTMLElement>(selector)!;
  const all = (selector: string) => Array.from(view.querySelectorAll<HTMLElement>(selector));
  const number = (name: string, value: string) => {
    const input = $(`[name="${name}"]`) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const key = (selector: string, value: string) => $(selector).dispatchEvent(Object.assign(new Event("keydown", { bubbles: true, cancelable: true }), { key: value }));
  return { document, Event, view, $, all, number, key,
    submit: () => $("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    summary: () => $(".passage-summary").textContent!,
    rows: () => all(".planner-compare tbody tr"),
    cards: () => all(".planner-options article"),
    labels: () => all(".voyage-endpoints .track-label"),
    tracks: () => all(".voyage-endpoints polyline.option-track") };
}
// Columns in the comparison table after the option name.
const column = (ui: ReturnType<typeof setup>, heading: RegExp) => {
  const index = Array.from(ui.view.querySelectorAll(".planner-compare thead th")).findIndex(th => heading.test(th.textContent!));
  assert.ok(index > 0, "column " + heading);
  return ui.rows().map(row => row.querySelectorAll("td")[index - 1].textContent!);
};

test("every alternative is drawn on the editable map, numbered, through the same geometry as the results map", () => {
  const ui = setup();
  const n = ui.cards().length;
  assert.ok(n >= 3);
  assert.equal(ui.tracks().length, n);
  assert.deepEqual(ui.labels().map(l => l.textContent!.replace(/Option.*UTC.*selected|Option [^\n]*/g, "").trim()), Array.from({ length: n }, (_, i) => String(i + 1)));
  const solid = ui.tracks().filter(t => !t.getAttribute("stroke-dasharray"));
  assert.equal(solid.length, 1);
  assert.equal(solid[0].getAttribute("data-option"), String(ui.cards().findIndex(c => c.className === "selected")));
  for (const track of ui.tracks()) {
    const i = track.getAttribute("data-option")!;
    const route = ui.$(`.planner-map polyline[data-option="${i}"]`);
    // Same number of vertices as the legs the engine returned, never a straight line between the ends.
    assert.equal(track.getAttribute("points")!.split(" ").length, route.getAttribute("points")!.split(" ").length);
    assert.ok(track.getAttribute("points")!.split(" ").length > 2);
  }
  for (const label of ui.labels()) {
    assert.equal(label.getAttribute("role"), "button");
    assert.equal(label.getAttribute("tabindex"), "0");
    assert.match(label.getAttribute("aria-label")!, /^Option \d, ETA \d{4}-\d\d-\d\d \d\d:\d\d UTC, .+/);
  }
  assert.match(ui.labels().find(l => l.getAttribute("aria-pressed") === "true")!.getAttribute("aria-label")!, /, selected$/);
});

test("track labels select with Enter and Space and a tap, and everything stays in sync", () => {
  const ui = setup();
  const selectedIndex = () => ui.cards().findIndex(c => c.className === "selected");
  const solid = () => ui.tracks().find(t => !t.getAttribute("stroke-dasharray"))!.getAttribute("data-option");
  const first = selectedIndex();
  const other = first === 0 ? 1 : 0;
  ui.key(`.voyage-endpoints .track-label[data-option="${other}"]`, "Enter");
  assert.equal(selectedIndex(), other);
  assert.equal(solid(), String(other));
  assert.equal(ui.rows()[other].getAttribute("aria-current"), "true");
  assert.equal(ui.rows().filter(r => r.getAttribute("aria-current")).length, 1);
  assert.match(ui.summary(), new RegExp("Option " + (other + 1) + " ·"));
  const eta = ui.cards()[other].textContent!.match(/Arrive (\d\d:\d\d)/)![1];
  assert.match(ui.$(".trip-preview").textContent!, new RegExp("Arrive \\d{4}-\\d\\d-\\d\\d " + eta));
  ui.key(`.voyage-endpoints .track-label[data-option="2"]`, " ");
  assert.equal(selectedIndex(), 2);
  assert.equal(solid(), "2");
  ui.key(`.voyage-endpoints .track-label[data-option="1"]`, "a");
  assert.equal(selectedIndex(), 2, "other keys do nothing");
  // A tap on a label's touch area selects it without placing a point.
  const svg = ui.$(".voyage-endpoints svg");
  Object.assign(globalThis, { DOMPoint: class { constructor(public x: number, public y: number) {} matrixTransform() { return this; } } });
  Object.assign(svg, { getScreenCTM: () => ({ inverse: () => ({}) }), setPointerCapture() {} });
  const [x, y] = ui.$('.track-label[data-option="0"]').getAttribute("transform")!.match(/-?[\d.]+/g)!.map(Number);
  const lat = (ui.$("[name=lat-1]") as HTMLInputElement).value;
  for (const kind of ["pointerdown", "pointerup"])
    svg.dispatchEvent(Object.assign(new ui.Event(kind), { pointerId: 1, button: 0, clientX: x + 6, clientY: y - 5 }));
  assert.equal(selectedIndex(), 0);
  assert.equal((ui.$("[name=lat-1]") as HTMLInputElement).value, lat, "no point was placed");
  // Assistive technology click (no pointer detail).
  ui.$('.track-label[data-option="1"]').dispatchEvent(new ui.Event("click", { bubbles: true }));
  assert.equal(selectedIndex(), 1);
});

test("table rows select the option and stay in sync with the cards, both maps and the active summary", () => {
  const ui = setup();
  assert.equal(ui.rows().length, ui.cards().length);
  const caption = ui.$(".planner-compare caption").textContent!;
  assert.match(caption, /comparison/i);
  assert.ok(ui.all(".planner-compare thead th[scope=col]").length >= 9);
  assert.ok(ui.all(".planner-compare tbody th[scope=row]").length === ui.rows().length);
  assert.equal(ui.$(".compare-scroll").getAttribute("tabindex"), "0");
  ui.rows()[1].click();
  assert.equal(ui.cards()[1].className, "selected");
  assert.equal(ui.rows()[1].getAttribute("aria-current"), "true");
  assert.match(ui.rows()[1].querySelector("th")!.textContent!, /Selected/);
  assert.equal(ui.tracks().find(t => !t.getAttribute("stroke-dasharray"))!.getAttribute("data-option"), "1");
  assert.equal(ui.$(".planner-map polyline[stroke-width='4']").getAttribute("data-option"), "1");
  assert.match(ui.summary(), /Option 2 ·/);
  ui.rows()[2].querySelector<HTMLButtonElement>("button")!.click();
  assert.equal(ui.rows()[2].getAttribute("aria-current"), "true");
  assert.equal(ui.cards()[2].className, "selected");
  // Cards and the old results map select through the same path.
  ui.cards()[0].querySelector<HTMLButtonElement>("button")!.click();
  assert.equal(ui.rows()[0].getAttribute("aria-current"), "true");
  ui.$(".planner-map .option-label[data-option='1'] rect").dispatchEvent(new ui.Event("click", { bubbles: true }));
  assert.equal(ui.rows()[1].getAttribute("aria-current"), "true");
});

test("hovering or focusing a row, card or map label highlights the same option everywhere", () => {
  const ui = setup();
  const lit = () => ui.all(".emphasis").map(el => el.tagName.toLowerCase() + ":" + el.getAttribute("data-option")).sort();
  ui.rows()[1].dispatchEvent(new ui.Event("mouseover", { bubbles: true }));
  assert.deepEqual(lit().filter(s => s.endsWith(":1")).map(s => s.split(":")[0]).sort(), ["article", "g", "g", "polyline", "polyline", "tr"].sort());
  assert.ok(lit().every(s => s.endsWith(":1")));
  ui.rows()[1].dispatchEvent(new ui.Event("mouseout", { bubbles: true }));
  assert.deepEqual(lit(), []);
  ui.$('.voyage-endpoints .track-label[data-option="2"]').dispatchEvent(new ui.Event("focusin", { bubbles: true }));
  assert.ok(lit().length >= 4 && lit().every(s => s.endsWith(":2")));
  assert.ok(ui.cards()[2].classList.contains("emphasis"));
  assert.ok(ui.rows()[2].classList.contains("emphasis"));
});

test("the best value in each column carries a text marker, ties are all marked and Leave has none", () => {
  const ui = setup();
  const minutes = (text: string) => { const m = text.match(/(?:(\d+)h)? ?(?:(\d+) min|(\d+)m)?/)!; return +(m[1] ?? 0) * 60 + +(m[2] ?? m[3] ?? 0); };
  const check = (heading: RegExp, parse: (text: string) => number) => {
    const cells = column(ui, heading);
    const values = cells.map(parse);
    const low = Math.min(...values);
    const marked = cells.map(c => /best/.test(c));
    if (values.every(v => v === low)) return assert.ok(marked.every(m => !m), "no marker without a difference");
    assert.ok(marked.some(Boolean), String(heading));
    values.forEach((v, i) => assert.equal(marked[i], v === low, heading + " row " + (i + 1)));
  };
  check(/Arrive/, text => { const m = text.match(/(\d\d):(\d\d)/)!; return +m[1] * 60 + +m[2] + (text.match(/\d{4}-(\d\d)-(\d\d)/) ? +text.match(/-(\d\d) /)![1] * 1440 : 0); });
  check(/Underway/, minutes);
  check(/Distance/, text => parseFloat(text));
  check(/Peak wind/, text => parseFloat(text));
  check(/Peak waves/, text => parseFloat(text));
  check(/Exposure/, text => parseFloat(text));
  assert.ok(column(ui, /Exposure/).some(c => /best/.test(c)));
  assert.ok(column(ui, /Leave/).every(c => !/best/.test(c)));
  assert.equal(ui.all(".planner-compare .best-cell b.best").length, ui.all(".planner-compare .best-cell").length);
  assert.match(ui.$(".planner-compare").textContent!, /does not rank or approve a route/);
  assert.doesNotMatch(ui.$(".planner-compare").textContent!, /safe/i);
});

test("a metric the model does not provide shows a dash and a reason, never zero", async () => {
  const ui = setup();
  assert.ok(column(ui, /Motor/).every(c => c === "—"));
  assert.ok(column(ui, /Wind against current/).every(c => c === "—"));
  const notes = ui.all(".compare-note").map(n => n.textContent!);
  assert.equal(notes.length, 2);
  assert.match(notes.join("\n"), /Motor: the fixed speed model does not separate sailing from motoring/);
  assert.match(notes.join("\n"), /Wind against current: currents are not included/);
  for (const cell of [...column(ui, /Motor/), ...column(ui, /Wind against current/)]) assert.doesNotMatch(cell, /\b0\b/);
  // Sail with motor fallback models motor time, so it is shown.
  ui.$("[data-model='fallback']").click();
  assert.ok(column(ui, /Motor/).every(c => /\d/.test(c)));
  assert.equal(ui.all(".compare-note").filter(n => /Motor/.test(n.textContent!)).length, 0);
  ui.$("[data-model='sail']").click();
  assert.match(ui.all(".compare-note").map(n => n.textContent).join(" "), /sail only excludes motoring/);
});

test("with forecast currents the opposing-current column reports legs and the peak component", async () => {
  const request: typeof fetch = async url => {
    const time = Array.from({ length: 48 }, (_, i) => (start + i * hour) / 1000);
    const current = String(url).includes("ocean_current_velocity");
    const wind = String(url).includes("wind_speed_10m");
    const field = wind ? "wind_speed_10m" : "wave_height";
    const direction = wind ? "wind_direction_10m" : "wave_direction";
    return Response.json(plannerPoints.map((point, location_id) => ({ ...point, location_id, utc_offset_seconds: 0,
      hourly_units: current ? { time: "unixtime", ocean_current_velocity: "kn", ocean_current_direction: "°" } : { time: "unixtime", [field]: wind ? "kn" : "m", [direction]: "°", wave_period: "s" },
      hourly: current ? { time, ocean_current_velocity: time.map(() => .6), ocean_current_direction: time.map(() => 150) } :
        { time, [field]: time.map(() => wind ? 10 : 0.5), [direction]: time.map(() => 150), wave_period: time.map(() => 7) } })).reverse());
  };
  const ui = setup(request);
  (ui.$('[name="planner-currents"]') as HTMLInputElement).checked = true;
  ui.$(".refresh").click();
  await new Promise(resolve => setImmediate(resolve));
  const cells = column(ui, /Wind against current/);
  assert.ok(cells.length > 0 && cells.every(c => /^\d+ of \d+ legs · up to 0\.60 kn/.test(c.replace(/ best$/, ""))), cells.join("|"));
  assert.equal(ui.all(".compare-note").length >= 1, true);
  assert.doesNotMatch(ui.$(".planner-compare").textContent!, /currents are not included/);
});

test("stale tracks, labels and table disappear on any input change and on a failed recalculation", () => {
  const ui = setup();
  assert.ok(ui.tracks().length >= 3 && ui.labels().length >= 3 && ui.rows().length >= 3);
  ui.number("planner-speed", "6");
  for (const count of [ui.tracks().length, ui.labels().length, ui.rows().length, ui.view.querySelectorAll(".planner-compare").length, ui.cards().length])
    assert.equal(count, 0);
  assert.equal(ui.view.querySelector(".voyage-endpoints .option-track"), null);
  ui.submit();
  assert.ok(ui.tracks().length >= 1 && ui.rows().length >= 1);
  ui.number("planner-waveLimit", "0.1");
  ui.submit();
  assert.equal(ui.tracks().length + ui.labels().length + ui.rows().length + ui.cards().length, 0);
  assert.equal(ui.view.querySelector(".planner-compare"), null);
  assert.equal(ui.view.querySelector("polyline"), null);
  assert.match(ui.summary(), /No option/);
  // Moving a point clears them too.
  ui.number("planner-waveLimit", "2");
  ui.submit();
  assert.ok(ui.labels().length >= 2);
  ui.number("lat-1", "39.5");
  assert.equal(ui.labels().length + ui.tracks().length + ui.rows().length, 0);
});

test("the demo at 5 kn compares three alternatives and the Show-on-map shortcut opens the map", () => {
  const ui = setup();
  assert.equal((ui.$('[name="planner-speed"]') as HTMLInputElement).value, "5");
  assert.equal(ui.rows().length, 3);
  assert.deepEqual(column(ui, /Distance/).map(c => parseFloat(c)).every(Number.isFinite), true);
  (ui.$(".endpoint-map") as HTMLDetailsElement).open = false;
  ui.$(".to-map").click();
  assert.equal((ui.$(".endpoint-map") as HTMLDetailsElement).open, true);
});
