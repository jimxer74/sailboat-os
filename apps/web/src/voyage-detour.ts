import type { Point } from "./ionian-forecast";
import type { View } from "./voyage-corridor";

type Blocked = (a: Point, b: Point) => boolean;
type Entry = { id: number; score: number };
// Lazy decrease-key. The first pop closes a node, later copies are skipped.
class Frontier {
  heap: Entry[] = [];
  push(id: number, score: number) {
    let i = this.heap.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.heap[parent].score <= score) break;
      this.heap[i] = this.heap[parent];
      i = parent;
    }
    this.heap[i] = { id, score };
  }
  pop() {
    const best = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length) {
      let i = 0;
      while (2 * i + 1 < this.heap.length) {
        let j = 2 * i + 1;
        if (j + 1 < this.heap.length && this.heap[j + 1].score < this.heap[j].score) j++;
        if (this.heap[j].score >= last.score) break;
        this.heap[i] = this.heap[j];
        i = j;
      }
      this.heap[i] = last;
    }
    return best.id;
  }
}

const offsets = [-1, 0, 1];

// A narrow middle channel can disappear on a passage-scale lattice even
// when a long way around exists. Keep the original result if refinement fails.
export function coastalDetour(a: Point, b: Point, view: View, blocked: Blocked) {
  const distance = (p: Point, q: Point) => Math.hypot((q.longitude - p.longitude) * view.scale, q.latitude - p.latitude);
  const length = (via: Point[]) => [...via, b].reduce((sum, p, i) => sum + distance(i ? via[i - 1] : a, p), 0);
  const coarse = detour(a, b, view, blocked);
  if (coarse && length(coarse) <= 1.35 * distance(a, b)) return coarse;
  const fine = detour(a, b, view, blocked, 160);
  if (!fine || !coarse) return fine ?? coarse;
  return fine.length <= 13 && length(fine) < length(coarse) ? fine : coarse;
}

// Search all eight directions, including away from the destination. The nodes
// are candidate positions, never evidence that a whole cell is navigable.
export function detour(a: Point, b: Point, view: View, blocked: Blocked, resolution = 48) {
  const { mid, radius, scale } = view;
  // A passage-scale cell can dwarf the entrance at either end. Use nested
  // lattices down to 1/64 of that spacing and coarsen gradually offshore.
  const extent = resolution * 64;
  const step = radius / extent;
  const distance = (p: Point, q: Point) => Math.hypot((q.longitude - p.longitude) * scale, q.latitude - p.latitude);
  const nodes = new Map<number, Point>();
  const costs = new Map<number, number>();
  const parents = new Map<number, number>();
  const open = new Frontier();
  const closed = new Set<number>();
  const width = 2 * extent + 1;
  const origin = -1;
  nodes.set(origin, a);
  costs.set(origin, 0);
  open.push(origin, distance(a, b));
  while (open.heap.length && closed.size < 32000) {
    const current = open.pop();
    if (closed.has(current)) continue;
    closed.add(current);
    const p = nodes.get(current)!;
    const near = Math.min(distance(p, a), distance(p, b));
    let stride = 1;
    while (stride < 64 && stride * step * 6 < near) stride *= 2;
    if (distance(p, b) < 128 * step && !blocked(p, b)) {
      const path = [b];
      for (let i = current; i !== origin; i = parents.get(i)!) {
        const node = nodes.get(i)!;
        if (distance(a, node) > 1e-10 && distance(b, node) > 1e-10) path.unshift(node);
      }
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
    const col = Math.round((p.longitude - mid.longitude) * scale / (step * stride));
    const row = Math.round((p.latitude - mid.latitude) / (step * stride));
    for (const dx of offsets) for (const dy of offsets) {
      const x = (col + dx) * stride, y = (row + dy) * stride;
      if (Math.abs(x) >= extent || Math.abs(y) >= extent) continue;
      const index = (y + extent) * width + x + extent;
      if (closed.has(index)) continue;
      const q = nodes.get(index) ?? { latitude: mid.latitude + y * step, longitude: mid.longitude + x * step / scale };
      const cost = costs.get(current)! + distance(p, q);
      if (cost >= (costs.get(index) ?? Infinity) || blocked(p, q)) continue;
      nodes.set(index, q);
      parents.set(index, current);
      costs.set(index, cost);
      open.push(index, cost + distance(q, b));
    }
  }
  return undefined;
}
