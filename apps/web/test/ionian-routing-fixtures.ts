// Ionian routing regression fixtures. Bench data only: no navigational authority.
//
// Handoff: docs/features/grok-routing-benchmarks/README.md (Grok Build, Voyage exception granted by Jani).
// Everything the suite needs is copied here so the tests never read the handoff folder.
//
// Coordinates below are UNVERIFIED bench probes, labelled by area. A route returned by the planner means
// only that the current code produced a candidate. Nothing in this file or its tests says a passage is
// safe, clear of danger, or deep enough. Do not use any of it for navigation.

export type LatLon = { latitude: number; longitude: number };
export type Direction = "A to B" | "B to A";
export const DIRECTIONS: readonly Direction[] = ["A to B", "B to A"];

/** The fixed setup of the baseline runner: 5 kn, one 06:00 UTC departure, a synthetic uniform field. */
export const TRIP = { earliest: 6, latest: 6, speed: 5, arriveBy: 48, windLimit: 30, waveLimit: 4 } as const;
export const EXTRA_MINUTES = 120;
export const UNIFORM_FIELD = { wind: 10, windFrom: 270, wave: 0.3, waveFrom: 270, period: 6 } as const;

export type RoutingCase = {
  id: string;
  /** Ordered [latitude, longitude] pairs: start, up to two intermediate points, end. */
  points: ReadonlyArray<readonly [number, number]>;
  area: string;
  /** Always "unverified bench data": none of these points has been checked against a chart or on the water. */
  evidence: "unverified bench data";
  note?: string;
};

/** The 12 handoff cases, ids and ordered pairs preserved exactly. */
export const ROUTING_CASES: readonly RoutingCase[] = [
  { id: "preveza-corfu", area: "Preveza to Corfu", points: [[38.93, 20.68], [39.62, 19.96]], evidence: "unverified bench data" },
  { id: "preveza-paxos", area: "Preveza to Paxos", points: [[38.93, 20.68], [39.2, 20.2]], evidence: "unverified bench data" },
  { id: "lefkada-meganisi", area: "Lefkada to Meganisi", points: [[38.86, 20.74], [38.67, 20.78]], evidence: "unverified bench data",
    note: "Deliberately differs from lefkada-meganisi-east by 0.02 degrees of longitude at the end. Keep both." },
  { id: "lefkada-meganisi-east", area: "Lefkada to Meganisi (east end)", points: [[38.86, 20.74], [38.67, 20.8]], evidence: "unverified bench data",
    note: "Deliberately differs from lefkada-meganisi by 0.02 degrees of longitude at the end. Keep both." },
  { id: "vasiliki-fiskardo", area: "Vasiliki to Fiskardo", points: [[38.6, 20.6], [38.46, 20.6]], evidence: "unverified bench data" },
  { id: "gouvia-othonoi", area: "Gouvia to Othonoi", points: [[39.65, 19.88], [39.83, 19.45]], evidence: "unverified bench data" },
  { id: "sivota-lakka", area: "Sivota to Lakka", points: [[39.4, 20.21], [39.25, 20.13]], evidence: "unverified bench data" },
  { id: "nidri-ithaca", area: "Nidri to Ithaca", points: [[38.7, 20.73], [38.37, 20.75]], evidence: "unverified bench data" },
  { id: "paxos-crossing", area: "Across Paxos", points: [[39.2, 20.1], [39.2, 20.22]], evidence: "unverified bench data",
    note: "The straight line crosses Paxos." },
  { id: "corfu-crossing", area: "Across Corfu", points: [[39.62, 19.6], [39.62, 20.02]], evidence: "unverified bench data",
    note: "The straight line crosses Corfu." },
  { id: "two-via", area: "Preveza to Corfu via two points", points: [[38.93, 20.68], [39.15, 20.33], [39.35, 20.12], [39.62, 19.96]], evidence: "unverified bench data" },
  { id: "land-rejection", area: "Preveza to Gouvia", points: [[38.93, 20.68], [39.649, 19.853]], evidence: "unverified bench data",
    note: "The end point was classified as mapped land at 558e2cc." },
];

