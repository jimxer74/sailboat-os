/**
 * A way round islands for a leg that has none with a single turn. It only proposes places: every part between them has
 * to pass the same land check as any other leg, so this can miss a way and never make one through land.
 */
import type { Place } from "../angle.js";

type Ring = readonly Place[];
/** Enough to see channels of some hundred metres on a day's sail, and worked out in well under a second. */
const MAX_NODES = 250_000;
const MIN_STEP_M = 100;
/** More turns than the passage calculation takes are of no use. */
const MAX_LEGS = 12;

/** In metres. `land` and what is not known are kept `padM` away from. Null when nothing was found. */
export function wayAround(from: Place, to: Place, [[left, bottom], [right, top]]: readonly [Place, Place], land: readonly Ring[], unknown: readonly Ring[], padM: number, clear: (a: Place, b: Place) => boolean): Place[] | null {
  const step = Math.max(MIN_STEP_M, Math.sqrt((right - left) * (top - bottom) / MAX_NODES));
  const [columns, rows] = [Math.floor((right - left) / step) + 1, Math.floor((top - bottom) / step) + 1];
  const closed = new Uint8Array(columns * rows);
  // Every place on a line between two neighbours is this near to one of them, so the line between two open ones is clear.
  const reach = padM + step * 0.71;
  for (const ring of [...land, ...unknown]) {
    const crossings = new Map<number, number[]>();
    for (let i = 1; i < ring.length; i++) {
      const [[ax, ay], [bx, by]] = [ring[i - 1]!, ring[i]!];
      const [dx, dy] = [bx - ax, by - ay], square = dx * dx + dy * dy;
      const [r0, r1] = [Math.max(0, Math.ceil((Math.min(ay, by) - reach - bottom) / step)), Math.min(rows - 1, Math.floor((Math.max(ay, by) + reach - bottom) / step))];
      const [c0, c1] = [Math.max(0, Math.ceil((Math.min(ax, bx) - reach - left) / step)), Math.min(columns - 1, Math.floor((Math.max(ax, bx) + reach - left) / step))];
      for (let r = r0; r <= r1; r++) {
        const y = bottom + r * step;
        if ((ay > y) !== (by > y)) (crossings.get(r) ?? crossings.set(r, []).get(r)!).push(ax + (dx * (y - ay)) / dy);
        for (let c = c0; c <= c1; c++) {
          const x = left + c * step, along = square ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / square)) : 0;
          if ((x - ax - along * dx) ** 2 + (y - ay - along * dy) ** 2 <= reach * reach) closed[r * columns + c] = 1;
        }
      }
    }
    for (const [r, xs] of crossings) {
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i += 2) for (let c = Math.max(0, Math.ceil((xs[i - 1]! - left) / step)); c <= Math.min(columns - 1, Math.floor((xs[i]! - left) / step)); c++) closed[r * columns + c] = 1;
    }
  }
  const placeOf = (node: number): Place => [left + (node % columns) * step, bottom + Math.floor(node / columns) * step];
  /** A place near the shore may have only closed neighbours around it, so a few steps away also counts. */
  const nearest = (place: Place) => {
    const [c, r] = [Math.round((place[0] - left) / step), Math.round((place[1] - bottom) / step)], found: { node: number; away: number }[] = [];
    for (let y = Math.max(0, r - 6); y <= Math.min(rows - 1, r + 6); y++) for (let x = Math.max(0, c - 6); x <= Math.min(columns - 1, c + 6); x++) {
      const node = y * columns + x;
      if (!closed[node]) found.push({ node, away: Math.hypot(left + x * step - place[0], bottom + y * step - place[1]) });
    }
    return found.sort((a, b) => a.away - b.away).slice(0, 40).filter(({ node }) => clear(place, placeOf(node)));
  };
  const ends = new Map(nearest(to).map(({ node, away }) => [node, away]));
  if (!ends.size) return null;

  const cost = new Float64Array(columns * rows).fill(Infinity), before = new Int32Array(columns * rows).fill(-1), done = new Uint8Array(columns * rows);
  const heap: { node: number; rank: number }[] = [];
  const push = (node: number, rank: number) => {
    let at = heap.push({ node, rank }) - 1;
    while (at > 0 && heap[(at - 1) >> 1]!.rank > heap[at]!.rank) { const up = (at - 1) >> 1; [heap[at], heap[up]] = [heap[up]!, heap[at]!]; at = up; }
  };
  const pop = () => {
    const first = heap[0]!, last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let at = 0; ;) {
        let low = 2 * at + 1;
        if (low >= heap.length) break;
        if (low + 1 < heap.length && heap[low + 1]!.rank < heap[low]!.rank) low++;
        if (heap[low]!.rank >= heap[at]!.rank) break;
        [heap[at], heap[low]] = [heap[low]!, heap[at]!];
        at = low;
      }
    }
    return first.node;
  };
  const left_ = (node: number) => { const [x, y] = placeOf(node); return Math.hypot(x - to[0], y - to[1]); };
  for (const { node, away } of nearest(from)) { cost[node] = away; push(node, away + left_(node)); }
  let last = -1, total = Infinity;
  while (heap.length && heap[0]!.rank < total) {
    const node = pop();
    if (done[node]) continue;
    done[node] = 1;
    const end = ends.get(node);
    if (end !== undefined && cost[node]! + end < total) { total = cost[node]! + end; last = node; }
    const [c, r] = [node % columns, Math.floor(node / columns)];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const [x, y] = [c + dc, r + dr], next = y * columns + x;
      if ((!dr && !dc) || x < 0 || y < 0 || x >= columns || y >= rows || closed[next] || done[next]) continue;
      const through = cost[node]! + (dr && dc ? Math.SQRT2 : 1) * step;
      if (through < cost[next]!) { cost[next] = through; before[next] = node; push(next, through + left_(next)); }
    }
  }
  if (last < 0) return null;
  const steps: Place[] = [to];
  for (let node = last; node >= 0; node = before[node]!) steps.push(placeOf(node));
  steps.push(from);
  steps.reverse();
  // Straight lines as far as they are clear. Halving the distance finds nearly the farthest, in few checks.
  const places = [from];
  for (let at = 0; at < steps.length - 1;) {
    let next = steps.length - 1;
    if (!clear(steps[at]!, steps[next]!)) for (let low = at + 1, high = next; ;) {
      next = low;
      if (high - low <= 1) break;
      const middle = (low + high) >> 1;
      if (clear(steps[at]!, steps[middle]!)) low = middle; else high = middle;
    }
    places.push(steps[next]!);
    at = next;
  }
  return places.length - 1 <= MAX_LEGS ? places : null;
}
