import assert from "node:assert/strict";
import test from "node:test";
import { regions } from "../src/voyage-coast-index.ts";
import { coastline, coverage, routeCoverage } from "../src/voyage-corridor.ts";

test("the pinned regional snapshot imports in full within the offline chunk budget", async () => {
  const counts: Record<string, number> = {};
  for (const area of regions) {
    counts[area.name] = 0;
    for (const chunk of area.chunks) {
      const data = (await chunk.load()).default;
      assert.ok(data && Buffer.byteLength(data) < 2 * 1024 * 1024);
      counts[area.name] += data.trim().split("\n").length;
    }
  }
  assert.deepEqual(counts, { Ionian: 6734, Baltic: 195980, "Eastern Atlantic": 3895 });
});

test("regional joins retain unknown coverage and label the overview source", () => {
  for (const area of regions.slice(1)) {
    const latitude = (area.north + area.south) / 2;
    const longitude = area.west;
    assert.equal(coverage({ mid: { latitude, longitude }, radius: 0.1, scale: 1 }),
      area.name + " detail + Natural Earth");
    assert.equal(routeCoverage({ west: longitude - 0.1, east: longitude + 0.1,
      south: latitude - 0.1, north: latitude + 0.1 }, true).covered, false);
  }
});

test("an unavailable island chunk stops the request", async () => {
  const chunk = regions.find(area => area.name === "Eastern Atlantic")!.chunks[0];
  const load = chunk.load;
  try {
    chunk.load = async () => { throw Error("offline cache miss"); };
    await assert.rejects(coastline({ mid: { latitude: 32.75, longitude: -17 },
      radius: 0.1, scale: 0.84 }), /offline cache miss/);
  } finally {
    chunk.load = load;
  }
});