export const toLatLon = ([latitude, longitude]: readonly [number, number]): LatLon => ({ latitude, longitude });

/** The ordered requested points of a case in one direction. Reversing also reverses the intermediate points. */
export function requestFor(item: RoutingCase, reverse: boolean): { start: LatLon; via: LatLon[]; end: LatLon; all: LatLon[] } {
  const all = item.points.map(toLatLon);
  if (reverse) all.reverse();
  return { start: all[0], via: all.slice(1, -1), end: all[all.length - 1], all };
}

/* ---------------------------------------------------------------- baseline classification */

/**
 * What the baseline commit 558e2cc did with each case. This is an OBSERVATION of that coastline, not a
 * statement about the real world. Distances are rounded observations from BASELINE.md, kept for the
 * report only: no test treats them as thresholds.
 */
export type Baseline =
  | { outcome: "route"; directNm: number; shortestNm: number; bends: number }
  | { outcome: "rejected"; endpoint: "Departure" | "Arrival" };

const route = (directNm: number, shortestNm: number, bends: number): Baseline => ({ outcome: "route", directNm, shortestNm, bends });
const rejected = (endpoint: "Departure" | "Arrival"): Baseline => ({ outcome: "rejected", endpoint });

/** [A to B, B to A] per case at 558e2cc (14 December 2026, Node 24.12.0). 20 routes, 4 rejections. */
export const BASELINE_558E2CC: Readonly<Record<string, readonly [Baseline, Baseline]>> = {
  "preveza-corfu": [route(53.22, 53.22, 0), route(53.22, 53.22, 0)],
  "preveza-paxos": [route(27.61, 27.61, 0), route(27.61, 27.61, 0)],
  "lefkada-meganisi": [rejected("Arrival"), rejected("Departure")],
  "lefkada-meganisi-east": [route(11.74, 12.72, 0), route(11.74, 12.72, 0)],
  "vasiliki-fiskardo": [route(8.4, 8.4, 0), route(8.4, 8.4, 0)],
  "gouvia-othonoi": [route(22.59, 32.86, 3), route(22.59, 32.94, 3)],
  "sivota-lakka": [route(9.74, 9.74, 0), route(9.74, 9.74, 0)],
  "nidri-ithaca": [route(19.82, 20.38, 1), route(19.82, 20.38, 1)],
  "paxos-crossing": [route(5.58, 6.49, 2), route(5.58, 6.54, 2)],
  "corfu-crossing": [route(19.41, 35.93, 5), route(19.41, 35.89, 5)],
  "two-via": [route(54.23, 54.49, 2), route(54.23, 54.47, 2)],
  "land-rejection": [rejected("Arrival"), rejected("Departure")],
};

export const baselineFor = (id: string, reverse: boolean): Baseline => BASELINE_558E2CC[id][reverse ? 1 : 0];

/**
 * Cases whose current result differs from the 558e2cc baseline. Each entry keeps the original expectation
 * in force: the test still runs the full assertions, and node:test reports a failure as TODO instead of
 * failing the run, so the shared "npm test" stays usable while Codex works. Set ROUTING_STRICT=1 to make
 * every entry a hard failure. Remove an entry when Codex fixes the case or Jani and Codex agree the new
 * classification is right (and then update BASELINE_558E2CC in the same change).
 *
 * Do not add an entry to hide a new failure. Report it to Codex first.
 */
export type Deviation = { summary: string; review: "regression" | "reclassification" };
export const runKey = (id: string, direction: Direction) => id + "|" + direction;

const bothDirections = (id: string, deviation: Deviation): [string, Deviation][] => DIRECTIONS.map(direction => [runKey(id, direction), deviation]);

