import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import { AudibleAlarms, loadAlarmSoundFile, REPEAT_MS, RETRY_MS, saveAlarmSoundFile, type SoundAlarm } from "../src/audible.ts";
import type { Severity } from "../src/engine.ts";
import { LocalNotifier } from "../src/notifiers.ts";
import { AlarmRunner } from "../src/runner.ts";
import { createApp } from "../src/server.ts";
import { HelperPlayer, toneWav, windowsSoundPlayer, type PlayResult, type ProbeResult } from "../src/sound-player.ts";

const config = parseBoatConfig(JSON.parse(readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8")));
const GOOD: PlayResult = { ok: true, volume: 0.5, muted: false, peak: 0.3 };
const settle = () => new Promise((resolve) => setImmediate(resolve));

function rig(enabled = true) {
  const played: Severity[] = [];
  const player = {
    result: GOOD as PlayResult, probeResult: { ok: true, volume: 0.5, muted: false } as ProbeResult, probes: 0, stops: 0,
    hold: null as Promise<void> | null,
    async play(severity: Severity) { played.push(severity); await this.hold; return this.result; },
    async probe() { this.probes++; return this.probeResult; },
    stop() { this.stops++; },
  };
  let clock = 1_000_000;
  const audible = new AudibleAlarms(player, enabled, () => clock);
  return { audible, player, played, async wait(ms: number) { clock += ms; await audible.tick(); await settle(); } };
}
const bilge = (acknowledged = false): SoundAlarm => ({ id: "bilge-float", severity: "alarm", acknowledged });
const house = (severity: Severity = "warning", acknowledged = false): SoundAlarm => ({ id: "house-soc", severity, acknowledged });

test("an alarm sounds at once, repeats until acknowledged, and then stays silent", async () => {
  const r = rig();
  r.audible.sync([bilge()]);
  await settle();
  assert.deepEqual(r.played, ["alarm"]);
  r.audible.sync([bilge()]);
  await r.wait(REPEAT_MS.alarm - 1);
  assert.equal(r.played.length, 1, "the engine reports the same alarm every second");
  await r.wait(1);
  assert.equal(r.played.length, 2);
  r.audible.sync([bilge(true)]);
  await r.wait(10 * REPEAT_MS.alarm);
  assert.equal(r.played.length, 2);
});

test("a computer clock set back does not hold back the repeat", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000_000 });
  const played: Severity[] = [];
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed);
  const audible = new AudibleAlarms({ play: async (s) => { played.push(s); return GOOD; }, probe: async () => ({ ok: true, volume: 1, muted: false }), stop() {} }, true);
  audible.sync([bilge()]);
  await settle();
  t.mock.timers.setTime(1_000);
  elapsed = REPEAT_MS.alarm;
  await audible.tick();
  assert.equal(played.length, 2);
});

test("a cleared alarm falls silent and a new episode sounds at once", async () => {
  const r = rig();
  r.audible.sync([bilge()]);
  await settle();
  r.audible.sync([]);
  await r.wait(REPEAT_MS.alarm);
  assert.equal(r.played.length, 1);
  r.audible.sync([bilge()]);
  await settle();
  assert.equal(r.played.length, 2);
});

test("the worst unacknowledged alarm decides the tone; a step up or a second alarm sounds at once", async () => {
  const r = rig();
  r.audible.sync([house()]);
  await settle();
  r.audible.sync([house("alarm")]);
  await settle();
  r.audible.sync([house("alarm"), bilge()]);
  await settle();
  assert.deepEqual(r.played, ["warning", "alarm", "alarm"]);
  r.audible.sync([house("warning"), bilge(true)]);
  await r.wait(REPEAT_MS.alarm);
  assert.equal(r.played.length, 3, "only the warning is left, so its slower repeat applies");
  await r.wait(REPEAT_MS.warning);
  assert.equal(r.played.at(-1), "warning");
});

test("an alarm arriving during another tone is not lost and goes before a waiting test", async () => {
  const r = rig();
  let release = () => {};
  r.player.hold = new Promise((resolve) => { release = resolve; });
  r.audible.sync([house()]);
  const testing = r.audible.playTest("warning");
  assert.equal(r.audible.playTest("alarm"), null, "one test at a time");
  r.audible.sync([house(), bilge()]);
  release();
  await testing;
  assert.deepEqual(r.played, ["warning", "alarm", "warning"]);
});

