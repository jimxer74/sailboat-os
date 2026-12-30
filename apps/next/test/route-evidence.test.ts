import assert from "node:assert/strict";
import { test } from "node:test";
import { parseScenario } from "../src/scenario.js";
import { evidenceOf, rewind, startRun, step, type Run } from "../src/run.js";
import { projectRoutes, routePair } from "../src/passage-planning/projection.js";
import { scenarioText, supplied, SUPPLIED } from "./helpers.js";

const hour = 3_600_000;
const raw = () => JSON.parse(scenarioText("route-search"));
const rules = (run: Run) => ({ endsAt: run.scenario.end, staleAfterMs: 600_000, waterSoonMs: hour });
const project = (run: Run) => projectRoutes(evidenceOf(run),rules(run));
function imported(file = raw()) {
  const result = parseScenario(JSON.stringify(file));
  if (!result.ok) throw Error(result.errors.join("\n"));
  return startRun(result.scenario);
}
const firstRun = (file = raw()) => step(step(imported(file)));

test("actual import and simulation clock hide future entries and qualify route and resource revisions", () => {
  const start = imported();
  const copy = structuredClone(start);
  assert.equal(evidenceOf(start).routePlanning,undefined);
  assert.equal(project(start),null);
  const entered = step(start);
  assert.deepEqual(evidenceOf(entered).routePlanning!.forecasts,[]);
  assert.equal(project(entered)!.forecastIssue,"forecast-missing");
  const early = step(entered);
  const evidence = evidenceOf(early);
  const snapshot = structuredClone(evidence);
  assert.equal(evidence.passage,null);
  assert.deepEqual(evidence.routePlanning!.forecasts.map(f => f.revision),["run-1"]);
  const view = projectRoutes(evidence,rules(early))!;
  assert.deepEqual(evidence,snapshot);
  assert.equal(view.method,"fictional-route-search");
  assert.equal(view.search.paths.length,2);
  assert.equal(view.samples.length,4);
  assert.equal(new Set(view.samples.map(s => s.id)).size,4);
  const [direct,via] = view.samples;
  assert.equal(direct!.waitingH,.5);
  assert.deepEqual(direct!.estimate,{ distanceNm: 6, durationH: 1, engineH: 1, sailH: 0, arrival: early.now + 1.5*hour });
  assert.equal(direct!.steps[0]!.gustKn,23);
  assert.ok(direct!.limits.includes("Gust above limit"));
  assert.equal(via!.estimate!.durationH,2);
  assert.equal(via!.estimate!.engineH,0);
  assert.deepEqual(via!.steps.map(s => s.segmentId),["out","back"]);
  // 105 L at 05:00 minus one hour at 24 L/day, then 48 L/day underway.
  assert.equal(direct!.reserves!.water.usual!.left,102);
  assert.equal(via!.reserves!.water.usual!.left,100);
  assert.equal(direct!.reserves!.fuel.usual!.left,27.5);
  assert.equal(via!.reserves!.fuel.usual!.left,30);
  const later = step(early);
  const revised = project(later)!;
  assert.equal(revised.vintage!.revision,"run-2");
  const [changed,other] = routePair(revised,direct!.id,via!.id);
  assert.equal(changed!.estimate!.arrival,direct!.departure + 72*60_000);
  assert.equal(changed!.estimate!.engineH,0);
  assert.equal(changed!.steps[0]!.gustKn,14);
  assert.deepEqual(changed!.limits,[]);
  assert.equal(changed!.reserves!.fuel.usual!.left,30);
  assert.equal(changed!.reserves!.water.usual!.left,101.6);
  assert.equal(other!.id,via!.id);
  assert.equal(routePair(revised,"missing",via!.id)[0],null);
  const expired = project(step(later))!;
  assert.equal(expired.forecastIssue,"forecast-expired");
  assert.equal(expired.receivedRevision,"run-2");
  assert.equal(expired.vintage,null);
  assert.ok(expired.samples.every(s => !s.estimate && !s.reserves && !s.steps.length));
  const replay = rewind(later);
  assert.equal(project(replay),null);
  assert.deepEqual(project(step(step(replay))),view);
  assert.deepEqual(project(startRun(later.scenario)),project(start));
  assert.deepEqual(start,copy);
});

