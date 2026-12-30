import assert from "node:assert/strict";
import { test } from "node:test";
import { parseScenario } from "../src/scenario.js";
import { evidenceOf, rewind, startRun, step, type Run } from "../src/run.js";
import { projectStudy, studyOverlay } from "../src/passage-geography/projection.js";
import { projectRoutes } from "../src/passage-planning/projection.js";
import { scenarioText, supplied, SUPPLIED } from "./helpers.js";

const raw = () => JSON.parse(scenarioText("ionian-study"));
const minute = 60_000;
const rules = (run: Run) => ({ endsAt: run.scenario.end, staleAfterMs: 10*minute, waterSoonMs: 60*minute });
const project = (run: Run) => projectStudy(evidenceOf(run),rules(run));
function first(file = raw()) {
  const parsed = parseScenario(JSON.stringify(file));
  if (!parsed.ok) throw Error(parsed.errors.join("\n"));
  return step(step(startRun(parsed.scenario)));
}

test("actual run exposes only entered geometry and received synthetic fields, with reproducible replay", async () => {
  const start = startRun(supplied("ionian-study"));
  const copy = structuredClone(start);
  assert.equal(evidenceOf(start).geographicStudy,undefined);
  assert.equal(await project(start),null);
  const entered = step(start);
  assert.deepEqual(evidenceOf(entered).geographicStudy!.forecasts,[]);
  const missing = (await project(entered))!;
  assert.equal(missing.forecastIssue,"forecast-missing");
  assert.ok(missing.samples.every(s => !s.estimate && !s.reserves));
  const run = step(entered);
  const evidence = evidenceOf(run);
  assert.equal(projectRoutes(evidence,rules(run)),null);
  assert.deepEqual(evidence.geographicStudy!.forecasts.map(f => f.revision),["north"]);
  const view = (await project(run))!;
  assert.equal(view.method,"geographic-study");
  assert.equal(view.weatherBasis,"synthetic-whole-edge");
  assert.equal(view.coverage.rings,213);
  assert.match(view.coverage.credit,/OpenStreetMap.*ODbL/);
  assert.equal(view.edges[0]!.eligibility,"blocked");
  assert.equal(view.search.paths.length,3);
  assert.equal(view.samples.length,6);
  assert.equal(new Set(view.samples.map(s => s.id)).size,6);
  const next = step(run);
  assert.deepEqual(await project(step(step(rewind(next)))),view);
  assert.equal(await project(startRun(next.scenario)),null);
  assert.deepEqual(start,copy);
});

test("published 04A durations, WGS84 overlay, stable choices and actual engine-hour and waiting reserves", async () => {
  const run = first();
  const view = (await project(run))!;
  const short = view.samples.find(s => s.pathId === view.byDeparture[0]!.shortestDuration[0])!;
  assert.equal(short.estimate!.distanceNm.toFixed(2),"10.93");
  assert.equal(short.estimate!.arrival,short.departure+136*minute);
  assert.equal(short.estimate!.sailH,136/60);
  assert.equal(short.estimate!.engineH,0);
  assert.ok(short.limits.includes("Gust above limit"));
  assert.equal(short.reserves!.fuel.usual!.left,30);
  // 105 L at 05:00, three hours waiting at 1 L/h, then 2 L/h under way.
  assert.ok(Math.abs(short.reserves!.water.usual!.left-(105-3-136/30)) < 1e-8);
  const overlay = studyOverlay(view,short.id)!;
  assert.equal(overlay.crs,"OGC:CRS84");
  assert.equal(overlay.edges.length,2);
  assert.deepEqual(overlay.edges[0]!.from,[20.075,39.2]);
  assert.deepEqual(overlay.edges[1]!.to,[20.285,39.2]);
  assert.deepEqual(overlay.steps[0]!.startWgs84,overlay.edges[0]!.from);
  assert.deepEqual(overlay.steps[0]!.endWgs84,overlay.steps[1]!.startWgs84);
  assert.deepEqual(overlay.steps[1]!.endWgs84,overlay.edges[1]!.to);
  assert.ok(!("start" in overlay.steps[0]!));
  assert.equal(studyOverlay(view,"unknown"),null);
  const next = step(run);
  const changed = (await project(next))!;
  assert.equal(changed.vintage!.revision,"east");
  const motor = changed.samples.find(s => s.id === short.id)!;
  assert.equal(motor.estimate!.engineH,110/60);
  assert.equal(motor.estimate!.arrival,short.departure+110*minute);
  assert.ok(Math.abs(motor.reserves!.fuel.usual!.left-(30-2.5*110/60)) < 1e-8);
  assert.ok(changed.samples.some(s => s.estimate!.sailH === 196/60 && !s.limits.length));
  const expired = (await project(step(next)))!;
  assert.equal(expired.forecastIssue,"forecast-expired");
  assert.equal(expired.receivedRevision,"east");
  assert.equal(expired.vintage,null);
  assert.ok(expired.samples.every(s => !s.estimate && !s.reserves && !s.steps.length));
  assert.equal(studyOverlay(expired,short.id),null);
});

