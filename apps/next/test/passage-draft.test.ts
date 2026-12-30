import assert from "node:assert/strict";
import { test } from "node:test";
import { supplied } from "./helpers.js";
import { startRun,step,evidenceOf } from "../src/run.js";
import { projectStudy } from "../src/passage-geography/projection.js";
import { draftSession,enteredDraft,practiceDraft,studyOverlay,type Draft } from "../src/passage-draft/index.js";

const run = step(step(startRun(supplied("ionian-study"))));
const e = evidenceOf(run);
const hour = 3600000;
const rules = { endsAt: run.scenario.end, staleAfterMs: 600000, waterSoonMs: hour };
const practice = practiceDraft(e.now);
const west: Draft = { ...practice,origin:[20.03,39.23],destination:[20.06,39.23] };
async function calculate(d: Draft) {
  return (await draftSession().calculate(e,rules,d))!;
}

test("entered field stays bound to original geometry and scenario is untouched", async () => {
  const before = structuredClone(e);
  const draft = enteredDraft(e)!;
  const view = await calculate(draft);
  assert.deepEqual(view,await projectStudy(e,rules));
  for (const edit of [{ marginM: 151 },{ destination:[20.28,39.2] as const }]) {
    const changed = await calculate({ ...draft,...edit });
    assert.notEqual(changed.routeRevision,view.routeRevision);
    assert.equal(changed.forecastIssue,"forecast-missing");
    assert.ok(changed.samples.length && changed.samples.every(s => !s.estimate && !s.reserves));
    assert.equal(studyOverlay(changed,view.samples[0]!.id),null);
  }
  const next = await draftSession().calculate(evidenceOf(step(run)),rules,draft);
  assert.equal(next?.receivedRevision,"east");
  assert.ok(next?.samples.some(s => s.id === view.samples[0]!.id));
  draft.criteria.maxGustKn = 100;
  assert.deepEqual(e,before);
});

test("practice resamples whole directed edges and timed alternatives, including a next-day departure", async () => {
  const coast = await calculate(practice);
  assert.ok(coast.search.paths.length > 1);
  assert.ok(coast.samples.some(s => s.limits.includes("Gust above limit")));
  const view = await calculate(west);
  assert.notEqual(view.routeRevision,coast.routeRevision);
  const direct = view.samples.filter(s => s.path.length === 1);
  const nm = 86345.25 * .03 / 1852;
  const a = direct[0]!, b = direct[1]!;
  assert.ok(Math.abs(a.estimate!.distanceNm-nm) < .001);
  assert.equal(a.estimate!.sailH,Math.ceil(nm*60/5)/60);
  assert.equal(b.estimate!.engineH,Math.ceil(nm*60/6)/60);
  assert.ok(Math.abs(a.reserves!.water.usual!.left-(105-2.5-2*17/60)) < 1e-8);
  assert.ok(b.reserves!.fuel.usual!.left < a.reserves!.fuel.usual!.left);
  const moved = await calculate({ ...west,destination:[20.07,39.23],
    departures:[e.now+24*hour] });
  const longer = moved.samples.find(s => s.path.length === 1)!;
  assert.equal(longer.estimate!.engineH,Math.ceil(86345.25*.04/1852*60/6)/60);
  assert.deepEqual(studyOverlay(moved,longer.id)!.edges[0]!.to,[20.07,39.23]);
  assert.equal(studyOverlay(moved,a.id),null);
});

test("departure set preserves retained choices, changed criteria or model invalidate them", async () => {
  const view = await calculate(west);
  const a = view.samples.find(s => s.path.length === 1)!;
  const fewer = await calculate({ ...west,departures:[a.departure] });
  assert.ok(studyOverlay(fewer,a.id));
  const strict = await calculate({ ...west,criteria:{ ...west.criteria,maxGustKn:14,preferredWindMinKn:12 } });
  assert.equal(strict.routeRevision,view.routeRevision);
  assert.ok(strict.samples.some(s => s.limits.includes("Gust above limit")));
  assert.equal(studyOverlay(strict,a.id),null);
  const drift = await calculate({ ...west,current:{ speedKn:2,towardDeg:90 } });
  assert.equal(drift.samples.find(s => s.path.length === 1)!.estimate!.sailH,12/60);
  assert.equal(studyOverlay(drift,a.id),null);
  const sail = await calculate({ ...west,propulsion:{ kind:"sail-only" } });
  assert.ok(!sail.samples.find(s => s.path.length === 1 && s.departure === west.departures[1])?.estimate);
  assert.ok((await calculate({ ...west,current:null })).samples.every(s => !s.estimate));
});

test("no extension past field, no results from blocked origin or unsupported edits", async () => {
  const gap = await calculate({ ...west,departures:[e.now+48*hour-60000] });
  assert.ok(gap.samples.length && gap.samples.every(s => !s.estimate && !s.reserves && !studyOverlay(gap,s.id)));
  const land = await calculate({ ...practice,origin:[20.17,39.2] });
  assert.equal(land.endpoints.origin,"blocked");
  assert.ok(!land.samples.some(s => s.estimate));
  const invalid: Partial<Draft>[] = [{ origin:[19,39.2] },{ marginM:2001 },{ departures:[1] },
    { departures:[e.now,e.now] },{ departures:Array.from({ length:49 },(_,i) => e.now+i*60000) },
    { criteria:{ ...west.criteria,minPeriodS:NaN } },{ current:{ speedKn:0,towardDeg:360 } },
    { propulsion:{ kind:"motor-fallback",motorKn:12 } }];
  for (const edit of invalid) await assert.rejects(calculate({ ...west,...edit }),RangeError);
});

test("even invalid edits cancel previous work and later mutation cannot change a queued snapshot", async () => {
  const session = draftSession();
  const first = session.calculate(e,rules,west);
  const second = session.calculate(e,rules,{ ...west,departures:[] });
  await Promise.all([assert.rejects(first,{ name:"AbortError" }),assert.rejects(second,RangeError)]);
  const d = structuredClone(west);
  const last = session.calculate(e,rules,d);
  d.marginM = 1100;
  assert.equal((await last)?.geography.marginM,150);
  const pending = session.calculate(e,rules,d);
  session.cancel();
  await assert.rejects(pending,{ name:"AbortError" });
});
