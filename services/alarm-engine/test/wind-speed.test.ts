import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import { loadPlayback } from "../../../scripts/playback-feed.mjs";
import { AudibleAlarms } from "../src/audible.ts";
import type { Reading, Severity } from "../src/engine.ts";
import { LocalNotifier } from "../src/notifiers.ts";
import { AlarmRunner, type Notification } from "../src/runner.ts";
import { createApp } from "../src/server.ts";
import { updateMetadata } from "../src/signalk.ts";
import { DEFAULT_WIND_SPEED_CONFIG, loadWindSpeedFile, saveWindSpeedFile, windSpeedConfigSchema, type WindSpeedConfig, type WindSpeedRule } from "../src/wind-speed-config.ts";
import { IDLE_WIND_SPEED_LATCH, stepWindSpeed } from "../src/wind-speed.ts";

const config = parseBoatConfig(JSON.parse(readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8")));
const { aws, tws, houseSoc, position } = config.signalk.paths;
const T0 = 1_800_000_000_000;
const MPS = 1852 / 3600;
/** Example numbers for the tests only. Not limits for any boat. */
const rule: WindSpeedRule = { enabled: true, warnKn: 20, alarmKn: 30, delayS: 10, hysteresisKn: 2 };
const both: WindSpeedConfig = { apparent: rule, true: rule };

/** Feeds the runner once a second. A value of undefined sends nothing, so the last reading ages. */
function boat(settings: WindSpeedConfig = both) {
  const notes: Notification[] = [];
  const runner = new AlarmRunner(config, (note) => notes.push(note));
  runner.setWindSpeed(settings);
  const readings: Record<string, Reading> = {};
  let s = 0;
  const wind = () => runner.alarms().filter((a) => a.id === "aws-high" || a.id === "tws-high").map((a) => a.id + " " + a.severity);
  return {
    runner, wind, notes: () => notes.filter((n) => /^[at]ws-high$/.test(n.id)).map((n) => n.kind + " " + n.id + " " + n.severity),
    run(seconds: number, value: { aws?: unknown; tws?: unknown; soc?: number }) {
      for (let i = 0; i < seconds; i++, s++) {
        const now = T0 + s * 1000;
        const put = (path: string, v: unknown) => { readings[path] = { value: v, receivedAt: now, origin: "stream" }; };
        const mps = (v: unknown) => (typeof v === "number" ? v * MPS : v);
        if ("aws" in value) put(aws, mps(value.aws));
        if ("tws" in value) put(tws, mps(value.tws));
        put(houseSoc, value.soc ?? 0.9);
        put(position, { latitude: 38, longitude: 20 });
        runner.ingest({ now, streamReceivedAt: now, readings });
      }
      return wind();
    },
  };
}

test("nothing is on, and no limit is suggested, until the skipper sets one", () => {
  assert.deepEqual([DEFAULT_WIND_SPEED_CONFIG.apparent.enabled, DEFAULT_WIND_SPEED_CONFIG.apparent.warnKn, DEFAULT_WIND_SPEED_CONFIG.true.alarmKn], [false, null, null]);
  assert.deepEqual(boat(DEFAULT_WIND_SPEED_CONFIG).run(60, { aws: 90, tws: 90 }), []);
  const bad = (change: Partial<WindSpeedRule>) => windSpeedConfigSchema.safeParse({ apparent: { ...rule, ...change }, true: rule }).success;
  assert.equal(bad({}), true);
  assert.equal(bad({ alarmKn: null }), true, "one level is enough");
  for (const change of [{ warnKn: null, alarmKn: null }, { alarmKn: 20 }, { alarmKn: 15 }, { warnKn: 0 }, { alarmKn: 146 }, { warnKn: NaN }, { hysteresisKn: 20 }, { delayS: -1 }]) {
    assert.equal(bad(change), false, JSON.stringify(change));
  }
});

test("crossing: raises exactly at the limit after the whole delay, and one lower reading restarts it", () => {
  const b = boat();
  assert.deepEqual(b.run(60, { aws: 19.9 }), []);
  assert.deepEqual(b.run(10, { aws: 20 }), []);
  assert.deepEqual(b.run(1, { aws: 20 }), ["aws-high warning"]);
  const c = boat();
  c.run(10, { aws: 25 });
  c.run(1, { aws: 19 });
  assert.deepEqual(c.run(10, { aws: 25 }), []);
  assert.deepEqual(c.run(1, { aws: 25 }), ["aws-high warning"]);
  assert.deepEqual(boat({ ...both, apparent: { ...rule, delayS: 0 } }).run(1, { aws: 31 }), ["aws-high alarm"]);
});

test("escalation: an acknowledged warning needs acknowledging again as an alarm, and falling back stays quiet", () => {
  const b = boat();
  b.run(11, { aws: 25 });
  assert.ok(b.runner.acknowledge("aws-high"));
  assert.deepEqual(b.run(11, { aws: 32 }), ["aws-high alarm"]);
  assert.equal(b.runner.alarms()[0]!.acknowledged, false);
  assert.ok(b.runner.acknowledge("aws-high"));
  assert.deepEqual(b.run(60, { aws: 28.5 }), ["aws-high alarm"], "inside the clear margin");
  assert.deepEqual(b.run(11, { aws: 25 }), ["aws-high warning"]);
  assert.equal(b.runner.alarms()[0]!.acknowledged, true);
  assert.deepEqual(b.notes(), ["raised aws-high warning", "raised aws-high alarm"]);
});

test("escalation: after easing to warning, a new rise notifies, sounds and needs a new acknowledgement", async () => {
  for (const acknowledge of [true, false]) {
    const b = boat({ apparent: rule, true: DEFAULT_WIND_SPEED_CONFIG.true });
    const played: Severity[] = [];
    // The clock stands still, so every tone here is an announcement and never a repeat.
    const audible = new AudibleAlarms({ play: async (s) => { played.push(s); return { ok: true, volume: 1, muted: false, peak: 1 }; }, probe: async () => ({ ok: true, volume: 1, muted: false }), stop() {} }, true, () => 0);
    b.runner.onChange(() => audible.sync(b.runner.alarms()));
    const feed = async (seconds: number, kn: number) => { for (let i = 0; i < seconds; i++) { b.run(1, { aws: kn }); await new Promise((r) => setImmediate(r)); } };
    await feed(11, 35);
    if (acknowledge) b.runner.acknowledge("aws-high");
    for (let round = 0; round < 2; round++) {
      const before = [played.length, b.notes().length];
      await feed(11, 25);
      assert.deepEqual(b.wind(), ["aws-high warning"]);
      assert.equal(b.runner.alarms()[0]!.acknowledged, acknowledge, "easing keeps an acknowledgement");
      assert.deepEqual([played.length, b.notes().length], before, "easing is quiet");
      await feed(11, 35);
      assert.deepEqual([b.runner.alarms()[0]!.severity, b.runner.alarms()[0]!.acknowledged], ["alarm", false]);
      assert.equal(b.notes().at(-1), "raised aws-high alarm");
      assert.deepEqual([played.length, b.notes().length, played.at(-1)], [before[0]! + 1, before[1]! + 1, "alarm"]);
      if (acknowledge) b.runner.acknowledge("aws-high");
    }
  }
});

test("recovery: clears only after the whole delay below the margin, and a new rise is a new alarm", () => {
  const b = boat();
  b.run(11, { aws: 25 });
  assert.deepEqual(b.run(60, { aws: 18 }), ["aws-high warning"], "at the margin is not below it");
  b.run(9, { aws: 10 });
  assert.deepEqual(b.run(1, { aws: 19 }), ["aws-high warning"], "a gust restarts the wait");
  assert.deepEqual(b.run(10, { aws: 10 }), ["aws-high warning"]);
  assert.deepEqual(b.run(1, { aws: 10 }), []);
  b.run(11, { aws: 25 });
  assert.deepEqual(b.notes(), ["raised aws-high warning", "cleared aws-high warning", "raised aws-high warning"]);
});

test("recovery: easing slowly from alarm waits at warning for its own whole delay", () => {
  const b = boat();
  b.run(11, { aws: 35 });
  assert.deepEqual(b.run(10, { aws: 25 }), ["aws-high alarm"]);
  assert.deepEqual(b.run(5, { aws: 10 }), ["aws-high warning"], "time below the alarm does not count towards clearing the warning");
  assert.deepEqual(b.run(5, { aws: 10 }), ["aws-high warning"]);
  assert.deepEqual(b.run(1, { aws: 10 }), []);
  const only = boat({ ...both, apparent: { ...rule, warnKn: null } });
  only.run(11, { aws: 35 });
  assert.deepEqual(only.run(11, { aws: 25 }), [], "without a warning level it clears from alarm");
});

test("bad data: missing, stale or invalid wind raises nothing, never clears, and never reads as calm", () => {
  for (const value of [null, "31", NaN, -3, 400, undefined]) {
    const b = boat();
    const feed = value === undefined ? {} : { aws: value };
    b.run(30, feed);
    assert.deepEqual(b.wind(), [], String(value));
    assert.equal(b.runner.windSpeedStatus().apparent.windKn, null);
    b.run(11, { aws: 35 });
    b.run(60, feed);
    assert.deepEqual(b.wind(), ["aws-high alarm"], String(value));
    const alarm = b.runner.alarms().find((a) => a.id === "aws-high")!;
    assert.match(alarm.message, /cannot re-check\. Last 35\.0 kn\.$/);
    const status = b.runner.windSpeedStatus().apparent;
    assert.deepEqual([status.held, status.windKn, status.severity], [true, null, "alarm"]);
    b.run(10, { aws: 5 });
    assert.deepEqual(b.wind(), ["aws-high alarm"], "good data must also last before it clears");
    assert.deepEqual(b.run(1, { aws: 5 }), []);
  }
});

test("bad data: a silent instrument cannot run out the delay on one old reading", () => {
  const b = boat();
  b.run(5, { aws: 40 });
  assert.deepEqual(b.run(60, {}), []);
  assert.equal(b.runner.windSpeedStatus().apparent.quality, "stale");
});

const lostOf = (b: ReturnType<typeof boat>) => b.runner.alarms().filter((a) => a.id.endsWith("-lost")).map((a) => a.id + " " + a.severity);
const apparentOnly: WindSpeedConfig = { apparent: rule, true: DEFAULT_WIND_SPEED_CONFIG.true };

test("lost wind: missing, stale or invalid data raises its own alarm at the data age limit, only for a rule that is on", () => {
  for (const value of [null, "31", NaN, -3, 400, undefined]) {
    const b = boat(apparentOnly);
    b.run(5, { aws: 10 });
    const feed = value === undefined ? {} : { aws: value };
    b.run(20, feed);
    assert.deepEqual(lostOf(b), [], String(value));
    b.run(1, feed);
    assert.deepEqual(lostOf(b), ["aws-lost alarm"], String(value));
    assert.match(b.runner.alarms().find((a) => a.id === "aws-lost")!.message, /^Apparent wind speed is (missing|stale|invalid)\. The apparent wind speed alarm cannot work\.$/);
    assert.equal(b.runner.windSpeedStatus().apparent.lost, true);
  }
  const never = boat(apparentOnly);
  never.run(20, {});
  assert.deepEqual(lostOf(never), []);
  never.run(1, {});
  assert.deepEqual(lostOf(never), ["aws-lost alarm"], "an instrument that was never heard also counts");
  const off = boat(DEFAULT_WIND_SPEED_CONFIG);
  off.run(60, {});
  assert.deepEqual(lostOf(off), []);
});

test("lost wind: clears once usable wind has lasted, and one good reading then silence is not a recovery", () => {
  const b = boat(apparentOnly);
  b.run(30, {});
  assert.ok(b.runner.acknowledge("aws-lost"));
  b.run(1, { aws: 10 });
  assert.match(b.runner.alarms()[0]!.message, /is back\. Checking that it lasts\.$/);
  b.run(60, {});
  assert.deepEqual([lostOf(b), b.runner.alarms()[0]!.acknowledged], [["aws-lost alarm"], true]);
  b.run(10, { aws: 10 });
  assert.deepEqual(lostOf(b), ["aws-lost alarm"]);
  b.run(1, { aws: 10 });
  assert.deepEqual(b.runner.alarms(), []);
});

test("lost wind: data that keeps dropping out raises, a single bad reading does not", () => {
  const b = boat(apparentOnly);
  for (let i = 0; i < 6; i++) { b.run(4, { aws: 40 }); b.run(1, { aws: null }); }
  assert.deepEqual([b.wind(), lostOf(b)], [[], ["aws-lost alarm"]], "the wind alarm can never finish its delay, so it says so");
  for (const delayS of [0, 10, 600]) {
    const once = boat({ ...apparentOnly, apparent: { ...rule, delayS } });
    once.run(5, { aws: 10 });
    once.run(1, { aws: null });
    for (let i = 0; i < 60; i++) { once.run(1, { aws: 10 }); assert.deepEqual(lostOf(once), [], delayS + " s delay"); }
  }
});

test("lost wind: a held wind alarm stays beside it, each acknowledged separately, and new limits do not hide it", () => {
  const b = boat(apparentOnly);
  b.run(11, { aws: 35 });
  assert.ok(b.runner.acknowledge("aws-high"));
  b.run(30, {});
  assert.deepEqual(b.runner.alarms().map((a) => a.id + " " + a.acknowledged), ["aws-high true", "aws-lost false"]);
  b.runner.acknowledge("aws-lost");
  b.runner.setWindSpeed({ ...apparentOnly, apparent: { ...rule, alarmKn: 40 } });
  assert.deepEqual(b.runner.alarms().map((a) => a.id + " " + a.acknowledged), ["aws-lost true"]);
  b.runner.setWindSpeed(DEFAULT_WIND_SPEED_CONFIG);
  assert.deepEqual(b.runner.alarms(), [], "switching the rule off ends it");
});

test("clocks: a sender's wrong clock does not blind the alarm, and a clock set back only restarts the wait", () => {
  const step = (at: number, latch = IDLE_WIND_SPEED_LATCH, observedAt = at) => stepWindSpeed({
    kind: "true", rule, config, now: at, latch, reading: { value: 40 * MPS, receivedAt: at, observedAt, origin: "stream" } });
  const ahead = step(T0 + 10_000, step(T0, undefined, T0 + 9e9).latch, T0 + 9e9);
  assert.equal(ahead.alarm?.severity, "alarm");
  const future = stepWindSpeed({ kind: "true", rule, config, now: T0 - 3_600_000, latch: IDLE_WIND_SPEED_LATCH, reading: { value: 5, receivedAt: T0, origin: "stream" } });
  assert.deepEqual([future.status.windKn, future.status.quality], [null, "invalid"], "a reading from before the clock was set back is not current");
  const back = step(T0 - 3_600_000, step(T0).latch);
  assert.equal(back.alarm, null);
  assert.equal(step(T0 - 3_590_000, back.latch).alarm?.severity, "alarm");
});

test("simultaneous: apparent, true and battery alarms stand and are acknowledged separately", () => {
  const b = boat();
  b.run(11, { aws: 35, tws: 25, soc: 0.1 });
  assert.deepEqual(b.runner.alarms().map((a) => a.id + " " + a.severity), ["house-soc alarm", "aws-high alarm", "tws-high warning"]);
  b.runner.acknowledge("aws-high");
  assert.deepEqual(b.runner.alarms().map((a) => a.acknowledged), [false, true, false]);
  assert.deepEqual(b.run(11, { aws: 5, tws: 25, soc: 0.1 }), ["tws-high warning"]);
});

test("settings: changing one rule keeps the other's active alarm and acknowledgement", () => {
  const b = boat();
  b.run(11, { aws: 35, tws: 35 });
  b.runner.acknowledge("aws-high");
  b.runner.setWindSpeed({ apparent: { ...rule }, true: { ...rule, enabled: false } });
  assert.deepEqual(b.wind(), ["aws-high alarm"]);
  assert.equal(b.runner.alarms()[0]!.acknowledged, true);
});

test("settings file: kept across a restart; a damaged file switches off and is reported", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wind-speed-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "sub", "wind.json");
  assert.deepEqual(loadWindSpeedFile(file), { config: DEFAULT_WIND_SPEED_CONFIG, problem: false });
  saveWindSpeedFile(file, both);
  assert.deepEqual(loadWindSpeedFile(file), { config: both, problem: false });
  assert.deepEqual(readdirSync(join(dir, "sub")), ["wind.json"]);
  t.mock.method(console, "error", () => {});
  for (const text of ["{", JSON.stringify({ apparent: { ...rule, warnKn: null, alarmKn: null }, true: rule })]) {
    writeFileSync(file, text);
    assert.deepEqual(loadWindSpeedFile(file), { config: DEFAULT_WIND_SPEED_CONFIG, problem: true });
  }
});

