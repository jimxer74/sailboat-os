// Independent Ionian routing regression suite. Offline, deterministic, bench data only.
//
// Handoff: docs/features/grok-routing-benchmarks/README.md. Results and open issues:
// docs/features/ionian-routing-benchmark-results.md.
//
// What this proves: that a coastline or routing change has not lost a passage that used to be found, moved a
// point, crossed mapped land, or offered a route shorter than geometry allows. What it does NOT prove: that any
// passage is safe. The coordinates are unverified bench probes and the coastline is whatever the code maps.
//
// Run:            node --import tsx --test apps/web/test/ionian-routing-benchmarks.test.ts
// Strict mode:    ROUTING_STRICT=1 turns the known deviations in the fixtures into hard failures.
// Report mode:    ROUTING_REPORT=1 prints the results table used by the results document.
import assert from "node:assert/strict";
import { test } from "node:test";
import { coastline, corridor, type Corridor } from "../src/voyage-corridor.ts";
import { planTrip } from "../src/voyage-planner.ts";
import {
  baselineFor, BASELINE_558E2CC, checkWaypoints, DIRECTIONS, distanceToRingsNm, EXTRA_MINUTES, haversineNm, ISLAND_REFERENCES,
  KNOWN_DEVIATIONS, lowerBoundNm, near, OBSTACLE_CASES, pointInRing, pointToSegmentNm, equivalentRadiusNm, reconstructPath,
  referencePoint, requestFor, ROUTING_CASES, runKey, segmentTouchesAny, segmentTouchesRing, SYNTHETIC_L, SYNTHETIC_SQUARE, toleranceM,
  TRIP, UNIFORM_FIELD, validateRoute, type Direction, type LatLon, type Problem, type Request, type RoutingCase, type XY,
} from "./ionian-routing-fixtures.ts";

type Plan = ReturnType<typeof planTrip>;
type Run = { item: RoutingCase; reverse: boolean; direction: Direction; request: Request & { all: LatLon[] }; ms: number;
  stage: "corridor" | "planner" | "done"; error?: Error; grid?: Corridor; plan?: Plan };

const strict = process.env.ROUTING_STRICT === "1";
const field = (() => ({ ...UNIFORM_FIELD })) as unknown as NonNullable<Parameters<typeof planTrip>[2]>;
const directionOf = (reverse: boolean): Direction => (reverse ? "B to A" : "A to B");
const find = (id: string) => ROUTING_CASES.find(item => item.id === id)!;

/** Run one case exactly like the baseline runner: public corridor() and planTrip(), fixed 5 kn, uniform field. */
async function execute(item: RoutingCase, reverse: boolean, trip: { earliest: number; latest: number; speed: number; arriveBy: number; windLimit: number; waveLimit: number } = TRIP): Promise<Run> {
  const request = requestFor(item, reverse);
  const run: Run = { item, reverse, direction: directionOf(reverse), request, ms: 0, stage: "corridor" };
  const began = performance.now();
  try {
    run.grid = await corridor(request.start, request.end, request.via);
    run.stage = "planner";
    run.plan = planTrip(trip, EXTRA_MINUTES, field, "fixed", false, undefined, undefined, run.grid);
    run.stage = "done";
  } catch (error) {
    run.error = error as Error;
  }
  run.ms = performance.now() - began;
  return run;
}

const cache = new Map<string, Promise<Run>>();
function get(id: string, reverse: boolean): Promise<Run> {
  const key = id + "|" + reverse;
  if (!cache.has(key)) cache.set(key, execute(find(id), reverse));
  return cache.get(key)!;
}

/** A known deviation keeps its full assertions but reports as TODO, unless ROUTING_STRICT=1. */
function options(id: string, direction: Direction): { todo?: string } {
  const known = KNOWN_DEVIATIONS[runKey(id, direction)];
  return known && !strict ? { todo: known.review + ": " + known.summary } : {};
}

const describeProblems = (problems: readonly (Problem & { label?: string })[]) =>
  problems.map(p => (p.label ? p.label + ": " : "") + p.code + ": " + p.detail);
const shortestMiles = (run: Run) => (run.plan?.options.length ? Math.min(...run.plan.options.map(o => o.route.miles)) : null);
const bendsOf = (grid: Corridor) => grid.gates.length - grid.stops.length;

/* ------------------------------------------------------------------ fixtures */

