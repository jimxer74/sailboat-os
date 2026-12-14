import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, movedBeyond, Sampler, type LiveReading } from "../src/sampler.ts";
import type { PathRule } from "../src/config.ts";

const rule = (over: Partial<PathRule> = {}): PathRule => ({
  path: "navigation.speedOverGround", kind: "number", group: "navigation", intervalS: 5, deadband: 0.1, heartbeatS: 60, staleAfterS: 20, ...over,
});
const OPTS = { estimatedSources: ["derived-data"], clockToleranceMs: 5000 };
const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);
const at = (s: number) => T0 + s * 1000;
const reading = (value: unknown, s: number, source = "nmea.GP"): LiveReading => ({ value, source, observedAt: at(s), receivedAt: at(s) });

test("first tick with no data stores a missing row and opens a gap, never a zero", () => {
  const sampler = new Sampler([rule()], OPTS);
  const out = sampler.step(at(0), new Map(), true);
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].quality, "missing");
  assert.equal(out.rows[0].value, null);
  assert.deepEqual(out.gaps.map((g) => g.op), ["open"]);
});

test("interval and deadband: small moves are not stored, a real move after the interval is", () => {
  const sampler = new Sampler([rule()], OPTS);
  const readings = new Map<string, LiveReading>();
  readings.set("navigation.speedOverGround", reading(2.0, 0));
  assert.equal(sampler.step(at(0), readings, true).rows.length, 1);
  readings.set("navigation.speedOverGround", reading(2.5, 2));
  assert.equal(sampler.step(at(2), readings, true).rows.length, 0, "inside the interval");
  readings.set("navigation.speedOverGround", reading(2.05, 6));
  assert.equal(sampler.step(at(6), readings, true).rows.length, 0, "inside the deadband");
  readings.set("navigation.speedOverGround", reading(2.3, 7));
  const out = sampler.step(at(7), readings, true);
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].value, 2.3);
  assert.equal(out.rows[0].observedAt, at(7));
  assert.equal(out.rows[0].receivedAt, at(7));
  assert.equal(out.rows[0].source, "nmea.GP");
});

test("an unchanged value is stored again at the heartbeat, so unchanged differs from silent", () => {
  const sampler = new Sampler([rule({ heartbeatS: 30 })], OPTS);
  const readings = new Map<string, LiveReading>();
  let stored = 0;
  for (let s = 0; s <= 61; s++) {
    readings.set("navigation.speedOverGround", reading(2.0, s));
    stored += sampler.step(at(s), readings, true).rows.length;
  }
  assert.equal(stored, 3, "t=0, t=30, t=60");
});

test("no new delta means no new row even when the heartbeat is due, then the path goes stale", () => {
  const sampler = new Sampler([rule({ heartbeatS: 10, staleAfterS: 20 })], OPTS);
  const readings = new Map([["navigation.speedOverGround", reading(2.0, 0)]]);
  sampler.step(at(0), readings, true);
  assert.equal(sampler.step(at(15), readings, true).rows.length, 0);
  const out = sampler.step(at(21), readings, true);
  assert.equal(out.rows[0].quality, "stale");
  assert.equal(out.rows[0].value, null);
  assert.deepEqual(out.gaps, [{ op: "open", key: "navigation.speedOverGround", path: "navigation.speedOverGround", start: at(21), reason: "stale" }]);
  readings.set("navigation.speedOverGround", reading(2.0, 30));
  const back = sampler.step(at(30), readings, true);
  assert.equal(back.rows[0].quality, "valid");
  assert.deepEqual(back.gaps, [{ op: "close", key: "navigation.speedOverGround", end: at(30) }]);
});

