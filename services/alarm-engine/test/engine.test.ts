import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseBoatConfig, type BoatConfig } from "@sailboat/boat-config";
import { describeAnchor, evaluate, latestBoatDataAt, type Reading, type World } from "../src/engine.ts";
import { haversineM, watchRadiusM } from "../src/geo.ts";

const config: BoatConfig = parseBoatConfig(
  JSON.parse(
    readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8"),
  ),
);

const DROP = { latitude: 37.7, longitude: 23.4 };

test("snapshot age governs GPS, anchor, battery and feed freshness after startup", () => {
  const paths = config.signalk.paths;
  const observedAt = 100_000;
  const receivedAt = observedAt + 14_000;
  const state = world({
    now: observedAt + 15_001,
    anchor: { ...DROP, rodeOutM: 30, setAt: "test" },
    readings: {
      [paths.position]: { value: at(100), receivedAt, observedAt },
      [paths.houseSoc]: { value: 0.1, receivedAt, observedAt },
    },
  });
  assert.equal(latestBoatDataAt(state.readings), observedAt);
  assert.equal(describeAnchor(config, state).gpsFresh, false);
  assert.deepEqual(evaluate(config, state).map(a => a.id), ["stale-gps", "house-soc"]);
  state.now = observedAt + 20_001;
  assert.deepEqual(evaluate(config, state).map(a => a.id), ["stale-gps"]);
  state.readings[paths.position] = reading({ latitude: 100, longitude: 0 }, state.now);
  assert.equal(describeAnchor(config, state).gpsFresh, false);
  assert.ok(evaluate(config, state).some(a => a.id === "stale-gps"));
});

function at(northM: number): { latitude: number; longitude: number } {
  return { latitude: DROP.latitude + northM / 111_320, longitude: DROP.longitude };
}

function world(partial: Partial<World> & { now: number }): World {
  return {
    readings: {},
    streamReceivedAt: partial.now,
    anchor: null,
    ...partial,
  };
}

function reading(value: unknown, receivedAt: number): Reading {
  return { value, receivedAt };
}

test("haversine and watch radius use the rode and the depth", () => {
  const equator = haversineM({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 });
  assert.ok(Math.abs(equator - 111_195) < 50);
  const radius = watchRadiusM(30, 6.5, 15);
  assert.ok(Math.abs(radius - (Math.sqrt(30 ** 2 - 6.5 ** 2) + 15)) < 0.01);
  assert.equal(watchRadiusM(30, null, 15), 45);
  assert.equal(watchRadiusM(5, 6, 15), 15);
});

test("anchor drag alarms outside the watch circle and ignores a stale fix", () => {
  const now = 1_000_000;
  const paths = config.signalk.paths;
  const inside = evaluate(
    config,
    world({
      now,
      anchor: { ...DROP, rodeOutM: 30, setAt: "t" },
      readings: {
        [paths.position]: reading(at(10), now),
        [paths.depth]: reading(6.5, now),
      },
    }),
  );
  assert.equal(inside.some((alarm) => alarm.id === "anchor-drag"), false);

  const outside = evaluate(
    config,
    world({
      now,
      anchor: { ...DROP, rodeOutM: 30, setAt: "t" },
      readings: {
        [paths.position]: reading(at(-80), now),
        [paths.depth]: reading(6.5, now),
      },
    }),
  );
  const drag = outside.find((alarm) => alarm.id === "anchor-drag");
  assert.ok(drag);
  assert.equal(drag.severity, "alarm");
  assert.match(drag.message, /Anchor drag/);

  const staleFix = evaluate(
    config,
    world({
      now,
      anchor: { ...DROP, rodeOutM: 30, setAt: "t" },
      readings: {
        [paths.position]: reading(at(-80), now - 60_000),
        [paths.depth]: reading(6.5, now),
      },
    }),
  );
  assert.equal(staleFix.some((alarm) => alarm.id === "anchor-drag"), false);
  assert.equal(staleFix.some((alarm) => alarm.id === "stale-gps"), true);

  const disarmed = evaluate(
    config,
    world({
      now,
      readings: { [paths.position]: reading(at(-80), now) },
    }),
  );
  assert.equal(disarmed.some((alarm) => alarm.id === "anchor-drag"), false);
});

