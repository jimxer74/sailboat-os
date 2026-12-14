import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classify,
  DEFAULT_GPS_MAX_AGE_S,
  DEFAULT_STREAM_MAX_AGE_S,
  defaultRules,
  fallbackRule,
  isEstimatedSource,
  isUsable,
  matchesPattern,
  QUALITIES,
  ruleFor,
  valueProblem,
} from "../src/index.ts";

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
const sog = { kind: "number" as const, min: 0, max: 30, staleAfterMs: 20_000 };
const reading = (value: unknown, ageMs = 1000, extra: Record<string, unknown> = {}) => ({ value, receivedAt: NOW - ageMs, observedAt: NOW - ageMs, source: "nmea0183.GP", ...extra });

test("the five states and their order", () => {
  assert.deepEqual([...QUALITIES], ["valid", "estimated", "stale", "missing", "invalid"]);
  assert.equal(isUsable("valid"), true);
  assert.equal(isUsable("estimated"), true);
  for (const q of ["stale", "missing", "invalid"] as const) assert.equal(isUsable(q), false);
});

test("valid carries value, times, source and age", () => {
  const e = classify("navigation.speedOverGround", reading(3.2, 1500), NOW, { rule: sog });
  assert.deepEqual(e, { path: "navigation.speedOverGround", value: 3.2, observedAt: NOW - 1500, receivedAt: NOW - 1500, source: "nmea0183.GP", quality: "valid", reason: "ok", ageMs: 1500 });
});

test("missing: nothing received, or a null value. Never 0", () => {
  const none = classify("p", undefined, NOW, { rule: sog });
  assert.equal(none.quality, "missing");
  assert.equal(none.reason, "no-reading");
  assert.equal(none.value, null);
  assert.equal(none.ageMs, null);
  const nul = classify("p", reading(null), NOW, { rule: sog });
  assert.equal(nul.quality, "missing");
  assert.equal(nul.reason, "no-value");
  assert.equal(nul.value, null);
  assert.notEqual(nul.value, 0);
});

test("stale boundary: exactly the limit is valid, one millisecond more is stale, and the value is withheld", () => {
  assert.equal(classify("p", reading(3, 20_000), NOW, { rule: sog }).quality, "valid");
  const old = classify("p", reading(3, 20_001), NOW, { rule: sog });
  assert.equal(old.quality, "stale");
  assert.equal(old.reason, "too-old");
  assert.equal(old.value, null);
  assert.equal(old.ageMs, 20_001);
});

test("stale wins over a bad value, so a stopped feed reads as stale", () => {
  assert.equal(classify("p", reading("bad", 60_000), NOW, { rule: sog }).quality, "stale");
});

test("age is measured from receipt by default and from observation on request, each falling back to the other", () => {
  const skewed = { value: 3, receivedAt: NOW - 1000, observedAt: NOW - 60_000 };
  assert.equal(classify("p", skewed, NOW, { rule: sog }).quality, "valid");
  assert.equal(classify("p", skewed, NOW, { rule: sog, ageFrom: "observed" }).quality, "stale");
  assert.equal(classify("p", { value: 3, observedAt: NOW - 30_000 }, NOW, { rule: sog }).quality, "stale");
  assert.equal(classify("p", { value: 3, receivedAt: NOW - 30_000 }, NOW, { rule: sog, ageFrom: "observed" }).quality, "stale");
});

test("invalid: wrong type, not finite, and the range boundaries", () => {
  assert.equal(classify("p", reading("3"), NOW, { rule: sog }).reason, "wrong-type");
  assert.equal(classify("p", reading(Number.NaN), NOW, { rule: sog }).reason, "not-finite");
  assert.equal(classify("p", reading(Infinity), NOW, { rule: sog }).reason, "not-finite");
  assert.equal(classify("p", reading(0), NOW, { rule: sog }).quality, "valid", "min is inclusive");
  assert.equal(classify("p", reading(30), NOW, { rule: sog }).quality, "valid", "max is inclusive");
  const low = classify("p", reading(-0.01), NOW, { rule: sog });
  assert.equal(low.quality, "invalid");
  assert.equal(low.reason, "out-of-range");
  assert.equal(low.value, -0.01, "the raw value is kept for diagnosis");
  assert.equal(classify("p", reading(30.01), NOW, { rule: sog }).quality, "invalid");
});

