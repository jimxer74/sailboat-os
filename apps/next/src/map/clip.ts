type Place = readonly [number, number];
type Bounds = readonly [west: number, south: number, east: number, north: number];

/** The part of an outline inside a box. Outside the box the detailed coastline is not complete, so it is not shown there. */
export function clip(ring: readonly Place[], [west, south, east, north]: Bounds): Place[] {
  let points: Place[] = ring.slice(0, -1);
  for (const [axis, limit, side] of [[0, west, 1], [0, east, -1], [1, south, 1], [1, north, -1]] as const) {
    const inside = (point: Place) => (point[axis] - limit) * side >= 0;
    points = points.flatMap((point, index) => {
      const before = points.at(index - 1)!;
      if (inside(point) === inside(before)) return inside(point) ? [point] : [];
      const part = (limit - before[axis]) / (point[axis] - before[axis]);
      const other = before[1 - axis]! + (point[1 - axis]! - before[1 - axis]!) * part;
      const edge: Place = axis === 0 ? [limit, other] : [other, limit];
      return inside(point) ? [edge, point] : [edge];
    });
  }
  return points.length < 3 ? [] : [...points, points[0]!];
}

/** The source is cut at whole degrees, with about 55 m on both sides in both parts: 0.0005° of latitude, and more of longitude the farther north. */
const OVERLAP = 0.0005, ROUNDED = 0.0001;
/** Two points on the same such cut, so the line between them is no shore. */
export function isCut(a: Place, b: Place): boolean {
  const near = (axis: 0 | 1, reach: number) => Math.round(a[axis]) === Math.round(b[axis]) && [a, b].every((place) => Math.abs(place[axis] - Math.round(place[axis])) < reach);
  return near(1, OVERLAP + ROUNDED) || near(0, OVERLAP / Math.cos((Math.max(Math.abs(a[1]), Math.abs(b[1])) * Math.PI) / 180) + ROUNDED);
}

/** About what two dots are at the closest zoom. */
const THIN_M = 2;
/** Without the points that cannot be told from a straight line on the screen. Only to draw: routes have every point. */
export function thin(line: readonly Place[]): Place[] {
  if (line.length < 5) return [...line];
  const east = 111_320 * Math.cos((line[0]![1] * Math.PI) / 180), north = 110_574;
  const kept: Place[] = [line[0]!];
  let from = 0;
  for (let to = 2; to < line.length; to++) {
    const [x0, y0] = line[from]!, dx = (line[to]![0] - x0) * east, dy = (line[to]![1] - y0) * north, length = Math.hypot(dx, dy);
    let off = to - from > 24;
    for (let i = from + 1; i < to && !off; i++) {
      const x = (line[i]![0] - x0) * east, y = (line[i]![1] - y0) * north;
      // Along it as well, so that a narrow spit that turns back is kept.
      const along = length ? (x * dx + y * dy) / length : 0;
      off = Math.hypot(x, y) > THIN_M && (along < -THIN_M || along > length + THIN_M || !length || Math.abs(x * dy - y * dx) / length > THIN_M);
    }
    if (off) { from = to - 1; kept.push(line[from]!); }
  }
  kept.push(line.at(-1)!);
  // What is left of a small islet is at least a triangle.
  return kept.length < 4 ? [...line] : kept;
}

/**
 * The land and the shores of a cell, to draw. An outline belongs to the cell its middle is in, and reaches over the edge
 * by the overlap only, so the cells join without a seam. Any other area is cut at its edge.
 */
export function partsOf({ area, rings }: { area: Bounds; rings: readonly (readonly Place[])[] }): { rings: Place[][]; shores: Place[][] } {
  const [west, south, east, north] = area;
  const whole = area.every(Number.isInteger) && east - west === 1 && north - south === 1;
  const mine = (ring: readonly Place[]) => {
    let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of ring) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
    const [x, y] = [(w + e) / 2, (s + n) / 2];
    return x >= west && x < east && y >= south && y < north;
  };
  const drawn = (whole ? rings.filter(mine) : rings.map((ring) => clip(ring, area)).filter((ring) => ring.length)).map(thin);
  const onEdge = (a: Place, b: Place) => !whole && ([[0, west], [0, east], [1, south], [1, north]] as const).some(([axis, limit]) => a[axis] === limit && b[axis] === limit);
  const shores = drawn.flatMap((ring) => {
    const parts: Place[][] = [[]];
    ring.forEach((place, index) => {
      const before = ring[index - 1];
      if (before && (isCut(before, place) || onEdge(before, place))) parts.push([]);
      parts.at(-1)!.push(place);
    });
    return parts.filter((part) => part.length > 1);
  });
  return { rings: drawn, shores };
}
