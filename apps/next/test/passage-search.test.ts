import assert from "node:assert/strict";
import { test } from "node:test";
import { comparePaths, searchPaths, type SearchInput } from "../src/passage-planning/index.js";
import { example, searchExample } from "../src/passage-planning/example.js";

const hour = 3_600_000;

test("discover both paths, keep the slower motor-free alternative and match supplied-path traces", () => {
  const input = searchExample();
  const copy = structuredClone(input);
  const r = searchPaths(input);
  assert.deepEqual(input,copy);
  assert.deepEqual(searchPaths(input),r);
  input.corridor.edges = [...input.corridor.edges].reverse();
  assert.deepEqual(searchPaths(input),r);
  assert.equal(r.search.status,"connected");
  assert.deepEqual(r.search.paths.map(p => p.edges),[["north"],["out","back"]]);
  const [direct,via] = r.samples;
  const start = input.departures[0]!;
  assert.deepEqual(direct!.estimate,{ distanceNm: 6, durationH: 1, engineH: 1, sailH: 0, arrival: start + hour });
  assert.deepEqual(via!.estimate,{ distanceNm: 10, durationH: 2, engineH: 0, sailH: 2, arrival: start + 2*hour });
  assert.deepEqual(r.byDeparture[0]!.shortestDuration,[direct!.pathId]);
  assert.deepEqual(r.byDeparture[0]!.leastMotoring,[via!.pathId]);
  assert.deepEqual(r.byDeparture[0]!.lowestPeakGust,[via!.pathId]);
  assert.deepEqual(r.byDeparture[0]!.lowestPeakWave,[direct!.pathId,via!.pathId]);
  const authored = comparePaths({ ...input, corridor: { ...input.corridor, paths: example().corridor.paths } });
  assert.deepEqual(r.samples.map(s => s.steps),authored.samples.map(s => s.steps));
});

test("received revision changes timing, propulsion and exposure without changing choice identity", () => {
  const before = searchPaths(searchExample());
  const after = searchPaths(searchExample(true));
  assert.equal(before.vintage?.revision,"run-1");
  assert.equal(after.vintage?.revision,"run-2");
  assert.deepEqual(before.samples.map(s => [s.pathId,s.departure]),after.samples.map(s => [s.pathId,s.departure]));
  const direct = after.samples[0]!;
  assert.equal(direct.estimate!.engineH,0);
  assert.equal(direct.estimate!.durationH,1.2);
  assert.equal(direct.steps[0]!.gustKn,14);
  assert.deepEqual(direct.limits,[]);
  assert.deepEqual(after.byDeparture[0]!.leastMotoring,[direct.pathId]);
  assert.equal(after.samples[2]!.estimate!.engineH,1);
  assert.ok(after.samples[2]!.limits.includes("Gust above limit"));
});

test("exclude blocked, unknown, disconnected and cyclic paths", () => {
  const p = searchExample();
  const [north,out,back] = p.corridor.edges;
  north!.eligibility = "blocked";
  back!.eligibility = "unknown";
  p.corridor.edges = [...p.corridor.edges,
    { ...out!, id: "return", from: out!.to, to: out!.from },
    { ...out!, id: "detached", from: [100,100], to: p.corridor.destination }];
  const r = searchPaths(p);
  assert.equal(r.search.status,"no-eligible-path");
  assert.deepEqual(r.search.excluded,[{ id: "back", eligibility: "unknown" },{ id: "north", eligibility: "blocked" }]);
  assert.equal(r.search.extensions,1);
  assert.deepEqual(r.samples,[]);
  back!.eligibility = "allowed";
  assert.deepEqual(searchPaths(p).search.paths.map(path => path.edges),[["out","back"]]);
  p.corridor.edges = [];
  assert.equal(searchPaths(p).search.status,"no-eligible-path");
});

test("extension budget distinguishes partial results from no eligible route, including exact boundary", () => {
  const p = searchExample();
  const r = searchPaths(p,1);
  assert.equal(r.search.status,"partial");
  assert.deepEqual(r.search.truncated,["extensions"]);
  assert.equal(r.samples.length,2);
  assert.equal(searchPaths(p,3).search.status,"connected");
  p.corridor.edges = p.corridor.edges.slice(1);
  const unfinished = searchPaths(p,1);
  assert.equal(unfinished.search.status,"partial");
  assert.deepEqual(unfinished.samples,[]);
  for (const budget of [0,1.5,513,NaN]) assert.throws(() => searchPaths(p,budget),RangeError);
});