test("fixtures: the 12 handoff cases keep their ids, order and pairs, and every case has a baseline", () => {
  assert.deepEqual(ROUTING_CASES.map(item => item.id), [
    "preveza-corfu", "preveza-paxos", "lefkada-meganisi", "lefkada-meganisi-east", "vasiliki-fiskardo", "gouvia-othonoi",
    "sivota-lakka", "nidri-ithaca", "paxos-crossing", "corfu-crossing", "two-via", "land-rejection",
  ]);
  assert.deepEqual(ROUTING_CASES.map(item => item.points.length), [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 4, 2]);
  const meganisi = find("lefkada-meganisi").points, east = find("lefkada-meganisi-east").points;
  assert.deepEqual(meganisi[0], east[0]);
  assert.ok(Math.abs(east[1][1] - meganisi[1][1] - 0.02) < 1e-9, "the two Meganisi cases differ by 0.02 degrees of longitude at one end");
  assert.deepEqual(find("two-via").points, [[38.93, 20.68], [39.15, 20.33], [39.35, 20.12], [39.62, 19.96]]);
  for (const item of ROUTING_CASES) {
    assert.equal(item.evidence, "unverified bench data", item.id);
    assert.ok(item.points.length >= 2 && item.points.length <= 4, item.id);
    for (const [latitude, longitude] of item.points) {
      assert.ok(latitude > 38 && latitude < 40 && longitude > 19 && longitude < 21, item.id + " is in the Ionian test area");
    }
    assert.ok(BASELINE_558E2CC[item.id], item.id + " has a baseline");
  }
  const classes = ROUTING_CASES.flatMap(item => [false, true].map(reverse => baselineFor(item.id, reverse).outcome));
  assert.equal(classes.filter(outcome => outcome === "route").length, 20);
  assert.equal(classes.filter(outcome => outcome === "rejected").length, 4);
  // Reversing reverses the intermediate points too.
  const reversed = requestFor(find("two-via"), true);
  assert.deepEqual(reversed.all.map(p => [p.latitude, p.longitude]), [[39.62, 19.96], [39.35, 20.12], [39.15, 20.33], [38.93, 20.68]]);
  assert.deepEqual(reversed.via.length, 2);
  assert.deepEqual(KNOWN_DEVIATIONS === undefined, false);
  for (const key of Object.keys(KNOWN_DEVIATIONS)) {
    const [id, direction] = key.split("|");
    assert.ok(ROUTING_CASES.some(item => item.id === id) && DIRECTIONS.includes(direction as Direction), "known deviation " + key + " names a real case and direction");
  }
});

/* ------------------------------------------------------------------ every case, every direction */

