import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { weatherBudget } from "../scripts/weather-budget.mjs";
import { resolve } from "node:path";

test("full service offers shared weather only in Windows playback and retires the old endpoint", { timeout: 30000 }, async t => {
  const dir = mkdtempSync(resolve(tmpdir(), "service-weather-"));
  weatherBudget(resolve(dir, "desktop-weather-budget.json"))(300);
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
    const found = await (await fetch(origin + "/voyage-weather/capability")).json();
    assert.equal(found.service, enabled === "1" ? "playback" : "off");
    assert.equal(found.download, enabled === "1");
    const post = (action: string, body: object, site = origin) => fetch(origin + "/voyage-weather/" + action, { method: "POST",
      headers: { Origin: site, "Content-Type": "application/json", "X-Voyage-Weather": "1" }, body: JSON.stringify(body) });
    // An app cached before this version stops here instead of downloading on its own.
    assert.equal((await fetch(origin + "/weather-budget")).status, enabled === "1" ? 410 : 403);
    const usage = await post("usage", {});
    assert.equal(usage.status, enabled === "1" ? 200 : 404);
    if (enabled === "1") {
      // Usage recorded before the shared service still counts.
      const report = await usage.json();
      assert.equal(report.recent[0].reserved, 300);
      assert.equal(report.allowances[0].remaining, 299);
      assert.equal((await post("usage", {}, "https://example.org")).status, 403);
      const points = [{ latitude: 38, longitude: 19 }, { latitude: 38.1, longitude: 19 }];
      const quote = await (await post("quote", { points, currents: false, ensemble: false, window: true })).json();
      assert.equal(quote.cost.units, 4);
      assert.equal(quote.coverage.matches.length, 0);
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
