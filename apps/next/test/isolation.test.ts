import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const directory = new URL("../src/", import.meta.url);
const files = readdirSync(directory).filter((name) => name.endsWith(".ts"));
const read = (name: string) => readFileSync(new URL(name, directory), "utf8");
const importsOf = (name: string) => [...read(name).matchAll(/^import\b[^;]*?"([^"]+)";/gm)].map((match) => match[1]!);

test("the app has no network, storage or background worker code", () => {
  for (const name of files) assert.doesNotMatch(read(name), /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|serviceWorker|Worker|Notification)\b/, name);
});

test("it imports only its own files and the shared data-quality rules", () => {
  assert.ok(importsOf("view.ts").length > 3, "imports are found");
  for (const name of files) {
    assert.doesNotMatch(read(name), /\bimport\s*\(/, name);
    for (const source of importsOf(name)) assert.match(source, /^(\.\/[a-z-]+\.(js|css)|\.\.\/scenarios\/[a-z-]+\.json\?raw|@sailboat\/data-quality)$/, `${name} imports ${source}`);
  }
});

test("the advice cannot reach the simulated weather or the computer's clock", () => {
  assert.ok(!importsOf("assess.ts").some((source) => /world|run|view/.test(source)));
  for (const name of ["assess.ts", "world.ts", "run.ts", "evidence.ts"]) assert.doesNotMatch(read(name), /Date\.now|new Date|Math\.random/, name);
});