for (const item of ROUTING_CASES) {
  for (const reverse of [false, true]) {
    const direction = directionOf(reverse);
    const label = item.id + " · " + direction;

    test(label + " · outcome matches the 558e2cc classification", options(item.id, direction), async () => {
      const run = await get(item.id, reverse);
      const base = baselineFor(item.id, reverse);
      if (base.outcome === "route") {
        assert.equal(run.error?.message, undefined, "the baseline found a route; the current code rejected it at the " + run.stage + " stage");
        assert.ok(run.plan && run.plan.options.length > 0, "the baseline found a route; the current shortlist is empty");
      } else {
        assert.ok(run.error, "the baseline rejected the " + base.endpoint.toLowerCase() + " point as mapped land; the current code returned " + (run.plan?.options.length ?? 0) + " options");
        assert.equal(run.stage, "corridor", "a mapped-land rejection comes from corridor(), not the planner");
        assert.match(run.error.message, new RegExp("^" + base.endpoint + " touches mapped land\\."), "the rejection must name the " + base.endpoint.toLowerCase() + " point");
        const other = base.endpoint === "Arrival" ? "Departure" : "Arrival";
        assert.doesNotMatch(run.error.message, new RegExp(other), "the rejection must not name the other end");
      }
    });

    test(label + " · every returned option is a sound route", async t => {
      const run = await get(item.id, reverse);
      if (!run.plan || run.plan.options.length === 0 || !run.grid) {
        t.skip("no route was returned; the outcome test above reports why");
        return;
      }
      const problems = run.plan.options.flatMap(option => validateRoute(run.grid!, option.route, run.request, TRIP).map(p => ({ ...p, label: option.label })));
      assert.deepEqual(describeProblems(problems), []);
      assert.ok(new Set(run.plan.options.map(option => option.route)).size === run.plan.options.length, "options are distinct routes");
    });
  }

  test(item.id + " · the two directions agree: same outcome class, mirrored points, same great-circle bound", async () => {
    const forward = await get(item.id, false), back = await get(item.id, true);
    assert.deepEqual(back.request.all, [...forward.request.all].reverse());
    const routed = (run: Run) => (run.plan && run.plan.options.length > 0 ? "route" : run.error ? "rejected" : "empty");
    assert.equal(routed(back), routed(forward), "direction asymmetry: " + forward.direction + " is " + routed(forward) + ", " + back.direction + " is " + routed(back));
    if (routed(forward) === "rejected") {
      const mirror = (message: string) => message.replace(/^(Departure|Arrival|Waypoint (\d))/, (_all, word: string, n?: string) =>
        word === "Departure" ? "Arrival" : word === "Arrival" ? "Departure" : "Waypoint " + (forward.request.via.length + 1 - Number(n)));
      assert.equal(back.error!.message.split(".")[0].replace(/ touches.*|is within.*/, ""), mirror(forward.error!.message).split(".")[0].replace(/ touches.*|is within.*/, ""), "the same physical point is named from both ends");
    } else if (routed(forward) === "route") {
      assert.ok(Math.abs(forward.grid!.miles - back.grid!.miles) <= 1e-9 * forward.grid!.miles, "both directions measure the same required distance");
      assert.ok(Math.abs(lowerBoundNm(forward.request.all) - lowerBoundNm(back.request.all)) < 1e-9);
      assert.equal(forward.grid!.stops.length, back.grid!.stops.length);
      // Both directions must satisfy every constraint, independently of whether the alternatives match.
      for (const run of [forward, back]) assert.deepEqual(describeProblems(run.plan!.options.flatMap(o => validateRoute(run.grid!, o.route, run.request, TRIP))), []);
    }
  });

  test(item.id + " · running the same inputs twice gives identical results", async () => {
    for (const reverse of [false, true]) {
      const first = await get(item.id, reverse), again = await execute(item, reverse);
      assert.deepEqual(signature(again), signature(first), item.id + " " + directionOf(reverse));
    }
  });
}

/** Everything that must repeat: outcome, ordered coordinates and timings. Never compares wall-clock time. */
function signature(run: Run) {
  if (run.error) return { error: run.error.message };
  const grid = run.grid!;
  return {
    miles: grid.miles, gates: grid.gates, stops: grid.stops, levels: grid.levels,
    options: run.plan!.options.map(option => ({
      label: option.label, miles: option.route.miles, departure: option.route.departure, arrival: option.route.arrival,
      legs: option.route.legs.map(leg => [leg.start, leg.end, leg.endPoint.row, leg.endPoint.lane]),
      path: reconstructPath(grid, option.route, run.request.start).map(p => [p.latitude, p.longitude]),
    })),
  };
}

/* ------------------------------------------------------------------ controls */

const p = (latitude: number, longitude: number): LatLon => ({ latitude, longitude });

test("control: coincident endpoints and intermediate points that do not move are refused", async () => {
  await assert.rejects(corridor(p(38.93, 20.68), p(38.93, 20.68)), /at least 0\.1 NM apart/);
  await assert.rejects(corridor(p(38.93, 20.68), p(38.93, 20.68001)), /at least 0\.1 NM apart/);
  await assert.rejects(corridor(p(38.93, 20.68), p(39.2, 20.2), [p(38.93, 20.68)]), /at least 0\.1 NM apart/);
});

test("control: invalid coordinates, too many intermediate points and bad shore margins are refused", async () => {
  const good = p(39.2, 20.2);
  for (const bad of [p(95, 20), p(Number.NaN, 20), p(39, Number.NaN), p(39, 181), p(Number.POSITIVE_INFINITY, 20), p(39, -181)]) {
    await assert.rejects(corridor(bad, good), /decimal coordinates/, JSON.stringify(bad));
    await assert.rejects(corridor(good, bad), /decimal coordinates/, JSON.stringify(bad));
    await assert.rejects(corridor(good, p(38.93, 20.68), [bad]), /decimal coordinates/, JSON.stringify(bad));
  }
  await assert.rejects(corridor(p(38.93, 20.68), p(39.62, 19.96), [p(39, 20.5), p(39.2, 20.3), p(39.4, 20.1)]), /up to two intermediate/);
  for (const margin of [-1, 2.5, Number.NaN]) await assert.rejects(corridor(p(38.93, 20.68), p(39.2, 20.2), [], margin), /shore margin/, String(margin));
});

