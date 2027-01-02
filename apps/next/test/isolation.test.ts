import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const directory = new URL("../src/", import.meta.url);
const files = [
  ...readdirSync(directory).filter((name) => name.endsWith(".ts")),
  ...readdirSync(new URL("telemetry/", directory)).filter(name => name.endsWith(".ts")).map(name => "telemetry/" + name),
  ...readdirSync(new URL("energy-inputs/", directory)).filter(name => name.endsWith(".ts")).map(name => "energy-inputs/" + name),
];
const read = (name: string) => readFileSync(new URL(name, directory), "utf8");
const importsOf = (name: string) => [...read(name).matchAll(/^import\b[^;]*?"([^"]+)";/gm)].map((match) => match[1]!);

test("the app has no network or background code, and stores only display choices, simulated goals and one drawn route", () => {
  for (const name of files.filter((file) => file !== "preferences.ts")) assert.doesNotMatch(read(name), /\blocalStorage\b/, name);
  assert.equal([...read("preferences.ts").matchAll(/"(sailboat[^"]*)"/g)].map((match) => match[1]).join(), "sailboat-next-header,sailboat-next-energy,sailboat-next-layout,sailboat-next-goals,sailboat-next-route,sailboat-next-weather");
  // Only local land and forecast bridges. POST keeps route points out of URLs. Acquisition needs consent.
  assert.deepEqual(files.filter((name) => /\bfetch\b/.test(read(name))).sort(), ["land-source.ts", "weather-archive.ts"]);
  assert.equal(read("land-source.ts").split("fetch(").length, 3);
  assert.match(read("land-source.ts"), /fetch\(`\$\{landPath\}names\/\$\{x\}_\$\{y\}`, \{/);
  assert.match(read("land-source.ts"), /fetch\(`\$\{landPath\}\$\{SNAPSHOT\}\/\$\{x\}_\$\{y\}`, \{/m, "a cell of land from its own server, and nothing else");
  assert.deepEqual(read("weather-archive.ts").match(/\bfetch\([^)]*/g), ["fetch(archivePath + path, { signal, cache: \"no-store\", credentials: \"omit\", redirect: \"error\", ...consent }"]);
  assert.match(read("weather-archive.ts"), /consentToken \? \{ "X-Area-Consent": consentToken, "X-Noncommercial": "yes" \} : \{\}/);
  assert.match(read("weather-archive.ts"), /"route\/" \+ \(token \? "obtain" : "check"\)/);
  assert.match(read("weather-archive.ts"), /archivePath = "\/weather-archive\/";/);
  assert.deepEqual(files.filter((name) => /localArchive/.test(read(name))).sort(), ["main.ts", "weather-archive.ts"]);
  for (const name of files) assert.doesNotMatch(read(name), /\b(XMLHttpRequest|WebSocket|EventSource|sendBeacon|sessionStorage|indexedDB|serviceWorker|Worker)\b|\bNotification\s*[.(]|\bshowNotification\b/, name);
});

test("the two pages talk only through one channel inside the browser", () => {
  assert.deepEqual(files.filter((name) => /BroadcastChannel|postMessage/.test(read(name))), ["link.ts"]);
  assert.deepEqual(files.filter((name) => /window\.open|opener/.test(read(name))), ["main.ts"]);
});

test("the app starts on a phone, where browsers refuse some functions over plain Wi-Fi", () => {
  for (const name of files) assert.doesNotMatch(read(name), /crypto\.(randomUUID|subtle)\(|navigator\.(clipboard|geolocation|wakeLock)/, name);
});

test("it imports only its own files and the shared data-quality rules", () => {
  assert.ok(importsOf("view.ts").length > 3, "imports are found");
  for (const name of files) {
    assert.doesNotMatch(read(name), /\bimport\s*\(/, name);
    for (const source of importsOf(name)) {
      if (name === "world.ts" && source === "./telemetry/demo.js") continue;
      if (name === "evidence.ts" && source === "./telemetry/index.js") continue;
      if (name === "telemetry/index.ts" && source === "../evidence.js") continue;
      if (["power.ts", "view.ts"].includes(name) && source === "./energy-inputs/charging-performance.js") continue;
      if (name === "goals.ts" && source === "./cruising-intent/index.js") continue;
      if (["passage.ts", "scenario.ts"].includes(name) && source === "./weather-window/index.js") continue;
      if (name === "passage.ts" && source === "./weather-window/compare.js") continue;
      if (name === "routes.ts" && source === "./passage-planning/projection.js") continue;
      if (name === "study.ts" && ["./passage-geography/projection.js", "./passage-geography/coast.js", "./passage-geography/land.js"].includes(source)) continue;
      if (["main.ts", "land-source.ts"].includes(name) && source === "./passage-geography/land.js") continue;
      if (["view.ts", "simulate.ts"].includes(name) && source === "./map/embed.js") continue;
      if (name === "view.ts" && ["./passage-weather/panel.js","./passage-weather/presentation.js"].includes(source)) continue;
      if (name === "weather-archive.ts" && source === "./passage-weather/cohort.js") {
        assert.match(read(name),/import type \{ Demand, Quote \} from/);
        continue;
      }
      if (name === "weather-archive.ts" && source === "./passage-weather/projection.js") {
        assert.match(read(name), /import type \{ WeatherHour \} from/, "the type only");
        continue;
      }
      if (name === "explore.ts" && source === "./passage-draft/index.js") continue;
      if (name === "opportunity.ts" && ["./passage-planning/performance.js", "./passage-geography/coast.js"].includes(source)) continue;
      if (name === "timing.ts" && ["./passage-draft/index.js", "./passage-timing/index.js"].includes(source)) continue;
      if (name === "resources.ts" && source === "./energy-inputs/trend.js") continue;
      if (name === "energy-inputs/trend.ts" && ["../evidence.js", "../scenario.js"].includes(source)) continue;
      if (name === "energy-inputs/index.ts" && source === "../resource-outlook/index.js") continue;
      assert.match(source, /^(\.\/(resource-outlook\/)?[a-z-]+\.(js|css)|\.\.\/scenarios\/[a-z-]+\.json\?raw|@sailboat\/data-quality)$/, `${name} imports ${source}`);
    }
  }
});

test("the advice cannot reach the simulated weather or the computer's clock", () => {
  assert.ok(!importsOf("assess.ts").some((source) => /world|run|view/.test(source)));
  for (const name of ["assess.ts", "resources.ts", "power.ts", "world.ts", "run.ts", "evidence.ts", "goals.ts", "passage.ts", "passage-reserves.ts", "suggestion.ts", "departure.ts", "comparison.ts", "distribution.ts", "inspect.ts", "sailing.ts", "routes.ts", "study.ts", "chart.ts", "explore.ts", "boat.ts", "hold.ts", "timing.ts", "opportunity.ts", "weather-archive.ts", "sail-plan.ts", "simulate.ts", "details.ts", "sail-configurations.ts", "sea-exposure.ts"]) assert.doesNotMatch(read(name), /Date\.now|new Date|Math\.random/, name);
});

test("made up weather for routes is only in the scenario that is there to try it out", () => {
  const main = read("main.ts");
  assert.match(main, /\{ trial: TRIAL, changingTrial: CHANGING, reefTrial: REEF, assistTrial: ASSISTED, swellTrial: SWELL, chopTrial: CHOP, wholeTrial: WHOLE, sailingTrial: \{ id: SAILING, daylight: SAILING_LIGHT \}, archive: localArchive \}/);
  assert.doesNotMatch(main, /practiceWeather/);
  assert.deepEqual(files.filter((name) => /[tT]rialOf\(/.test(read(name))), ["main.ts", "trial.ts"]);
});
