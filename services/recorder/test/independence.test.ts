import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { recorderEnabled, stackSpecs } from "../../../scripts/supervisor.mjs";
import { isRecorderApi } from "../../../scripts/recorder-route.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(ts|mjs|js)$/.test(entry.name) ? [full] : [];
  });

test("the alarm engine never imports, calls or reads the recorder", () => {
  for (const file of sources(path.join(root, "services", "alarm-engine", "src"))) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(text, /@sailboat\/recorder|services\/recorder|recorder\.sqlite|\/api\/history|\/api\/recorder|RECORDER_|8790/, file);
  }
  const pkg = JSON.parse(readFileSync(path.join(root, "services", "alarm-engine", "package.json"), "utf8"));
  assert.equal(JSON.stringify(pkg).includes("@sailboat/recorder"), false);
});

test("the recorder imports nothing from the alarm engine or the web app", () => {
  let seen = 0;
  const allowed = /^(node:|ws$|zod$|@sailboat\/boat-config$|@sailboat\/data-quality$|\.\.?\/)/;
  for (const file of sources(path.join(root, "services", "recorder", "src"))) {
    const text = readFileSync(file, "utf8");
    for (const line of text.split("\n").filter((l) => /^(import|export) .* from "/.test(l))) {
      const spec = line.slice(line.lastIndexOf(" from ") + 7, line.lastIndexOf('"'));
      assert.match(spec, allowed, file + " imports " + spec);
      seen += 1;
    }
  }
  assert.ok(seen > 10, "imports were found and checked");
});

function fakeRoot() {
  const dir = mkdtempSync(path.join(tmpdir(), "sailboat-root-"));
  mkdirSync(path.join(dir, "node_modules", "signalk-server"), { recursive: true });
  writeFileSync(path.join(dir, "node_modules", "signalk-server", "package.json"), JSON.stringify({ bin: { "signalk-server": "bin/signalk-server" } }));
  mkdirSync(path.join(dir, "packages", "boat-config", "boats"), { recursive: true });
  copyFileSync(path.join(root, "packages", "boat-config", "boats", "hr38.json"), path.join(dir, "packages", "boat-config", "boats", "hr38.json"));
  return dir;
}

function withEnv<T>(name: string, value: string | undefined, fn: () => T): T {
  const old = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  try {
    return fn();
  } finally {
    if (old === undefined) delete process.env[name];
    else process.env[name] = old;
  }
}

test("the supervisor runs the recorder as its own process, and it can be left out", () => {
  const dir = fakeRoot();
  const specs = withEnv("SAILBOAT_RECORDER", undefined, () => stackSpecs(dir));
  const recorder = specs.find((s: { name: string }) => s.name === "recorder");
  const alarm = specs.find((s: { name: string }) => s.name === "alarm");
  assert.ok(recorder && alarm);
  assert.notEqual(recorder.script, alarm.script);
  assert.match(recorder.script, /services[\\/]recorder[\\/]dist[\\/]index\.js$/);
  assert.equal(recorder.env.PORT, "8790");
  for (const [key, value] of Object.entries(alarm.env as Record<string, string>)) {
    assert.doesNotMatch(key + "=" + value, /RECORDER|recorder|history/i, "alarm env " + key);
  }
  const without = withEnv("SAILBOAT_RECORDER", "off", () => stackSpecs(dir));
  assert.equal(without.some((s: { name: string }) => s.name === "recorder"), false);
  assert.deepEqual(without.map((s: { name: string }) => s.name), specs.filter((s: { name: string }) => s.name !== "recorder").map((s: { name: string }) => s.name));
});

test("recorderEnabled reads the switch, defaulting to on", () => {
  for (const value of [undefined, "", "1", "on", "true"]) assert.equal(recorderEnabled(value), true, String(value));
  for (const value of ["0", "off", "false", "no", "OFF"]) assert.equal(recorderEnabled(value), false, value);
});

test("only history and recorder APIs go to the recorder port", () => {
  for (const url of ["/api/history", "/api/history/export", "/api/recorder/status", "/api/recorder/config"]) assert.equal(isRecorderApi(url), true, url);
  for (const url of ["/api/health", "/api/state", "/api/historyx", "/api/recorders", "/api/awa", "/api/autopilot-overload/status"]) assert.equal(isRecorderApi(url), false, url);
});
