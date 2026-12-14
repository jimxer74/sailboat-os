import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { plannerView } from "../src/voyage-planner-view.ts";
import { utcDate } from "../src/voyage-days.ts";

const start = Date.UTC(2026, 11, 13);
const offline: typeof fetch = async () => assert.fail("unexpected download");

function setup(now = Date.now) {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document, offline, now);
  document.body.append(view);
  const $ = <T extends Element = HTMLElement>(selector: string) => view.querySelector<T & Element>(selector) as unknown as T;
  const input = (name: string) => $<HTMLInputElement>(`[name="${name}"]`);
  const type = (name: string, value: string) => {
    input(name).value = value;
    input(name).dispatchEvent(new Event("input", { bubbles: true }));
  };
  const click = (selector: string) => $<HTMLButtonElement>(selector).click();
  const submit = () => $("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  const summary = () => $(".passage-summary").textContent!;
  const wait = async (check: () => unknown, label: string) => {
    for (let i = 0; i < 300 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(check(), "timed out waiting for " + label);
  };
  return { document, Event, view, $, input, type, click, submit, summary, wait };
}

test("demo alternatives at 5 kn: choosing another track moves the ETA, summary, map line and details", () => {
  const { view, $, summary, Event } = setup();
  assert.equal($<HTMLInputElement>('[name="planner-speed"]').value, "5");
  const cards = () => Array.from(view.querySelectorAll(".planner-options article"));
  assert.ok(cards().length >= 2);
  const arrive = (card: Element) => card.textContent!.match(/Arrive (\d\d:\d\d)/)![1];
  const initial = cards().findIndex(c => c.className === "selected");
  const other = cards().findIndex(c => arrive(c) !== arrive(cards()[initial]));
  assert.ok(initial >= 0 && other >= 0);
  assert.match(cards()[initial].textContent!, new RegExp("Map · Solid line, selected numbered " + (initial + 1)));
  const [first, second] = [arrive(cards()[initial]), arrive(cards()[other])];
  const solid = () => $(".planner-map polyline[stroke-width='4']").getAttribute("data-option");
  assert.equal(solid(), String(initial));
  const before = $(".planner-map").textContent;
  cards()[other].querySelector<HTMLButtonElement>("button")!.click();
  assert.equal(cards()[other].className, "selected");
  assert.equal(solid(), String(other));
  assert.match(summary(), new RegExp("Option " + (other + 1) + " · .*Arrive \\d{4}-\\d\\d-\\d\\d " + second + " UTC"));
  assert.match($(".trip-preview").textContent!, new RegExp("Arrive \\d{4}-\\d\\d-\\d\\d " + second));
  assert.notEqual($(".planner-map").textContent, before, "passage table follows the selection");
  assert.match(cards()[other].textContent!, new RegExp("Map · Solid line, selected numbered " + (other + 1)));
  assert.equal(cards()[other].querySelector("button")!.getAttribute("aria-pressed"), "true");
  // Selecting the numbered label on the map selects the same option as its card.
  $(`.planner-map .option-label[data-option='${initial}'] rect`).dispatchEvent(new Event("click", { bubbles: true }));
  assert.equal(solid(), String(initial));
  assert.match(summary(), new RegExp("Option " + (initial + 1) + " · .*" + first + " UTC"));
  assert.equal(view.querySelectorAll(".planner-map .option-label").length, cards().length);
});

test("a pasted rejected arrival stays unchanged until a point is chosen, and the map letter and button apply the same point", async () => {
  const { document, Event, view, $, input, click, summary, wait } = setup();
  click(".new-trip");
  const paste = (name: string, text: string) => {
    const event = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: { getData: () => text } });
    input(name).dispatchEvent(event);
  };
  paste("lat-0", "38.93, 20.68");
  paste("lat-1", "39.65, 19.88");
  assert.equal(input("lon-0").value, "20.68");
  assert.equal(input("lat-1").value, "39.65");
  const offer = async () => {
    click(".apply-trip");
    await wait(() => view.querySelector(".point-choices button"), "nearby choices");
    await new Promise(resolve => setTimeout(resolve, 300));
  };
  await offer();
  assert.match($(".voyage-endpoints [role=status]").textContent!, /Arrival touches mapped land/);
  assert.equal(input("lat-1").value, "39.65");
  assert.equal(input("lon-1").value, "19.88");
  assert.equal(input("lat-1").getAttribute("aria-invalid"), "true");
  assert.equal(view.querySelector(".planner-map"), null);
  assert.match(summary(), /Not yet checked/);
  const text = $(".point-choices button").textContent!;
  const [lat, lon] = text.split(" · ").at(-1)!.split(", ");
  // Tap the X marker on the editable map.
  const svg = $<SVGSVGElement>(".voyage-endpoints svg");
  Object.assign(globalThis, { DOMPoint: class { constructor(public x: number, public y: number) {} matrixTransform() { return this; } } });
  Object.assign(svg, { getScreenCTM: () => ({ inverse: () => ({}) }), setPointerCapture() {} });
  const marker = Array.from(svg.querySelectorAll("g")).find(g => g.querySelector('circle[fill="var(--warn)"]') && g.textContent!.trim() === "X")!;
  const [x, y] = marker.getAttribute("transform")!.match(/-?[\d.]+/g)!.map(Number);
  for (const kind of ["pointerdown", "pointerup"])
    svg.dispatchEvent(Object.assign(new Event(kind), { pointerId: 1, button: 0, clientX: x, clientY: y }));
  assert.deepEqual([input("lat-1").value, input("lon-1").value], [lat, lon]);
  assert.equal(view.querySelector(".point-choices button"), null);
  assert.equal(view.querySelector(".planner-map"), null, "no search runs until the skipper replans");
  // The same choice through its button gives identical coordinates.
  input("lat-1").value = "39.65";
  input("lon-1").value = "19.88";
  input("lon-1").dispatchEvent(new Event("input", { bubbles: true }));
  await offer();
  assert.equal($(".point-choices button").textContent, text);
  click(".point-choices button");
  assert.deepEqual([input("lat-1").value, input("lon-1").value], [lat, lon]);
  assert.equal(input("lat-0").value, "38.93");
  assert.equal(view.querySelector(".planner-map"), null);
  click(".apply-trip");
  await wait(() => view.querySelector(".planner-map"), "replanned results");
  assert.match(summary(), new RegExp("B " + (+Number(lat).toFixed(4)) + ", " + (+Number(lon).toFixed(4))));
  assert.ok(document);
});

