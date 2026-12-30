/** Shortest way round, in degrees from -180 up to 180. */
export function turnDeg(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/** Metres east and north of the anchor. */
export type Place = readonly [east: number, north: number];

const M_PER_DEG = (6_371_000 * Math.PI) / 180;
type Position = { latDeg: number; lonDeg: number };

/** Flat-earth steps, which are exact enough within an anchorage. */
export const positionAt = (from: Position, [east, north]: Place): Position => ({
  latDeg: from.latDeg + north / M_PER_DEG,
  lonDeg: from.lonDeg + east / (M_PER_DEG * Math.cos((from.latDeg * Math.PI) / 180)),
});
export const placeOf = (from: Position, { latDeg, lonDeg }: Position): Place => [turnDeg(from.lonDeg, lonDeg) * M_PER_DEG * Math.cos((from.latDeg * Math.PI) / 180), (latDeg - from.latDeg) * M_PER_DEG];
export const distanceM = (a: Place, b: Place): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const bearingDeg = (a: Place, b: Place): number => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;

/** The outline around all the places: the smallest shape without dents that holds them. */
export function outlineOf(places: readonly Place[]): Place[] {
  const sorted = [...places].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (ordered: Place[]) => {
    const kept: Place[] = [];
    for (const place of ordered) {
      while (kept.length > 1) {
        const [a, b] = [kept.at(-2)!, kept.at(-1)!];
        if ((b[0] - a[0]) * (place[1] - a[1]) - (b[1] - a[1]) * (place[0] - a[0]) > 0) break;
        kept.pop();
      }
      kept.push(place);
    }
    return kept.slice(0, -1);
  };
  return sorted.length < 2 ? sorted : [...half(sorted), ...half([...sorted].reverse())];
}

export function isInside([x, y]: Place, outline: readonly Place[]): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [xi, yi] = outline[i]!;
    const [xj, yj] = outline[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
