import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fixture } from "../src/passage-weather/fixture.js";
import { expectedSources } from "../src/passage-weather/index.js";
import { inspectWeatherHour } from "../server/weather/index.js";

const { snapshot,demand } = fixture();
const mode = "historical-inspection";
const at = demand.first;

// Offline, invented provider shape. Never pass the labelled simulation through.
function row(edit:(p:any,e:any) => void = () => {}) {
  const e = JSON.parse(snapshot.raw), p = JSON.parse(e.primary);
  delete p.simulatedBench;
  for (const layer of [p.wind,p.waves,p.currents]) for (const c of layer) {
    delete c.fixture;
    delete c.run_id;
  }
  edit(p,e);
  const raw = JSON.stringify({ ...e,primary:JSON.stringify(p) });
  return { ...snapshot,id:"test",raw,version:1,sha256:createHash("sha256").update(raw).digest("hex") };
}

test("historical cursor preserves returned cells, signed wind and unknown semantics", async () => {
  const input = row(p => { p.wind[0].latitude += .1; p.wind[0].model_run = "unverified"; });
  const result = await inspectWeatherHour(input,mode,at);
  assert.equal(result.status,"archived-forecast");
  assert.equal(result.routeEligible,false);
  assert.equal(result.validAt,at);
  assert.equal(result.expired,true);
  assert.equal(result.acquisition.run,null);
  assert.match(result.attribution,/Open-Meteo.*DWD.*CC BY 4\.0/);
  assert.ok(result.reasons.includes("expired") && result.reasons.includes("no-verified-provider-run-contract"));
  assert.equal(result.acquisition.issuedAt,null);
  assert.equal(result.acquisition.sha256,input.sha256);
  assert.equal(result.layers[0]!.requestedModel,"icon_global");
  const wind = result.layers[0]!.cells[0]!;
  assert.ok(wind.requests[0]!.offset);
  assert.deepEqual(wind.requests[0]!.requested,demand.points[0]);
  assert.equal(wind.sample?.layer,"wind");
  assert.equal(wind.sample.vector?.eastKn,10);
  assert.deepEqual(result.layers[1]!.cells[0]!.sample,{ layer:"waves",heightM:1,fromDeg:90,periodS:6,periodType:null });
  assert.equal(result.gusts,null);
  assert.equal(result.currents,null);
  assert.ok(!JSON.stringify(result).includes("unverified"));
  const next = await inspectWeatherHour(input,mode,demand.last);
  assert.equal(next.status,"archived-forecast");
  const sample = next.layers[0]!.cells[0]!.sample;
  assert.equal(sample?.layer,"wind");
  assert.equal(sample.speedKn,11);
});

test("two gusts for one place are no gust, and leave the wind as it is", async () => {
  const same = (edit:(hourly:any) => void) => row(p => {
    p.wind[1] = { ...structuredClone(p.wind[0]),location_id:p.wind[1].location_id };
    edit(p.wind[1].hourly);
  });
  const cell = async (input:ReturnType<typeof row>) => {
    const view = await inspectWeatherHour(input,mode,at);
    assert.equal(view.status,"archived-forecast");
    return view.layers[0]!.cells[0]!;
  };
  const gusts = await cell(same(h => { h.wind_gusts_10m = h.wind_gusts_10m.map((v:number) => v+5); }));
  assert.ok(gusts.requests.length > 1,"both are at the one place");
  assert.equal(gusts.limitation,null);
  assert.ok(gusts.sample?.layer === "wind" && gusts.sample.speedKn === 10 && gusts.sample.gustKn === null);
  const wind = await cell(same(h => { h.wind_speed_10m = h.wind_speed_10m.map((v:number) => v+1); }));
  assert.deepEqual([wind.sample,wind.limitation],[null,"conflict"]);
});

test("rejects stale current, future receipts, synthetic, wrong digest, envelope, location and invalid hours", async () => {
  const input = row();
  const rejected = [
    inspectWeatherHour(input,"current",at),
    inspectWeatherHour({ ...input,retrieved:Date.now()+3600000 },mode,at),
    inspectWeatherHour(row(p => p.simulatedBench="synthetic-qualification-v1"),mode,at),
    inspectWeatherHour({ ...input,sha256:"bad" },mode,at),
    inspectWeatherHour(row((_,e) => e.origin="other"),mode,at),
    inspectWeatherHour(row(p => p.wind[0].latitude=91),mode,at),
    inspectWeatherHour(input,mode,at+1),
    inspectWeatherHour(input,mode,at+7200000),
  ];
  for (const view of await Promise.all(rejected)) {
    assert.equal(view.status,"unavailable");
    assert.equal("layers" in view,false);
  }
});

test("current inspection requires a fresh acquisition and an upcoming valid hour", async t => {
  t.mock.timers.enable({ apis:["Date"],now:snapshot.retrieved });
  const input = row(p => { delete p.waves; });
  const result = await inspectWeatherHour(input,"current",at);
  assert.equal(result.status,"current-forecast");
  assert.equal(result.expired,false);
  assert.equal(result.layers[1]!.cells.length,0);
  t.mock.timers.tick(3600001);
  assert.equal((await inspectWeatherHour(input,"current",at)).status,"unavailable");
});

test("mismatched sources, nulls and bad units cannot populate a layer or vector", async () => {
  const view = await inspectWeatherHour(row(p => {
    p.waveSource += "&other=1";
    p.wind[0].hourly_units.wind_speed_10m = "km/h";
    p.wind[1].hourly.wind_direction_10m[0] = null;
  }),mode,at);
  assert.equal(view.status,"archived-forecast");
  assert.equal(view.layers[1]!.cells.length,0);
  assert.ok(view.layers[1]!.problems.includes("source-mismatch"));
  for (const cell of view.layers[0]!.cells) {
    assert.equal(cell.limitation,"partial");
    assert.equal(cell.sample?.layer,"wind");
    assert.equal(cell.sample.vector,null);
  }
});

test("only equal cursor values share a glyph and conflicts suppress the sample", async () => {
  const view = await inspectWeatherHour(row(p => {
    for (const layer of [p.wind,p.waves]) Object.assign(layer[1],demand.points[0]);
    p.wind[1].hourly.wind_speed_10m[0] = 15;
    p.waves[1].hourly = p.waves[0].hourly;
  }),mode,at);
  assert.equal(view.status,"archived-forecast");
  assert.equal(view.layers[0]!.cells[0]!.limitation,"conflict");
  assert.equal(view.layers[0]!.cells[0]!.sample,null);
  assert.equal(view.layers[1]!.cells.length,1);
  assert.equal(view.layers[1]!.cells[0]!.requests.length,2);
});

test("one hour and at most 93 cells per layer, bounded serialized result", async () => {
  for (const n of [93,94]) {
    const input = row((p,e) => {
      const points = Array.from({length:n},(_,i) => ({ latitude:39,longitude:20+i/1000 }));
      e.key = JSON.stringify([points,false,false]);
      const sources = expectedSources(points);
      p.windSource = sources.wind;
      p.waveSource = sources.waves;
      delete p.currents;
      for (const key of ["wind","waves"])
        p[key] = points.map((point,location_id) => ({ ...p[key][0],...point,location_id }));
    });
    const result = await inspectWeatherHour(input,mode,at);
    if (n === 94) assert.equal(result.status,"unavailable");
    else {
      assert.equal(result.status,"archived-forecast");
      for (const l of result.layers) assert.equal(l.cells.length,93);
      assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 96*1024);
    }
  }
});
