import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { inspectWindRun, windRequest, type RunReceipt } from "../src/passage-weather/single-run.js";

const hour = 3600000;
const initializedAt = Date.UTC(2026,11,15);
const points = [{ latitude:39.23,longitude:20.03 },{ latitude:39.23,longitude:20.06 }];
const retrievedAt = initializedAt+6*hour;
const receivedAt = retrievedAt+1234;
const demand = { initializedAt,points,now:receivedAt,first:initializedAt+78*hour,last:initializedAt+81*hour };

// Invented response. No archived or downloaded provider bytes.
function fixture() {
  return points.map((point,location_id) => ({
    ...point,location_id,timezone:"GMT",utc_offset_seconds:0,
    hourly_units:{ time:"unixtime",wind_speed_10m:"kn",wind_direction_10m:"°",wind_gusts_10m:"kn" },
    hourly:{ time:[78,79,80,81].map(h => initializedAt/1000+h*3600),
      wind_speed_10m:[10,9,10,11],wind_direction_10m:[270,0,45,90],wind_gusts_10m:[15,14,15,16] },
  }));
}
function seal(body:unknown = fixture(),request = windRequest(initializedAt,points)):RunReceipt {
  const raw = JSON.stringify(body);
  const bytes = JSON.stringify(["single-run-v1","synthetic-contract",request,retrievedAt,receivedAt,raw]);
  return { basis:"synthetic-contract",request,raw,retrievedAt,receivedAt,
    sha256:createHash("sha256").update(bytes).digest("hex") };
}

test("single run disables elevation downscaling separately for every location", async () => {
  for (let count = 2; count <= 8; count++) {
    const locations = Array.from({ length:count },(_,i) => ({ latitude:39.23,longitude:20+i/100 }));
    const params = new URL(windRequest(initializedAt,locations)).searchParams;
    assert.deepEqual(params.getAll("elevation"),[Array(count).fill("nan").join(",")]);
  }
  const oldRequest = windRequest(initializedAt,points).replace("nan,nan","nan");
  assert.equal((await inspectWindRun(seal(fixture(),oldRequest),demand)).status,"rejected");
});

test("single run UTC identity, cadence and preceding gust bounds stay diagnostic", async () => {
  const receipt = seal();
  assert.ok(receipt.request.includes("models=dwd_icon_global&run=2026-12-15T00:00&"));
  const request = structuredClone(demand);
  const read = inspectWindRun(receipt,request);
  request.points[0]!.latitude = 0;
  receipt.raw = "";
  const result = await read;
  assert.equal(result.status,"wind-diagnostic");
  assert.equal(result.routeEligible,false);
  assert.equal(result.publishedAt,null);
  assert.equal(result.initializedAt,initializedAt);
  assert.equal(result.receivedAt,receivedAt);
  assert.equal(result.retrievedAt,retrievedAt);
  assert.deepEqual(result.cells[0]!.requested,points[0]);
  const rows = result.cells[0]!.samples;
  assert.deepEqual(rows.map(r => r.spacing),["hourly","interpolated","interpolated","three-hourly"]);
  assert.deepEqual(rows[0]!.precedingGust,{ from:demand.first-hour,until:demand.first,maxKn:15 });
  assert.deepEqual(rows.slice(1).map(r => r.reportedGustKn),[14,15,16]);
  assert.ok(rows.slice(1).every(r => r.precedingGust === null));
  assert.equal(result.gustGap,true);
  assert.equal(rows[1]!.fromDeg,0);
  assert.equal(rows[0]!.speedKn,10);
  for (const reason of ["synthetic-only","waves-missing","currents-missing","gust-unqualified",
    "whole-edge-coverage-unverified","three-hour-source","publication-unknown"])
    assert.ok(result.reasons.includes(reason));
});

