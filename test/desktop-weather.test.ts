import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";

test("local --weather serves the app without proxy, writes, credentials or workers", { timeout: 15000 }, async t => {
  const child = spawn(process.execPath, ["scripts/serve.mjs", "--weather"], {
    windowsHide: true, env: { ...process.env, WEB_PORT: "0", WEB_HOST: "::", WEB_DIST: resolve("apps/web") },
  });
  t.after(() => { child.kill(); });
  const [message] = await once(child.stdout, "data");
  const origin = String(message).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(origin);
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
