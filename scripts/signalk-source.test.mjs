import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gpsFromEnv, GPS_PROVIDER_ID, serialGpsProvider, sourceMode, writeLiveSettings } from "./signalk-source.mjs";
import { stackSpecs } from "./supervisor.mjs";
import { loadAlarmSoundFile, saveAlarmSoundFile } from "../services/alarm-engine/src/audible.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** A throwaway checkout with just the files stackSpecs reads. */
function fakeRoot() {
  const root = mkdtempSync(path.join(tmpdir(), "sailboat-source-"));
  mkdirSync(path.join(root, "node_modules", "signalk-server"), { recursive: true });
  writeFileSync(path.join(root, "node_modules", "signalk-server", "package.json"), JSON.stringify({ bin: { "signalk-server": "bin/signalk-server" } }));
  mkdirSync(path.join(root, "packages", "boat-config", "boats"), { recursive: true });
  writeFileSync(path.join(root, "packages", "boat-config", "boats", "hr38.json"), JSON.stringify({ charts: { directory: "data/charts" } }));
  return root;
}

const settingsOf = (root) => JSON.parse(readFileSync(path.join(root, "data", "signalk", "settings.json"), "utf8"));
const byName = (specs, name) => specs.find((spec) => spec.name === name);
const userTcp = {
  id: "my-seatalk-gateway",
  enabled: true,
  pipeElements: [{ type: "providers/simple", options: { logging: false, type: "NMEA0183", subOptions: { type: "tcp", host: "192.168.1.5", port: 10110 } } }],
};

test("the source is simulated unless live is asked for, and a typo is an error", () => {
  assert.equal(sourceMode(undefined), "simulated");
  assert.equal(sourceMode(""), "simulated");
  assert.equal(sourceMode("simulated"), "simulated");
  assert.equal(sourceMode(" LIVE "), "live");
  assert.throws(() => sourceMode("real"), /SAILBOAT_SOURCE/);
});

test("default mode is unchanged: playback runs, only the fake boat is configured, the data is flagged simulated", () => {
  const root = fakeRoot();
  mkdirSync(path.join(root, "data", "signalk"), { recursive: true });
  writeFileSync(path.join(root, "data", "signalk", "settings.json"), JSON.stringify({ pipedProviders: [userTcp], interfaces: { x: 1 } }));
  const specs = stackSpecs(root, {});
  assert.deepEqual(specs.map((spec) => spec.name), ["ntfy", "playback", "signalk", "alarm", "web", "recorder"]);
  assert.equal(byName(specs, "web").env.WINDOWS_DEV_WEATHER, process.platform === "win32" ? "1" : "0");
  assert.equal(byName(specs, "alarm").env.SIMULATED, "1");
  assert.equal(byName(specs, "recorder").env.SIMULATED, "1");
  assert.equal(byName(specs, "alarm").env.AUTO_ANCHOR_FILE, path.join(root, "deploy", "signalk", "anchor.json"));
  assert.deepEqual(byName(specs, "signalk").args, ["--override-timestamps"]);
  const settings = settingsOf(root);
  assert.deepEqual(settings.pipedProviders.map((p) => p.id), ["fake-boat"]);
  assert.equal(settings.pipedProviders[0].pipeElements[0].options.subOptions.port, 10112);
  // SAILBOAT_SOURCE=simulated and GPS variables change nothing in this mode.
  const explicit = stackSpecs(fakeRoot(), { SAILBOAT_SOURCE: "simulated", GPS_DEVICE: "/dev/ttyACM0", GPS_BAUD: "9600" });
  assert.ok(byName(explicit, "playback"));
});

test("live mode starts no playback and reports the data as not simulated", () => {
  const root = fakeRoot();
  const specs = stackSpecs(root, { SAILBOAT_SOURCE: "live", AUTO_ANCHOR_FILE: "/tmp/anchor.json", SIMULATED: "1" });
  assert.deepEqual(specs.map((spec) => spec.name), ["ntfy", "signalk", "alarm", "web", "recorder"]);
  assert.equal(byName(specs, "web").env.WINDOWS_DEV_WEATHER, "0");
  assert.equal(byName(specs, "alarm").env.SIMULATED, "0");
  assert.equal(byName(specs, "recorder").env.SIMULATED, "0");
  assert.equal(byName(specs, "alarm").env.AUTO_ANCHOR_FILE, "", "the demo anchor watch must not arm on the fake drop point");
  assert.deepEqual(settingsOf(root).pipedProviders, []);
  assert.deepEqual(byName(specs, "signalk").args, [], "live data keeps its own timestamps");
});

test("live mode removes fake-boat and keeps every other provider untouched", () => {
  const root = fakeRoot();
  mkdirSync(path.join(root, "data", "signalk"), { recursive: true });
  const disabled = { id: "old-gps", enabled: false, pipeElements: [] };
  writeFileSync(path.join(root, "data", "signalk", "settings.json"), JSON.stringify({
    vessel: { name: "Keep me" },
    pipedProviders: [{ id: "fake-boat", enabled: true, pipeElements: [] }, userTcp, disabled],
  }));
  stackSpecs(root, { SAILBOAT_SOURCE: "live" });
  const settings = settingsOf(root);
  assert.deepEqual(settings.pipedProviders, [userTcp, disabled]);
  assert.equal(settings.vessel.name, "Keep me");
});

