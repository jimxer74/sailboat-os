import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { weatherBudget } from "../scripts/weather-budget.mjs";
import { resolve } from "node:path";

test("full service shares the weather budget only in local Windows development", { timeout: 15000 }, async t => {
  const dir = mkdtempSync(resolve(tmpdir(), "service-weather-"));
  for (const enabled of ["0", "1"]) {
    const child = spawn(process.execPath, ["scripts/serve.mjs"], {
      windowsHide: true, env: { ...process.env, WEB_PORT: "0", WEB_HOST: "127.0.0.1", WEB_DIST: resolve("apps/web"),
        TLS_CERT: "", TLS_KEY: "", WINDOWS_DEV_WEATHER: enabled, WEATHER_DATA_DIR: dir },
    });
    t.after(() => { child.kill(); });
    const [message] = await once(child.stdout, "data");
    const port = String(message).match(/localhost:(\d+)/)?.[1];
    assert.ok(port);
    const origin = "http://127.0.0.1:" + port;
    const url = origin + "/weather-budget";
    const id = crypto.randomUUID();
    const post = (site?: string, receipt = id) => fetch(url, { method: "POST",
      headers: { ...(site ? { Origin: site } : {}), "X-Weather-Id": receipt, "X-Weather-Units": "300", "X-Weather-Until": "0" } });
    assert.equal((await fetch(url)).status, enabled === "1" ? 204 : 403);
    const inspect = (site: string) => fetch(url, { method: "POST", headers: {
      Origin: site, "X-Weather-Units": "0", "X-Weather-Until": "0", "X-Weather-Quote": "300",
    } });
    assert.equal((await inspect("https://example.org")).status, 403);
    const status = await inspect(origin);
    assert.equal(status.status, enabled === "1" ? 200 : 403);
    if (enabled === "1") assert.equal((await status.json()).allowances[0].remaining, 599);
    assert.equal((await post()).status, 403);
    assert.equal((await post("https://example.org")).status, 403);
    assert.equal((await post(origin)).status, enabled === "1" ? 204 : 403);
    const usage = (site: string, value = "read") => fetch(url, { method: "POST", headers: {
      Origin: site, "X-Weather-Units": "0", "X-Weather-Until": "0", "X-Weather-Usage": value,
    } });
    assert.equal((await usage("https://example.org")).status, 403);
    assert.equal((await usage(origin)).status, enabled === "1" ? 200 : 403);
    if (enabled === "1") {
      const row = { id, kind: "window", points: 30, currents: false, ensemble: true, replay: false,
        requests: [{ layer: "wind", status: "limited" }], outcome: "failed", url: "private" };
      assert.equal((await usage(origin, JSON.stringify(row))).status, 204);
      const report = await (await usage(origin)).json();
      assert.equal(report.recent[0].reserved, 300);
      assert.equal(report.recent[0].dispatched, 30);
      assert.ok(!JSON.stringify(report).includes("private"));
      assert.equal((await usage(origin, JSON.stringify({ ...row, points: 999 }))).status, 503);
      assert.deepEqual((await (await inspect(origin)).json()).binding, ["minute"]);
      assert.equal((await post(origin)).status, 503); // duplicate reservation ID
      assert.equal((await post(origin, crypto.randomUUID())).status, 429);
      assert.match(weatherBudget(resolve(dir, "desktop-weather-budget.json"))(300), /limit reached/);
    }
    assert.doesNotMatch(await (await fetch(origin)).text(), /data-desktop-weather/);
  }
});

test("local --weather serves the app without proxy, vessel writes, credentials or workers", { timeout: 15000 }, async t => {
  const dir = mkdtempSync(resolve(tmpdir(), "weather-budget-"));
  const charts = resolve(dir, "charts");
  const pack = resolve(charts, "crete");
  mkdirSync(pack, { recursive: true });
  writeFileSync(resolve(pack, "manifest.json"), JSON.stringify({
    name: "Crete", bbox: [23.3,34.7,26.5,36.2], maxzoom: 14, layers: ["base"], files: { base: "base.pmtiles" },
  }));
  writeFileSync(resolve(pack, "base.pmtiles"), "PMTiles");
  writeFileSync(resolve(pack, "other.pmtiles"), "private");
  const child = spawn(process.execPath, ["scripts/serve.mjs", "--weather"], {
    windowsHide: true, env: { ...process.env, CHARTS_DIR: charts, WEATHER_DATA_DIR: dir, WEB_PORT: "0", WEB_HOST: "::", WEB_DIST: resolve("apps/web") },
  });
  t.after(() => { child.kill(); });
  const [message] = await once(child.stdout, "data");
  const origin = String(message).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(origin);
  const packs = await (await fetch(origin + "/charts")).json();
  assert.deepEqual(packs.map((p: { id: string }) => p.id), ["crete"]);
  const tiles = await fetch(origin + "/charts/crete/base.pmtiles", { headers: { Range: "bytes=0-2" } });
  assert.equal(tiles.status, 206);
  assert.equal(tiles.headers.get("content-range"), "bytes 0-2/7");
  assert.equal(await tiles.text(), "PMT");
  for (const path of ["inbox", "artifacts", "crete/manifest.json", "crete/other.pmtiles"])
    assert.equal((await fetch(origin + "/charts/" + path)).status, 404);
  assert.equal((await fetch(origin + "/charts/install", { method: "POST" })).status, 403);
  const post = (site: string) => fetch(origin + "/weather-budget", { method: "POST",
    headers: { Origin: site, "X-Weather-Units": "300", "X-Weather-Until": "0" } });
  assert.equal((await post("https://example.org")).status, 403);
  assert.equal((await post(origin)).status, 204);
  assert.equal((await post(origin)).status, 429);
  assert.match(weatherBudget(resolve(dir, "desktop-weather-budget.json"))(300), /limit reached/);
  const response = await fetch(origin);
  assert.match(await response.text(), /<html data-desktop-weather /);
  assert.equal(response.headers.get("cache-control"), "no-store");
  for (const path of ["/signalk/v1/api/vessels/self", "/api/state", "/api/alarms", "/api/recorder",
    "/api/system-health", "/ntfy", "/sw.js", "/sailboat-ca.crt", "/charts/install", "/.env"])
    assert.equal((await fetch(origin + path)).status, 404, path);
  assert.equal((await fetch(origin + "/api/anchor", { method: "POST" })).status, 403);
  assert.equal((await fetch(origin, { headers: { Origin: "http://localhost:8443" } })).status, 403);
  assert.equal((await fetch(origin, { headers: { "Service-Worker": "script" } })).status, 403);
});