test("sail-only model rejection is different from absent performance evidence", () => {
  const p = searchExample();
  p.model.propulsion = { kind: "sail-only" };
  const r = searchPaths(p);
  assert.equal(r.byDeparture[0]!.infeasible,1);
  assert.equal(r.byDeparture[0]!.unassessed,0);
  assert.deepEqual(r.byDeparture[0]!.shortestDuration,[r.samples[1]!.pathId]);
  p.model.polar = null;
  assert.equal(searchPaths(p).byDeparture[0]!.unassessed,2);
});

test("dense disconnected graph stops at the default extension bound", () => {
  const p = searchExample();
  const nodes = Array.from({ length: 7 },(_,i) => i);
  p.corridor.edges = nodes.flatMap(i => nodes.filter(j => i !== j).map(j => ({
    id: i + "-" + j, from: [i,0] as const, to: [j,0] as const, eligibility: "allowed" as const,
  })));
  const result = searchPaths(p);
  assert.equal(result.search.extensions,512);
  assert.deepEqual(result.search.truncated,["extensions"]);
  assert.equal(result.search.status,"partial");
  assert.deepEqual(result.samples,[]);
});

test("explicit depth, candidate and graph bounds", () => {
  const p = searchExample();
  p.corridor.destination = [13,0];
  p.corridor.edges = Array.from({ length: 13 },(_,i) => ({
    id: String(i), from: [i,0], to: [i+1,0], eligibility: "allowed",
  }));
  assert.deepEqual(searchPaths(p).search.truncated,["depth"]);
  const parallel = (n: number): SearchInput["corridor"]["edges"] =>
    Array.from({ length: n },(_,i) => ({ id: String(i), from: [0,0], to: [13,0], eligibility: "allowed" }));
  p.corridor.edges = parallel(13);
  const result = searchPaths(p);
  assert.equal(result.search.paths.length,12);
  assert.deepEqual(result.search.truncated,["paths"]);
  p.corridor.edges = parallel(49);
  assert.throws(() => searchPaths(p),RangeError);
});

test("all assessed constrained is separate from known breaches with incomplete coverage", () => {
  const p = searchExample();
  p.criteria.maxGustKn = 12;
  const complete = searchPaths(p).byDeparture[0]!;
  assert.equal(complete.allAssessedConstrained,true);
  assert.equal(complete.constrained,2);
  p.forecast!.intervals[0]!.periodS = null;
  p.forecast!.intervals = p.forecast!.intervals.filter(r => r.segmentId !== "back");
  const incomplete = searchPaths(p);
  assert.equal(incomplete.byDeparture[0]!.unassessed,2);
  assert.equal(incomplete.byDeparture[0]!.allAssessedConstrained,false);
  assert.deepEqual(incomplete.byDeparture[0]!.lowestPeakGust,[]);
  assert.ok(incomplete.samples[0]!.unknown.includes("Wave period"));
  assert.equal(incomplete.samples[1]!.failure?.reason,"forecast-gap");
  assert.ok(incomplete.samples.slice(0,2).every(s => s.limits.includes("Gust above limit")));
  p.model.polar = null;
  assert.ok(searchPaths(p).samples.every(s => s.failure?.reason === "polar-unavailable"));
});

test("missing, expired, future or wrong-route vintages never produce timed options", () => {
  for (const issue of ["forecast-missing","forecast-expired","forecast-future","forecast-mismatch"]) {
    const p = searchExample();
    if (issue === "forecast-missing") p.forecast = null;
    if (issue === "forecast-expired") p.now = p.forecast!.expiresAt;
    if (issue === "forecast-future") p.now--;
    if (issue === "forecast-mismatch") p.forecast!.routeRevision = "other";
    const r = searchPaths(p);
    assert.equal(r.forecastIssue,issue);
    assert.equal(r.vintage,null);
    assert.equal(r.search.status,"connected");
    assert.ok(r.samples.every(s => !s.estimate && !s.steps.length));
    assert.ok(r.byDeparture.every(d => d.unassessed === 2 && !d.shortestDuration.length));
  }
});
