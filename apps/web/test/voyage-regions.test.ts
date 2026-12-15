import assert from "node:assert/strict";
import test from "node:test";
import { regions } from "../src/voyage-coast-index.ts";
import { touchesLand } from "../src/voyage-coast.ts";
import { coastline, corridor, coverage, routeCoverage } from "../src/voyage-corridor.ts";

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
  assert.deepEqual(counts, { Mediterranean: 26455, Baltic: 195980, "Eastern Atlantic": 3895 });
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

test("Mediterranean tiles load selectively and a missing local tile blocks Ibiza to Mallorca", async () => {
  const tiles = regions.find(r => r.name === "Mediterranean")!.chunks;
  const loads = tiles.map(t => t.load);
  const used = new Set<number>();
  const passage = () => corridor({ latitude: 38.92, longitude: 1.52 }, { latitude: 39.51, longitude: 2.63 });
  try {
    tiles.forEach((tile, i) => { tile.load = () => { used.add(i); return loads[i](); }; });
    const grid = await passage();
    assert.ok(grid.coverage.covered && grid.routeNm > 62 && grid.routeNm < 63);
    assert.ok(used.size > 1 && used.size < tiles.length / 10);
    for (const [x, y] of [[1.4, 38.98], [2.7, 39.6]]) {
      assert.ok(touchesLand([x, y], [x, y], grid.land));
    }
    const first = [...used][0];
    tiles[first].load = async () => { throw Error("offline tile missing"); };
    await assert.rejects(passage(), /offline tile missing/);
  } finally {
    tiles.forEach((tile, i) => { tile.load = loads[i]; });
  }
});

test("Gibraltar joins overlapping packs continuously and gaps outside the union remain unknown", async () => {
  const view = { mid: { latitude: 36, longitude: -5.5 }, radius: .75, scale: .81 };
  assert.equal(coverage(view), "Mediterranean detail + Eastern Atlantic detail");
  const land = await coastline(view);
  assert.ok(!touchesLand([-6.15, 36], [-4.85, 36], land));
  assert.ok(touchesLand([-5.51, 36.3], [-5.49, 36.3], land));
  assert.equal(routeCoverage({ west: -6.2, east: -4.8, south: 35, north: 37 }, true).covered, true);
  assert.equal(routeCoverage({ west: -6.2, east: -4.8, south: 35, north: 37 }, false).covered, false);
  assert.equal(routeCoverage({ west: -6.2, east: -4.8, south: 43, north: 45 }, true).covered, false);
  assert.equal(routeCoverage({ west: 1, east: 2, south: 45, north: 54 }, true).covered, false);
});

test("a covered centreline cannot send a weather detour beyond the detailed outer boundary", async () => {
  const start = { latitude: 30, longitude: -27.49 };
  const end = { latitude: 30.5, longitude: -27.49 };
  const grid = await corridor(start, end);
  assert.ok(grid.coverage.covered);
  assert.ok(!grid.blocked(start, end));
  assert.ok(grid.blocked(start, { latitude: 30.25, longitude: -27.51 }));
});