test("going back to simulated keeps a copy of the real connections first", () => {
  const root = fakeRoot();
  mkdirSync(path.join(root, "data", "signalk"), { recursive: true });
  const file = path.join(root, "data", "signalk", "settings.json");
  const original = JSON.stringify({ pipedProviders: [userTcp] });
  writeFileSync(file, original);
  stackSpecs(root, {});
  assert.deepEqual(settingsOf(root).pipedProviders.map((p) => p.id), ["fake-boat"]);
  assert.equal(readFileSync(path.join(root, "data", "signalk", "settings.live-backup.json"), "utf8"), original);
  // A file that only holds the fake boat is not worth a backup.
  const plain = fakeRoot();
  stackSpecs(plain, {});
  stackSpecs(plain, {});
  assert.throws(() => readFileSync(path.join(plain, "data", "signalk", "settings.live-backup.json"), "utf8"), /ENOENT/);
});

test("GPS_DEVICE and GPS_BAUD upsert a serial NMEA 0183 provider called usb-gps", () => {
  const root = fakeRoot();
  mkdirSync(path.join(root, "data", "signalk"), { recursive: true });
  writeFileSync(path.join(root, "data", "signalk", "settings.json"), JSON.stringify({ pipedProviders: [userTcp] }));
  const env = { SAILBOAT_SOURCE: "live", GPS_DEVICE: "/dev/serial/by-id/usb-u-blox-if00", GPS_BAUD: "9600" };
  stackSpecs(root, env);
  const first = settingsOf(root).pipedProviders;
  assert.deepEqual(first.map((p) => p.id), ["my-seatalk-gateway", GPS_PROVIDER_ID]);
  assert.deepEqual(first[1], {
    id: "usb-gps",
    enabled: true,
    pipeElements: [{ type: "providers/simple", options: { logging: false, type: "NMEA0183", subOptions: { type: "serial", device: "/dev/serial/by-id/usb-u-blox-if00", baudrate: 9600 } } }],
  });
  // A second start with another baud replaces the entry instead of adding a second one.
  stackSpecs(root, { ...env, GPS_BAUD: "4800" });
  const second = settingsOf(root).pipedProviders;
  assert.equal(second.length, 2);
  assert.equal(second[1].pipeElements[0].options.subOptions.baudrate, 4800);
  assert.deepEqual(second[0], userTcp);
  // Without GPS_DEVICE the existing usb-gps entry is left alone.
  stackSpecs(root, { SAILBOAT_SOURCE: "live" });
  assert.equal(settingsOf(root).pipedProviders.length, 2);
});

test("the GPS needs an explicit baud rate and rejects nonsense", () => {
  assert.equal(gpsFromEnv({}), null);
  assert.deepEqual(gpsFromEnv({ GPS_DEVICE: "/dev/ttyACM0", GPS_BAUD: "4800" }), { device: "/dev/ttyACM0", baudrate: 4800 });
  assert.throws(() => gpsFromEnv({ GPS_DEVICE: "/dev/ttyACM0" }), /GPS_BAUD/);
  assert.throws(() => gpsFromEnv({ GPS_DEVICE: "/dev/ttyACM0", GPS_BAUD: "fast" }), /whole number/);
  assert.throws(() => gpsFromEnv({ GPS_DEVICE: "/dev/ttyACM0", GPS_BAUD: "96.5" }), /whole number/);
  assert.throws(() => stackSpecs(fakeRoot(), { SAILBOAT_SOURCE: "live", GPS_DEVICE: "/dev/ttyACM0" }), /GPS_BAUD/);
  assert.deepEqual(serialGpsProvider({ device: "COM3", baudrate: 9600 }).pipeElements[0].options.subOptions, { type: "serial", device: "COM3", baudrate: 9600 });
});

test("an unreadable settings file stops live mode and is not overwritten", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sailboat-badjson-"));
  writeFileSync(path.join(dir, "settings.json"), "{ not json");
  assert.throws(() => writeLiveSettings(dir, null), /not valid JSON/);
  assert.equal(readFileSync(path.join(dir, "settings.json"), "utf8"), "{ not json");
});

test("the systemd unit and the service doc point to the live settings and the Pi guide", () => {
  const unit = readFileSync(path.join(repoRoot, "deploy", "sailboat-os.service"), "utf8");
  for (const name of ["SAILBOAT_SOURCE", "GPS_DEVICE", "GPS_BAUD"]) assert.match(unit, new RegExp("^#\\s*Environment=" + name + "=", "m"));
  assert.doesNotMatch(unit, /^Environment=(SAILBOAT_SOURCE|GPS_)/m, "the shipped unit must stay simulated");
  assert.match(readFileSync(path.join(repoRoot, "docs", "service.md"), "utf8"), /raspberry-pi-setup\.md/);
});

test("wind speed limits: simulated and live keep separate files", () => {
  const root = fakeRoot();
  const file = (env) => stackSpecs(root, env).find((spec) => spec.name === "alarm").env.WIND_SPEED_ALARM_CONFIG_FILE;
  assert.match(file({}), /wind-speed-alarm-simulated\.json$/);
  assert.match(file({ SAILBOAT_SOURCE: "live" }), /wind-speed-alarm-live\.json$/);
});

test("alarm sound: simulated and live keep separate settings, so silencing one never silences the other", () => {
  const root = fakeRoot();
  const file = (env) => stackSpecs(root, env).find((spec) => spec.name === "alarm").env.ALARM_SOUND_CONFIG_FILE;
  const simulated = file({});
  const live = file({ SAILBOAT_SOURCE: "live" });
  assert.notEqual(simulated, live);
  saveAlarmSoundFile(simulated, true);
  saveAlarmSoundFile(simulated, false);
  assert.equal(loadAlarmSoundFile(live, true), true);
});
