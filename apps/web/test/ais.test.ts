import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_AIS_LIMITS,
  ageState,
  cpaTcpa,
  evaluateAis,
  formatTcpa,
  sortAisTracks,
  type AisTrack,
} from "../src/ais.ts";

const ownStopped = { latitude: 0, longitude: 0, cogRad: 0, sogMps: 0 };

test("a target closing from the north has a short positive TCPA and a zero CPA", () => {
  const north = 1000 / 6_371_000 * (180 / Math.PI);
  const closing = cpaTcpa(ownStopped, { latitude: north, longitude: 0, cogRad: Math.PI, sogMps: 5 });
  assert.ok(Math.abs(closing.rangeM - 1000) < 1);
  assert.ok(Math.abs(closing.tcpaS! - 200) < 1);
  assert.ok(closing.cpaM < 1);
});

test("a target heading away has a negative TCPA", () => {
  const north = 1000 / 6_371_000 * (180 / Math.PI);
  const opening = cpaTcpa(ownStopped, { latitude: north, longitude: 0, cogRad: 0, sogMps: 5 });
  assert.ok(opening.tcpaS! < 0);
  assert.ok(Math.abs(opening.tcpaS! + 200) < 1);
});

test("the default order is TCPA, then CPA, with diverging targets after", () => {
  const tracks: AisTrack[] = [
    track("far", { converging: true, tcpaS: 800, cpaM: 200, rangeM: 3000 }),
    track("close-later", { converging: true, tcpaS: 100, cpaM: 400, rangeM: 500 }),
    track("close-sooner", { converging: true, tcpaS: 100, cpaM: 50, rangeM: 900 }),
    track("diverging-near", { converging: false, tcpaS: -30, cpaM: 10, rangeM: 2000 }),
    track("diverging-far", { converging: false, tcpaS: -10, cpaM: 80, rangeM: 100 }),
    track("diverging-same-cpa", { converging: false, tcpaS: -80, cpaM: 80, rangeM: 50 }),
  ];
  assert.deepEqual(
    sortAisTracks(tracks).map((item) => item.id),
    ["close-sooner", "close-later", "far", "diverging-near", "diverging-same-cpa", "diverging-far"],
  );
});

test("a target with no update for 3 minutes is stale and is dropped after 10", () => {
  assert.equal(ageState(179, DEFAULT_AIS_LIMITS), "fresh");
  assert.equal(ageState(180, DEFAULT_AIS_LIMITS), "stale");
  assert.equal(ageState(600, DEFAULT_AIS_LIMITS), "drop");
  const now = 1_000_000;
  const listed = evaluateAis(
    [
      { id: "old", latitude: 1, longitude: 1, updatedAt: now - 601_000 },
      { id: "quiet", latitude: 0.01, longitude: 0, cogRad: 0, sogMps: 0, updatedAt: now - 200_000, name: "Quiet" },
    ],
    { latitude: 0, longitude: 0, cogRad: 0, sogMps: 0, fixAt: now },
    DEFAULT_AIS_LIMITS,
    now,
  );
  assert.deepEqual(listed.map((item) => item.id), ["quiet"]);
  assert.equal(listed[0]?.stale, true);
  assert.equal(listed[0]?.approach, "none");
});

test("missing own-ship data leaves CPA and TCPA empty", () => {
  const now = 50_000;
  const [trackOnly] = evaluateAis(
    [{ id: "t", name: "T", latitude: 0.01, longitude: 0.01, cogRad: 0, sogMps: 1, updatedAt: now }],
    {},
    DEFAULT_AIS_LIMITS,
    now,
  );
  assert.equal(trackOnly?.cpaM, null);
  assert.equal(trackOnly?.tcpaS, null);
  assert.equal(trackOnly?.rangeM, null);
});

test("TCPA is mm:ss under an hour and h:mm after", () => {
  assert.equal(formatTcpa(200), "03:20");
  assert.equal(formatTcpa(-90), "-01:30");
  assert.equal(formatTcpa(3600 + 5 * 60), "1:05");
  assert.equal(formatTcpa(null), "--");
});

function track(id: string, fields: Partial<AisTrack>): AisTrack {
  return {
    id,
    label: id,
    rangeM: null,
    bearingRad: null,
    cpaM: null,
    tcpaS: null,
    sogMps: null,
    cogRad: null,
    stale: false,
    converging: false,
    approach: "none",
    ...fields,
  };
}