/**
 * Observed on ab60e9e (14 December 2026). The 558e2cc baseline classifications above are NOT changed: a joint
 * review with Codex decides whether each case is a regression to fix or a legitimate reclassification, and only
 * then do the baseline entries and these registry entries change together.
 * Margins: distance of the offending bench point from the nearest mapped coastline edge, from the report mode.
 */
export const KNOWN_DEVIATIONS: Readonly<Record<string, Deviation>> = Object.fromEntries([
  ...bothDirections("lefkada-meganisi-east", { review: "regression",
    summary: "routed at 558e2cc (11.74 NM); rejected since 9e7bd54 because 38.67, 20.8 is now 10 m inside mapped land (Meganisi)" }),
  ...bothDirections("nidri-ithaca", { review: "regression",
    summary: "routed at 558e2cc (19.82 NM); rejected since 9e7bd54 because 38.37, 20.75 is now 53 m inside mapped land (Ithaca)" }),
  ...bothDirections("gouvia-othonoi", { review: "regression",
    summary: "routed at 558e2cc (22.59 NM, 3 bends); rejected since ab60e9e because 39.65, 19.88 is now 9 m inside mapped land (Gouvia, Corfu)" }),
  ...bothDirections("land-rejection", { review: "reclassification",
    summary: "rejected at 558e2cc; routes since ab60e9e because 39.649, 19.853 is now 173 m outside mapped land. Needs joint review: the bench point is unverified" }),
]);


/* ---------------------------------------------------------------- geometry (independent of the production code) */

const EARTH_NM = 3440.065; // mean Earth radius in nautical miles
const rad = (degrees: number) => degrees * Math.PI / 180;

/** Great-circle distance by the haversine formula. Independent of the planner's local projection. */
export function haversineNm(a: LatLon, b: LatLon): number {
  const dLat = rad(b.latitude - a.latitude), dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Sum of great-circle legs through the given ordered points. The shortest conceivable passage via them. */
export function lowerBoundNm(points: readonly LatLon[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += haversineNm(points[i - 1], points[i]);
  return total;
}

export const near = (a: LatLon, b: LatLon, toleranceDegrees = 1e-6) =>
  Math.abs(a.latitude - b.latitude) <= toleranceDegrees && Math.abs(a.longitude - b.longitude) <= toleranceDegrees;

export type XY = readonly [number, number]; // [longitude, latitude], the order the coastline rings use

type Planar = readonly [number, number];
/** Local planar frame: east scaled by cos(latitude), so degrees of longitude and latitude are comparable. */
const frame = (lat0: number) => { const k = Math.cos(rad(lat0)); return (p: XY): Planar => [p[0] * k, p[1]]; };

const cross = (o: Planar, a: Planar, b: Planar) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const EPS = 1e-12;
const within = (a: number, b: number, c: number) => Math.min(a, b) - EPS <= c && c <= Math.max(a, b) + EPS;
const onSegment = (a: Planar, b: Planar, c: Planar) => Math.abs(cross(a, b, c)) <= EPS && within(a[0], b[0], c[0]) && within(a[1], b[1], c[1]);

/** True when two closed segments share any point, endpoints and collinear overlap included. */
export function segmentsIntersect(p1: Planar, p2: Planar, q1: Planar, q2: Planar): boolean {
  const d1 = cross(q1, q2, p1), d2 = cross(q1, q2, p2), d3 = cross(p1, p2, q1), d4 = cross(p1, p2, q2);
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true;
  return onSegment(q1, q2, p1) || onSegment(q1, q2, p2) || onSegment(p1, p2, q1) || onSegment(p1, p2, q2);
}

/** Ray casting. Points exactly on the boundary count as inside. */
export function pointInRing(point: XY, ring: readonly XY[]): boolean {
  const f = frame(point[1]);
  const p = f(point);
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = f(ring[i]), b = f(ring[j]);
    if (onSegment(a, b, p)) return true;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/**
 * True when the segment touches the ring: crosses an edge, touches it, runs along it, ends on it, or lies
 * wholly inside it. A boundary touch counts as blocked, which is the conservative reading.
 */
export function segmentTouchesRing(a: XY, b: XY, ring: readonly XY[]): boolean {
  if (ring.length < 2) return false;
  const f = frame((a[1] + b[1]) / 2);
  const pa = f(a), pb = f(b);
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if (segmentsIntersect(pa, pb, f(ring[i]), f(ring[j]))) return true;
  }
  return pointInRing(a, ring) || pointInRing(b, ring);
}

export const segmentTouchesAny = (a: XY, b: XY, rings: readonly (readonly XY[])[]) => rings.some(ring => segmentTouchesRing(a, b, ring));

/** Shortest distance in nautical miles from a point to a segment, in a local planar frame. */
export function pointToSegmentNm(point: LatLon, a: LatLon, b: LatLon): number {
  const f = frame(point.latitude);
  const p = f([point.longitude, point.latitude]), s = f([a.longitude, a.latitude]), e = f([b.longitude, b.latitude]);
  const dx = e[0] - s[0], dy = e[1] - s[1];
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / length2));
  return 60 * Math.hypot(p[0] - (s[0] + t * dx), p[1] - (s[1] + t * dy));
}