test("control: an impossible deadline gives an empty shortlist, not a route and not a crash", async () => {
  const run = await get("preveza-paxos", false);
  assert.ok(run.grid, "needs the preveza-paxos corridor");
  const tight = planTrip({ ...TRIP, arriveBy: 8 }, EXTRA_MINUTES, field, "fixed", false, undefined, undefined, run.grid);
  assert.equal(tight.options.length, 0);
  assert.equal(tight.preferred, undefined);
  assert.equal(tight.evaluated, 0);
  // 27.61 NM at 5 kn from 06:00 arrives at about 11.523 h. A deadline just after it passes; one just before it does not.
  const edge = planTrip({ ...TRIP, arriveBy: 11.55 }, 0, field, "fixed", false, undefined, undefined, run.grid);
  assert.ok(edge.options.length > 0);
  for (const option of edge.options) assert.ok(option.route.arrival <= 11.55);
  const early = planTrip({ ...TRIP, arriveBy: 11.5 }, 0, field, "fixed", false, undefined, undefined, run.grid);
  assert.equal(early.options.length, 0);
  assert.throws(() => planTrip({ ...TRIP, arriveBy: 6 }, EXTRA_MINUTES, field, "fixed", false, undefined, undefined, run.grid), /Check the departure window/);
  assert.throws(() => planTrip({ ...TRIP, speed: Number.NaN }, EXTRA_MINUTES, field, "fixed", false, undefined, undefined, run.grid), /Check the departure window/);
});

test("control: open water is a straight, valid passage with no added bends", async () => {
  const request: Request = { start: p(37.6, 19.8), via: [], end: p(37.6, 20.1) };
  const grid = await corridor(request.start, request.end);
  assert.equal(bendsOf(grid), 0);
  assert.equal(grid.blocked(request.start, request.end), false);
  const plan = planTrip(TRIP, EXTRA_MINUTES, field, "fixed", false, undefined, undefined, grid);
  assert.ok(plan.options.length > 0);
  for (const option of plan.options) {
    assert.deepEqual(describeProblems(validateRoute(grid, option.route, request, TRIP)), []);
    assert.ok(Math.abs(option.route.miles - lowerBoundNm([request.start, request.end])) <= 0.01 * option.route.miles, "open water goes straight");
  }
});

test("control: a deliberately corrupted path is caught by the waypoint validator", async () => {
  const run = await get("two-via", false);
  assert.ok(run.grid && run.plan && run.plan.options.length > 0, "two-via must route for this control to run");
  const route = run.plan.options[0].route;
  const path = reconstructPath(run.grid, route, run.request.start);
  assert.deepEqual(checkWaypoints(path, run.request.via), [], "the real path contains both intermediate points in order");
  assert.deepEqual(describeProblems(validateRoute(run.grid, route, run.request, TRIP)), []);

  const at = (target: LatLon) => path.findIndex(point => near(point, target));
  const first = at(run.request.via[0]), second = at(run.request.via[1]);
  assert.ok(first > 0 && second > first, "both intermediate points sit in the path");
  const without = path.filter((_, i) => i !== first);
  assert.equal(checkWaypoints(without, run.request.via)[0]?.code, "waypoint-missing", "a missing intermediate point is detected");
  const swapped = path.map((point, i) => (i === first ? path[second] : i === second ? path[first] : point));
  assert.equal(checkWaypoints(swapped, run.request.via)[0]?.code, "waypoint-missing", "intermediate points out of order are detected");
  const nudged = path.map((point, i) => (i === first ? p(point.latitude + 2e-6, point.longitude) : point));
  assert.equal(checkWaypoints(nudged, run.request.via)[0]?.code, "waypoint-missing", "a point moved by 2e-6 degrees is detected");
  const within = path.map((point, i) => (i === first ? p(point.latitude + 5e-7, point.longitude) : point));
  assert.deepEqual(checkWaypoints(within, run.request.via), [], "a 5e-7 degree difference is inside the tolerance");

  // The full route validator catches the same corruption inside the route object.
  const row = run.grid.stops[0];
  const dropped = { ...route, legs: route.legs.filter(leg => leg.endPoint.row !== row) };
  assert.ok(validateRoute(run.grid, dropped, run.request, TRIP).some(problem => problem.code === "waypoint-missing"));
  const moved = { ...route, legs: route.legs.map(leg => (leg.endPoint.row === row ? { ...leg, endPoint: { row, lane: 5 } } : leg)) };
  assert.ok(validateRoute(run.grid, moved, run.request, TRIP).some(problem => problem.code === "stop-moved" || problem.code === "gate-off-centre"));
  const reversedTime = { ...route, legs: route.legs.map((leg, i) => (i === 3 ? { ...leg, end: leg.start } : leg)) };
  assert.ok(validateRoute(run.grid, reversedTime, run.request, TRIP).some(problem => problem.code === "time-not-increasing"));
  const shortcut = { ...route, miles: lowerBoundNm(run.request.all) * 0.5 };
  assert.ok(validateRoute(run.grid, shortcut, run.request, TRIP).some(problem => problem.code === "shortcut"));
  const late = { ...route, arrival: TRIP.arriveBy + 1, legs: route.legs.map((leg, i) => (i === route.legs.length - 1 ? { ...leg, end: TRIP.arriveBy + 1 } : leg)) };
  assert.ok(validateRoute(run.grid, late, run.request, TRIP).some(problem => problem.code === "deadline-missed"));
});