test("nothing heard is reported and tried again soon: no device, muted, zero volume, silent output", async () => {
  const cases: [PlayResult, string, RegExp][] = [
    [{ ok: false, detail: "No sound output was found on this computer." }, "unavailable", /No sound output/],
    [{ ...GOOD, muted: true }, "muted", /muted/],
    [{ ...GOOD, volume: 0 }, "muted", /muted/],
    [{ ...GOOD, peak: 0 }, "ready", /no sound reached/],
  ];
  for (const [result, output, text] of cases) {
    const r = rig();
    r.player.result = result;
    r.audible.sync([bilge()]);
    await settle();
    assert.equal(r.audible.status().output, output);
    assert.match(r.audible.status().failure!, text);
    assert.equal(r.audible.status().last!.ok, false);
    r.player.result = GOOD;
    await r.wait(RETRY_MS);
    assert.equal(r.played.length, 2);
    assert.equal(r.audible.status().failure, null);
  }
});

test("an output that disappears is noticed without an alarm, and a failed tone is not hidden by a good check", async () => {
  const r = rig();
  await r.wait(0);
  assert.equal(r.audible.status().output, "ready");
  r.player.probeResult = { ok: false, detail: "gone" };
  await r.wait(20_000);
  assert.deepEqual([r.audible.status().output, r.audible.status().volumePercent], ["unavailable", null]);
  r.player.probeResult = { ok: true, volume: 0.5, muted: false };
  r.player.result = { ...GOOD, peak: 0 };
  await r.audible.playTest("alarm");
  await r.wait(20_000);
  assert.equal(r.audible.status().output, "ready");
  assert.match(r.audible.status().failure!, /no sound reached/);
});

test("off is silent but can be tested; switching on during an alarm sounds it", async () => {
  const r = rig(false);
  r.audible.sync([bilge()]);
  await r.wait(60_000);
  assert.deepEqual([r.played.length, r.player.probes], [0, 0]);
  await r.audible.playTest("warning");
  await settle();
  assert.deepEqual(r.played, ["warning"]);
  assert.ok(r.player.stops > 0, "no helper is left running while off");
  r.audible.setEnabled(true);
  await settle();
  assert.deepEqual(r.played, ["warning", "alarm"]);
});

test("a player that throws, or a computer without one, never disturbs the alarm rules", async () => {
  const broken = new AudibleAlarms({ play: async () => { throw new Error("boom"); }, probe: async () => { throw new Error("boom"); }, stop() {} }, true);
  const none = new AudibleAlarms(null, true);
  const runner = new AlarmRunner(config, () => {});
  runner.onChange(() => { broken.sync(runner.alarms()); none.sync(runner.alarms()); });
  runner.ingest({ now: 1000, streamReceivedAt: 1000, readings: { [config.signalk.paths.houseSoc]: { value: 0.1, receivedAt: 1000 } } });
  await settle();
  assert.ok(runner.alarms().some((alarm) => alarm.id === "house-soc" && !alarm.acknowledged), "sound never acknowledges");
  assert.match(broken.status().failure!, /boom/);
  assert.equal(none.status().output, "unavailable");
  assert.equal((await none.playTest("alarm"))!.last!.ok, false);
});

test("setting: survives a restart, and an unreadable file uses the default", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "alarm-sound-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "a", "alarm-sound.json");
  assert.equal(loadAlarmSoundFile(file, true), true);
  saveAlarmSoundFile(file, false);
  assert.equal(loadAlarmSoundFile(file, true), false);
  assert.deepEqual(readdirSync(join(dir, "a")), ["alarm-sound.json"]);
  const logged = t.mock.method(console, "error", () => {});
  writeFileSync(file, "{broken");
  assert.equal(loadAlarmSoundFile(file, true), true);
  assert.equal(logged.mock.callCount(), 1);
});

test("tones: valid sound files, different for each severity, without clipping", () => {
  const [alarm, warning] = [toneWav("alarm"), toneWav("warning")];
  for (const wav of [alarm, warning]) {
    assert.equal(wav.toString("ascii", 0, 4) + wav.toString("ascii", 8, 12), "RIFFWAVE");
    assert.equal(wav.readUInt32LE(40), wav.length - 44);
    let peak = 0;
    for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
    assert.ok(peak > 15_000 && peak < 32_767, String(peak));
  }
  assert.notDeepEqual(alarm, warning);
  assert.equal(windowsSoundPlayer("linux"), null);
});

/** A stand-in for the helper process that answers as told. */
function helper(answer: (line: string) => string | null) {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), killed: false, kill() { child.killed = true; return true; } });
  child.stdin.on("data", (chunk: Buffer) => {
    for (const line of chunk.toString().split("\n").filter(Boolean)) {
      const reply = answer(line);
      if (reply !== null) child.stdout.write(reply + "\r\n");
    }
  });
  return child;
}

