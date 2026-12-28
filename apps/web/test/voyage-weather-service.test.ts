import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseHTML } from "linkedom";
import { lanAddresses } from "../../../scripts/lan-urls.mjs";
import { caller, privateAddress, weatherService as serverSide } from "../../../scripts/weather-service.mjs";
import { cacheAge, memberCount } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { desktopReassessment } from "../src/voyage-reassessment.ts";
import { accessPanel } from "../src/voyage-weather-access-view.ts";
import { budgetText, weatherQuote } from "../src/voyage-weather-quote.ts";
import { requestId, serviceWeather, weatherService, type Consent } from "../src/voyage-weather-service.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import { planPassage } from "../src/voyage-schedule.ts";
import { bench } from "./maplibre-bench.ts";

const grid = await corridor({ latitude: 38.4, longitude: 18.8 }, { latitude: 38.72, longitude: 19.2 });
const points = samplingPoints(grid.position);
const signal = new AbortController().signal;
// Any private address of this machine makes a real non-loopback connection to itself.
const lan = lanAddresses().find(address => privateAddress(address) && !address.startsWith("169.254."));
const plan = { points, currents: false, ensemble: false, window: true };
const cost = points.length * 2;

type Fetch = typeof fetch;
/** A browser with its own cookies and origin, sending what a browser would send. */
function browser(origin: string, wall: () => number, extra: Record<string, string> = {}) {
  let cookie = "";
  const calls: string[] = [];
  let connected = true, dropAnswer = false;
  const request = ((input: string, init: RequestInit = {}) => new Promise<Response>((resolve, reject) => {
    calls.push(input);
    if (!connected) return reject(new TypeError("Failed to fetch"));
    const headers: Record<string, string> = { ...init.headers as Record<string, string>, ...extra };
    if (init.method === "POST" && !("Origin" in extra)) headers.Origin = origin;
    if (cookie) headers.Cookie = cookie;
    const req = httpRequest(origin + input, { method: init.method, headers, agent: false }, res => {
      const chunks: Buffer[] = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => {
        const set = res.headers["set-cookie"]?.[0];
        if (set) { assert.match(set, /HttpOnly; SameSite=Strict; Path=\/voyage-weather\//); cookie = set.split(";")[0]; }
        if (dropAnswer) { dropAnswer = false; return reject(new TypeError("Connection lost")); }
        resolve(new Response(res.statusCode === 204 ? null : Buffer.concat(chunks), { status: res.statusCode, headers: { "content-type": String(res.headers["content-type"]) } }));
      });
    });
    req.on("error", reject);
    init.signal?.addEventListener("abort", () => { req.destroy(); reject(init.signal!.reason); });
    req.end(init.body as string);
  })) as Fetch;
  const service = weatherService(request, wall);
  const notes: string[] = [];
  function load(consent?: Consent, selected?: string) {
    return serviceWeather({ service, consent: () => consent, selection: () => selected, refreshUnits: () => cost, note: text => { notes.push(text); } });
  }
  return { service, load, calls, notes, request, note: () => notes.at(-1)!,
    offline() { connected = false; }, online() { connected = true; }, loseNextAnswer() { dropAnswer = true; },
    get cookie() { return cookie; }, set cookie(value) { cookie = value; } };
}

async function setup(t: TestContext, { dir = mkdtempSync(join(tmpdir(), "shared-weather-")), enabled = true, b = bench(), online = true } = {}) {
  const urls: string[] = [];
  const state = { fault: undefined as undefined | ((url: string) => Response | Promise<Response> | undefined), online, gate: undefined as Promise<void> | undefined };
  const transport: Fetch = async (input, init) => {
    const url = String(input);
    urls.push(url);
    assert.equal(init?.redirect, "error");
    await state.gate;
    const fault = await state.fault?.(url);
    if (fault) return fault;
    const data = await (await b.request(input, init)).json();
    for (const { hourly: h, hourly_units: u } of data) {
      if (url.includes("ocean_current")) {
        u.ocean_current_velocity = "kn"; u.ocean_current_direction = "°";
        h.ocean_current_velocity = h.time.map(() => .1); h.ocean_current_direction = h.time.map(() => 90);
      }
      if (url.includes("ensemble-api")) for (let i = 1; i < memberCount; i++) for (const key of ["wind_speed_10m", "wind_direction_10m"]) {
        const name = key + "_member" + String(i).padStart(2, "0");
        h[name] = h[key]; u[name] = u[key];
      }
    }
    return Response.json(data);
  };
  let port = 0;
  const handle = serverSide({ enabled, dataDir: dir, port: () => port, transport, now: b.now, online: () => state.online });
  const server = createServer((req, res) => { if (!handle(req, res)) res.writeHead(404).end(); });
  await new Promise<void>(resolve => server.listen(0, "0.0.0.0", resolve));
  port = (server.address() as { port: number }).port;
  t.after(() => { server.close(); server.closeAllConnections(); });
  const laptop = browser("http://127.0.0.1:" + port, b.now);
  const phoneAt = (wall = b.now) => browser("http://" + lan + ":" + port, wall);
  async function paired(download: boolean, wall = b.now) {
    const phone = phoneAt(wall);
    await phone.service.pair((await laptop.service.startPairing(download)).code, "Android phone");
    return phone;
  }
  const units = async () => (await laptop.service.usage()).recent.reduce((total, row) => total + row.reserved, 0);
  return { dir, b, urls, state, laptop, phoneAt, paired, port, units, server };
}
const needsLan = { skip: lan ? false : "No private network address on this machine" };
const buy: Consent = { kind: "batch", units: cost };

test("a laptop download is reused by a paired phone with no provider request, also offline and after restart", needsLan, async t => {
  const { dir, b, urls, state, laptop, paired, units } = await setup(t);
  const first = await laptop.load(buy)(points, false, false, signal, true);
  assert.equal(first.source, "primary");
  assert.equal(urls.length, 2);
  assert.equal(await units(), cost);
  state.fault = () => { throw Error("internet down"); };
  // Read-only pairing is enough, and this phone's clock is 40 s slow.
  const phone = await paired(false, () => b.now() - 40000);
  const view = await phone.service.quote(plan, signal);
  assert.equal(view.coverage.hit?.id, first.acquisitionId);
  assert.equal(view.cost.units, cost);
  const same = await phone.load()(points, false, false, signal, true);
  assert.equal(same.source, "cached");
  assert.equal(same.acquisitionId, first.acquisitionId);
  assert.deepEqual(same.forecasts, first.forecasts);
  const now = b.now();
  const trip = (batch: typeof first.forecasts) => planPassage(grid, { weather: "forecast", batch, now,
    departure: { utc: new Date(now + 3600000).toISOString() }, propulsion: { kind: "fixed", motorKn: 5 }, windLimit: 30, waveLimit: 2 });
  const a = await trip(first.forecasts), c = await trip(same.forecasts);
  assert.ok(a.weatherUsed && c.weatherUsed);
  assert.deepEqual(c.route, a.route);
  assert.deepEqual(same.windowGusts!(c.route, grid.position, Date.parse(c.midnightUtc), now), first.windowGusts!(a.route, grid.position, Date.parse(a.midnightUtc), now));
  // A subset keeps its original source and cannot be compared as a new revision.
  const subset = await phone.load()(points.slice(2, 8).reverse(), false, false, signal, true);
  assert.deepEqual(subset.forecasts[0].wind, first.forecasts[7].wind);
  assert.equal(subset.refreshForReview, undefined);

  const again = await setup(t, { dir, b });
  again.state.fault = state.fault;
  const reader = again.phoneAt();
  reader.cookie = phone.cookie;
  const restored = await reader.load()(points, false, false, signal, true);
  assert.equal(restored.acquisitionId, first.acquisitionId);
  assert.deepEqual(restored.forecasts, first.forecasts);
  assert.equal(await again.units(), cost);
  assert.equal(urls.length + again.urls.length, 2);
});

test("an allowed phone downloads for the laptop, with one shared allowance and usage list", needsLan, async t => {
  const { urls, laptop, paired } = await setup(t);
  const phone = await paired(true);
  const full = { points: points.slice(0, 15), currents: true, ensemble: true, window: false };
  const { cost: price } = await phone.service.quote(full, signal);
  assert.equal(price.units, 195);
  const bought = await phone.load({ kind: "batch", units: price.units })(full.points, true, true, signal);
  assert.equal(bought.source, "paired");
  assert.equal(urls.length, 6);
  const used = await laptop.load()(full.points, true, true, signal);
  assert.equal(used.acquisitionId, bought.acquisitionId);
  assert.deepEqual(used.forecasts, bought.forecasts);
  assert.equal(urls.length, 6);
  const [a, c] = [await laptop.service.usage(), await phone.service.usage()];
  assert.deepEqual(a.recent, c.recent);
  assert.deepEqual(a.allowances.map(w => w.remaining), c.allowances.map(w => w.remaining));
  assert.deepEqual(a.recent.map(r => [r.outcome, r.reserved]).sort(), [["cache", 0], ["download", 195]]);
  assert.match(budgetText(await phone.service.budget(195, signal)), /minute 404/);
});

test("overlapping, repeated and unanswered downloads spend once", needsLan, async t => {
  const { urls, state, laptop, paired, units } = await setup(t);
  const phone = await paired(true);
  let release!: () => void;
  state.gate = new Promise(resolve => { release = resolve; });
  const both = [laptop.load(buy)(points, false, false, signal, true), phone.load(buy)(points, false, false, signal, true),
    laptop.load(buy)(points, false, false, signal, true)];
  await new Promise(resolve => setTimeout(resolve, 300));
  release();
  const results = await Promise.all(both);
  assert.equal(new Set(results.map(r => r.acquisitionId)).size, 1);
  assert.equal(urls.length, 2);
  assert.equal(await units(), cost);
  // The answer is lost on the way. The next tap collects the same forecast.
  phone.loseNextAnswer();
  const lost = await phone.load(buy)(points, false, false, signal, true);
  assert.equal(lost.forecasts.length, 0);
  assert.match(phone.note(), /never charged twice/);
  assert.equal(urls.length, 4);
  const collected = await phone.load(buy)(points, false, false, signal, true);
  assert.ok(collected.forecasts.length);
  assert.notEqual(collected.acquisitionId, results[0].acquisitionId);
  assert.equal(urls.length, 4);
  assert.equal(await units(), cost * 2);
});

test("a download is not repeated when another device saved the same plan after the cost was shown", async t => {
  const { b, urls, laptop } = await setup(t);
  await laptop.load({ ...buy, known: 0 })(points, false, false, signal, true);
  const late = await laptop.load({ ...buy, known: 0 })(points, false, false, signal, true);
  assert.equal(late.forecasts.length, 0);
  assert.match(laptop.note(), /Another device saved this forecast.*Nothing was requested/);
  assert.equal(urls.length, 2);
  b.advance(1000);
  await laptop.load({ ...buy, known: b.now() - 1000 })(points, false, false, signal, true);
  assert.equal(urls.length, 4);
});

test("a repeated request ID never spends again after a restart or for another plan", async t => {
  const { dir, b, urls, state, laptop } = await setup(t);
  const send = (body: object) => laptop.request("/voyage-weather/acquire", { method: "POST",
    headers: { "Content-Type": "application/json", "X-Voyage-Weather": "1" }, body: JSON.stringify(body) }).then(r => r.json());
  const good = { ...plan, id: requestId(), kind: "batch", maxUnits: cost };
  const saved = await send(good);
  assert.equal(saved.outcome, "download");
  assert.equal((await send({ ...good, points: points.slice(0, 4) })).error, "This download ID belongs to another request.");
  const cheap = await send({ ...good, id: requestId(), maxUnits: cost - 1 });
  assert.equal(cheap.outcome, "requote");
  assert.equal(cheap.cost.units, cost);
  state.fault = () => { throw Error("offline"); };
  const bad = { ...good, id: requestId() };
  assert.match((await send(bad)).message, /could not reach the weather provider/);
  assert.equal(urls.length, 4);
  const next = await setup(t, { dir, b });
  const retry = (body: object) => next.laptop.request("/voyage-weather/acquire", { method: "POST",
    headers: { "Content-Type": "application/json", "X-Voyage-Weather": "1" }, body: JSON.stringify(body) }).then(r => r.json());
  assert.equal((await retry(good)).snapshot.id, saved.snapshot.id);
  const interrupted = await retry(bad);
  assert.equal(interrupted.outcome, "interrupted");
  assert.match(interrupted.message, /stay counted/);
  assert.equal(next.urls.length, 0);
  assert.equal(await next.units(), cost * 2);
});

test("a refresh is a distinct acquisition for every device and a failed one changes nothing", needsLan, async t => {
  const { b, urls, state, laptop, paired } = await setup(t);
  const phone = await paired(false);
  await laptop.load(buy)(points, false, false, signal, true);
  const binding = desktopReassessment(laptop.load());
  const weather = await binding.deps.desktopWeather(points, false, false, signal, true);
  const before = structuredClone(weather.forecasts);
  b.advance(60000);
  const update = await weather.refreshForReview!(signal);
  assert.equal(update.source, "primary");
  assert.equal(update.forecasts[0].retrieved, b.now());
  assert.notEqual(update.acquisitionId, weather.acquisitionId);
  await update.retainRevision!();
  assert.deepEqual(weather.forecasts, before);
  assert.equal(urls.length, 4);
  const shared = await phone.service.quote(plan, signal);
  assert.deepEqual(shared.coverage.matches.map(m => m.id), [update.acquisitionId, weather.acquisitionId]);
  // Original evidence is still selectable by its ID.
  assert.deepEqual((await phone.load(undefined, weather.acquisitionId)(points, false, false, signal, true)).forecasts, before);
  state.fault = () => new Response("", { status: 429, headers: { "retry-after": "7200" } });
  const failed = await weather.refreshForReview!(signal);
  assert.equal(failed.forecasts.length, 0);
  assert.equal((await phone.service.quote(plan, signal)).coverage.matches.length, 2);
  const cooling = await phone.service.budget(cost, signal);
  assert.ok(cooling!.providerUntil! > cooling!.now);
  const calls = urls.length;
  assert.equal((await laptop.load(buy)(points, false, false, signal, true)).forecasts.length, 0);
  assert.match(laptop.note(), /Provider rate limit reached/);
  assert.equal(urls.length, calls);
  // This phone may read, so its refresh is refused before any provider request.
  const reader = await phone.load()(points, false, false, signal, true);
  assert.match((await reader.refreshForReview!(signal)).diagnostic!, /not allowed on this device/);
  assert.equal(urls.length, calls);
});

test("missing points, layers, hours, exhausted allowance and partial failures stay honest and free of fallbacks", async t => {
  const { b, urls, state, laptop, units } = await setup(t);
  await laptop.load(buy)(points, false, false, signal, true);
  for (const [p, currents] of [[points, true], [points.map((q, i) => i ? q : { ...q, latitude: 39 }), false], [points.map(q => ({ ...q, latitude: 10 })), false]] as const) {
    const miss = await laptop.load()(p as typeof points, currents, false, signal, true);
    assert.equal(miss.forecasts.length, 0);
    assert.match(laptop.note(), /No download requested/);
  }
  assert.equal(urls.length, 2);
  // Waves fail. Nothing partial is stored, but the reservation and both attempts are kept.
  state.fault = url => url.includes("marine") ? new Response("", { status: 500 }) : undefined;
  assert.equal((await laptop.load(buy)(points, false, false, signal, true)).forecasts.length, 0);
  assert.equal(await units(), cost * 2);
  const failed = (await laptop.service.usage()).recent.find(r => r.outcome === "failed");
  assert.deepEqual(failed && "requests" in failed && failed.requests.map(r => r.status).sort(), ["http", "ok"]);
  assert.equal((await laptop.service.quote(plan, signal)).coverage.matches.length, 1);
  state.online = false;
  await laptop.load(buy)(points, false, false, signal, true);
  assert.match(laptop.note(), /no network connection/);
  assert.equal(await units(), cost * 2);
  state.online = true;
  state.fault = undefined;
  const wide = Array.from({ length: 45 }, (_, i) => ({ latitude: 38 + i * .001, longitude: 19 }));
  await laptop.load({ kind: "batch", units: 495 })(wide, true, true, signal, true);
  const calls = urls.length;
  await laptop.load({ kind: "batch", units: 495 })(wide, true, true, signal, true);
  assert.match(laptop.note(), /Weather limit reached/);
  assert.equal(urls.length, calls);
  b.advance(cacheAge);
  await laptop.load()(points, false, false, signal, true);
  assert.match(laptop.note(), /expired/);
  assert.equal(urls.length, calls);
});

test("damaged forecast files are ignored after a restart without touching the ledger", async t => {
  const { dir, b, laptop, units } = await setup(t);
  const kept = await laptop.load(buy)(points, false, false, signal, true);
  b.advance(1000);
  const broken = await laptop.load(buy)(points, false, false, signal, true);
  const folder = join(dir, "voyage-weather", "playback-v1");
  const file = join(folder, broken.acquisitionId + ".json");
  writeFileSync(file, readFileSync(file, "utf8").replace(":10,", ":11,").replace("10,10", "10,12"));
  writeFileSync(join(folder, "half.json.tmp"), "{");
  const next = await setup(t, { dir, b });
  const quote = await next.laptop.service.quote(plan, signal);
  assert.deepEqual(quote.coverage.matches.map(m => m.id), [kept.acquisitionId]);
  assert.equal(await next.units(), await units());
  b.advance(1000);
  await next.laptop.load(buy)(points, false, false, signal, true);
  assert.equal(readdirSync(folder).length, 2);
  writeFileSync(join(dir, "desktop-weather-budget.json"), "damaged");
  const calls = next.urls.length;
  assert.equal((await next.laptop.load(buy)(points, false, false, signal, true)).forecasts.length, 0);
  assert.equal(next.urls.length, calls);
  assert.equal((await next.laptop.service.quote(plan, signal)).budget, null);
  assert.ok((await next.laptop.load()(points, false, false, signal, true)).forecasts.length);
});

test("unpaired, revoked, expired and hostile callers learn nothing and spend nothing", needsLan, async t => {
  const { b, urls, laptop, phoneAt, paired, port } = await setup(t);
  await laptop.load(buy)(points, false, false, signal, true);
  const stranger = phoneAt();
  assert.deepEqual(await stranger.service.access(), { version: 1, service: "playback", role: "unpaired", read: false, download: false, now: b.now() });
  for (const action of ["quote", "read", "acquire", "usage", "budget", "devices", "pairing", "revoke"]) {
    const response = await stranger.request("/voyage-weather/" + action, { method: "POST", headers: { "Content-Type": "application/json", "X-Voyage-Weather": "1" }, body: JSON.stringify(plan) });
    assert.equal(response.status, 401, action);
    assert.ok(!(await response.text()).includes("retrieved"));
  }
  // Five wrong guesses end a code, and a used code is spent.
  const { code } = await laptop.service.startPairing(true);
  for (let i = 0; i < 5; i++) await assert.rejects(stranger.service.pair(code === "00000000" ? "1" : "00000000", "x"), /not accepted/);
  await assert.rejects(stranger.service.pair(code, "x"), /not accepted/);
  const old = await laptop.service.startPairing(true);
  b.advance(5 * 60000);
  await assert.rejects(stranger.service.pair(old.code, "x"), /not accepted/);
  const phone = await paired(false);
  assert.equal((await phone.service.quote(plan, signal)).coverage.matches.length, 1);
  await assert.rejects(phone.service.acquire("batch", plan, cost, signal), /not allowed/);
  await assert.rejects(phone.service.startPairing(true), /Only on the SailboatOS computer/);
  // Pairing again changes this phone's permission instead of adding a second entry.
  await phone.service.pair((await laptop.service.startPairing(true)).code, "Android phone");
  const list = await laptop.service.devices();
  assert.deepEqual(list.map(d => d.download), [true]);
  const [device] = list;
  assert.ok(!("hash" in device));
  await laptop.service.revoke(device.id);
  await assert.rejects(phone.service.quote(plan, signal), /Pair this device/);
  const later = await paired(true);
  b.advance(31 * 86400000);
  await assert.rejects(later.service.quote(plan, signal), /Pair this device/);
  assert.equal((await laptop.service.devices()).length, 0);
  const host = "127.0.0.1:" + port;
  for (const extra of [{ Origin: "https://example.org" }, { Origin: "null" }, { Host: "evil.example:" + port }, { Host: lan + ":" + port },
    { "X-Voyage-Weather": "0" }, { "Content-Type": "text/plain" }, { "Sec-Fetch-Site": "cross-site" }, { "X-Forwarded-For": "1.2.3.4" }, { "Service-Worker": "script" }] as Record<string, string>[]) {
    const hostile = browser("http://" + host, b.now, extra);
    await assert.rejects(hostile.service.acquire("batch", plan, cost, signal), /Refused/, JSON.stringify(extra));
  }
  await assert.rejects(browser("http://" + lan + ":" + port, b.now, { Host: "evil.example" }).service.access(), /Refused/);
  const big = await laptop.request("/voyage-weather/quote", { method: "POST", headers: { "Content-Type": "application/json", "X-Voyage-Weather": "1" }, body: " ".repeat(20000) });
  assert.equal(big.status, 413);
  for (const bad of [{ ...plan, points: "https://example.org" }, { ...plan, points: [{ latitude: 91, longitude: 0 }, points[0]] }, { ...plan, points: Array(200).fill(points[0]) }, { ...plan, currents: "yes" }])
    await assert.rejects(laptop.service.quote(bad as typeof plan, signal), /Invalid weather request/);
  assert.equal(urls.length, 2);
  assert.ok(urls.every(url => /^https:\/\/(?:marine-)?api\.open-meteo\.com\/v1\//.test(url)));
});

test("caller accepts only private addresses under this computer's own names", () => {
  const nets = { wifi: [{ address: "192.168.1.3", family: "IPv4", internal: false }] };
  const ask = (remoteAddress: string, host: string, encrypted = false, localPort = 8080) =>
    caller({ method: "GET", headers: { host }, socket: { remoteAddress, localPort, encrypted } }, nets, "Boat-PC");
  assert.deepEqual(ask("::ffff:192.168.1.9", "192.168.1.3:8080"), { local: false, encrypted: false });
  assert.ok(ask("192.168.1.9", "boat-pc.local:8443", true, 8443));
  assert.equal(ask("8.8.8.8", "192.168.1.3:8080"), undefined);
  assert.equal(ask("192.168.1.9", "192.168.1.4:8080"), undefined);
  assert.equal(ask("192.168.1.9", "localhost:8080"), undefined);
  assert.equal(ask("127.0.0.1", "192.168.1.3:8080"), undefined);
  assert.equal(ask("127.0.0.1", "localhost:8080")?.local, true);
  for (const address of ["172.32.0.1", "11.0.0.1", "2001:db8::1", "", "100.64.0.1"]) assert.equal(privateAddress(address), false, address);
  for (const address of ["10.0.0.2", "172.16.0.1", "fd00::1", "fe80::1"]) assert.equal(privateAddress(address), true, address);
});

test("outside playback the service is off, and a missing or lost server never opens another downloader", async t => {
  const off = await setup(t, { enabled: false });
  const answer = await off.laptop.service.access();
  assert.ok(answer !== "absent" && answer.service === "off" && !answer.read && !answer.download);
  await assert.rejects(off.laptop.service.quote(plan, signal), /off/);
  assert.equal(readdirSync(off.dir).length, 0);
  assert.equal(await weatherService(async () => Response.json({}, { status: 404 })).access(), "absent");
  await assert.rejects(weatherService(async () => new Response("<html>", { headers: { "content-type": "text/html" } })).access(), /Restart/);
  const { laptop, urls } = await setup(t);
  laptop.offline();
  assert.equal((await laptop.load()(points, false, false, signal, true)).forecasts.length, 0);
  assert.match(laptop.note(), /Cannot reach SailboatOS/);
  assert.equal((await laptop.load(buy)(points, false, false, signal, true)).forecasts.length, 0);
  assert.equal(urls.length, 0);
  assert.ok(laptop.calls.every(url => url.startsWith("/voyage-weather/")));
});

test("only a short shared allowance queues one more request", async () => {
  let now = 1000, sent = 0, waits = 0;
  const base = { now: () => now, read: async () => { throw Error("unused"); }, acquire: async () => {
    sent++;
    return { now, outcome: "denied" as const, message: "Weather limit reached.", retryAt: 61000, cost: { units: 1, replay: false, ensemble: false, omitted: false } };
  } };
  const load = serviceWeather({ service: base, consent: () => buy, refreshUnits: () => 0, selection: () => undefined, note() {},
    waitForQuota: async until => { waits++; now = until; return true; } });
  assert.equal((await load(points, false, false, signal)).forecasts.length, 0);
  assert.deepEqual([sent, waits], [2, 1]);
});

test("the planner shows server cost and coverage, and each device sees only its own controls", async t => {
  const { b, laptop, urls } = await setup(t);
  await laptop.load(buy)(points, false, false, signal, true);
  const { document } = parseHTML("<html></html>");
  const panel = weatherQuote(document, laptop.service, () => true);
  try {
    assert.equal((await panel.show(plan))?.units, cost);
    assert.match(panel.panel.textContent!, new RegExp("Cache hit · " + points.length + "/" + points.length));
    assert.match(panel.panel.textContent!, /Shared units remaining · minute/);
    assert.equal(panel.newest(), b.now());
    laptop.offline();
    assert.equal(await panel.show(plan), undefined);
    assert.match(panel.panel.textContent!, /Unknown.*Cannot reach SailboatOS/);
    laptop.online();
  } finally { panel.reset(); }
  assert.equal(urls.length, 2);
  const view = accessPanel(document, laptop.service, async () => {});
  const access = { version: 1 as const, service: "playback" as const, now: 0 };
  view.show({ ...access, role: "unpaired", read: false, download: false });
  assert.match(view.panel.textContent!, /cannot see or download weather/);
  assert.ok(view.panel.querySelector("input"));
  view.show({ ...access, role: "device", read: true, download: false });
  assert.match(view.panel.textContent!, /saved forecasts only/);
  assert.ok(view.panel.querySelector("input"));
  view.show({ ...access, role: "device", read: true, download: true });
  assert.equal(view.panel.querySelector("input"), null);
  view.show({ ...access, role: "owner", read: true, download: true });
  assert.match(view.panel.textContent!, /Create pairing code/);
  view.show(undefined, "lost");
  assert.match(view.panel.textContent!, /Nothing is downloaded another way/);
  assert.match(requestId(), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
});