/** Distance in nautical miles from a point to the nearest edge of any ring (0 when inside one). */
export function distanceToRingsNm(point: LatLon, rings: readonly (readonly XY[])[]): { nm: number; inside: boolean } {
  const xy: XY = [point.longitude, point.latitude];
  let best = Infinity;
  for (const ring of rings) {
    if (pointInRing(xy, ring)) return { nm: 0, inside: true };
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      best = Math.min(best, pointToSegmentNm(point, { latitude: ring[i][1], longitude: ring[i][0] }, { latitude: ring[j][1], longitude: ring[j][0] }));
    }
  }
  return { nm: best, inside: false };
}

/* ---------------------------------------------------------------- route validator */

export type Problem = { code: string; detail: string };

/** The parts of a corridor the validator reads. A structural type, so this file needs no production import. */
export type GridLike = {
  levels: number;
  gates: readonly number[];
  stops: readonly number[];
  miles: number;
  land: readonly (readonly XY[])[];
  position: (row: number, lane: number) => LatLon;
  blocked: (a: LatLon, b: LatLon) => boolean;
};

export type RouteLike = {
  departure: number;
  arrival: number;
  miles: number;
  legs: ReadonlyArray<{ start: number; end: number; endPoint: { row: number; lane: number } }>;
};

export type Request = { start: LatLon; via: readonly LatLon[]; end: LatLon };

/** The path the planner's legs describe: the requested start, then each leg's end point on the grid. */
export function reconstructPath(grid: Pick<GridLike, "position">, route: RouteLike, start: LatLon): LatLon[] {
  return [start, ...route.legs.map(leg => grid.position(leg.endPoint.row, leg.endPoint.lane))];
}

/** Each requested intermediate point must appear in the path, in order, within the tolerance. */
export function checkWaypoints(path: readonly LatLon[], via: readonly LatLon[], toleranceDegrees = 1e-6): Problem[] {
  const problems: Problem[] = [];
  let from = 1;
  via.forEach((wanted, i) => {
    let found = -1;
    for (let k = from; k < path.length - 1; k++) if (near(path[k], wanted, toleranceDegrees)) { found = k; break; }
    if (found < 0) problems.push({ code: "waypoint-missing", detail: "intermediate point " + (i + 1) + " (" + wanted.latitude + ", " + wanted.longitude + ") is not in the path, in order" });
    else from = found + 1;
  });
  return problems;
}

export type Tolerances = { projection: number; timeHours: number };
export const DEFAULT_TOLERANCES: Tolerances = { projection: 0.01, timeHours: 1e-6 };