test("boat data lost fires after navigation and electrical go quiet, then clears", () => {
  const quiet = evaluate(
    config,
    world({
      now: 60_000,
      streamReceivedAt: 60_000,
      readings: {
        "navigation.position": reading({ latitude: 37.7, longitude: 23.4 }, 20_000),
        "environment.wind.speedApparent": reading(5, 60_000),
      },
    }),
  );
  assert.equal(quiet.some((alarm) => alarm.id === "data-lost"), true);
  const back = evaluate(
    config,
    world({
      now: 61_000,
      streamReceivedAt: 61_000,
      readings: {
        "navigation.position": reading({ latitude: 37.7, longitude: 23.4 }, 61_000),
      },
    }),
  );
  assert.equal(back.some((alarm) => alarm.id === "data-lost"), false);
});

test("stale GPS and stale data are different failures", () => {
  const now = 5_000_000;
  const quiet = evaluate(config, world({ now, streamReceivedAt: now - 30_000, readings: {} }));
  assert.deepEqual(
    quiet.map((alarm) => alarm.id),
    ["stale-data"],
  );

  const noFixYet = evaluate(
    config,
    world({
      now,
      streamReceivedAt: now,
      readings: { [config.signalk.paths.depth]: reading(6.5, now) },
    }),
  );
  assert.equal(noFixYet.some((alarm) => alarm.id === "stale-gps"), true);
  assert.equal(noFixYet.some((alarm) => alarm.id === "stale-data"), false);
});

test("house and starter thresholds, including a percent-shaped state of charge", () => {
  const now = 9_000;
  const paths = config.signalk.paths;
  const cases: Array<{ soc: number; starter: number; ids: string[] }> = [
    { soc: 0.5, starter: 12.7, ids: [] },
    { soc: 0.25, starter: 12.7, ids: ["house-soc"] },
    { soc: 0.18, starter: 12.7, ids: ["house-soc"] },
    { soc: 80, starter: 12.2, ids: ["starter-voltage"] },
    { soc: 18, starter: 11.8, ids: ["house-soc", "starter-voltage"] },
  ];
  for (const item of cases) {
    const alarms = evaluate(
      config,
      world({
        now,
        readings: {
          [paths.houseSoc]: reading(item.soc, now),
          [paths.starterVoltage]: reading(item.starter, now),
          [paths.position]: reading(DROP, now),
        },
      }),
    ).filter((alarm) => alarm.id === "house-soc" || alarm.id === "starter-voltage");
    assert.deepEqual(
      alarms.map((alarm) => alarm.id),
      item.ids,
      `soc ${item.soc} starter ${item.starter}`,
    );
  }
  const low = evaluate(
    config,
    world({
      now,
      readings: {
        [paths.houseSoc]: reading(0.18, now),
        [paths.position]: reading(DROP, now),
      },
    }),
  ).find((alarm) => alarm.id === "house-soc");
  assert.equal(low?.severity, "alarm");
  const warn = evaluate(
    config,
    world({
      now,
      readings: {
        [paths.houseSoc]: reading(0.25, now),
        [paths.position]: reading(DROP, now),
      },
    }),
  ).find((alarm) => alarm.id === "house-soc");
  assert.equal(warn?.severity, "warning");
});

test("bilge float alarms only while the switch is on", () => {
  const now = 4_000;
  const path = config.signalk.paths.bilgeFloat;
  for (const value of [1, true, "on", "high"]) {
    const alarms = evaluate(config, world({ now, readings: { [path]: reading(value, now), [config.signalk.paths.position]: reading(DROP, now) } }));
    assert.equal(alarms.some((alarm) => alarm.id === "bilge-float"), true, String(value));
  }
  for (const value of [0, false, "off"]) {
    const alarms = evaluate(config, world({ now, readings: { [path]: reading(value, now), [config.signalk.paths.position]: reading(DROP, now) } }));
    assert.equal(alarms.some((alarm) => alarm.id === "bilge-float"), false, String(value));
  }
});