test("incompatible new evidence never falls back, missing fields keep earlier breaches and independent tank concerns", () => {
  const file = raw();
  file.resources.fuel.reports[0].litres = 10;
  file.resources.water.reserveL = 110;
  const [early,later] = file.routePlanning.forecasts;
  later.routeRevision = "other-graph";
  early.intervals[0].periodS = null;
  early.intervals[1].gustKn = 25;
  early.intervals.pop();
  const run = firstRun(file);
  const view = project(run)!;
  assert.ok(view.samples[0]!.unknown.includes("Wave period"));
  assert.ok(view.samples[0]!.limits.includes("Gust above limit"));
  assert.equal(view.samples[1]!.failure?.reason,"forecast-gap");
  assert.ok(view.samples[1]!.limits.includes("Gust above limit"));
  assert.equal(view.samples[1]!.reserves,null);
  const mismatch = project(step(run))!;
  assert.equal(mismatch.forecastIssue,"forecast-mismatch");
  assert.ok(mismatch.samples.every(s => !s.estimate && !s.reserves));
  assert.equal(mismatch.currentTanks.fuel!.belowNow,true);
  assert.equal(mismatch.currentTanks.water!.belowNow,true);
});

test("missing and stale assumptions never acquire passage use from stationary rates", () => {
  const file = raw();
  file.routePlanning.supplies.water = null;
  file.routePlanning.supplies.fuel = null;
  const sample = project(firstRun(file))!.samples[0]!;
  assert.equal(sample.reserves!.water.usual,null);
  assert.equal(sample.reserves!.fuel.usual,null);
  const stale = raw();
  stale.routePlanning.supplies.expiresAt = "2027-06-14T06:30Z";
  assert.ok(project(firstRun(stale))!.samples.every(s => s.reserves && !s.reserves.water.usual && !s.reserves.fuel.usual));
  delete file.routePlanning.supplies;
  assert.ok(project(firstRun(file))!.samples.every(s => s.reserves === null));
  for (const field of ["current","polar"]) {
    const missing = raw();
    missing.routePlanning.model[field] = null;
    assert.ok(project(firstRun(missing))!.samples.every(s => s.failure && !s.estimate && !s.reserves));
  }
});

test("only eligible connected edges reach search and truncation survives projection", () => {
  const file = raw();
  const graph = file.routePlanning.corridor;
  graph.edges[0].eligibility = "blocked";
  graph.edges[1].eligibility = "unknown";
  const excluded = project(firstRun(file))!;
  assert.equal(excluded.search.status,"no-eligible-path");
  assert.equal(excluded.search.excluded.length,2);
  assert.deepEqual(excluded.samples,[]);
  graph.edges.push(...Array.from({ length: 13 },(_,i) => ({
    ...graph.edges[0], eligibility: "allowed", id: "parallel-" + i,
  })));
  const partial = project(firstRun(file))!;
  assert.equal(partial.search.status,"partial");
  assert.deepEqual(partial.search.truncated,["paths"]);
  assert.equal(partial.samples.length,24);
  assert.ok(partial.samples.every(s => s.failure?.reason === "forecast-gap"));
});

test("strict parser rejects unknown fields, invalid clocks, malformed models and excessive search inputs", () => {
  const mutations: ((p: any) => void)[] = [
    p => p.corridor.paths = [], p => p.corridor.kind = "real", p => p.corridor.edges[0].eligibility = "maybe",
    p => p.corridor.edges[0].id = "out", p => p.corridor.origin = p.corridor.destination,
    p => p.corridor.edges = Array(49).fill(p.corridor.edges[0]),
    p => p.departures = Array(49).fill(p.departures[0]), p => p.departures.reverse(),
    p => p.departures[0] = "2027-06-14T06:00:01Z", p => p.model.current.towardDeg = 360,
    p => delete p.model.current, p => p.model.polar.winds.reverse(), p => p.model.polar.rows[0].speeds.pop(),
    p => p.model.propulsion.motorKn = 0, p => p.criteria.maxGustKn = null,
    p => p.forecasts[1].issuedAt = p.forecasts[0].issuedAt, p => p.forecasts[1].revision = "run-1",
    p => p.forecasts[0].receivedAt = p.enteredAt, p => p.forecasts[0].intervals[0].segmentId = "absent",
    p => p.forecasts[0].intervals = Array(257).fill(p.forecasts[0].intervals[0]),
    p => delete p.supplies.fuel.engineHours, p => p.supplies.expiresAt = p.enteredAt,
  ];
  for (const change of mutations) {
    const file = raw();
    change(file.routePlanning);
    assert.equal(parseScenario(JSON.stringify(file)).ok,false,String(change));
  }
});

test("existing scenarios and fixed-duration ideas remain independent", () => {
  for (const name of SUPPLIED) assert.equal(project(startRun(supplied(name))),null);
  const file = JSON.parse(scenarioText("passage-reserves"));
  file.routePlanning = raw().routePlanning;
  const evidence = evidenceOf(imported(file));
  assert.deepEqual(evidence.passage,evidenceOf(startRun(supplied("passage-reserves"))).passage);
  assert.equal(evidence.routePlanning,undefined);
});
