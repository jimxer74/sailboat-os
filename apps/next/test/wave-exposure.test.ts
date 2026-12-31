import { test } from "node:test";
import assert from "node:assert/strict";
import { geometry, exposure, illustrate } from "../src/wave-exposure.js";
import { projectRoutes } from "../src/passage-planning/projection.js";
import { choiceOf, lookAtRoute } from "../src/routes.js";
import { follow, momentAt } from "../src/inspect.js";
import { startRun, step, evidenceOf } from "../src/run.js";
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
