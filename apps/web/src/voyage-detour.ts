import type { Point } from "./ionian-forecast";
import type { View } from "./voyage-corridor";

type Blocked = (a: Point, b: Point) => boolean;
const offsets = [-1, 0, 1];

// Search all eight directions, including away from the destination. The nodes
// are candidate positions, never evidence that a whole cell is navigable.
export function detour(a: Point, b: Point, view: View, blocked: Blocked, resolution = 48) {
  const { mid, radius, scale } = view;
  const step = radius / resolution;
  const distance = (p: Point, q: Point) => Math.hypot((q.longitude - p.longitude) * scale, q.latitude - p.latitude);
  const nodes = new Map<number, Point>();
  const costs = new Map<number, number>();
  const parents = new Map<number, number>();
  const open = new Map<number, number>();
  const closed = new Set<number>();
  const width = 2 * resolution + 1;
  const origin = -1;
  nodes.set(origin, a);
  costs.set(origin, 0);
  open.set(origin, distance(a, b));
  while (open.size) {
    let current = origin, best = Infinity;
    for (const [index, score] of open) if (score < best) { best = score; current = index; }
    open.delete(current);
    closed.add(current);
    const p = nodes.get(current)!;
    if (distance(p, b) < 2 * step && !blocked(p, b)) {
      const path = [b];
      for (let i = current; i !== origin; i = parents.get(i)!) path.unshift(nodes.get(i)!);
      // Remove staircase turns only when the replacement segment is clear.
      const bends: Point[] = [];
      let from = a;
      while (path.length) {
        let i = path.length - 1;
        while (i > 0 && blocked(from, path[i])) i--;
        from = path[i];
        path.splice(0, i + 1);
        if (from !== b) bends.push(from);
      }
      return bends;
    }
    const col = Math.round((p.longitude - mid.longitude) * scale / step);
    const row = Math.round((p.latitude - mid.latitude) / step);
    for (const dx of offsets) for (const dy of offsets) {
      const x = col + dx, y = row + dy;
      if (Math.abs(x) >= resolution || Math.abs(y) >= resolution) continue;
      const index = (y + resolution) * width + x + resolution;
      if (closed.has(index)) continue;
      const q = nodes.get(index) ?? { latitude: mid.latitude + y * step, longitude: mid.longitude + x * step / scale };
      const cost = costs.get(current)! + distance(p, q);
      if (cost >= (costs.get(index) ?? Infinity) || blocked(p, q)) continue;
      nodes.set(index, q);
      parents.set(index, current);
      costs.set(index, cost);
      open.set(index, cost + distance(q, b));
    }
  }
  return undefined;
}
