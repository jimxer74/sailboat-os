import assert from "node:assert/strict";
import { test } from "node:test";
import { flattenSignalk } from "../src/signalk.ts";

test("flattens a Signal K full model without walking meta", () => {
  const flat = flattenSignalk({
    navigation: {
      position: {
        value: { latitude: 37.7, longitude: 23.4 },
        timestamp: "2026-06-21T09:00:00.000Z",
        $source: "nmea",
      },
    },
    electrical: {
      batteries: {
        house: {
          capacity: {
            stateOfCharge: { value: 0.82, $source: "shunt", timestamp: "t" },
          },
        },
      },
    },
    meta: { should: "skip" },
  });
  assert.deepEqual(flat["navigation.position"], { latitude: 37.7, longitude: 23.4 });
  assert.equal(flat["electrical.batteries.house.capacity.stateOfCharge"], 0.82);
  assert.equal(flat["meta.should"], undefined);
});