/**
 * Every structural check the handoff asks for, on one route. Returns problems, empty when the route is sound.
 * It reads the path only through grid.position, grid.blocked and grid.land.
 */
export function validateRoute(grid: GridLike, route: RouteLike, request: Request, trip: { earliest: number; latest: number; speed: number; arriveBy: number },
  tolerances: Tolerances = DEFAULT_TOLERANCES): Problem[] {
  const problems: Problem[] = [];
  const add = (code: string, detail: string) => problems.push({ code, detail });
  const legs = route.legs;
  if (legs.length === 0) { add("no-legs", "the route has no legs"); return problems; }

  // Rows and lanes
  let previousRow = 0;
  legs.forEach((leg, i) => {
    const { row, lane } = leg.endPoint;
    if (!Number.isInteger(row) || !Number.isInteger(lane) || lane < 0 || lane > 8) add("bad-grid-point", "leg " + i + " ends at row " + row + ", lane " + lane);
    if (row <= previousRow) add("rows-not-increasing", "leg " + i + " ends at row " + row + " after row " + previousRow);
    previousRow = row;
  });
  if (legs[legs.length - 1].endPoint.row !== grid.levels) add("wrong-final-row", "the last leg ends at row " + legs[legs.length - 1].endPoint.row + ", not " + grid.levels);
  for (const leg of legs) {
    const forced = grid.gates.includes(leg.endPoint.row) || leg.endPoint.row === grid.levels;
    if (forced && leg.endPoint.lane !== 4) add("gate-off-centre", "row " + leg.endPoint.row + " is a gate but the leg ends in lane " + leg.endPoint.lane);
  }

  // Path
  const path = reconstructPath(grid, route, request.start);
  if (path.some(p => !Number.isFinite(p.latitude) || !Number.isFinite(p.longitude))) { add("non-finite-coordinate", "a path coordinate is not finite"); return problems; }
  if (!near(path[0], request.start)) add("start-moved", "the path starts at " + path[0].latitude + ", " + path[0].longitude);
  if (!near(path[path.length - 1], request.end)) add("end-moved", "the path ends at " + path[path.length - 1].latitude + ", " + path[path.length - 1].longitude);
  problems.push(...checkWaypoints(path, request.via));
  // The planner records user points as stops: the path at that row must be the requested point.
  grid.stops.forEach((row, i) => {
    const leg = legs.find(candidate => candidate.endPoint.row === row);
    const wanted = request.via[i];
    if (!leg || !wanted) { add("stop-mismatch", "stop " + i + " (row " + row + ") has no leg or no requested point"); return; }
    const point = grid.position(leg.endPoint.row, leg.endPoint.lane);
    if (!near(point, wanted)) add("stop-moved", "stop " + i + " is at " + point.latitude + ", " + point.longitude + ", not the requested point");
  });
  if (grid.stops.length !== request.via.length) add("stop-count", "the grid has " + grid.stops.length + " stops for " + request.via.length + " requested intermediate points");

  // Times
  if (!(Number.isFinite(route.departure) && Number.isFinite(route.arrival))) add("non-finite-time", "departure or arrival is not finite");
  if (route.departure < trip.earliest || route.departure > trip.latest) add("departure-outside-window", "departs at hour " + route.departure);
  if (!(route.arrival > route.departure)) add("no-elapsed-time", "arrival " + route.arrival + " is not after departure " + route.departure);
  if (route.arrival > trip.arriveBy + 1e-9) add("deadline-missed", "arrives at hour " + route.arrival + " after the deadline " + trip.arriveBy);
  let clock = route.departure;
  legs.forEach((leg, i) => {
    if (!(Number.isFinite(leg.start) && Number.isFinite(leg.end))) add("non-finite-time", "leg " + i + " has a non-finite time");
    if (Math.abs(leg.start - clock) > tolerances.timeHours) add("time-gap", "leg " + i + " starts at " + leg.start + " but the previous leg ended at " + clock);
    if (!(leg.end > leg.start)) add("time-not-increasing", "leg " + i + " ends at " + leg.end + ", not after " + leg.start);
    clock = leg.end;
  });
  if (Math.abs(clock - route.arrival) > tolerances.timeHours) add("arrival-mismatch", "the last leg ends at " + clock + " but the route arrives at " + route.arrival);

  // Distance
  const lower = lowerBoundNm([request.start, ...request.via, request.end]);
  let pathNm = 0;
  path.forEach((p, i) => {
    if (i === 0) return;
    const leg = haversineNm(path[i - 1], p);
    if (!(leg > 0)) add("zero-length-leg", "leg " + (i - 1) + " does not move");
    pathNm += leg;
    const hours = legs[i - 1].end - legs[i - 1].start;
    if (Math.abs(hours * trip.speed - leg) > tolerances.projection * leg + 1e-3) add("leg-speed", "leg " + (i - 1) + ": " + (hours * trip.speed).toFixed(3) + " NM by time, " + leg.toFixed(3) + " NM by position");
  });
  if (!(route.miles > 0)) add("no-distance", "route.miles is " + route.miles);
  if (pathNm < lower - 1e-6) add("shorter-than-lower-bound", "the path is " + pathNm.toFixed(3) + " NM, shorter than the " + lower.toFixed(3) + " NM great-circle bound via the required points");
  if (route.miles < lower * (1 - tolerances.projection)) add("shortcut", "route.miles " + route.miles.toFixed(3) + " is below the great-circle lower bound " + lower.toFixed(3) + " NM");
  if (Math.abs(route.miles - pathNm) > tolerances.projection * pathNm + 1e-3) add("miles-mismatch", "route.miles " + route.miles.toFixed(3) + " differs from the path " + pathNm.toFixed(3) + " NM by more than " + (tolerances.projection * 100) + "%");
  if (Math.abs(grid.miles - lower) > tolerances.projection * lower + 1e-3) add("grid-miles-mismatch", "grid.miles " + grid.miles.toFixed(3) + " differs from the great-circle " + lower.toFixed(3) + " NM");
  if (Math.abs((route.arrival - route.departure) - route.miles / trip.speed) > tolerances.timeHours + 1e-6 * route.miles) add("elapsed-mismatch", "elapsed " + (route.arrival - route.departure).toFixed(6) + " h is not route.miles / speed " + (route.miles / trip.speed).toFixed(6));

  // Land: the planner's own check, then an independent implementation over the same rings
  path.forEach((p, i) => {
    if (i === 0) return;
    const a = path[i - 1];
    if (grid.blocked(a, p)) add("segment-blocked", "segment " + (i - 1) + " (" + a.latitude.toFixed(5) + ", " + a.longitude.toFixed(5) + ") to (" + p.latitude.toFixed(5) + ", " + p.longitude.toFixed(5) + ") is blocked by grid.blocked");
    else if (segmentTouchesAny([a.longitude, a.latitude], [p.longitude, p.latitude], grid.land)) add("segment-touches-land", "segment " + (i - 1) + " touches a mapped land ring by the independent check");
  });
  return problems;
}

