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