test("quality states: invalid, estimated, future timestamps and null", () => {
  const r = rule();
  const now = at(10);
  assert.equal(classify(undefined, r, now, OPTS), "missing");
  assert.equal(classify({ value: null, observedAt: now, receivedAt: now }, r, now, OPTS), "missing");
  assert.equal(classify({ value: Number.NaN, observedAt: now, receivedAt: now }, r, now, OPTS), "invalid");
  assert.equal(classify({ value: "12", observedAt: now, receivedAt: now }, r, now, OPTS), "invalid");
  assert.equal(classify({ value: 3, observedAt: now + 60_000, receivedAt: now }, r, now, OPTS), "invalid");
  assert.equal(classify({ value: 3, source: "derived-data.x", observedAt: now, receivedAt: now }, r, now, OPTS), "estimated");
  assert.equal(classify({ value: 3, source: "derived-dataX", observedAt: now, receivedAt: now }, r, now, OPTS), "valid");
  assert.equal(classify({ value: 3, observedAt: null, receivedAt: now - 25_000 }, r, now, OPTS), "stale");
  const pos = rule({ path: "navigation.position", kind: "position" });
  assert.equal(classify({ value: { latitude: 95, longitude: 20 }, observedAt: now, receivedAt: now }, pos, now, OPTS), "invalid");
  assert.equal(classify({ value: { latitude: 38.9, longitude: 20.7 }, observedAt: now, receivedAt: now }, pos, now, OPTS), "valid");
  const att = rule({ path: "navigation.attitude", kind: "object" });
  assert.equal(classify({ value: { roll: 0.1, pitch: 0 }, observedAt: now, receivedAt: now }, att, now, OPTS), "valid");
  assert.equal(classify({ value: { roll: "x" }, observedAt: now, receivedAt: now }, att, now, OPTS), "invalid");
  const text = rule({ path: "steering.autopilot.state", kind: "text" });
  assert.equal(classify({ value: "auto", observedAt: now, receivedAt: now }, text, now, OPTS), "valid");
});

test("invalid values keep their raw value and open an invalid gap", () => {
  const sampler = new Sampler([rule()], OPTS);
  const out = sampler.step(at(0), new Map([["navigation.speedOverGround", reading("fast", 0)]]), true);
  assert.equal(out.rows[0].quality, "invalid");
  assert.equal(out.rows[0].value, "fast");
  assert.equal(out.gaps[0].op === "open" && out.gaps[0].reason, "invalid");
});

test("deadband by kind: metres for positions, any field for objects, change for text", () => {
  const a = { latitude: 38.9, longitude: 20.7 };
  const b = { latitude: 38.90001, longitude: 20.7 };
  assert.equal(movedBeyond("position", 2, a, b), false, "about 1.1 m");
  assert.equal(movedBeyond("position", 1, a, b), true);
  assert.equal(movedBeyond("object", 0.01, { roll: 0.1, pitch: 0 }, { roll: 0.105, pitch: 0 }), false);
  assert.equal(movedBeyond("object", 0.01, { roll: 0.1, pitch: 0 }, { roll: 0.12, pitch: 0 }), true);
  assert.equal(movedBeyond("text", 1, "auto", "auto"), false);
  assert.equal(movedBeyond("text", 1, "auto", "standby"), true);
});

test("a source change is stored even inside the deadband", () => {
  const sampler = new Sampler([rule()], OPTS);
  const readings = new Map([["navigation.speedOverGround", reading(2.0, 0, "a")]]);
  sampler.step(at(0), readings, true);
  readings.set("navigation.speedOverGround", reading(2.0, 6, "b"));
  assert.equal(sampler.step(at(6), readings, true).rows[0].source, "b");
});

test("wildcard rules track each matching path separately", () => {
  const sampler = new Sampler([rule({ path: "electrical.solar.*.panelPower", deadband: 5, intervalS: 1 })], OPTS);
  assert.equal(sampler.step(at(0), new Map(), true).rows.length, 0, "nothing until a matching path appears");
  const readings = new Map([
    ["electrical.solar.mppt1.panelPower", reading(120, 1)],
    ["electrical.solar.mppt2.panelPower", reading(80, 1)],
    ["electrical.solar.mppt1.panelCurrent", reading(9, 1)],
  ]);
  const out = sampler.step(at(1), readings, true);
  assert.deepEqual(out.rows.map((r) => r.path).sort(), ["electrical.solar.mppt1.panelPower", "electrical.solar.mppt2.panelPower"]);
});

test("a Signal K disconnect opens a global gap and reconnecting closes it", () => {
  const sampler = new Sampler([rule()], OPTS);
  sampler.step(at(0), new Map(), true);
  const down = sampler.step(at(1), new Map(), false);
  assert.deepEqual(down.gaps, [{ op: "open", key: "*", path: null, start: at(1), reason: "signalk-disconnected" }]);
  const up = sampler.step(at(9), new Map(), true);
  assert.deepEqual(up.gaps, [{ op: "close", key: "*", end: at(9) }]);
  assert.equal(sampler.closeAll(at(10)).length, 1, "the missing path gap");
});
