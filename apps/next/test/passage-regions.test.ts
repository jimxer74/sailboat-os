import assert from "node:assert/strict";
import { test } from "node:test";
import { readDraft, practiceNotes, textsOf } from "../src/explore.js";
import { geographic, loadCoast, project, regionAt, regions, type Position } from "../src/passage-geography/coast.js";
import { candidates, explore, orderedRoute } from "../src/passage-geography/index.js";
import { studyExample } from "../src/passage-geography/example.js";
import { chartOf, readLand } from "../src/study.js";
import { draftSession, practiceDraft } from "../src/passage-draft/index.js";

const [ionian, cyclades] = regions as [typeof regions[0], typeof regions[0]];
const paros: Position = [25.2, 37.2], mykonos: Position = [25.28, 37.43];
const metres = (a: Position, b: Position) => { const [p, q] = [project(a), project(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
/** On the ellipsoid, by its two radii in the middle of a short line. */
function ellipsoid([x1, y1]: Position, [x2, y2]: Position) {
  const rad = Math.PI / 180, phi = (y1 + y2) / 2 * rad, e2 = 0.0066943799901413165, d = 1 - e2 * Math.sin(phi) ** 2;
  return Math.hypot((x2 - x1) * rad * 6378137 * Math.cos(phi) / Math.sqrt(d), (y2 - y1) * rad * 6378137 * (1 - e2) / d ** 1.5);
}

test("each region has its own metric map, and places go there and back", () => {
  for (const { area: [w, s, e, n] } of regions) for (const corner of [[w, s], [w, n], [e, s], [e, n]] as Position[]) {
    const back = geographic(project(corner));
    assert.ok(Math.abs(back[0] - corner[0]) < 1e-9 && Math.abs(back[1] - corner[1]) < 1e-9, `${corner}`);
    for (const step of [[0.01, 0], [0, 0.01], [0.007, 0.007]] as const) {
      const next: Position = [corner[0] + step[0], corner[1] + step[1]];
      assert.ok(Math.abs(metres(corner, next) / ellipsoid(corner, next) - 1) < 0.005, `scale at ${corner}`);
    }
  }
  for (const lon of [22.74, 22.76]) assert.ok(Math.abs(geographic(project([lon, 38.2]))[0] - lon) < 1e-9, "also halfway between them");
  // A line that leaves a region stays on the map of it.
  assert.ok(Math.abs(metres([25.59, 37.3], [25.62, 37.3]) - ellipsoid([25.59, 37.3], [25.62, 37.3])) < 15);
  assert.deepEqual([regionAt([20.1, 39.2])?.id, regionAt(paros)?.id, regionAt([22.7, 38.2])], ["ionian", "cyclades", null]);
});

test("the coastline of the second region is verified, and neither text passes for the other", async () => {
  assert.equal((await loadCoast(undefined, cyclades))!.length, 786);
  const [west, east] = [(await ionian.load()).default, (await cyclades.load()).default];
  assert.equal(await loadCoast(west, cyclades), null);
  assert.equal(await loadCoast(east, ionian), null);
  assert.equal(await loadCoast("X" + east.slice(1), cyclades), null, "same size");
  assert.notEqual(await readLand(cyclades), await readLand());
});

test("a route in the second region goes round its islands, also through points on the way", async () => {
  const view = await orderedRoute([paros, mykonos], 150);
  assert.equal(view.status, "connected");
  assert.equal(view.dataset, cyclades.dataset);
  assert.ok(view.route!.distanceNm >= ellipsoid(paros, mykonos) / 1852 - 0.1);
  // From one side of Mykonos to the other the straight line is over land.
  const round = await orderedRoute([[25.28, 37.43], [25.47, 37.5]], 150);
  assert.equal(round.legs[0]!.status, "connected");
  assert.equal((round.legs[0] as { direct?: string }).direct, "blocked");
  assert.ok(round.route!.distanceNm > ellipsoid([25.28, 37.43], [25.47, 37.5]) / 1852);
  const inland = await orderedRoute([paros, [25.5, 37.05]], 150);
  assert.deepEqual([inland.route, inland.legs[0]!.status], [null, "blocked-endpoint"], "Naxos");
  const edge = await orderedRoute([paros, [25.0405, 37.3]], 150);
  assert.deepEqual([edge.route, edge.eligibility[1]], [null, "unknown"], "too near the edge of what is known");
  const gone = await orderedRoute([paros, mykonos], 150, { asset: null });
  assert.deepEqual([gone.route, gone.legs[0]!.status], [null, "unknown-coverage"]);
});

test("there is no route from one region to the other, and a dataset counts only in its own", async () => {
  const across = await orderedRoute([[20.075, 39.2], paros], 150);
  assert.deepEqual([across.status, across.route, across.legs[0]!.status], ["failed", null, "outside-area"]);
  assert.deepEqual(across.eligibility, ["allowed", "allowed"], "each is at sea where it is");
  const between = await orderedRoute([paros, [22.7, 38.2]], 150);
  assert.deepEqual([between.route, between.eligibility[1]], [null, "unknown"]);
  const start = Date.UTC(2026, 8, 14);
  const read = readDraft(start, [[20.075, 39.2], paros], textsOf(start));
  assert.equal(read.problem?.text, "The coastline between points 1 and 2 is not known");
  const { geography } = studyExample();
  assert.throws(() => candidates({ ...geography, bounds: [20.1, 37.1, 25.5, 39.3] }), RangeError, "a box over both");
  const study = studyExample();
  study.geography = { ...study.geography, origin: paros, destination: mykonos, bounds: cyclades.area };
  const wrong = await explore(study);
  assert.deepEqual([wrong.coverage.issue, wrong.samples.length], ["unsupported-dataset", 0]);
});

test("practice weather and times work in the second region, and the first one is as it was", async () => {
  const now = Date.UTC(2026, 8, 14);
  const evidence = { now, resources: { water: null, fuel: null, energy: null } } as never;
  const draft = { ...practiceDraft(now), origin: paros, destination: mykonos };
  const study = (await draftSession().calculate(evidence, { } as never, draft))!;
  assert.equal(study.geography.dataset, cyclades.dataset);
  assert.ok(study.samples.some(({ estimate }) => estimate));
  for (const { steps } of study.samples) for (const { startWgs84 } of steps) assert.equal(regionAt(startWgs84), cyclades);
  assert.match(practiceNotes(now, String).join(), /two areas, Paxos and Antipaxos, and Mykonos, Paros and Naxos/);
  assert.equal(typeof chartOf, "function");
});
