import assert from "node:assert/strict";
import { test } from "node:test";
import { intersects, ionian, loadCoast, area } from "../src/passage-geography/coast.js";
const { project, geographic } = ionian;
import { candidates, explore, type Bounds, type Position } from "../src/passage-geography/index.js";
import { studyExample } from "../src/passage-geography/example.js";
import land from "../../web/src/voyage-ionian-land.js";

test("verified extract, full crossing, interior endpoints and no offshore adjustment", async () => {
  const input = studyExample();
  const copy = structuredClone(input);
  const r = await explore(input);
  assert.deepEqual(input,copy);
  assert.deepEqual(await explore(input),r);
  assert.equal(r.coverage.rings,213);
  assert.equal(r.coverage.issue,null);
  assert.deepEqual(r.endpoints,{ origin: "allowed", destination: "allowed" });
  assert.equal(r.edges[0]!.eligibility,"blocked");
  assert.equal(r.search.paths.length,3);
  assert.ok(r.search.paths.every(path => path.edges.every(id =>
    r.edges.some(edge => edge.id === id && edge.eligibility === "allowed"))));
  for (const point of [[20.17,39.2],[20.24,39.15]] as const) {
    input.geography.origin = point;
    const blocked = await explore(input);
    assert.deepEqual(blocked.geography.origin,point);
    assert.equal(blocked.endpoints.origin,"blocked");
    assert.equal(blocked.samples.length,0);
  }
  input.geography.origin = copy.geography.origin;
  input.geography.destination = [20.17,39.2];
  assert.equal((await explore(input)).endpoints.destination,"blocked");
});

test("whole-edge decisions match v0.1 touchesLand at multiple metric margins", async () => {
  // Recorded using apps/web/src/voyage-coast.ts touchesLand on the projected
  // complete rings with scale 1 and clearanceNM = pad * 60 (legacy unit conversion).
  const rings = (await loadCoast())!;
  const edges = candidates(studyExample().geography);
  for (const [pad,expected] of [
    [0, "11110011000100010011001000000"],
    [152.75, "11110011000100010011001101000"],
    [500, "11111011000100110011001101010"],
  ] as const) {
    const decisions = edges.map(e => Number(intersects(project(e.from),project(e.to),rings,pad)));
    assert.equal(decisions.join(""),expected);
  }
});

test("synthetic island blocks boundary, interior, along-shore, crossing and exact margin", () => {
  const rings = [[[0,0],[10,0],[10,10],[0,10],[0,0]]] as const;
  assert.ok(intersects([2,2],[8,8],rings,0));
  assert.ok(intersects([-5,5],[15,5],rings,0));
  assert.ok(intersects([-5,-5],[0,0],rings,0));
  assert.ok(intersects([-5,0],[15,0],rings,0));
  assert.ok(intersects([-5,12],[15,12],rings,2));
  assert.ok(intersects([-2,3],[-2,7],rings,2));
  assert.equal(intersects([-5,12],[15,12],rings,1.99),false);
  assert.equal(intersects([-5,0],[-1,0],rings,0),false);
});

test("independent local scale, heading, polar time and revision checks", async () => {
  const input = studyExample();
  const { origin,destination } = input.geography;
  const [x,y] = project(origin);
  const [u,v] = project(destination);
  // Spherical parallel arc at the actual latitude, independent of the WGS84 scale.
  const sphere = 6371000 * Math.cos(39.2*Math.PI/180) * .21*Math.PI/180;
  assert.ok(Math.abs((u-x)/sphere-1) < .004);
  assert.equal(v-y,0);
  assert.ok(Math.abs(project([20.18,39.24])[1]-1110.2) < .2);
  assert.deepEqual(geographic([x,y]),origin);
  const r = await explore(input);
  const shortest = r.samples.find(s => s.pathId === r.byDeparture[0]!.shortestDuration[0])!;
  // Two equal legs with 4.5 km offset. First angle 116.4°, second 63.6°.
  const leg = Math.hypot(9066.25,4500)/1852;
  assert.ok(Math.abs(shortest.estimate!.distanceNm-2*leg) < .001);
  assert.ok(Math.abs(shortest.steps[0]!.headingDeg-116.4) < .01);
  assert.equal(shortest.estimate!.durationH,(Math.ceil(60*leg/(5-26.4/90))+Math.ceil(60*leg/5))/60);
  assert.equal(shortest.estimate!.engineH,0);
  assert.ok(shortest.limits.includes("Gust above limit"));
  const revised = await explore(studyExample(true));
  assert.equal(revised.vintage!.revision,"east");
  const motor = revised.samples.find(s => s.pathId === shortest.pathId)!;
  assert.equal(motor.estimate!.engineH,2*Math.ceil(60*leg/6)/60);
  assert.ok(revised.samples.some(s => s.estimate!.engineH === 0 && !s.limits.length));
});

