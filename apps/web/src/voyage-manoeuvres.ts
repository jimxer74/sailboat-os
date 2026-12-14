import type { Corridor } from "./voyage-corridor";
import { touchesLand } from "./voyage-coast";

export type Point = { row: number; lane: number };
export type Manoeuvre = "Tack" | "Gybe";
export const minutes = { Tack: 3, Gybe: 2 };
const rad = Math.PI / 180;
const signed = (a: number) => (a + 540) % 360 - 180;

// Use the same wind at the junction for both courses. A wind shift alone is not a turn.
export function crossing(before: number, after: number, from: number): Manoeuvre | undefined {
  const a = signed(before - from), b = signed(after - from);
  if (a * b >= 0 || Math.abs(a) === 180 || Math.abs(b) === 180 || Math.abs(a - b) === 180) return;
  return Math.abs(a - b) < 180 ? "Tack" : "Gybe";
}

export function position(row: number, lane: number) {
  const fraction = row / 12;
  return { latitude: 38.93 + 0.69 * fraction, longitude: 20.68 - 0.72 * fraction + (lane - 4) * 0.045 };
}

// Closed rectangles follow the edges of the hatched grid cells.
const zones: [number, number][][] = [
  [[3.5, 2.5], [6.5, 2.5], [6.5, 4.5], [3.5, 4.5]],
  [[7.5, 5.5], [9.5, 5.5], [9.5, 8.5], [7.5, 8.5]],
];
export function clearSegment(a: Point, b: Point, grid?: Corridor) {
  if (grid) return !grid.blocked(grid.position(a.row, a.lane), grid.position(b.row, b.lane));
  const p = position(a.row, a.lane), q = position(b.row, b.lane);
  return !touchesLand([a.row, a.lane], [b.row, b.lane], zones) &&
    !touchesLand([p.longitude, p.latitude], [q.longitude, q.latitude]);
}

const demoPosition = position;
// Local east/north projection. Intersect the two sailing courses in either order.
export function turnPoints(a: Point, b: Point, from: number, grid?: Corridor) {
  const position = grid?.position ?? demoPosition;
  const p = position(a.row, a.lane), q = position(b.row, b.lane);
  const scale = Math.cos((p.latitude + q.latitude) / 2 * rad);
  const east = (q.longitude - p.longitude) * scale, north = q.latitude - p.latitude;
  const angle = Math.abs(signed((Math.atan2(east, north) / rad + 360) % 360 - from));
  if (angle > 45 && angle < 155) return [];
  const kind: Manoeuvre = angle <= 45 ? "Tack" : "Gybe";
  const axis = from + (kind === "Tack" ? 0 : 180);
  const offset = kind === "Tack" ? 50 : 32;
  const points: (Point & { kind: Manoeuvre })[] = [];
  for (const sign of [-1, 1]) {
    const first = (axis + sign * offset) * rad, second = (axis - sign * offset) * rad;
    const length = (east * Math.cos(second) - north * Math.sin(second)) / Math.sin(first - second);
    const dr = length * Math.cos(first) * 12 / .69;
    const row = a.row + dr;
    const lane = a.lane + (length * Math.sin(first) / scale + .72 * dr / 12) / .045;
    const via = grid ? { ...grid.inverse(p.latitude + length * Math.cos(first), p.longitude + length * Math.sin(first) / scale, a.row), kind } : { row, lane, kind };
    if (grid) {
      const section = grid.section(a.row);
      if (via.row < section.first || via.row >= section.first + section.rows) continue;
    }
    if (via.row >= 0 && via.row <= (grid?.levels ?? 12) && via.lane >= 0 && via.lane <= 8 && clearSegment(a, via, grid) && clearSegment(via, b, grid))
      points.push(via);
  }
  return points;
}
