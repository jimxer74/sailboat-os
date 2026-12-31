import { test } from "node:test";
import assert from "node:assert/strict";
import { geometry, exposure, illustrate } from "../src/wave-exposure.js";
import { projectRoutes } from "../src/passage-planning/projection.js";
import { choiceOf, lookAtRoute } from "../src/routes.js";
import { follow, momentAt } from "../src/inspect.js";
import { startRun, step, evidenceOf } from "../src/run.js";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import type { Command } from "../src/link.js";
import { mount } from "../src/view.js";
import { supplied } from "./helpers.js";

const hour = 3600000;
const run = step(step(startRun(supplied("wave-contrast"))));
const routes = projectRoutes(evidenceOf(run),{ endsAt:run.scenario.end,staleAfterMs:600000,waterSoonMs:hour })!;
const [head,following] = routes.samples.map(s => lookAtRoute(routes,choiceOf(routes,s),String).trace!);
const basis = { height:"significant",period:"intrinsic-peak",depthM:200,currentKn:0 } as const;

test("Compare and Inspect share a smaller, steeper head sea and a longer following swell", () => {
  const snapshot = structuredClone(routes);
  const a = exposure(head!)!, b = exposure(following!)!;
  assert.equal(a.coveredMs,hour);
  assert.equal(b.coveredMs,2*hour);
  assert.equal(b.peak!.durationMs,2*hour);
  assert.equal(a.unknownMs+b.unknownMs,0);
  assert.equal(a.peak!.stretch.waveAngleDeg,0);
  assert.ok(b.peak!.stretch.waveAngleDeg! > 179.99);
  assert.ok(Math.abs(a.peak!.lengthM-24.981)<.001);
  assert.ok(Math.abs(b.peak!.lengthM-224.829)<.001);
  assert.ok(Math.abs(a.peak!.steepness-.060046)<.00001);
  assert.ok(Math.abs(b.peak!.steepness-.013344)<.00001);
  const moments = follow(following!,routes.criteria);
  const selected = momentAt(moments,following!.departure+hour);
  assert.equal(selected.from,following!.departure+hour);
  assert.equal(illustrate(selected)!.lengthM,b.peak!.lengthM);
  assert.ok(routes.samples[0]!.limits.includes("Short wave period"));
  assert.ok(routes.samples[1]!.limits.includes("Wave height above limit"));
  assert.deepEqual(routes,snapshot);
});

test("restricted deep-water illustration reproduces #26 and rejects unsupported evidence", () => {
  const result = geometry(2,8,basis)!;
  assert.ok(Math.abs(result.lengthM-99.92383947)<1e-8);
  assert.ok(Math.abs(result.steepness-.02001524)<1e-8);
  for (const edit of [{ period:"mean" },{ period:"unknown" },{ height:"unknown" },{ depthM:null },
    { depthM:40 },{ depthM:NaN },{ currentKn:null },{ currentKn:.1 }] as const)
    assert.equal(geometry(2,8,{ ...basis,...edit }),null);
  for (const v of [null,NaN,Infinity,-1,50]) {
    assert.equal(geometry(v,8,basis),null);
    assert.equal(geometry(2,v,basis),null);
  }
  assert.equal(geometry(0,8,basis)!.steepness,0);
});

test("missing stretches, gaps, ambiguous overlaps and incompatible extremes stay distinct", () => {
  const [x,y] = following!.encounters;
  const assess = (encounters:NonNullable<typeof following>["encounters"]) =>
    exposure({ ...following!,encounters });
  const partial = assess([x!])!;
  assert.equal(partial.unknownMs,hour);
  assert.equal(partial.coveredMs,hour);
  for (const edit of [{ waveAngleDeg:null },{ waveM:null },{ periodS:null }]) {
    const incomplete = assess([{ ...x!,...edit },y!])!;
    assert.equal(incomplete.unknownMs,hour);
    assert.equal(incomplete.peak!.stretch,y);
  }
  assert.equal(assess([x!,x!]),null);
  assert.equal(assess([])!.peak,null);
  assert.equal(assess([{ ...x!,waveM:1.5,periodS:4 },y!])!.peak!.stretch.waveM,1.5);
});

async function open(name: string) {
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  mount(document, [supplied(name)], { send() {}, listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const fire = (element: Element, type: string) => { const event = document.createEvent("Event"); event.initEvent(type, true, true); element.dispatchEvent(event); };
  send({ kind: "step" });
  send({ kind: "step" });
  fire(get("page-plan"), "click");
  fire(get("plan-kind").querySelector('[data-value="routes"]')!, "click");
  // A study is worked out in the background.
  const settled = async () => {
    for (let n = 0; n < 400 && (/Working/.test(get("compare").textContent!) || !get("compare-route-0").querySelector("optgroup option")); n += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  };
  await settled();
  [0, 1].forEach((side) => {
    const select = get(`compare-route-${side}`);
    const entries = [...select.querySelectorAll("optgroup option")] as HTMLOptionElement[];
    for (const each of select.querySelectorAll("option")) (each as HTMLOptionElement).selected = false;
    entries[side]!.selected = true;
    fire(select, "change");
  });
  await settled();
  fire(get("compare-open-waves"), "click");
  return { get, press: (id: string) => fire(get(id), "click"), row: (label: string) => { const line = [...get("compare-rows").children].find((row) => row.children[0]!.textContent === label); return line ? [...line.children].slice(1).map((cell) => cell.textContent) : null; } };
}

test("the contrast is in the open Waves row and in Inspect, with its condition, and its assumptions in the information", async () => {
  const app = await open("wave-contrast");
  assert.deepEqual(["Sea", "From the bow", "Lasts", "Crest spacing", "Steepness", "Not known for"].map(app.row), [["1.5 m · 4 s", "3 m · 12 s"], ["0°", "180°"], ["1 h", "2 h"], ["25 m", "225 m"], ["6.0%", "1.3%"], null]);
  assert.match(app.get("compare-rows").textContent!, /If the water is deep and has no current/);
  assert.match(app.get("routes-info").textContent!, /types unspecified.*200 m depth and no current.*HR38 response are unknown/);
  app.press("compare-open-waves");
  assert.equal(app.row("Steepness"), null, "folded with its row");
  app.press("compare-inspect-0");
  assert.equal(app.get("inspect-waves").hidden, false);
  assert.match(app.get("inspect-waves").textContent!, /^Crest spacing 25 m, steepness 6\.0%, for 1 h\. If the water is deep.*unknown\.$/);
});

test("other comparisons do not look as if their waves had been assessed", async () => {
  const app = await open("ionian-study");
  assert.ok(app.row("Shortest period"), "the row is open");
  assert.equal(app.row("Steepness"), null);
  app.press("compare-inspect-0");
  assert.equal(app.get("inspect-waves").hidden, true);
});
