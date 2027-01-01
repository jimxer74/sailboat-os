import assert from "node:assert/strict";
import { test } from "node:test";
import { orderedRoute, type Position } from "../src/passage-geography/index.js";
import { practiceDraft, waypointSession } from "../src/passage-draft/index.js";

const a = [20.075,39.2] as const, b = [20.285,39.2] as const;
const west = [[20.03,39.23],[20.06,39.23],[20.09,39.23]] as const;
const now = Date.UTC(2026,0,1);
const draft = practiceDraft(now);

test("pinned coast detours in both directions through mandatory points, undo is stable", async () => {
  const view = await orderedRoute([a,b,a],150);
  assert.equal(view.status,"connected");
  assert.deepEqual(view.points,[a,b,a]);
  for (const leg of view.legs) {
    assert.ok(leg.path);
    assert.equal(leg.direct,"blocked");
    assert.equal(leg.coverage?.rings,213);
    assert.equal(leg.path?.length,2);
    assert.ok(leg.path?.every(e => e.eligibility === "allowed"));
  }
  assert.deepEqual(view.route!.edges.map(e => e.to).filter((_,i) => i%2),[b,a]);
  assert.ok(Math.abs(view.route!.distanceNm-21.86)<.02);
  const undo = await orderedRoute([a,b],150);
  assert.notEqual(undo.revision,view.revision);
  assert.notEqual((await orderedRoute([a,b],151)).revision,undo.revision);
  assert.deepEqual(await orderedRoute(view.points.slice(0,2),150),undo);
});

test("incomplete and failed middle legs never publish a complete line", async () => {
  assert.equal((await orderedRoute([],0)).route,null);
  assert.equal((await orderedRoute([a],150)).status,"incomplete");
  const middle = await orderedRoute([a,b,b,a],150);
  assert.deepEqual(middle.legs.map(l => l.status),["connected","too-close","connected"]);
  assert.equal(middle.route,null);
  const land = await orderedRoute([a,[20.17,39.2],b],150);
  assert.equal(land.route,null);
  assert.equal(land.eligibility[1],"blocked");
  assert.equal(land.legs[0]!.status,"blocked-endpoint");
  assert.equal((await orderedRoute([a,[19,39]],150)).legs[0]!.status,"unknown-coverage","without the server its coastline is not there");
  const outside = await orderedRoute([a,[19,78]],150);
  assert.equal(outside.legs[0]!.status,"outside-area");
  assert.equal(outside.route,null);
  const missing = await orderedRoute(west,150,{ asset:"wrong pin" });
  assert.equal(missing.route,null);
  assert.ok(missing.legs.every(l => l.status === "unknown-coverage"));
  await assert.rejects(orderedRoute([a,[NaN,39]],0),RangeError);
  await assert.rejects(orderedRoute(Array(9).fill(a),0),RangeError);
  await assert.rejects(orderedRoute(west,-1),RangeError);
});

test("one continuous practice clock crosses the wind turn at a waypoint", async () => {
  const minute = 60000;
  const turn = now+720*minute;
  const session = waypointSession();
  const timing = { now,draft:{ ...draft,departures:[turn-17*minute] } };
  const { geometry,comparison } = await session.calculate(west,150,timing);
  const nm = 86345.25 * .03 / 1852;
  assert.ok(Math.abs(geometry.route!.distanceNm-2*nm)<.001);
  const sample = comparison!.samples[0]!;
  assert.equal(sample.steps[0]!.until,turn);
  assert.equal(sample.steps[1]!.from,turn);
  assert.equal(sample.estimate!.engineH,Math.ceil(nm*60/6)/60);
  assert.equal(sample.estimate!.arrival,turn+14*minute);
  assert.equal(sample.estimate!.distanceNm,geometry.route!.distanceNm);
  const gap = await session.calculate(west,150,{ now,draft:{ ...draft,departures:[now+2870*minute] } });
  assert.equal(gap.comparison!.samples[0]!.estimate,null);
  assert.equal((await session.calculate(west,150)).comparison,null);
  const entered = await session.calculate(west,150,{ now,draft:{ ...draft,basis:{ kind:"entered" } } });
  assert.equal(entered.comparison,null);
});

test("eight points stay bounded, repeated occurrences and superseded results stay separate", async () => {
  const session = waypointSession();
  const points: Position[] = [a,b,a,b,a,b,a,b];
  const pending = session.calculate(points,150,{ now,draft });
  points.pop();
  const full = await pending;
  assert.equal(full.geometry.route!.edges.length,14);
  assert.equal(full.reason,"edge-bound");
  assert.equal(full.comparison,null);
  const stale = session.calculate(points,150);
  const last = session.calculate(west,0);
  session.cancel();
  await Promise.all([stale,last].map(p => assert.rejects(p,{ name:"AbortError" })));
  const loop = await session.calculate([west[0],west[1],west[0],west[1]],0,{ now,draft });
  assert.equal(loop.comparison!.samples[0]!.steps.length,3);
  assert.ok(loop.comparison!.samples[0]!.estimate);
});