test("invalid positions, objects and text", () => {
  const pos = { kind: "position" as const, staleAfterMs: 15_000 };
  assert.equal(classify("p", reading({ latitude: 38.9, longitude: 20.7 }), NOW, { rule: pos }).quality, "valid");
  assert.equal(classify("p", reading({ latitude: 91, longitude: 20.7 }), NOW, { rule: pos }).reason, "out-of-range");
  assert.equal(classify("p", reading({ latitude: 38.9 }), NOW, { rule: pos }).reason, "wrong-type");
  const att = { kind: "object" as const, min: -Math.PI, max: Math.PI, staleAfterMs: 20_000 };
  assert.equal(classify("p", reading({ roll: 0.2, pitch: 0.01, yaw: null }), NOW, { rule: att }).quality, "valid");
  assert.equal(classify("p", reading({ roll: 4 }), NOW, { rule: att }).reason, "out-of-range");
  assert.equal(classify("p", reading({}), NOW, { rule: att }).reason, "wrong-type");
  const text = { kind: "text" as const, staleAfterMs: 120_000 };
  assert.equal(classify("p", reading("auto"), NOW, { rule: text }).quality, "valid");
  assert.equal(classify("p", reading(true), NOW, { rule: text }).quality, "valid");
  assert.equal(classify("p", reading({ a: 1 }), NOW, { rule: text }).reason, "wrong-type");
  assert.equal(valueProblem("any", Number.NaN), "not-finite");
  assert.equal(valueProblem("any", "x"), null);
});

test("future timestamps beyond the clock tolerance are invalid", () => {
  const at = (aheadMs: number) => ({ value: 3, receivedAt: NOW, observedAt: NOW + aheadMs });
  assert.equal(classify("p", at(5000), NOW, { rule: sog }).quality, "valid", "5 s ahead is within the default tolerance");
  const ahead = classify("p", at(5001), NOW, { rule: sog });
  assert.equal(ahead.quality, "invalid");
  assert.equal(ahead.reason, "future-timestamp");
  assert.equal(classify("p", at(1), NOW, { rule: sog, clockToleranceMs: 0 }).quality, "invalid");
});

test("estimated sources: prefix on a dot boundary, default derived-data", () => {
  assert.equal(classify("p", reading(3, 1000, { source: "derived-data" }), NOW, { rule: sog }).quality, "estimated");
  assert.equal(classify("p", reading(3, 1000, { source: "derived-data.tws" }), NOW, { rule: sog }).quality, "estimated");
  assert.equal(classify("p", reading(3, 1000, { source: "derived-datax" }), NOW, { rule: sog }).quality, "valid");
  assert.equal(classify("p", reading(3, 1000, { source: "calc.x" }), NOW, { rule: sog, estimatedSources: ["calc"] }).quality, "estimated");
  assert.equal(isEstimatedSource(null), false);
  assert.equal(classify("p", reading(-1, 1000, { source: "derived-data" }), NOW, { rule: sog }).quality, "invalid", "estimated values are range-checked too");
});

