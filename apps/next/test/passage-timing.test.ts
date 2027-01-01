import assert from "node:assert/strict";
import { test } from "node:test";
import { flexible, schedule, selectedTiming, timingSession } from "../src/passage-timing/index.js";
import { enteredDraft, practiceDraft, studyOverlay } from "../src/passage-draft/index.js";
import { evidenceOf, startRun, step } from "../src/run.js";
import { orderedRoutesOf } from "../src/timing.js";
import { chartOf } from "../src/study.js";
import { supplied } from "./helpers.js";

const minute = 60000, hour = 60*minute;
const run = step(step(startRun(supplied("ionian-study"))));
const evidence = evidenceOf(run);
const now = evidence.now;
const at = now+150*minute;
const rules = { endsAt:run.scenario.end,staleAfterMs:10*minute,waterSoonMs:hour };
const input = { evidence,rules,draft:enteredDraft(evidence)! };
const exact = { ...flexible,earliestDeparture:at,latestDeparture:at };
const field = { revision:"one",issuedAt:now-hour,receivedAt:now,expiresAt:now+hour,
  intervals:[{ from:now,until:now+4*hour }] };

test("flexible, independent bounds, exact minute and inclusive clipped endpoints", () => {
  const view = schedule(now+1,field);
  assert.deepEqual(view.constraints,{ earliestDeparture:null,latestDeparture:null,latestArrival:null });
  assert.equal(view.searched!.first,now+minute);
  assert.equal(view.searched!.last,now+4*hour-minute);
  assert.equal(view.last,null);
  assert.equal(view.openEnded,true);
  assert.equal(schedule(now,field,{ ...flexible,earliestDeparture:at }).searched!.first,at);
  for (const bound of [{ latestDeparture:at },{ latestArrival:at }])
    assert.deepEqual(schedule(now,field,{ ...flexible,...bound }).departures,[now,now+hour,now+2*hour,at]);
  assert.deepEqual(schedule(now,field,exact).departures,[at]);
  assert.equal(schedule(now,field,{ ...flexible,earliestDeparture:now-hour }).earliestPast,true);
});

test("incompatible constraints, elapsed bounds, missing evidence and receipt gate are distinct", () => {
  for (const edit of [{ earliestDeparture:at+1 },{ latestDeparture:at-minute },
    { latestArrival:now },{ latestArrival:NaN }])
    assert.throws(() => schedule(now,field,{ ...exact,...edit }),RangeError);
  assert.throws(() => schedule(now,{ ...field,issuedAt:now+1 }),RangeError);
  assert.equal(schedule(at+minute,null,exact).status,"no-eligible-times");
  assert.equal(schedule(now,field,{ ...flexible,latestArrival:now-minute }).status,"no-eligible-times");
  assert.equal(schedule(now,null).status,"no-data");
  assert.equal(schedule(now-1,field).vintage,null);
  assert.equal(schedule(field.expiresAt,field).unavailable,"expired");
  assert.equal(schedule(now,{ ...field,intervals:[] }).unavailable,"no-intervals");
  assert.equal(schedule(now,field,{ ...flexible,earliestDeparture:now+4*hour }).status,"outside-coverage");
});

test("discontinuous validity never fills gaps and large windows use a reproducible bounded grid", () => {
  const intervals = [{ from:now+2*hour,until:now+3*hour },{ from:now,until:now+hour }];
  const short = schedule(now,{ ...field,intervals },{ ...flexible,latestDeparture:now+4*hour });
  assert.deepEqual(short.gaps,[{ from:now+hour,until:now+2*hour },{ from:now+3*hour,until:now+4*hour+minute }]);
  assert.deepEqual(short.departures,[now,now+hour-minute,now+2*hour,now+3*hour-minute]);
  const until = now+10000*hour;
  const long = { ...field,intervals:[{ from:now,until }] };
  const full = schedule(now,long);
  assert.equal(full.departures.length,48);
  assert.equal(full.omitted,10001-48);
  assert.equal(full.truncated,true);
  assert.equal(full.departures.at(-1),until-minute);
  assert.deepEqual(schedule(now,long),full);
});

test("deadline compares individual completed traces, retaining limits, reserves, IDs and signed late margins", async () => {
  const session = timingSession();
  const before = structuredClone(input);
  const a = await session.calculate({ ...input,constraints:exact });
  assert.ok(a.candidates.every(c => c.deadlineState === "unset" && c.marginMinutes === null));
  const deadline = at+136*minute;
  const b = await session.calculate({ ...input,constraints:{ ...exact,latestArrival:deadline } });
  assert.deepEqual(b.study!.geography,a.study!.geography);
  assert.deepEqual(b.candidates.map(c => c.id),a.candidates.map(c => c.id));
  const onTime = b.candidates.find(c => c.marginMinutes === 0)!;
  assert.equal(onTime.deadlineState,"met");
  assert.ok(onTime.limits.includes("Gust above limit"));
  assert.equal(onTime.reserves!.fuel.usual!.left,30);
  assert.equal(onTime.sample,b.study!.samples.find(s => s.id === onTime.id));
  assert.ok(studyOverlay(b.study!,onTime.id));
  const late = b.candidates.find(c => c.marginMinutes === -12)!;
  assert.equal(late.deadlineState,"missed");
  assert.equal(late.outsideRequirements,true);
  const later = await session.calculate({ ...input,constraints:{ ...exact,latestArrival:deadline+minute } });
  assert.equal(selectedTiming(later,onTime.id)!.marginMinutes,1);
  assert.deepEqual(input,before);
});