test("helper: a crash, silence or nonsense is a failure, and the next command starts a new one", async () => {
  const replies: ((line: string) => string | null)[] = [
    (line) => (line.startsWith("load") ? '{"ok":true}' : null),
    (line) => (line.startsWith("load") ? '{"ok":true}' : "nonsense"),
    (line) => (line.startsWith("load") ? '{"ok":true}' : '{"ok":true,"volume":0.4,"muted":false,"peak":0.2}'),
  ];
  const started: ReturnType<typeof helper>[] = [];
  const player = new HelperPlayer(() => {
    const child = helper(replies[Math.min(started.length, 2)]!);
    started.push(child);
    return child as unknown as ChildProcess;
  }, { startMs: 500, commandMs: 60 });
  assert.deepEqual(await player.play("alarm"), { ok: false, detail: "The sound helper did not answer." });
  assert.equal(started[0]!.killed, true);
  assert.match(((await player.probe()) as { detail: string }).detail, /unreadable/);
  assert.equal(started[1]!.killed, true, "a helper that talks nonsense is not kept");
  assert.deepEqual(await player.play("alarm"), { ok: true, volume: 0.4, muted: false, peak: 0.2 });
  assert.equal(started.length, 3);
});

test("helper: a slow start has one time limit, and a helper that takes no more input is replaced", async () => {
  let starts = 0;
  const slow = new HelperPlayer(() => {
    starts++;
    const child = helper(() => null);
    child.stdin.on("data", () => setTimeout(() => child.stdout.write('{"ok":true}\n'), 60));
    return child as unknown as ChildProcess;
  }, { startMs: 100, commandMs: 1_000 });
  assert.deepEqual(await slow.play("alarm"), { ok: false, detail: "The sound helper did not answer." });
  const good = '{"ok":true,"volume":0.4,"muted":false,"peak":0.2}';
  const children: ReturnType<typeof helper>[] = [];
  const player = new HelperPlayer(() => { children.push(helper(() => good)); return children.at(-1) as unknown as ChildProcess; }, { startMs: 500, commandMs: 500 });
  assert.equal((await player.play("alarm")).ok, true);
  children[0]!.stdin.end();
  assert.equal((await player.play("alarm")).ok, false);
  assert.equal(children[0]!.killed, true);
  assert.equal((await player.play("alarm")).ok, true);
  assert.deepEqual([starts, children.length], [1, 2]);
});

test("an unreadable output level still sounds the alarm, but is not reported as confirmed", async () => {
  const r = rig();
  r.player.result = { ok: true, volume: null, muted: null, peak: null };
  r.audible.sync([bilge()]);
  await settle();
  assert.deepEqual(r.played, ["alarm"]);
  const { last, failure, volumePercent } = r.audible.status();
  assert.deepEqual([last!.ok, last!.confirmed, failure, volumePercent], [true, false, null, null]);
});

test("API: status in the app state, checked input, saved before it takes effect", async (t) => {
  const r = rig(false);
  const saved: boolean[] = [];
  const runner = new AlarmRunner(config, () => {});
  const server = createApp({ config, runner, local: new LocalNotifier(), simulated: true, signalkConnected: () => true,
    audible: r.audible, persistAlarmSound: (enabled) => { if (saved.length > 1) throw new Error("disk full"); saved.push(enabled); } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = async (path: string, method: string, body: unknown) => {
    const response = await fetch(base + path, { method, body: JSON.stringify(body) });
    return { status: response.status, body: (await response.json()) as { alarmSound?: { enabled: boolean; last: { ok: boolean } | null } } };
  };
  assert.equal(((await (await fetch(base + "/api/state")).json()) as { alarmSound: { enabled: boolean } }).alarmSound.enabled, false);
  assert.equal((await send("/api/alarm-sound", "PUT", { enabled: "yes" })).status, 400);
  assert.equal((await send("/api/alarm-sound", "PUT", null)).status, 400);
  assert.equal((await send("/api/alarm-sound/test", "POST", { severity: "loud" })).status, 400);
  assert.equal((await send("/api/alarm-sound/test", "POST", { severity: "alarm" })).body.alarmSound!.last!.ok, true);
  assert.equal((await send("/api/alarm-sound", "PUT", { enabled: true })).body.alarmSound!.enabled, true);
  await send("/api/alarm-sound", "PUT", { enabled: true });
  assert.equal((await send("/api/alarm-sound", "PUT", { enabled: false })).status, 500);
  assert.equal(r.audible.status().enabled, true, "a setting that could not be saved is not applied");
  assert.deepEqual(saved, [true, true]);
});
