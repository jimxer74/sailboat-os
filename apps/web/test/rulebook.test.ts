import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classify,
  DEFAULT_AIS_DROP_S,
  DEFAULT_AIS_STALE_S,
  DEFAULT_GPS_MAX_AGE_S,
  DEFAULT_STREAM_MAX_AGE_S,
  GPS_STALE_MS,
  PRESSURE_STALE_MS,
  STREAM_STALE_MS,
  ruleFor,
  defaultRules,
} from "@sailboat/data-quality";
import { defaultLayout } from "@sailboat/layout";
import { DEFAULT_AIS_LIMITS } from "../src/ais.ts";
import { HEADER_POSITION_STALE_MS, HEADER_STALE_MS, headerPosition, readNumber } from "../src/header-status.ts";
import { classifyNumber, DEFAULT_HELM_LOAD_CONFIG } from "../src/helm-load.ts";
import { POSITION_STALE_MS, positionStale } from "../src/map-logic.ts";
import { DEFAULT_OBSERVER_CONFIG } from "../src/watchkeeper-observer.ts";
import { OWN_FIX_MAX_AGE_MS } from "../src/watchkeeper-view.ts";

test("one rulebook: the web app's limits are the shared package's limits", () => {
  assert.equal(HEADER_STALE_MS, STREAM_STALE_MS);
  assert.equal(STREAM_STALE_MS, 20_000);
  assert.equal(HEADER_POSITION_STALE_MS, GPS_STALE_MS);
  assert.equal(POSITION_STALE_MS, GPS_STALE_MS);
  assert.equal(OWN_FIX_MAX_AGE_MS, GPS_STALE_MS);
  assert.equal(GPS_STALE_MS, 15_000);
  assert.equal(DEFAULT_AIS_LIMITS.staleAfterS, DEFAULT_AIS_STALE_S);
  assert.equal(DEFAULT_AIS_LIMITS.dropAfterS, DEFAULT_AIS_DROP_S);
  assert.equal(DEFAULT_OBSERVER_CONFIG.windMaxAgeMs, STREAM_STALE_MS);
  assert.equal(DEFAULT_HELM_LOAD_CONFIG.staleAfterMs, STREAM_STALE_MS);
  assert.equal(ruleFor("environment.outside.pressure", defaultRules())!.staleAfterMs, PRESSURE_STALE_MS);
  assert.equal(PRESSURE_STALE_MS, 600_000);
});

test("display staleness is 20 s for streams and 15 s for the position", () => {
  const now = 1_000_000;
  assert.equal(readNumber({ value: 3, at: now - 19_000 }, now), 3, "19 s old is still fresh");
  assert.equal(readNumber({ value: 3, at: now - 20_000 }, now), 3, "exactly 20 s is still fresh");
  assert.equal(readNumber({ value: 3, at: now - 20_001 }, now), null, "past 20 s is stale");
  const fix = { value: { latitude: 38.95, longitude: 20.75 }, at: now - 16_000 };
  assert.equal(headerPosition(fix, now).stale, true, "a 16 s old fix is stale");
  assert.equal(headerPosition({ ...fix, at: now - 15_000 }, now).stale, false);
  assert.equal(positionStale(now - 15_000, now), false);
  assert.equal(positionStale(now - 15_001, now), true);
});

test("default layout bindings follow the shared limits: position 15 s, everything else 20 s", () => {
  const bindings = defaultLayout().pages.flatMap((page) => page.rows.flatMap((row) => row.widgets.flatMap((widget) => widget.bindings ?? [])));
  assert.ok(bindings.length > 0);
  for (const binding of bindings) {
    const position = binding.paths.includes("navigation.position");
    assert.equal(binding.staleAfterS, position ? DEFAULT_GPS_MAX_AGE_S : DEFAULT_STREAM_MAX_AGE_S, binding.paths.join(","));
  }
});

test("helm-load classifyNumber is the shared classifier with the invalid-first order, and keeps its contract", () => {
  const T0 = 5_000_000;
  const cases: Array<[unknown, number | null | undefined, number, { min: number; max: number }?]> = [
    [null, T0, 5000],
    [undefined, undefined, 5000],
    [1, null, 5000],
    [Number.NaN, T0, 5000],
    ["1", T0, 5000],
    [1, Number.NaN, 5000],
    [1, T0 - 10_000, 5000],
    [99, T0 - 10_000, 5000, { min: 0, max: 50 }],
    [99, T0, 5000, { min: 0, max: 50 }],
    [1, T0 + 1, 5000],
    [1, T0 - 5000, 5000],
    [0, T0, 5000, { min: 0, max: 50 }],
  ];
  const expected = ["missing", "missing", "missing", "invalid", "invalid", "invalid", "stale", "invalid", "invalid", "invalid", "valid", "valid"];
  cases.forEach(([raw, at, max, range], i) => {
    const result = classifyNumber(raw, at, T0, max, range);
    assert.equal(result.quality, expected[i], "case " + i);
    const shared = classify("x", { value: raw, observedAt: at }, T0, {
      rule: { kind: "number", min: range?.min, max: range?.max, staleAfterMs: max },
      ageFrom: "observed", order: "invalid-first", requireTime: true, clockToleranceMs: 0,
    });
    assert.equal(shared.quality, result.quality, "shared classifier, case " + i);
  });
  // Zero is a value, never a stand-in for missing.
  assert.deepEqual(classifyNumber(0, T0, T0, 5000), { quality: "valid", value: 0, ageMs: 0 });
  assert.equal(classifyNumber(null, T0, T0, 5000).value, null);
});
