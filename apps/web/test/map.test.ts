import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { evaluateAis } from "../src/ais.ts";
import {
  aisForMap,
  mapLiveUpdate,
  mapUsesFullRow,
  offsetMeters,
  positionStale,
  shouldReturnToFollow,
  vectorEnd,
  zoomForNauticalMiles,
} from "../src/map-logic.ts";
import { readMapSettings, writeMapSettings } from "../src/map-settings.ts";

test("a phone gives the map the whole row", () => {
  assert.equal(mapUsesFullRow(390), true);
  assert.equal(mapUsesFullRow(639), true);
  assert.equal(mapUsesFullRow(640), false);
  assert.equal(mapUsesFullRow(1440), false);
});

test("a live update while the map is being panned does not resize or move the camera", () => {
  const panning = mapLiveUpdate({ following: true, gestureActive: true, width: 400, height: 300, seenWidth: 390, seenHeight: 280 });
  assert.deepEqual(panning, { resize: false, moveCamera: false, following: false });
  const watching = mapLiveUpdate({ following: true, gestureActive: false, width: 400, height: 300, seenWidth: 400, seenHeight: 300 });
  assert.deepEqual(watching, { resize: false, moveCamera: true, following: true });
  const grown = mapLiveUpdate({ following: false, gestureActive: false, width: 500, height: 320, seenWidth: 400, seenHeight: 300 });
  assert.equal(grown.resize, true);
  assert.equal(grown.moveCamera, false);
  assert.equal(grown.following, false);
  const hidden = mapLiveUpdate({ following: true, gestureActive: false, width: 0, height: 0, seenWidth: 0, seenHeight: 0 });
  assert.equal(hidden.resize, false);
  assert.equal(hidden.moveCamera, true);
});

test("dragstart pauses follow and does not call map.stop", () => {
  const source = readFileSync(new URL("../src/map-view.ts", import.meta.url), "utf8");
  const dragstart = source.match(/map\.on\("dragstart", \(\) => ([^;]+);/);
  assert.ok(dragstart);
  assert.match(dragstart[1] ?? "", /pauseFollow\(handle\)/);
  assert.equal((dragstart[1] ?? "").includes(".stop("), false);
  for (const name of ["rotatestart", "zoomstart", "touchstart"]) {
    const block = source.match(new RegExp(`map\\.on\\("${name}",[\\s\\S]*?\\n  \\}\\);`));
    if (!block) continue;
    assert.equal(block[0].includes(".stop("), false, name);
  }
  assert.equal(source.includes("map.stop("), false);
  assert.match(source, /handle\.map\.jumpTo\(camera\)/);
});

test("follow returns after the idle interval and not while already following", () => {
  assert.equal(shouldReturnToFollow(false, 1_000, 31_000, 30), true);
  assert.equal(shouldReturnToFollow(false, 1_000, 30_000, 30), false);
  assert.equal(shouldReturnToFollow(true, 1_000, 90_000, 30), false);
});

test("a six minute vector ends north of a stopped-course boat", () => {
  const end = vectorEnd(38.955, 20.735, 0, 1, 6);
  const north = offsetMeters(38.955, 20.735, 360, 0);
  assert.ok(Math.abs(end.latitude - north.latitude) < 1e-9);
  assert.ok(Math.abs(end.longitude - north.longitude) < 1e-6);
  assert.ok(end.latitude > 38.955);
});

test("a fix older than 15 seconds is stale", () => {
  assert.equal(positionStale(undefined, 20_000), true);
  assert.equal(positionStale(1_000, 17_000), true);
  assert.equal(positionStale(1_000, 16_000), false);
});

test("the map draws AIS from the shared CPA module", () => {
  const now = 1_000_000;
  const own = { latitude: 38.955, longitude: 20.735, cogRad: 0, sogMps: 0.2, fixAt: now };
  const contacts = [
    {
      id: "close",
      name: "Aegean Star",
      mmsi: "240111222",
      latitude: 38.95,
      longitude: 20.735,
      cogRad: 0,
      sogMps: 3,
      updatedAt: now,
    },
  ];
  const limits = { cpaWarnNm: 1, cpaAlarmNm: 0.5, tcpaWarnS: 1200, tcpaAlarmS: 600, staleAfterS: 180, dropAfterS: 600 };
  const drawn = aisForMap(contacts, own, limits, now);
  const direct = evaluateAis(contacts, own, limits, now);
  assert.deepEqual(drawn.tracks, direct);
  assert.equal(drawn.tracks[0]?.approach === "warn" || drawn.tracks[0]?.approach === "alarm", true);
  const stale = aisForMap([{ ...contacts[0], updatedAt: now - 200_000 }], own, limits, now);
  assert.equal(stale.tracks[0]?.stale, true);
  assert.equal(stale.tracks[0]?.approach, "none");
  const dropped = aisForMap([{ ...contacts[0], updatedAt: now - 700_000 }], own, limits, now);
  assert.equal(dropped.tracks.length, 0);
});

test("zoom presets cover half a mile, two miles, and eight miles", () => {
  const close = zoomForNauticalMiles(800, 38.95, 0.5);
  const mid = zoomForNauticalMiles(800, 38.95, 2);
  const wide = zoomForNauticalMiles(800, 38.95, 8);
  assert.ok(close > mid && mid > wide);
});

test("map settings stay on the device and ignore junk", () => {
  const store = new Map<string, string>();
  writeMapSettings("phone", { vectorMinutes: 10, followOffset: 0.7, idleReturnS: 45, orientation: "course", trackHours: 4 }, (key, value) => store.set(key, value));
  const read = readMapSettings("phone", (key) => store.get(key) ?? null);
  assert.equal(read.orientation, "course");
  assert.equal(read.vectorMinutes, 10);
  store.set("sailboat-map:laptop", "nope");
  assert.equal(readMapSettings("laptop", (key) => store.get(key) ?? null).vectorMinutes, 6);
});