/* ---------------------------------------------------------------- independent reference evidence */

/**
 * Island reference points from Wikidata (property P625, coordinate location).
 *
 * Source:      Wikidata, https://www.wikidata.org, API wbgetentities, retrieved 14 December 2026. The revision
 *              of each item is recorded below.
 * Rights:      Wikidata structured data is released under CC0 1.0, so the numbers may be copied here.
 * Coordinate order: Wikidata gives latitude and longitude in decimal degrees (WGS 84). Stored here as latitude, longitude.
 * Coverage:    nine islands of the Ionian test area. One representative point each, NOT a surveyed shoreline.
 * Uncertainty: roundingM is the coordinate's own rounding (half the last decimal place, or half an arc-minute for
 *              values given in whole minutes). The point is a representative position inside or near the island,
 *              so the equivalent radius sqrt(area / pi) is also recorded, from the P2046 area claim.
 * Use:         "mapped land exists within toleranceM of the point" detects an island missing from the coastline,
 *              and "a route passes farther than roundingM from the point" detects a route through an island.
 *              It does not measure a shoreline, a clearance or a depth.
 */
export type IslandReference = {
  name: string;
  wikidata: string;
  revision: number;
  latitude: number;
  longitude: number;
  roundingM: number;
  areaKm2: number;
};

