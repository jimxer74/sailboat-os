import assert from "node:assert/strict";
import { test } from "node:test";
import { alarmBanner, noteAlarmTimes } from "../src/alarm-banner.ts";
import {
  DEFAULT_HEADER_POINTS,
  moveHeaderPoint,
  readHeaderPoints,
  toggleHeaderPoint,
  writeHeaderPoints,
  formatHeaderPoints,
} from "../src/header-points.ts";
import { launcherItems, pageFromHash } from "../src/home.ts";

test("Home lists layout pages and built-in tools, and unknown hashes return Home", () => {
  const items = launcherItems([
    { id: "now", name: "Now", icon: "boat" },
    { id: "wind", name: "Wind", icon: "wind" },
    { id: "alarms", name: "Alarms", icon: "alarm" },
  ]);
  assert.deepEqual(
    items.map((item) => item.id),
    ["now", "wind", "alarms", "log", "voyage/maplibre", "watchkeeper", "system-health"],
  );
  assert.equal(items.find(item => item.id === "voyage/maplibre")?.name, "Voyage planner (MapLibre)");
  assert.equal(pageFromHash("", ["now"]), "home");
  assert.equal(pageFromHash("#now", ["now"]), "now");
  assert.equal(pageFromHash("#log", ["now"]), "log");
  assert.equal(pageFromHash("#voyage/demo", ["now"]), "voyage/maplibre");
  assert.equal(pageFromHash("#config", ["now"]), "config");
  assert.equal(pageFromHash("#missing", ["now"]), "home");
});

test("the alarm banner shows the newest active alarm and hides when there are none", () => {
  assert.deepEqual(alarmBanner([], new Map()), { hidden: true });
  const seen = new Map<string, number>();
  noteAlarmTimes([{ id: "bilge-float" }], seen, 1_000);
  noteAlarmTimes([{ id: "bilge-float" }, { id: "house-soc" }], seen, 2_000);
  const alarms = [
    { id: "bilge-float", severity: "alarm", message: "Bilge float", acknowledged: false },
    { id: "house-soc", severity: "warning", message: "House battery", acknowledged: false },
  ];
  const banner = alarmBanner(alarms, seen);
  assert.equal(banner.hidden, false);
  if (!banner.hidden) {
    assert.equal(banner.alarm.id, "house-soc");
    assert.equal(banner.extra, 1);
  }
  noteAlarmTimes([], seen, 3_000);
  assert.equal(seen.size, 0);
});

test("header datapoints default, persist, reorder, and stay numeric text", () => {
  assert.deepEqual(readHeaderPoints(null), [...DEFAULT_HEADER_POINTS]);
  assert.deepEqual(readHeaderPoints("nope"), [...DEFAULT_HEADER_POINTS]);
  assert.deepEqual(readHeaderPoints('["sog","nope","sog","depth"]'), ["sog", "depth"]);
  assert.deepEqual(readHeaderPoints("[]"), []);
  const store = new Map<string, string>();
  writeHeaderPoints(["depth", "sog"], (key, value) => store.set(key, value));
  assert.equal(store.get("sailboat-header-points"), '["depth","sog"]');
  assert.deepEqual(moveHeaderPoint(["houseSoc", "sog", "depth"], "depth", -1), ["houseSoc", "depth", "sog"]);
  assert.deepEqual(toggleHeaderPoint(["sog"], "depth"), ["sog", "depth"]);
  assert.deepEqual(toggleHeaderPoint(["sog", "depth"], "sog"), ["depth"]);

  const now = 10_000;
  const chips = formatHeaderPoints(["sog", "houseSoc", "houseCurrent", "awa"], {
    now,
    staleAfterMs: 15_000,
    units: { speed: "kn", depth: "m" },
    paths: {
      sog: "navigation.speedOverGround",
      houseSoc: "electrical.batteries.house.capacity.stateOfCharge",
      houseCurrent: "electrical.batteries.house.current",
      awa: "environment.wind.angleApparent",
    },
    readings: new Map([
      ["navigation.speedOverGround", { value: 1, at: now }],
      ["electrical.batteries.house.capacity.stateOfCharge", { value: 0.78, at: now }],
      ["electrical.batteries.house.current", { value: 4.2, at: now }],
      ["environment.wind.angleApparent", { value: Math.PI / 2, at: now }],
    ]),
  });
  assert.equal(chips[0]?.text.endsWith("kn"), true);
  assert.equal(chips[1]?.text, "78%");
  assert.equal(chips[2]?.text, "+4.2 A");
  assert.equal(chips[2]?.direction, "charging");
  assert.equal(chips[3]?.text, "90°");
  assert.equal(chips.some((chip) => chip.text.includes("bar") || chip.text.includes("gauge")), false);
  const missing = formatHeaderPoints(["depth"], {
    now,
    staleAfterMs: 15_000,
    units: { speed: "kn", depth: "m" },
    paths: { depth: "environment.depth.belowTransducer" },
    readings: new Map(),
  });
  assert.equal(missing[0]?.text, "--");
  assert.equal(missing[0]?.stale, true);
});
