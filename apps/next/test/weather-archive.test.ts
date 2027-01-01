import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { archiveService, readForecasts } from "../server/weather/archive-service.js";
import { expectedSources } from "../src/passage-weather/index.js";
import { fixture } from "../src/passage-weather/fixture.js";
import type { WeatherHour } from "../src/passage-weather/projection.js";
import { ArchiveError, archivePath, checkHour, firstOf, spotsOf, type ArchiveEntry, type ArchiveHour } from "../src/weather-archive.js";

const { snapshot, demand } = fixture();
const ID = "00000000-0000-4000-8000-000000000001";
/** An invented answer in the shape of the provider's, without the marks of a simulation. */
function saved(id = ID, edit: (primary: any) => void = () => {}) {
  const envelope = JSON.parse(snapshot.raw), primary = JSON.parse(envelope.primary);
  delete primary.simulatedBench;
  for (const layer of [primary.wind, primary.waves, primary.currents]) for (const cell of layer) { delete cell.fixture; delete cell.run_id; }
  edit(primary);
  const raw = JSON.stringify({ ...envelope, primary: JSON.stringify(primary) });
  return { id, raw, retrieved: snapshot.retrieved, version: 1, sha256: createHash("sha256").update(raw).digest("hex") };
}

async function serve(t: TestContext, load: Parameters<typeof archiveService>[0], host = "127.0.0.1") {
  const handle = archiveService(load);
  const server = createServer((req, res) => void handle(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  t.after(() => { server.close(); });
  const { port } = server.address() as { port: number };
  return (path: string, headers = {}, method = "GET") => new Promise<{ status: number; json: any; headers: NodeJS.Dict<string | string[]> }>((resolve, reject) => {
    request({ host: "127.0.0.1", port, path, headers, method }, (res) => {
      let text = "";
      res.on("data", (part) => (text += part));
      res.on("end", () => resolve({ status: res.statusCode!, json: text ? JSON.parse(text) : null, headers: res.headers }));
    }).on("error", reject).end();
  });
}

test("one hour of a saved forecast is given, and never the file", async (t) => {
  const row = saved();
  const get = await serve(t, async () => [row]);
  assert.equal((await get(archivePath + ID + "/" + demand.first)).status, 404, "nothing before it is opened");
  const { json, headers } = await get(archivePath + "list");
  assert.deepEqual([json.version, json.entries.length, headers["cache-control"], headers["access-control-allow-origin"]], [1, 1, "no-store", undefined]);
  const [entry] = json.entries as ArchiveEntry[];
  assert.deepEqual([entry!.id, entry!.retrieved, entry!.hours.includes(demand.first)], [ID, row.retrieved, true]);
  assert.ok(entry!.hours.every((at) => at % 3_600_000 === 0));
  assert.deepEqual(Object.keys(entry!).sort(), ["bounds", "expiresAt", "hours", "id", "retrieved"]);
  const view = checkHour((await get(archivePath + ID + "/" + demand.first)).json, ID, demand.first)!;
  const next = checkHour((await get(archivePath + ID + "/" + demand.last)).json, ID, demand.last)!;
  assert.notDeepEqual(spotsOf(view, "wind"), spotsOf(next, "wind"), "another hour has other values");
  assert.ok(view.expired && !JSON.stringify([json, view]).includes("hourly"));
  assert.deepEqual(spotsOf(view, "waves")[0], { place: [demand.points[0]!.longitude, demand.points[0]!.latitude], value: 1, fromDeg: 90, periodS: 6, windKn: null, conflict: false });
  const [wind, gust] = [spotsOf(view, "wind")[0]!, spotsOf(view, "gusts")[0]!];
  assert.ok(gust.value !== null && gust.value !== wind.value, "a gust is not the wind");
  assert.deepEqual([gust.windKn, gust.fromDeg, gust.place], [wind.value, wind.fromDeg, wind.place]);
  assert.equal((await get(archivePath + ID + "/" + (demand.first + 30 * 86_400_000))).json.status, "unavailable");
  assert.equal((await get(archivePath + ID + "/" + (demand.first + 60_000))).json.status, "unavailable", "whole hours only");
});

test("only this computer's own page may ask, and only for these two things", async (t) => {
  const get = await serve(t, async () => [saved()]);
  const list = archivePath + "list";
  for (const headers of [{ origin: "http://example.invalid" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { host: "example.invalid" }]) assert.equal((await get(list, headers)).status, 403, JSON.stringify(headers));
  assert.equal((await get(list, {}, "POST")).status, 405);
  for (const path of ["/weather-archive", archivePath, archivePath + "../data", archivePath + "list?x", archivePath + ID, archivePath + ID + "/1", archivePath + ID + "/" + demand.first + "/raw", archivePath + "%2e%2e/" + demand.first]) assert.equal((await get(path)).status, 404, path);
  assert.equal((await get("/other")).status, 418);
  // From another device, whatever address it uses for this one.
  for (const [remoteAddress, status] of [["192.168.1.9", 403], ["::ffff:192.168.1.9", 403], ["127.0.0.1.example", 403], ["::ffff:127.0.0.1", 404]] as const) {
    const res = { statusCode: 200, setHeader: () => {}, end: () => {} };
    await archiveService(async () => [])({ url: archivePath + ID + "/" + demand.first, method: "GET", headers: { host: "192.168.1.3:5182" }, socket: { remoteAddress } } as never, res as never, () => assert.fail());
    assert.equal(res.statusCode, status, remoteAddress);
  }
});

test("what is damaged, simulated, missing or unreadable is not offered", async (t) => {
  const bad = [{ ...saved(), sha256: "bad" }, saved(ID, (primary) => (primary.simulatedBench = "synthetic-qualification-v1")), { ...saved(), retrieved: Date.now() + 86_400_000 }, saved(ID, (primary) => { primary.windSource = "other"; primary.waveSource = "other"; })];
  for (const row of bad) assert.deepEqual((await (await serve(t, async () => [row]))(archivePath + "list")).json.entries, []);
  assert.equal((await (await serve(t, async () => { throw Error("C:/private"); }))(archivePath + "list")).status, 503);
  const root = await mkdtemp(join(tmpdir(), "forecasts-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.deepEqual([await readForecasts(root), await readdir(root)], [[], []], "no folder is made");
  const directory = join(root, "data", "voyage-weather", "playback-v1");
  await mkdir(directory, { recursive: true });
  const row = { ...saved(), used: 1, requests: [] };
  await writeFile(join(directory, ID + ".json"), JSON.stringify(row));
  const other = ID.replace(/1$/, "2");
  await writeFile(join(directory, other + ".json"), JSON.stringify({ ...row, id: other, sha256: "0".repeat(64) }));
  assert.deepEqual((await readForecasts(root)).map(({ id, sha256 }) => [id, sha256]), [[ID, row.sha256]]);
  assert.equal((await readdir(directory)).length, 2, "a damaged file is left alone");
});

test("an answer about something else is refused, and a missing value is no zero", () => {
  const view = { status: "archived-forecast", mode: "historical-inspection", validAt: 5, routeEligible: false, acquisition: { id: "a" }, layers: [
    { layer: "wind", cells: [{ returned: { longitude: 20, latitude: 39 }, sample: { layer: "wind", speedKn: 9, gustKn: null, fromDeg: 10 }, limitation: "partial" }, { returned: { longitude: 21, latitude: 39 }, sample: null, limitation: "conflict" }] }, { layer: "waves", cells: [] }] } as unknown as ArchiveHour;
  assert.equal(checkHour(view, "a", 5), view);
  for (const [id, at] of [["b", 5], ["a", 6]] as const) assert.throws(() => checkHour(view, id, at), ArchiveError);
  assert.throws(() => checkHour({ ...view, mode: "current" } as WeatherHour, "a", 5), ArchiveError);
  assert.throws(() => checkHour({ ...view, routeEligible: true } as never, "a", 5), ArchiveError);
  assert.equal(checkHour({ status: "unavailable", reason: "x", routeEligible: false }, "a", 5), null);
  assert.deepEqual(spotsOf(view, "gusts").map(({ value, windKn, conflict }) => [value, windKn, conflict]), [[null, 9, false], [null, null, true]], "a missing gust is not the wind");
  const calm = structuredClone(view) as any;
  Object.assign(calm.layers[0].cells[0].sample, { speedKn: null, gustKn: 20 });
  assert.deepEqual([spotsOf(calm, "wind")[0]!.value, spotsOf(calm, "gusts")[0]!.windKn], [null, null], "nor a missing wind the gust");
  assert.deepEqual(spotsOf(view, "waves"), []);
});

test("current mode checks the fixed batch, actual time, expiry and cache removal without a download", async t => {
  const now = t.mock.method(Date, "now", () => demand.now);
  const points = [20.03, 20.06].map(longitude => ({ latitude: 39.23, longitude }));
  const sources = expectedSources(points);
  const row = saved(ID, primary => {
    primary.windSource = sources.wind;
    primary.waveSource = sources.waves;
    delete primary.currents;
    delete primary.currentSource;
    primary.waves = [];
  });
  const envelope = JSON.parse(row.raw);
  envelope.key = JSON.stringify([points, false, false]);
  row.raw = JSON.stringify(envelope);
  row.sha256 = createHash("sha256").update(row.raw).digest("hex");
  let rows = [saved()];
  const get = await serve(t, async () => rows);
  const path = archivePath + "current/";
  const url = path + ID + "/" + demand.first;
  assert.deepEqual((await get(path + "list")).json.entries, []);
  rows = [row];
  assert.equal((await get(path + "list")).json.entries.length, 1);
  const data = (await get(url)).json;
  const view = checkHour(data, ID, demand.first, true)!;
  assert.equal(view.status, "current-forecast");
  assert.equal(spotsOf(view, "waves").length, 0);
  assert.throws(() => checkHour(data, ID, demand.first), ArchiveError);
  assert.equal((await get(url, {}, "POST")).status, 405);
  const newer = { ...row, id: ID.replace(/1$/, "2"), retrieved: row.retrieved + 1 };
  const updated = JSON.parse(row.raw);
  updated.primary = JSON.stringify({ ...JSON.parse(updated.primary), retrieved: newer.retrieved });
  newer.raw = JSON.stringify(updated);
  newer.sha256 = createHash("sha256").update(newer.raw).digest("hex");
  now.mock.mockImplementation(() => newer.retrieved);
  rows = [row, newer];
  assert.equal((await get(url)).status, 404, "superseded between list and hour");
  assert.deepEqual((await get(path + "list")).json.entries.map((e: ArchiveEntry) => e.id), [newer.id]);
  assert.equal((await get(url)).status, 404, "the older id cannot bypass the list");
  assert.equal((await get(path + newer.id + "/" + demand.first)).json.status, "current-forecast");
  assert.equal((await get(archivePath + ID + "/" + demand.first)).json.status, "archived-forecast");
  rows = [];
  assert.equal((await get(url)).status, 404);
  rows = [row];
  now.mock.mockImplementation(() => demand.first + 1);
  assert.equal(checkHour({ ...data, assessedAt: demand.first + 1 }, ID, demand.first, true), null);
  assert.equal((await get(url)).status, 404);
  now.mock.mockImplementation(() => view.acquisition.expiresAt);
  assert.deepEqual((await get(path + "list")).json.entries, []);
});

test("the newest one around the area comes first", () => {
  const entry = (id: string, bounds: ArchiveEntry["bounds"]): ArchiveEntry => ({ id, retrieved: 1, expiresAt: 2, hours: [1], bounds });
  const area = [20, 39, 20.3, 39.3] as const;
  assert.equal(firstOf([entry("far", [24, 35, 26, 38]), entry("here", [19, 36, 22, 40])], area)?.id, "here");
  assert.equal(firstOf([entry("far", [24, 35, 26, 38])], area)?.id, "far");
  assert.equal(firstOf([], area), undefined);
});