test("the island detour works in both directions with a positive shore margin, and waypoints can be added, reordered and removed", async () => {
  const { view, $, input, type, click, summary, wait } = setup();
  click(".new-trip");
  type("lat-0", "39.20"); type("lon-0", "20.10"); type("lat-1", "39.20"); type("lon-1", "20.22");
  type("shore-margin", "0.1");
  const planned = async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
    await wait(() => !$<HTMLFieldSetElement>(".voyage-endpoints").disabled, "plan");
    return !!view.querySelector(".planner-map");
  };
  click(".apply-trip");
  assert.ok(await planned());
  for (const text of [$(".voyage-endpoints [role=status]").textContent!, summary()]) assert.match(text, /0.1 NM shore margin/);
  assert.match($(".voyage-endpoints [role=status]").textContent!, /Wider detour around mapped land/);
  assert.match($(".planner-status").textContent!, /Wider detour around mapped land/);
  const legs = (view.querySelector(".planner-map polyline[stroke-width='4']")!.getAttribute("points")!).trim().split(/\s+/).length;
  click(".swap-trip");
  assert.equal(view.querySelector(".planner-map"), null, "swapping clears the old result");
  assert.ok(await planned());
  assert.deepEqual([input("lat-0").value, input("lon-0").value, input("lon-1").value], ["39.2", "20.22", "20.1"]);
  assert.match($(".planner-status").textContent!, /Wider detour around mapped land/);
  assert.ok(legs > 2);
  click(".add-via");
  assert.equal(view.querySelector(".planner-map"), null);
  assert.match(view.querySelector(".pick-hint")!.textContent!, /Setting Waypoint 1/);
  type("lat-2", "39.25"); type("lon-2", "20.16");
  click(".add-via");
  type("lat-3", "39.24"); type("lon-3", "20.12");
  assert.ok($<HTMLButtonElement>(".add-via").disabled, "at most two waypoints");
  click(".swap-trip");
  assert.deepEqual([input("lat-0").value, input("lat-2").value, input("lat-3").value, input("lat-1").value], ["39.2", "39.24", "39.25", "39.2"]);
  await planned();
  click(".endpoint-pair button");
  click(".endpoint-pair button");
  assert.equal(view.querySelectorAll(".endpoint-pair > div").length, 2);
  assert.equal(view.querySelector(".planner-map"), null);
  click(".apply-trip");
  assert.ok(await planned());
  assert.match(summary(), /No waypoints · .* 0.1 NM shore margin/);
});