/* ------------------------------------------------------------------ the segment validator against synthetic obstacles */

const xy = (a: LatLon): XY => [a.longitude, a.latitude];
const touches = (a: LatLon, b: LatLon, ring: readonly XY[] = SYNTHETIC_SQUARE) => segmentTouchesRing(xy(a), xy(b), ring);

test("control: the independent segment validator flags crossings, boundary touches and containment, and passes clear water", () => {
  // SYNTHETIC_SQUARE spans longitude 20.0 to 20.1 and latitude 39.0 to 39.1.
  assert.equal(touches(p(39.05, 19.9), p(39.05, 20.2)), true, "a segment straight through");
  assert.equal(touches(p(38.9, 19.9), p(39.2, 20.2)), true, "a diagonal through");
  assert.equal(touches(p(39.05, 19.9), p(39.05, 20.05)), true, "ends inside");
  assert.equal(touches(p(39.03, 20.03), p(39.07, 20.07)), true, "wholly inside");
  assert.equal(touches(p(39.05, 19.9), p(39.05, 20.0)), true, "ends exactly on an edge");
  assert.equal(touches(p(38.9, 20.1), p(39.0, 20.1)), true, "ends exactly on a corner");
  assert.equal(touches(p(39.0, 19.9), p(39.0, 20.2)), true, "runs along the south edge");
  assert.equal(touches(p(38.95, 19.95), p(39.0, 20.0)), true, "touches a vertex only");
  assert.equal(touches(p(38.95, 19.95), p(38.95, 20.15)), false, "passes south, parallel to the edge");
  assert.equal(touches(p(39.15, 19.9), p(39.15, 20.2)), false, "passes north");
  assert.equal(touches(p(38.9, 19.9), p(39.2, 19.99)), false, "passes just west of the square");
  assert.equal(touches(p(38.9, 20.2), p(39.2, 20.101)), false, "passes just east of the square");
  assert.equal(touches(p(38.99999, 20.05), p(38.9, 20.05)), false, "a hair south of the edge, pointing away");
  // Concave obstacle: SYNTHETIC_L covers longitude 20.0 to 20.2 below latitude 39.05 and longitude 20.0 to 20.05 above it.
  assert.equal(touches(p(39.15, 20.1), p(39.15, 20.3), SYNTHETIC_L), false, "inside the notch of the L is water");
  assert.equal(touches(p(39.1, 20.02), p(39.1, 20.3), SYNTHETIC_L), true, "crosses the upright of the L");
  assert.equal(touches(p(39.08, 20.1), p(39.02, 20.1), SYNTHETIC_L), true, "enters the foot of the L from the notch");
  assert.equal(touches(p(39.07, 20.07), p(39.07, 20.3), SYNTHETIC_L), false, "stays in the notch");
  assert.equal(touches(p(39.05, 20.1), p(39.05, 20.3), SYNTHETIC_L), true, "runs along the top edge of the foot");
  // Point-in-ring controls.
  assert.equal(pointInRing([20.05, 39.05], SYNTHETIC_SQUARE), true);
  assert.equal(pointInRing([20.0, 39.05], SYNTHETIC_SQUARE), true, "a boundary point counts as inside");
  assert.equal(pointInRing([19.99, 39.05], SYNTHETIC_SQUARE), false);
  assert.equal(pointInRing([20.1, 39.15], SYNTHETIC_L), false, "the notch of the L is outside");
  assert.equal(segmentTouchesAny(xy(p(39.15, 19.9)), xy(p(39.15, 20.2)), [SYNTHETIC_SQUARE, SYNTHETIC_L]), true, "any ring counts");
  assert.equal(segmentTouchesAny(xy(p(39.5, 19.9)), xy(p(39.5, 20.2)), [SYNTHETIC_SQUARE, SYNTHETIC_L]), false);
  // Distance helpers.
  assert.ok(Math.abs(pointToSegmentNm(p(39.0, 20.0), p(38.0, 20.0), p(40.0, 20.0))) < 1e-9);
  assert.ok(Math.abs(pointToSegmentNm(p(39.0, 20.0 + 1 / 60 / Math.cos(39 * Math.PI / 180)), p(38.0, 20.0), p(40.0, 20.0)) - 1) < 1e-3, "one arc-minute east is about one mile");
  assert.ok(Math.abs(haversineNm(p(0, 0), p(1, 0)) - 60.04) < 0.05, "one degree of latitude is about 60 NM");
  assert.equal(distanceToRingsNm(p(39.05, 20.05), [SYNTHETIC_SQUARE]).inside, true);
  assert.ok(Math.abs(distanceToRingsNm(p(39.05, 19.9), [SYNTHETIC_SQUARE]).nm - 0.1 * Math.cos(39.05 * Math.PI / 180) * 60) < 0.01);
});