test("capture integrity binds the basis, exact response, request and both clocks", async () => {
  const row = seal();
  const now = receivedAt+10;
  for (const change of [{ basis:"recorded" as const },{ receivedAt:receivedAt+1 },
    { retrievedAt:retrievedAt-1 },{ raw:row.raw+" " },{ sha256:"" }]) {
    const result = await inspectWindRun({ ...row,...change },{ ...demand,now });
    assert.deepEqual(result.reasons,["digest-mismatch"]);
    assert.deepEqual(result.cells,[]);
  }
  const other = { ...demand,initializedAt:initializedAt-6*hour };
  assert.deepEqual((await inspectWindRun(row,other)).reasons,["request-mismatch"]);
  const rebound = { ...row,request:windRequest(other.initializedAt,points) };
  assert.deepEqual((await inspectWindRun(rebound,other)).reasons,["digest-mismatch"]);
  const future = await inspectWindRun(row,{ ...demand,now:receivedAt-1 });
  assert.deepEqual(future.reasons,["not-received"]);
  assert.equal("request" in future,false);
  assert.ok((await inspectWindRun(row,{ ...demand,now:retrievedAt+6*hour })).reasons.includes("expired"));
  assert.deepEqual((await inspectWindRun({ ...row,retrievedAt:receivedAt+1 },demand)).reasons,["invalid-receipt"]);
});

test("wrong model, point order, mixed run hints, malformed units, coordinates and clock fail closed", async () => {
  const { request } = seal();
  for (const url of [request.replace("dwd_icon_global","auto"),request+"&run=2026-12-15T06:00",
    request.replace("single-runs-api","api"),windRequest(initializedAt,points.slice().reverse())])
    assert.deepEqual((await inspectWindRun(seal(fixture(),url),demand)).reasons,["request-mismatch"]);
  for (const mutate of [
    (c:Cell) => Object.assign(c,{ run:"2026-12-15T06:00" }),
    (c:Cell) => Object.assign(c,{ issuedAt:initializedAt }),
    (c:Cell) => c.hourly_units.wind_speed_10m = "km/h",
    (c:Cell) => c.hourly_units.wind_direction_10m = "rad",
    (c:Cell) => c.hourly.wind_direction_10m[0] = 361,
    (c:Cell) => c.hourly.time[1] = c.hourly.time[0]!,
    (c:Cell) => c.hourly.time[0] = initializedAt/1000-3600,
    (c:Cell) => c.utc_offset_seconds = 3600,
    (c:Cell) => c.latitude = 91,
    (c:Cell) => c.location_id = 0,
    (c:Cell) => c.hourly.wind_gusts_10m.pop(),
  ]) {
    const body = fixture();
    mutate(body[1]!);
    assert.deepEqual((await inspectWindRun(seal(body),demand)).reasons,["invalid-response"]);
  }
  assert.deepEqual((await inspectWindRun(seal(fixture().slice(1)),demand)).reasons,["location-count"]);
  assert.throws(() => windRequest(initializedAt+hour,points),RangeError);
  assert.throws(() => windRequest(initializedAt,Array(9).fill(points[0])),RangeError);
});
type Cell = ReturnType<typeof fixture>[number];

test("partial layers and gaps never fill a missing point, hour or value", async () => {
  const body = fixture();
  const c = body[0]!;
  c.latitude += .01;
  Object.values(c.hourly).forEach(values => values.splice(1,1));
  Object.assign(c.hourly,{ wind_gusts_10m:undefined });
  Object.assign(c.hourly_units,{ wind_gusts_10m:undefined });
  Object.assign(c.hourly.wind_speed_10m,{ 0:null });
  const result = await inspectWindRun(seal(body),demand);
  assert.equal(result.status,"wind-diagnostic");
  for (const reason of ["returned-cell-offset","wind-gap","gust-gap","temporal-gap"])
    assert.ok(result.reasons.includes(reason));
  const cell = result.cells[0]!;
  assert.equal(cell.returned.latitude,c.latitude);
  assert.equal(cell.samples.length,3);
  assert.equal(cell.samples[0]!.speedKn,null);
  assert.equal(cell.samples[0]!.precedingGust,null);
  assert.equal(result.routeEligible,false);
});