test("a multi-day crossing shows dated arrivals and daily totals, and failed recalculations leave no stale card or track", async () => {
  const { view, $, input, type, click, submit, summary, wait } = setup(() => start);
  click(".new-trip");
  type("lat-0", "37.30"); type("lon-0", "15.40"); type("lat-1", "37.30"); type("lon-1", "20.40");
  click(".apply-trip");
  await wait(() => view.querySelector(".planner-map"), "multi-day plan");
  const day = input("forecast-date").value;
  type("arrival-date", utcDate(day, 2)); type("planner-arriveBy", "23");
  submit();
  const results = $(".planner-results");
  assert.match(results.textContent!, /Daily progress/);
  assert.ok(results.querySelectorAll(".planner-map table")[0].querySelectorAll("tbody tr").length >= 3);
  assert.match(results.querySelector("article")!.textContent!, new RegExp("Arrive " + utcDate(day, 2)));
  assert.match(summary(), new RegExp("Arrive " + utcDate(day, 2)));
  assert.ok(view.querySelector(".voyage-endpoints polyline"));
  const failed = (button: RegExp) => {
    submit();
    assert.equal(results.querySelector("article"), null);
    assert.equal(view.querySelector(".voyage-endpoints polyline"), null);
    assert.equal(results.querySelectorAll("polyline").length, 0);
    assert.match(summary(), /No option/);
    const recovery = $(".planner-recovery");
    assert.equal(recovery.hidden, false);
    assert.ok(Array.from(recovery.querySelectorAll("button")).some(b => button.test(b.textContent!)), recovery.textContent!);
  };
  type("arrival-date", day);
  assert.equal($(".planner-recovery").hidden, true);
  failed(/arrival deadline/);
  assert.match($(".planner-status").textContent!, /deadline/);
  type("arrival-date", utcDate(day, 2));
  submit();
  assert.ok(results.querySelector("article"));
  type("planner-waveLimit", "0.1");
  failed(/wave limit/);
  assert.equal(input("planner-waveLimit").value, "0.1", "limits never change automatically");
  assert.match($(".planner-status").textContent!, /Waves exceeded your 0.1 m limit/);
});

test("switching to the demo and back restores the skipper's own points", () => {
  const { view, input, type, click, summary } = setup();
  click(".new-trip");
  type("lat-0", "39.20"); type("lon-0", "20.10"); type("lat-1", "39.20"); type("lon-1", "20.22"); type("shore-margin", "0.25");
  const resume = view.querySelector<HTMLButtonElement>(".resume-trip")!;
  assert.equal(resume.hidden, true);
  click(".demo-trip");
  assert.equal(resume.hidden, false);
  assert.match(summary(), /Preveza → Corfu demo/);
  assert.equal(view.querySelector(".demo-trip")!.getAttribute("aria-pressed"), "true");
  click(".resume-trip");
  assert.deepEqual(["lat-0", "lon-0", "lat-1", "lon-1", "shore-margin"].map(n => input(n).value), ["39.2", "20.1", "39.2", "20.22", "0.25"]);
  assert.equal(view.querySelector(".planner-map"), null, "restored points wait for an explicit plan");
  assert.equal(view.querySelector(".demo-trip")!.getAttribute("aria-pressed"), "false");
});