test("control: a route that cuts a synthetic island is rejected by validateRoute, and one that goes round is accepted", () => {
  // A one-row-per-level straight grid, so the validator can be driven without the production corridor.
  const start = p(39.05, 19.9), end = p(39.05, 20.2);
  const grid = (land: readonly (readonly XY[])[], blocked: boolean) => ({
    levels: 2, gates: [] as number[], stops: [] as number[], miles: haversineNm(start, end), land,
    position: (row: number, lane: number) => (row === 0 ? start : row === 1 ? (lane === 4 ? p(39.05, 20.05) : p(39.2, 20.05)) : end),
    blocked: () => blocked,
  });
  const route = (lane: number, miles: number) => ({ departure: 6, arrival: 6 + miles / 5, miles,
    legs: [{ start: 6, end: 6 + miles / 10, endPoint: { row: 1, lane } }, { start: 6 + miles / 10, end: 6 + miles / 5, endPoint: { row: 2, lane: 4 } }] });
  const direct = validateRoute(grid([SYNTHETIC_SQUARE], false), route(4, haversineNm(start, end)), { start, via: [], end }, TRIP);
  assert.ok(direct.some(problem => problem.code === "segment-touches-land"), "the independent check catches a crossing even when blocked() says no");
  const reported = validateRoute(grid([SYNTHETIC_SQUARE], true), route(4, haversineNm(start, end)), { start, via: [], end }, TRIP);
  assert.ok(reported.some(problem => problem.code === "segment-blocked"));
  const roundNorth = haversineNm(start, p(39.2, 20.05)) + haversineNm(p(39.2, 20.05), end);
  const around = validateRoute(grid([SYNTHETIC_SQUARE], false), route(5, roundNorth), { start, via: [], end }, TRIP);
  assert.deepEqual(describeProblems(around), []);
});

/* ------------------------------------------------------------------ independent reference evidence (partial) */

// Source: Wikidata island points (CC0), see ISLAND_REFERENCES in the fixtures for source, rights, order and uncertainty.
// These checks use evidence the coastline does not share, but a representative point is not a shoreline. They detect an
// island missing from the map and a route through an island. They do not establish clearance or safety.
for (const ref of ISLAND_REFERENCES) {
  test("reference: mapped land exists within the stated uncertainty of the Wikidata point for " + ref.name, async () => {
    const point = referencePoint(ref);
    const rings = await coastline({ mid: point, radius: 0.3, scale: Math.cos(point.latitude * Math.PI / 180) });
    assert.ok(rings.length > 0, "no mapped land at all within 0.3 degrees of " + ref.name);
    const { nm, inside } = distanceToRingsNm(point, rings);
    assert.ok(nm * 1852 <= toleranceM(ref), ref.name + ": nearest mapped land is " + Math.round(nm * 1852) + " m from the reference point (allowed " + Math.round(toleranceM(ref)) + " m, inside a ring: " + inside + ")");
  });
}