test("only received revisions reassess the same choices, expiry and changed geometry discard them", async () => {
  const session = timingSession();
  const base = { ...input,constraints:exact };
  const first = await session.calculate(base);
  const second = await session.calculate({ ...base,evidence:evidenceOf(step(run)) });
  assert.equal(first.search.vintage!.revision,"north");
  assert.equal(second.search.vintage!.revision,"east");
  const short = first.candidates.find(s => s.estimate!.engineH === 0 && s.arrival === at+136*minute)!;
  assert.equal(selectedTiming(second,short.id)!.arrival,at+110*minute);
  assert.deepEqual((await session.calculate(base)).candidates,first.candidates);
  const old = await session.calculate({ ...base,evidence:evidenceOf(step(step(run))) });
  assert.equal(old.search.vintage!.revision,"east");
  assert.equal(old.search.unavailable,"expired");
  assert.equal(selectedTiming(old,short.id),null);
  const moved = await session.calculate({ ...base,draft:{ ...base.draft,marginM:200 } });
  assert.equal(moved.search.status,"no-data");
  assert.equal(moved.candidates.length,0);
});

test("coverage ending mid-passage gives unknown arrival and never invents reserve or margin", async () => {
  const partial = structuredClone(evidence);
  for (const row of partial.geographicStudy!.forecasts[0]!.intervals) row.until = at+minute;
  const view = await timingSession().calculate({ ...input,evidence:partial,
    constraints:{ ...exact,latestArrival:at+hour } });
  assert.ok(view.incomplete && view.candidates.length);
  for (const c of view.candidates) {
    assert.equal(c.deadlineState,"unknown");
    assert.equal(c.outsideRequirements,null);
    assert.equal(c.marginMinutes,null);
    assert.equal(c.arrival,null);
    assert.equal(c.reserves,null);
    assert.equal(c.failure?.reason,"forecast-gap");
  }
});

test("received entered weather cannot time ordered waypoints, geometry remains available", async () => {
  const session = timingSession();
  assert.equal((await session.calculate(input)).search.vintage!.revision,"north");
  const { origin,destination } = input.draft;
  const view = await session.calculate({ ...input,points:[origin,destination,origin] });
  assert.equal(view.ordered!.reason,"geometry-only");
  assert.ok(view.ordered!.geometry.route);
  assert.equal(view.issue,"timing-unsupported");
  assert.equal(view.search.status,"unsupported");
  assert.equal(view.search.unavailable,"unsupported-ordered");
  assert.equal(view.evaluated,null);
  assert.deepEqual(view.candidates,[]);
});

test("elapsed departure bounds preserve the separate ordered timing limitation", async () => {
  const { origin,destination } = input.draft;
  const view = await timingSession().calculate({ ...input,points:[origin,destination,origin],
    constraints:{ ...flexible,latestDeparture:now-minute } });
  assert.equal(view.search.status,"no-eligible-times");
  assert.equal(view.search.unavailable,"unsupported-ordered");
  assert.equal(view.issue,"timing-unsupported");
  assert.ok(view.ordered!.geometry.route);
  assert.equal(view.evaluated,null);
  assert.deepEqual(view.candidates,[]);
});

test("practice uses continuous ordered timing, cancels obsolete edits and keeps unsupported geometry", async () => {
  const session = timingSession();
  const draft = practiceDraft(now);
  const points = [[20.03,39.23],[20.06,39.23],[20.09,39.23]] as const;
  const request = { ...input,draft,points,constraints:{ ...exact,latestArrival:at+34*minute } };
  const pending = session.calculate(request);
  const next = session.calculate(request);
  await assert.rejects(pending,{ name:"AbortError" });
  const result = await next;
  assert.equal(result.candidates[0]!.marginMinutes,0);
  assert.equal(result.candidates[0]!.sample.steps.length,2);
  assert.equal(result.candidates[0]!.pathId,"ordered");
  const routes = orderedRoutesOf(result, [])!;
  const chart = chartOf(routes, result.candidates[0]!.id, null)!;
  assert.equal(chart.route.length, 3);
  assert.deepEqual(chart.steps[0]!.end, chart.route[1]);
  assert.deepEqual(chart.steps[1]!.start, chart.route[1]);
  assert.equal(chart.steps[0]!.until, chart.steps[1]!.from);
  assert.equal(new Set(chart.field.map(row => String(row.place))).size, 2);
  assert.equal(chartOf(routes, "obsolete", null), null);
  const long = await session.calculate({ ...request,points:Array.from({ length:8 },(_,i) =>
    i%2 ? draft.destination : draft.origin) });
  assert.equal(long.issue,"edge-bound");
  assert.equal(orderedRoutesOf(long, []), null);
  assert.equal(long.evaluated,null);
  assert.ok(long.ordered!.geometry.route);
  assert.deepEqual(long.candidates,[]);
  const stale = session.calculate({ ...input,draft });
  session.cancel();
  await assert.rejects(stale,{ name:"AbortError" });
});