const equivalentRadiusM = (areaKm2: number) => Math.sqrt(areaKm2 / Math.PI) * 1000;
export const toleranceM = (ref: IslandReference) => ref.roundingM + 0.5 * equivalentRadiusM(ref.areaKm2);

export const ISLAND_REFERENCES: readonly IslandReference[] = [
  { name: "Corfu", wikidata: "Q121378", revision: 2582138375, latitude: 39.6, longitude: 19.87, roundingM: 600, areaKm2: 626 },
  { name: "Paxos", wikidata: "Q719518", revision: 2575209854, latitude: 39.2, longitude: 20.166666666667, roundingM: 930, areaKm2: 25.3 },
  { name: "Meganisi", wikidata: "Q539628", revision: 2575816980, latitude: 38.6413, longitude: 20.7542, roundingM: 10, areaKm2: 23 },
  { name: "Ithaca", wikidata: "Q187471", revision: 2527142018, latitude: 38.416666666667, longitude: 20.666666666667, roundingM: 930, areaKm2: 116.992 },
  { name: "Lefkada", wikidata: "Q190138", revision: 2577467233, latitude: 38.717778, longitude: 20.643889, roundingM: 1, areaKm2: 356 },
  { name: "Kalamos", wikidata: "Q991274", revision: 2575214895, latitude: 38.63222, longitude: 20.91472, roundingM: 1, areaKm2: 25 },
  { name: "Kastos", wikidata: "Q1026387", revision: 2575182414, latitude: 38.5727, longitude: 20.9121, roundingM: 10, areaKm2: 5.9 },
  { name: "Othonoi", wikidata: "Q54239", revision: 2581664061, latitude: 39.850833333333, longitude: 19.396111111111, roundingM: 1, areaKm2: 10.1 },
  { name: "Skorpios", wikidata: "Q1325264", revision: 2487125711, latitude: 38.692, longitude: 20.743, roundingM: 70, areaKm2: 0.878 },
];

export const referencePoint = (ref: IslandReference): LatLon => ({ latitude: ref.latitude, longitude: ref.longitude });
export const equivalentRadiusNm = (ref: IslandReference) => equivalentRadiusM(ref.areaKm2) / 1852;

/** Cases where independent evidence says the direct line crosses an island: the island reference lies near the line. */
export const OBSTACLE_CASES: Readonly<Record<string, { island: string; why: string }>> = {
  "paxos-crossing": { island: "Paxos", why: "the Wikidata point for Paxos lies on the requested line" },
  "corfu-crossing": { island: "Corfu", why: "the Wikidata point for Corfu lies within a sixth of its equivalent radius of the requested line" },
};

/* ---------------------------------------------------------------- synthetic obstacles for the validator controls */

/** A square obstacle, 0.1 degrees on a side, in [longitude, latitude] order. Purely synthetic. */
export const SYNTHETIC_SQUARE: readonly XY[] = [[20.0, 39.0], [20.1, 39.0], [20.1, 39.1], [20.0, 39.1]];
/** An L-shaped (concave) obstacle for corner cases. Purely synthetic. */
export const SYNTHETIC_L: readonly XY[] = [[20.0, 39.0], [20.2, 39.0], [20.2, 39.05], [20.05, 39.05], [20.05, 39.2], [20.0, 39.2]];
