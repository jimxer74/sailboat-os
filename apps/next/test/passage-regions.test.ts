import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, test } from "node:test";
import { COAST_NOTE, readDraft, textsOf } from "../src/explore.js";
import { bowM, frameFor, ionian, landFrame, loadLand, type Position } from "../src/passage-geography/coast.js";
import { candidates, explore, orderedRoute } from "../src/passage-geography/index.js";
import { LAND, SNAPSHOT, landCell, landRevision, useLand } from "../src/passage-geography/land.js";
import { studyExample } from "../src/passage-geography/example.js";
import { draftSession, practiceDraft } from "../src/passage-draft/index.js";
import aegean from "../../web/src/voyage-coasts/med-24_36-0.js";

/** Cells as the server cuts them, here from a text of the same snapshot that is in the repository. It has every outline that begins in 24 to 26°E, 36 to 38°N. */
const lines = aegean.split("\n");
const cellText = (x: number, y: number, from = lines) => {
  const body = from.filter((line) => { const [w, s, e, n] = line.split(",").map(Number); return w! <= x + 1 && e! >= x && s! <= y + 1 && n! >= y; });
  const text = body.join("\n");
  return `sailboat-land-1 ${SNAPSHOT} ${x} ${y} ${body.length} ${createHash("sha256").update(text).digest("hex")}\n${text}`;
};
const asked: string[] = [];
const serve = (missing: string[] = []) => { asked.length = 0; useLand(async (x, y) => { asked.push(`${x}_${y}`); return missing.includes(`${x}_${y}`) ? null : cellText(x, y); }); };
afterEach(() => useLand(null));

const paros: Position = [25.2, 37.2], mykonos: Position = [25.28, 37.43];
/** South of Paros and north of Ios: 37°N, where cells meet, is between them. */
const south: Position = [25.3, 36.8], north: Position = [25.32, 37.2];
function ellipsoid([x1, y1]: Position, [x2, y2]: Position) {
  const rad = Math.PI / 180, phi = (y1 + y2) / 2 * rad, e2 = 0.0066943799901413165, d = 1 - e2 * Math.sin(phi) ** 2;
  return Math.hypot((x2 - x1) * rad * 6378137 * Math.cos(phi) / Math.sqrt(d), (y2 - y1) * rad * 6378137 * (1 - e2) / d ** 1.5);
}

test("a route has one flat map of its own, no larger than its distances allow", () => {
  assert.equal(frameFor([[20.075, 39.2], [20.285, 39.2]]), ionian, "the practice area keeps its own");
  for (const points of [[paros, mykonos], [[5.2, 59.9], [5.3, 60.3]], [[-16.3, 28.6], [-15.4, 28.2]], [[151.3, -33.8], [151.5, -33.5]]] as Position[][]) {
    const frame = frameFor(points)!;
    assert.equal(frame, frameFor(points), "the same for the same points");
    const [w, s, e, n] = frame.area;
    for (const corner of [[w, s], [w, n], [e, s], [e, n]] as Position[]) {
      const back = frame.geographic(frame.project(corner));
      assert.ok(Math.abs(back[0] - corner[0]) < 1e-9 && Math.abs(back[1] - corner[1]) < 1e-9);
      for (const step of [[0.01, 0], [0, 0.01], [0.007, 0.007]] as const) {
        const next: Position = [corner[0] + step[0], corner[1] + step[1]];
        const [a, b] = [frame.project(corner), frame.project(next)];
        assert.ok(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) / ellipsoid(corner, next) - 1) <= frame.stretch + 0.002, `${corner}`);
      }
    }
  }
  assert.equal(frameFor([[24, 36], [24, 41]]), null, "too far apart");
  assert.equal(frameFor([[15, 78], [15.2, 78.1]]), null, "too far north");
  assert.equal(frameFor([[179.9, 0], [-179.9, 0]]), null, "the dateline");
  assert.equal(landFrame([24, 36, 40, 37]), null, "too many cells");
});

test("the line that is seen stays as near to the one that is looked at as the margin allows for", () => {
  const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)), back = (y: number) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
  for (const [a, b] of [[[24, 36.5], [25, 37.6]], [[5, 59.8], [5.6, 60.4]], [[10, -40], [11, -39]]] as [Position, Position][]) {
    const frame = frameFor([a, b])!, [p, q] = [frame.project(a), frame.project(b)], length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (let part = 0.1; part < 1; part += 0.1) {
      const [x, y] = frame.project([a[0] + (b[0] - a[0]) * part, back(mercator(a[1]) + (mercator(b[1]) - mercator(a[1])) * part)]);
      const away = Math.abs((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / length;
      assert.ok(away <= bowM(a, b) * 1.03, `${away} within ${bowM(a, b)}`);
    }
  }
});

test("a cell is read only when it is whole, of this snapshot and of this place", async () => {
  const good = cellText(25, 37);
  for (const text of [good.replace("sailboat-land-1", "sailboat-land-2"), good.replace(SNAPSHOT, "0".repeat(64)), good.slice(0, -1), good.replace(/.$/, (last) => (last === "A" ? "B" : "A")), cellText(25, 36), "", "<html>"]) {
    useLand(async () => text);
    assert.equal(await landCell(25, 37), null);
  }
  useLand(async () => good);
  assert.ok((await landCell(25, 37))!.outlines.length > 100);
  useLand(async (x, y) => cellText(x, y, []));
  assert.deepEqual((await landCell(30, 33))!.outlines, [], "a cell without land is known to have none");
});