test("API: refuses an alarm without limits, saves before applying, and reports status", async (t) => {
  const runner = new AlarmRunner(config, () => {});
  let fail = false;
  const server = createApp({ config, runner, local: new LocalNotifier(), simulated: true, signalkConnected: () => true, windSpeedProblem: () => true,
    persistWindSpeed: () => { if (fail) throw new Error("disk full"); } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/wind-speed-alarm`;
  const put = (body: unknown) => fetch(base, { method: "PUT", body: JSON.stringify(body) });
  const empty = await put({ apparent: { ...rule, warnKn: null, alarmKn: null }, true: rule });
  assert.equal(empty.status, 400);
  assert.match(((await empty.json()) as { error: string }).error, /Set a warning or alarm/);
  assert.equal((await put(null)).status, 400);
  assert.equal((await put(both)).status, 200);
  assert.deepEqual(await (await fetch(base)).json(), both);
  fail = true;
  assert.equal((await put(DEFAULT_WIND_SPEED_CONFIG)).status, 500);
  assert.deepEqual(runner.windSpeedConfig, both);
  const status = (await (await fetch(base + "/status")).json()) as { apparent: { quality: string; windKn: null }; settingsProblem: boolean };
  assert.deepEqual([status.apparent.quality, status.apparent.windKn, status.settingsProblem], ["missing", null, true]);
});

test("playback: the simulated boat's wind raises and clears as its own numbers say", () => {
  const playback = loadPlayback(new URL("../../../deploy/signalk/hr38.log", import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1"));
  const limits: WindSpeedRule = { enabled: true, warnKn: 11, alarmKn: 12.5, delayS: 3, hysteresisKn: 1 };
  const notes: Notification[] = [];
  const runner = new AlarmRunner(config, (note) => notes.push(note));
  runner.setWindSpeed({ apparent: { ...DEFAULT_WIND_SPEED_CONFIG.apparent }, true: limits });
  const readings: Record<string, Reading> = {};
  const wind: { s: number; kn: number }[] = [];
  for (const event of playback.events as { offsetMs: number; rest: string }[]) {
    const json = event.rest.slice(event.rest.indexOf("{"));
    if (!json.startsWith("{") || !event.rest.includes("vessels.self")) continue;
    const now = T0 + event.offsetMs;
    for (const update of (JSON.parse(json) as { updates: { values?: { path: string; value: unknown }[] }[] }).updates) {
      for (const { path, value } of update.values ?? []) {
        readings[path] = { value, origin: "stream", ...updateMetadata({}, now) };
        if (path === tws) wind.push({ s: event.offsetMs / 1000, kn: (value as number) / MPS });
      }
    }
    runner.ingest({ now, streamReceivedAt: now, readings });
  }
  const mine = notes.filter((note) => note.id === "tws-high");
  assert.ok(wind.length > 100 && mine.length > 4, `${wind.length} readings, ${mine.length} notices`);
  assert.ok(mine.some((n) => n.kind === "raised" && n.severity === "warning") && mine.some((n) => n.severity === "alarm") && mine.some((n) => n.kind === "cleared"));
  for (const note of mine) {
    const at = (Date.parse(note.at) - T0) / 1000;
    const recent = wind.filter((w) => w.s >= at - limits.delayS && w.s <= at).map((w) => w.kn);
    const limit = note.severity === "alarm" ? limits.alarmKn! : limits.warnKn!;
    if (note.kind === "raised") assert.ok(Math.min(...recent) >= limit - .001, `${note.severity} at ${at}: ${recent}`);
    else assert.ok(Math.max(...recent) < limits.warnKn! - limits.hysteresisKn + .001, `cleared at ${at}: ${recent}`);
  }
});