test("snapshot isolates mutable inputs and supports discarding superseded reads", async () => {
  const run = first();
  const evidence = structuredClone(evidenceOf(run));
  const request = projectStudy(evidence,rules(run));
  evidence.geographicStudy!.model.current = null;
  evidence.resources.fuel = null;
  assert.deepEqual(await request,await project(run));
  const controller = new AbortController();
  const pending = projectStudy(evidenceOf(run),rules(run),{ signal: controller.signal });
  controller.abort();
  await assert.rejects(pending,{ name: "AbortError" });
  await assert.rejects(projectStudy(evidenceOf(run),rules(run),{ signal: controller.signal }),{ name: "AbortError" });
});

test("unavailable coastline, coverage gaps and incompatible weather do not invent alternatives or lose tank concerns", async () => {
  const file = raw();
  file.resources.water.reserveL = 110;
  file.resources.fuel.reports[0].litres = 12;
  const [north,east] = file.geographicStudy.forecasts;
  for (const row of north.intervals) row.until = "2027-06-14T08:10Z";
  east.routeRevision = "different";
  const run = first(file);
  const absent = (await projectStudy(evidenceOf(run),rules(run),{ asset: null }))!;
  assert.equal(absent.coverage.issue,"unverified-asset");
  assert.ok(absent.edges.every(e => e.eligibility === "unknown"));
  assert.deepEqual(absent.samples,[]);
  assert.equal(absent.currentTanks.water!.belowNow,true);
  assert.equal(absent.currentTanks.fuel!.belowNow,true);
  const partial = (await project(run))!;
  assert.ok(partial.samples.every(s => s.failure?.reason === "forecast-gap" && !s.reserves));
  const trace = partial.samples.find(s => s.steps.length && s.limits.includes("Gust above limit"))!;
  assert.equal(trace.steps[0]!.until-trace.steps[0]!.from,10*minute);
  assert.equal(studyOverlay(partial,trace.id),null);
  const mismatch = (await project(step(run)))!;
  assert.equal(mismatch.forecastIssue,"forecast-mismatch");
  assert.ok(mismatch.samples.every(s => !s.estimate));
  const edge = raw();
  edge.geographicStudy.geography.bounds[0] = 20.02;
  edge.geographicStudy.geography.origin[0] = 20.021;
  edge.geographicStudy.forecasts = [];
  const uncovered = (await project(first(edge)))!;
  assert.equal(uncovered.coverage.issue,"incomplete-margin-coverage");
  assert.equal(uncovered.endpoints.origin,"unknown");
  assert.deepEqual(uncovered.samples,[]);
});

test("strict import rejects competing plans, foreign datasets, unsupported bounds and fabricated input kinds", () => {
  const mutations: ((s: any) => void)[] = [
    s => s.routePlanning = JSON.parse(scenarioText("route-search")).routePlanning,
    s => s.passage = JSON.parse(scenarioText("passage-idea")).passage,
    s => s.geographicStudy.geography.crs = "local",
    s => s.geographicStudy.geography.bounds = [179,39,-179,40],
    s => s.geographicStudy.geography.origin = [39.2,20.075],
    s => s.geographicStudy.geography.marginM = -1,
    s => s.geographicStudy.geography.dataset = "display",
    s => s.geographicStudy.weatherBasis = "observation",
    s => s.geographicStudy.forecasts[0].source = "live",
    s => s.geographicStudy.forecasts[0].intervals[0].segmentId = "north",
    s => delete s.geographicStudy.forecasts[0].issuedAt,
    s => delete s.geographicStudy.model.current,
    s => s.geographicStudy.departures.reverse(),
    s => s.geographicStudy.forecasts[0].intervals = Array(257).fill(s.geographicStudy.forecasts[0].intervals[0]),
  ];
  for (const change of mutations) {
    const file = raw();
    change(file);
    assert.equal(parseScenario(JSON.stringify(file)).ok,false,String(change));
  }
});

test("old fixed and fictional route scenarios cannot create geographic overlays", async () => {
  for (const name of [...SUPPLIED,"route-search"]) {
    const run = step(step(startRun(supplied(name))));
    assert.equal(await project(run),null);
    if (name === "route-search") {
      const result = projectRoutes(evidenceOf(run),rules(run))!;
      assert.equal(result.method,"fictional-route-search");
      assert.equal(result.samples[0]!.reserves!.fuel.usual!.left,27.5);
      // @ts-expect-error The overlay also rejects a non-geographic caller at runtime.
      assert.equal(studyOverlay(result,result.samples[0]!.id),null);
    }
  }
});