for (const [id, obstacle] of Object.entries(OBSTACLE_CASES)) {
  for (const reverse of [false, true]) {
    test(id + " · " + directionOf(reverse) + " · independent evidence says the direct line crosses " + obstacle.island + ", so the route must bend round it", async () => {
      const ref = ISLAND_REFERENCES.find(r => r.name === obstacle.island)!;
      const run = await get(id, reverse);
      assert.ok(run.grid && run.plan && run.plan.options.length > 0, "needs a returned route: " + (run.error?.message ?? "empty shortlist"));
      const { start, end } = run.request;
      // The evidence: the island's reference point is close to the requested line (inside half its equivalent radius).
      const offLine = pointToSegmentNm(referencePoint(ref), start, end);
      assert.ok(offLine <= 0.5 * equivalentRadiusNm(ref), obstacle.why + " (" + offLine.toFixed(2) + " NM off the line, equivalent radius " + equivalentRadiusNm(ref).toFixed(2) + " NM)");
      // The code must agree, by its own check and by the independent implementation over the same rings.
      assert.equal(run.grid.blocked(start, end), true, "grid.blocked must refuse the straight line");
      assert.equal(segmentTouchesAny(xy(start), xy(end), run.grid.land), true, "the independent check must refuse the straight line");
      assert.ok(bendsOf(run.grid) >= 1, "at least one automatic bend");
      for (const option of run.plan.options) {
        const path = reconstructPath(run.grid, option.route, start);
        assert.ok(option.route.miles > lowerBoundNm([start, end]) * 1.01, option.label + " must be longer than the straight line it replaces");
        for (let i = 1; i < path.length; i++) {
          const clearance = pointToSegmentNm(referencePoint(ref), path[i - 1], path[i]) * 1852;
          assert.ok(clearance > ref.roundingM, option.label + ": segment " + (i - 1) + " passes " + Math.round(clearance) + " m from the " + ref.name + " reference point");
        }
      }
    });
  }
}

/* ------------------------------------------------------------------ report */

test("report: print the results table when ROUTING_REPORT=1", async () => {
  if (process.env.ROUTING_REPORT !== "1") return;
  const lines = ["| Case | Direction | Required NM (great circle) | Shortest option NM | Bends added | Options | Outcome | Runtime ms |", "|---|---|---:|---:|---:|---:|---|---:|"];
  const margins: string[] = ["| Case | Direction | Point | Inside mapped land | Nearest mapped edge (m) |", "|---|---|---|---|---:|"];
  for (const item of ROUTING_CASES) for (const reverse of [false, true]) {
    const run = await get(item.id, reverse);
    const shortest = shortestMiles(run);
    const outcome = run.error ? run.error.message : run.plan!.options.length ? "Route returned" : "Empty shortlist";
    lines.push("| " + [item.id, run.direction, lowerBoundNm(run.request.all).toFixed(2), shortest == null ? "—" : shortest.toFixed(2),
      run.grid && run.plan ? String(bendsOf(run.grid)) : "—", run.plan ? String(run.plan.options.length) : "—", outcome, run.ms.toFixed(0)].join(" | ") + " |");
  }
  for (const item of ROUTING_CASES) {
    const forward = requestFor(item, false).all;
    for (const [i, point] of forward.entries()) {
      const rings = await coastline({ mid: point, radius: 0.2, scale: Math.cos(point.latitude * Math.PI / 180) });
      let edge = Infinity;
      for (const ring of rings) for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
        edge = Math.min(edge, pointToSegmentNm(point, { latitude: ring[k][1], longitude: ring[k][0] }, { latitude: ring[j][1], longitude: ring[j][0] }));
      }
      const inside = rings.some(ring => pointInRing([point.longitude, point.latitude], ring));
      margins.push("| " + [item.id, "A to B point " + (i + 1), point.latitude + ", " + point.longitude, inside ? "yes" : "no", (edge * 1852).toFixed(0)].join(" | ") + " |");
    }
  }
  console.log("\nROUTING REPORT\n" + lines.join("\n") + "\n\nENDPOINT CLASSIFICATION MARGINS\n" + margins.join("\n") + "\n");
});
