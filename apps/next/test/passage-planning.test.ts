import assert from "node:assert/strict";
import { test } from "node:test";
import { comparePaths, type Planning } from "../src/passage-planning/index.js";
import { example } from "../src/passage-planning/example.js";
import { polarSpeed } from "../src/passage-planning/performance.js";

const hour = 3_600_000;
const first = (p: Planning) => comparePaths(p).samples[0]!;

test("same vintage, two starts: longer sailing path avoids motor and early gust exposure", () => {
  const p = example();
  const copy = structuredClone(p);
  const result = comparePaths(p);
  assert.deepEqual(result, comparePaths(p));
  assert.deepEqual(p,copy);
  assert.equal(result.vintage?.revision,"run-1");
  assert.equal(result.samples.length,4);
  const [direct,via,later] = result.samples;
  assert.deepEqual(direct!.estimate,{ distanceNm: 6, durationH: 1, engineH: 1, sailH: 0, arrival: p.now + hour });
  assert.ok(direct!.limits.includes("Gust above limit"));
  assert.equal(direct!.steps[0]!.gustKn,23);
  assert.deepEqual(via!.estimate,{ distanceNm: 10, durationH: 2, engineH: 0, sailH: 2, arrival: p.now + 2*hour });
  assert.deepEqual(via!.limits,[]);
  assert.deepEqual(via!.steps.map(s => [s.segmentId,s.from,s.until,s.stwKn,s.sogKn]),[
    ["out",p.now,p.now+hour,5,5],["back",p.now+hour,p.now+2*hour,5,5],
  ]);
  assert.equal(later!.waitingH,3);
  assert.equal(later!.estimate!.durationH,1.2);
  assert.equal(later!.estimate!.engineH,0);
  assert.equal(later!.steps[0]!.waveAngleDeg,90);
});

test("v0.1 voyage-polar interpolation vector and explicitly bounded wind tails", () => {
  const table = { winds: [8,12], rows: [{ angle: 60, speeds: [4,5.2] },{ angle: 90, speeds: [4.6,5.8] }] };
  assert.equal(polarSpeed(8,60,table),4);
  assert.equal(polarSpeed(12,90,table),5.8);
  assert.ok(Math.abs(polarSpeed(10,75,table)! - 4.9) < 1e-10);
  assert.equal(polarSpeed(10,59,table),0);
  for (const wind of [7,13,NaN]) assert.equal(polarSpeed(wind,75,table),null);
});

test("cross-current compensation holds north with a 3-4-5 velocity triangle", () => {
  const p = example();
  p.model.current = { speedKn: 3, towardDeg: 90 };
  p.model.propulsion = { kind: "motor-fallback", motorKn: 5 };
  const leg = first(p).steps[0]!;
  assert.ok(Math.abs(leg.headingDeg - 323.130102354156) < 1e-8);
  assert.equal(leg.sogKn,4);
  assert.equal(leg.stwKn,5);
  assert.equal(first(p).estimate!.durationH,1.5);
  p.model.current.speedKn = 6;
  assert.equal(first(p).failure?.reason,"track-infeasible");
  p.model.current = null;
  assert.equal(first(p).failure?.reason,"current-unknown");
});

test("motor fallback requires modeled no-go, never missing evidence or unsupported wind", () => {
  const p = example();
  const row = p.forecast!.intervals[0]!;
  for (const windKn of [null,NaN,7,13]) {
    row.windKn = windKn;
    const r = first(p);
    assert.equal(r.estimate,null);
    assert.equal(r.failure?.reason,windKn == null || Number.isNaN(windKn) ? "wind-unknown" : "outside-polar");
    assert.ok(r.limits.includes("Gust above limit"));
  }
  row.windKn = 10;
  p.model.propulsion = { kind: "sail-only" };
  assert.equal(first(p).failure?.reason,"cannot-sail-direct");
  p.model.polar = { winds: [], rows: [] };
  assert.equal(first(p).failure?.reason,"polar-unavailable");
  p.model.polar = null;
  assert.equal(first(p).failure?.reason,"polar-unavailable");
  p.model.propulsion = { kind: "motor-fallback", motorKn: 0 };
  assert.throws(() => comparePaths(p),RangeError);
});

test("one received vintage only, no future evidence or implicit replacement", () => {
  for (const [reason,change] of [
    ["forecast-future",{ receivedAt: example().now + 1 }],
    ["forecast-expired",{ expiresAt: example().now, receivedAt: example().now - 1 }],
    ["invalid-vintage",{ issuedAt: example().now + 1 }],
    ["forecast-mismatch",{ routeRevision: "different" }],
  ] as const) {
    const p = example();
    Object.assign(p.forecast!,change);
    const result = comparePaths(p);
    assert.equal(result.vintage,null);
    assert.ok(result.samples.every(s => s.failure?.reason === reason && !s.steps.length && !s.estimate));
  }
  const p = example();
  p.forecast = null;
  assert.equal(first(p).failure?.reason,"forecast-missing");
});

test("recompute at field boundaries, preserve earlier breaches through gaps and conflicts", () => {
  const p = example();
  const f = p.forecast!;
  const row = f.intervals[0]!;
  row.periodS = null;
  row.waveM = 3;
  row.until = p.now + hour/2;
  const partial = first(p);
  assert.equal(partial.failure?.reason,"forecast-gap");
  assert.equal(partial.estimate,null);
  assert.ok(partial.unknown.includes("Wave period"));
  assert.ok(partial.limits.includes("Gust above limit"));
  assert.ok(partial.limits.includes("Wave height above limit"));
  const next = f.intervals[1]!;
  next.from = row.until;
  const complete = first(p);
  assert.deepEqual(complete.steps.map(s => s.propulsion),["motor","sail"]);
  assert.deepEqual(complete.steps[0]!.end,complete.steps[1]!.start);
  assert.equal(complete.estimate!.engineH,.5);
  assert.equal(complete.estimate!.sailH,.6);
  assert.ok(complete.unknown.includes("Wave period"));
  next.from -= 60_000;
  assert.equal(first(p).failure?.reason,"forecast-overlap");
});

test("independent fictional eligibility rejects missing, disconnected and blocked edges", () => {
  const p = example();
  const edge = p.corridor.edges[0]!;
  edge.eligibility = "blocked";
  assert.equal(first(p).failure?.reason,"blocked");
  assert.ok(comparePaths(p).samples[1]!.estimate);
  edge.eligibility = "unknown";
  assert.equal(first(p).failure?.reason,"unqualified");
  edge.eligibility = "allowed";
  edge.from = [0,1];
  assert.equal(first(p).failure?.reason,"disconnected");
  p.corridor.paths[0]!.edges = ["absent"];
  assert.equal(first(p).failure?.reason,"unqualified");
  p.corridor.paths[0]!.edges = ["out"];
  assert.equal(first(p).failure?.reason,"wrong-destination");
});

test("bounded work and stable departure identity", () => {
  const p = example();
  p.departures = [p.now,p.now];
  assert.throws(() => comparePaths(p),RangeError);
  p.departures = Array.from({ length: 49 },(_,i) => p.now + i*hour);
  assert.throws(() => comparePaths(p),RangeError);
  p.departures = [p.now];
  p.forecast!.intervals = Array(257).fill(p.forecast!.intervals[0]);
  assert.throws(() => comparePaths(p),RangeError);
});
