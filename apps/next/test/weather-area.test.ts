import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { areaWeather } from "../server/weather/area.js";
import { archiveService } from "../server/weather/archive-service.js";
import { expectedSources } from "../src/passage-weather/index.js";
import { fixture } from "../src/passage-weather/fixture.js";
import { demandFor } from "../src/weather-archive.js";

const { snapshot, demand } = fixture();
const id = "00000000-0000-4000-8000-000000000001";
const points = demandFor("whole");
function saved() {
  const sources = expectedSources(points);
  const primary = JSON.parse(JSON.parse(snapshot.raw).primary);
  delete primary.simulatedBench;
  delete primary.currents;
  delete primary.currentSource;
  primary.windSource = sources.wind;
  primary.waveSource = sources.waves;
  for (const layer of ["wind", "waves"]) {
    const { fixture, run_id, ...cell } = primary[layer][0];
    primary[layer] = points.map((point, index) => ({ ...cell, ...point, location_id: index }));
  }
  const raw = JSON.stringify({ origin: "open-meteo/icon_global/v1", key: JSON.stringify([points,false,false]), primary: JSON.stringify(primary) });
  return { id, raw, retrieved: demand.now, version: 1, sha256: createHash("sha256").update(raw).digest("hex") };
}

function setup() {
  const row = saved();
  const state = { cached: false, blocked: false, calls: 0, owner: true };
  const weather = areaWeather({
    access: async () => ({ version: 1, service: "playback", role: state.owner ? "owner" : "device", read: true, download: true, now: Date.now() }),
    quote: async input => {
      const units = input.points.length * 2;
      return { now: Date.now(), cost: { units, ensemble: false, replay: false, omitted: false },
        coverage: { matches: [], covered: state.cached ? input.points.length : 1, reason: "", unavailable: false,
          hit: state.cached ? { id, retrieved: row.retrieved, projected: true } : undefined } as never,
        budget: { units, now: Date.now(), allowances: [], binding: [], admissibleAt: Date.now(), providerUntil: state.blocked ? Date.now()+10000 : null } };
    },
    read: async input => {
      assert.equal(input.selected, id);
      return { snapshot: { ...row, saved: true, used: Date.now() }, now: Date.now(), reason: "",
        cost: { units: 0, ensemble: false, replay: false, omitted: false } };
    },
    acquire: async input => {
      assert.deepEqual(input.points, points);
      assert.equal(input.maxUnits, 18);
      assert.ok(!input.currents && !input.ensemble && input.window);
      state.calls++;
      state.cached = true;
      return { now: Date.now(), outcome: "download", message: "", cost: { units: 18, replay: false, ensemble: false, omitted: false } };
    },
  });
  const handle = archiveService(async () => state.cached ? [row] : [], weather);
  async function ask(path: string, token?: string, headers = {}, remoteAddress = "127.0.0.1") {
    const result = { statusCode: 200, json: null as any, setHeader() {}, once() {}, end(text?: string) { if (text) this.json = JSON.parse(text); } };
    await handle({ url: "/weather-archive/area/" + path, method: token ? "POST" : "GET",
      socket: { remoteAddress, localPort: 5180 }, headers: { host: "127.0.0.1:5180", origin: "http://127.0.0.1:5180",
        "sec-fetch-site": "same-origin", "x-area-consent": token, "x-noncommercial": "yes", ...headers } } as never, result as never, () => assert.fail());
    return result;
  }
  return { ask, state };
}

test("area quote and obtain require local owner, explicit consent, unchanged area, fresh quote and allowance", t => {
  t.mock.timers.enable({ apis: ["Date"], now: demand.now });
  return (async () => {
    const { ask, state } = setup();
    assert.equal((await ask("whole/quote", undefined, {}, "192.168.1.1")).statusCode, 403);
    assert.equal((await ask("whole/quote", undefined, {host:"127.0.0.1:5182"})).statusCode, 403);
    state.owner = false;
    assert.equal((await ask("whole/quote")).statusCode, 503);
    state.owner = true;
    const q = (await ask("whole/quote")).json;
    assert.deepEqual([q.units, q.covered, q.entry], [18, 1, null]);
    assert.equal((await ask("whole/obtain")).statusCode, 405);
    assert.equal((await ask("whole/obtain", q.token, {origin:"https://other.invalid"})).statusCode, 403);
    assert.equal((await ask("whole/obtain", q.token, {"x-noncommercial":"no"})).statusCode, 403);
    assert.equal((await ask("east/obtain", q.token)).statusCode, 409);
    t.mock.timers.tick(60000);
    assert.equal((await ask("whole/obtain", q.token)).statusCode, 409);
    const fresh = (await ask("whole/quote")).json;
    state.blocked = true;
    assert.equal((await ask("whole/obtain", fresh.token)).json.token, null);
    assert.equal(state.calls, 0);
  })();
});

test("one synthetic batch supplies both overlapping halves without another acquisition or raw payload", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: demand.now });
  const { ask, state } = setup();
  const q = (await ask("whole/quote")).json;
  assert.equal((await ask("whole/obtain", q.token)).json.entry.id, id);
  assert.equal((await ask("whole/obtain", q.token)).statusCode, 409);
  for (const area of ["west","east"] as const) {
    const hit = (await ask(area + "/quote")).json;
    assert.equal(hit.entry.id, id);
    assert.equal(hit.token, null);
    const view = (await ask(area + "/" + id + "/" + demand.first)).json;
    assert.equal(view.routeEligible, false);
    assert.equal(view.layers[0].cells.length, 6);
    assert.deepEqual(view.layers[0].cells.flatMap((c: any) => c.requests.map((r: any) => r.requested)), demandFor(area));
    assert.ok(!JSON.stringify(view).includes("hourly"));
  }
  t.mock.timers.tick(6 * 3600000);
  assert.equal((await ask("west/" + id + "/" + demand.first)).json.status, "unavailable");
  assert.equal(state.calls, 1);
});