test("no asset, same-size corruption, wrong version and insufficient margin coverage cannot admit routes", async () => {
  const p = studyExample();
  for (const text of [null,land.slice(1),"X"+land.slice(1)]) {
    const r = await explore(p,text);
    assert.equal(r.coverage.issue,"unverified-asset");
    assert.ok(r.edges.every(e => e.eligibility === "unknown"));
    assert.deepEqual(r.samples,[]);
  }
  const rings = await loadCoast();
  assert.ok(Object.isFrozen(rings![0]![0]));
  const incompatible = await explore({ ...p, geography: { ...p.geography,dataset: "coarse-world" } });
  assert.equal(incompatible.coverage.issue,"unsupported-dataset");
  assert.equal(incompatible.samples.length,0);
  p.geography.bounds = area;
  p.geography.origin = [20.021,39.2];
  const uncovered = await explore(p);
  assert.equal(uncovered.coverage.issue,"incomplete-margin-coverage");
  assert.equal(uncovered.endpoints.origin,"unknown");
  assert.equal(uncovered.samples.length,0);
});

test("reject unsupported latitudes, dateline, regional overrun, invalid margin and mixed weather", async () => {
  const p = studyExample();
  for (const bounds of [[20,80,21,81],[179,39,-179,40],[19,39,22,40],[20.2,39.2,20.1,39.3]] as Bounds[])
    assert.throws(() => candidates({ ...p.geography,bounds }),RangeError);
  for (const origin of [[NaN,39.2],[20.18,Infinity],p.geography.destination] as Position[])
    assert.throws(() => candidates({ ...p.geography,origin }),RangeError);
  for (const marginM of [-1,NaN,2001]) assert.throws(() => candidates({ ...p.geography,marginM }),RangeError);
  await assert.rejects(explore({ ...p,forecast: { ...p.forecast!,basis: "live" as never } }),RangeError);
});

test("edge-specific gaps preserve breaches, changed geometry cannot borrow weather", async () => {
  const p = studyExample();
  const f = p.forecast!;
  const start = p.departures[0]!;
  f.intervals = f.intervals.map(row => ({ ...row,until: start+600_000 }));
  const r = await explore(p);
  assert.ok(r.samples.every(s => s.failure?.reason === "forecast-gap" && !s.estimate));
  assert.ok(r.samples.some(s => s.limits.includes("Gust above limit") && s.steps.length === 1));
  p.geography.origin = [20.076,39.2];
  assert.ok((await explore(p)).samples.every(s => !s.steps.length));
  p.now = f.expiresAt;
  assert.equal((await explore(p)).forecastIssue,"forecast-expired");
  p.forecast = null;
  assert.equal((await explore(p)).forecastIssue,"forecast-missing");
});

test("search truncation remains explicit even when weather is absent", async () => {
  const p = studyExample();
  p.geography = { ...p.geography,origin: [20.03,39.23],destination: [20.06,39.23],bounds: area };
  p.forecast = null;
  const r = await explore(p);
  assert.equal(r.edges.length,33);
  assert.equal(r.search.status,"partial");
  assert.deepEqual(r.search.truncated,["paths"]);
  assert.equal(r.search.paths.length,12);
  assert.equal(r.byDeparture[0]!.unassessed,12);
});
