import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { weatherBudget } from "../scripts/weather-budget.mjs";
import { resolve } from "node:path";

test("local --weather serves the app without proxy, vessel writes, credentials or workers", { timeout: 15000 }, async t => {
  const dir = mkdtempSync(resolve(tmpdir(), "weather-budget-"));
  const child = spawn(process.execPath, ["scripts/serve.mjs", "--weather"], {
    windowsHide: true, env: { ...process.env, WEATHER_DATA_DIR: dir, WEB_PORT: "0", WEB_HOST: "::", WEB_DIST: resolve("apps/web") },
  });
  t.after(() => { child.kill(); });
  const [message] = await once(child.stdout, "data");
  const origin = String(message).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(origin);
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
