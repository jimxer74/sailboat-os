import assert from "node:assert/strict";
import { test } from "node:test";
import type { Evidence, InstrumentId } from "../src/evidence.js";
import { DEFAULT_POINTS, movePoint, parsePoints, readPoint, togglePoint } from "../src/header.js";

const NOW = 1_000_000_000;
const show = (id: InstrumentId, value: number, ageMs = 0) => readPoint({ now: NOW, instruments: { [id]: { value, observedAt: NOW - ageMs } } } as unknown as Evidence, id, 60_000);

test("a saved choice is restored, and damaged or missing storage gives the default", () => {
  assert.deepEqual(parsePoints('["sog","depth"]'), ["sog", "depth"]);
  assert.deepEqual(parsePoints("[]"), []);
  assert.deepEqual(parsePoints('["sog","sog","radar",7]'), ["sog"]);
  for (const raw of [null, "", "{", "7", "{}", "null"]) assert.deepEqual(parsePoints(raw), [...DEFAULT_POINTS]);
});

test("readings can be added, removed and moved", () => {
  assert.deepEqual(togglePoint(["aws"], "depth"), ["aws", "depth"]);
  assert.deepEqual(togglePoint(["aws", "depth"], "aws"), ["depth"]);
  assert.deepEqual(movePoint(["aws", "depth", "sog"], "sog", -1), ["aws", "sog", "depth"]);
  assert.deepEqual(movePoint(["aws", "depth"], "aws", -1), ["aws", "depth"]);
});

test("values are written with their unit and direction", () => {
  assert.equal(show("aws", 11.6), "12 kn");
  assert.equal(show("depth", 6.24), "6.2 m");
  assert.equal(show("depth", 0), "0.0 m");
  assert.equal(show("houseCurrent", 14.2), "+14 A");
  assert.equal(show("houseCurrent", -7), "-7 A");
  assert.equal(show("awa", -35), "35° port");
  assert.equal(show("heading", 359.8), "0°");
});

test("old, missing or impossible readings are never shown", () => {
  assert.equal(show("depth", 6, 60_001), null);
  assert.equal(show("depth", 6, 60_000), "6.0 m");
  assert.equal(show("depth", 6, -60_000), null);
  assert.equal(show("houseSoc", 101), null);
  assert.equal(show("aws", Number.NaN), null);
  assert.equal(readPoint({ now: NOW, instruments: { depth: null } } as unknown as Evidence, "depth", 60_000), null);
});