test("the rule table: SI units, stale limits from the boat file, exact before wildcard", () => {
  const rules = defaultRules();
  assert.equal(ruleFor("navigation.position", rules)!.staleAfterMs, DEFAULT_GPS_MAX_AGE_S * 1000);
  assert.equal(ruleFor("navigation.speedOverGround", rules)!.staleAfterMs, DEFAULT_STREAM_MAX_AGE_S * 1000);
  assert.equal(ruleFor("environment.outside.pressure", rules)!.staleAfterMs, 600_000);
  assert.equal(ruleFor("environment.outside.pressure", rules)!.unit, "Pa");
  assert.equal(ruleFor("steering.autopilot.state", rules)!.staleAfterMs, 120_000);
  assert.equal(ruleFor("electrical.batteries.house.voltage", rules)!.path, "electrical.batteries.*.voltage");
  assert.equal(ruleFor("electrical.solar.mppt1.panelPower", rules)!.unit, "W");
  assert.equal(ruleFor("environment.wind.angleApparent", rules)!.unit, "rad");
  assert.equal(ruleFor("something.else", rules), undefined);
  const custom = defaultRules({ gpsMaxAgeS: 10, streamMaxAgeS: 30 });
  assert.equal(ruleFor("navigation.position", custom)!.staleAfterMs, 10_000);
  assert.equal(ruleFor("navigation.headingTrue", custom)!.staleAfterMs, 30_000);
  assert.equal(fallbackRule("x.y").staleAfterMs, 20_000);
  // The fallback accepts any finite value: numbers, text and objects alike.
  for (const value of [292.8, "2026-06-21T09:01:55.000Z", { a: 1 }, true]) {
    assert.equal(classify("x.y", reading(value), NOW, { rule: fallbackRule("x.y") }).quality, "valid");
  }
  // Signed headings are plausible; beyond -π is not.
  const heading = ruleFor("navigation.headingTrue", defaultRules())!;
  assert.equal(classify("h", reading(-0.13), NOW, { rule: heading }).quality, "valid");
  assert.equal(classify("h", reading(-4), NOW, { rule: heading }).reason, "out-of-range");
  const units = new Set(rules.map((r) => r.unit));
  for (const unit of units) assert.ok(["rad", "m/s", "m", "Pa", "K", "V", "A", "W", "ratio", "position", "text", "object"].includes(unit), unit);
  assert.equal(new Set(rules.map((r) => r.path)).size, rules.length, "paths are unique");
  assert.ok(matchesPattern("electrical.solar.*.panelPower", "electrical.solar.a.panelPower"));
  assert.ok(!matchesPattern("electrical.solar.*.panelPower", "electrical.solar.a.b.panelPower"));
});

test("order invalid-first judges the value before age; the default order still reports a stopped feed as stale", () => {
  const rule = { kind: "number" as const, min: 0, max: 10, staleAfterMs: 1000 };
  const old = { value: 99, observedAt: NOW - 5000 };
  assert.equal(classify("p", old, NOW, { rule, ageFrom: "observed" }).quality, "stale");
  assert.equal(classify("p", old, NOW, { rule, ageFrom: "observed", order: "invalid-first" }).quality, "invalid");
  assert.equal(classify("p", { value: 5, observedAt: NOW - 5000 }, NOW, { rule, ageFrom: "observed", order: "invalid-first" }).quality, "stale");
});

test("requireTime: no observation time is missing, a non-finite one is invalid, zero tolerance rejects the future", () => {
  const rule = { kind: "number" as const, staleAfterMs: 1000 };
  const options = { rule, ageFrom: "observed" as const, requireTime: true, clockToleranceMs: 0 };
  assert.deepEqual([classify("p", { value: 1 }, NOW, options).quality, classify("p", { value: 1 }, NOW, options).reason], ["missing", "no-timestamp"]);
  assert.equal(classify("p", { value: 1, observedAt: Number.NaN }, NOW, options).quality, "invalid");
  assert.equal(classify("p", { value: 1, observedAt: NOW + 1 }, NOW, options).reason, "future-timestamp");
  assert.equal(classify("p", { value: 1, observedAt: NOW }, NOW, options).quality, "valid");
  // Without requireTime a reading with no time is still judged on its value.
  assert.equal(classify("p", { value: 1 }, NOW, { rule }).quality, "valid");
});