test("one request for a cell, which ends when nobody waits for it, and a failed one is not asked for again at once", async () => {
  let ended = 0;
  useLand((x, y, signal) => new Promise((resolve) => { asked.push(`${x}`); signal.addEventListener("abort", () => { ended++; resolve(null); }); }));
  asked.length = 0;
  const [one, two] = [new AbortController(), new AbortController()];
  const both = [landCell(25, 37, one.signal), landCell(25, 37, two.signal)];
  assert.equal(asked.length, 1);
  one.abort();
  assert.equal(ended, 0);
  two.abort();
  assert.deepEqual([await Promise.all(both), ended], [[null, null], 1]);
  serve(["25_37"]);
  assert.equal(await landCell(25, 37), null);
  assert.equal(await landCell(25, 37), null);
  assert.deepEqual(asked, ["25_37"]);
});

test("a route in new waters goes round the islands, also where two cells meet", async () => {
  serve();
  const view = await orderedRoute([paros, mykonos], 150);
  assert.deepEqual([view.status, view.dataset], ["connected", LAND]);
  assert.ok(view.route!.distanceNm >= ellipsoid(paros, mykonos) / 1852 - 0.1);
  const round = (await orderedRoute([[25.28, 37.43], [25.47, 37.5]], 150)).legs[0]!;
  assert.deepEqual([round.status, (round as { direct?: string }).direct], ["connected", "blocked"], "Mykonos is between them");
  const across = await orderedRoute([south, north], 150);
  assert.ok(asked.includes("25_36") && asked.includes("25_37"));
  assert.equal(across.status, "connected");
  assert.ok(across.route!.edges.some(({ from, to }) => (from[1] - 37) * (to[1] - 37) < 0));
  // Paros and Naxos go on through 37°N. A line along it, and short ones through it, are on land and not in a gap.
  for (const line of [[[25.1, 37], [25.3, 37]], [[25.2, 36.999], [25.2, 37.001]], [[25.5, 36.9995], [25.5, 37.0005]], [[25.45, 37], [25.5, 37]]] as Position[][]) {
    const frame = frameFor(line)!, coast = (await loadLand(frame))!;
    assert.deepEqual(coast.missing, []);
    const leg = (await orderedRoute(line, 0)).legs[0]!;
    assert.ok(leg.status === "blocked-endpoint" || (leg as { direct?: string }).direct === "blocked" || leg.endpoints.origin === "blocked", JSON.stringify(line));
  }
  assert.equal((await orderedRoute([paros, [25.5, 37.05]], 150)).legs[0]!.status, "blocked-endpoint", "Naxos");
});

test("a chain of islands is passed with more turns, and every part is clear of land", async () => {
  serve();
  // From west of Paros to east of Naxos: round one of them is not enough.
  const ends: Position[] = [[25.08, 37.1], [25.63, 37.0]];
  const view = await orderedRoute(ends, 150);
  assert.equal(view.status, "connected");
  const { edges } = view.route!;
  assert.ok(edges.length > 2 && edges.length <= 12);
  for (const { from, to, eligibility } of edges) {
    assert.equal(eligibility, "allowed");
    if (Math.hypot(from[0] - to[0], from[1] - to[1]) > 0.01) assert.deepEqual((await orderedRoute([from, to], 150)).route?.edges.length, 1, "clear by itself");
  }
});

test("a cell that is missing is unknown and never water, and its coming changes the route", async () => {
  serve();
  const whole = await orderedRoute([south, north], 150);
  const before = landRevision();
  serve(["25_36"]);
  const half = await orderedRoute([south, north], 150);
  assert.deepEqual([half.route, half.eligibility], [null, ["unknown", "allowed"]]);
  assert.notEqual(half.revision, whole.revision);
  assert.equal((await orderedRoute([paros, mykonos], 150)).status, "connected", "it is not near this one");
  assert.equal(landRevision(), before);
  useLand(null);
  const none = await orderedRoute([paros, mykonos], 150);
  assert.deepEqual([none.route, none.legs[0]!.status], [null, "unknown-coverage"]);
});

test("what cannot be worked out is said, and a dataset counts only for its own box", async () => {
  const start = Date.UTC(2026, 8, 14), read = (points: Position[]) => readDraft(start, points, textsOf(start)).problem?.text;
  assert.equal(read([[20.075, 39.2], [25, 45]]), "The points are too far apart for one route");
  assert.match(read([paros, [15, 78]])!, /^Point 2 is farther north or south than 66°/);
  assert.equal(read([paros, mykonos]), undefined);
  const far = await orderedRoute([[20.075, 39.2], [25, 45]], 150);
  assert.deepEqual([far.status, far.route, far.legs[0]!.status, far.supported], ["failed", null, "outside-area", true]);
  const { geography } = studyExample();
  assert.throws(() => candidates({ ...geography, bounds: [25, 37, 25.6, 37.6] }), RangeError);
  serve();
  const study = { ...studyExample(), geography: { ...geography, origin: [20.1, 39.2] as Position, destination: [20.25, 39.2] as Position, dataset: "coarse-world" } };
  assert.equal((await explore(study)).coverage.issue, "unsupported-dataset");
  assert.match(COAST_NOTE, /Depth, rocks, bridges and restricted waters are not in it/);
});

test("practice weather and times work in new waters", async () => {
  serve();
  const now = Date.UTC(2026, 8, 14);
  const evidence = { now, resources: { water: null, fuel: null, energy: null } } as never;
  const study = (await draftSession().calculate(evidence, {} as never, { ...practiceDraft(now), origin: paros, destination: mykonos }))!;
  assert.equal(study.geography.dataset, LAND);
  assert.ok(study.samples.some(({ estimate }) => estimate));
  for (const { steps } of study.samples) for (const { startWgs84: [lon, lat] } of steps) assert.ok(lon > 25 && lon < 26 && lat > 37 && lat < 38);
});
