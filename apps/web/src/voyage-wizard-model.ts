import type { Point } from "./ionian-forecast";
import type { Corridor } from "./voyage-corridor";

/** Roles follow the order of the points: first is Departure, last is Arrival, the rest are numbered waypoints. */
export type Role = { kind: "departure" | "waypoint" | "arrival"; letter: string; label: string };

export function roleOf(index: number, count: number): Role {
  if (index === 0) return { kind: "departure", letter: "D", label: "Departure" };
  if (index === count - 1) return { kind: "arrival", letter: "A", label: "Arrival" };
  return { kind: "waypoint", letter: String(index), label: "Waypoint " + index };
}

export const formatPoint = (p: Point) => p.latitude.toFixed(5) + ", " + p.longitude.toFixed(5);

/** The ordered passage points with an undo history. Every change is one undo step. */
export class PointList {
  private list: Point[] = [];
  private past: Point[][] = [];
  private listeners: (() => void)[] = [];
  get points(): readonly Point[] { return this.list; }
  get canUndo() { return this.past.length > 0; }
  onChange(listener: () => void) { this.listeners.push(listener); }
  private commit(next: Point[]) {
    this.past.push(this.list);
    this.list = next;
    this.listeners.forEach(l => l());
  }
  add(point: Point) { this.commit([...this.list, { latitude: point.latitude, longitude: point.longitude }]); }
  removeAt(index: number) { if (index >= 0 && index < this.list.length) this.commit(this.list.filter((_, i) => i !== index)); }
  replace(index: number, point: Point) { if (index >= 0 && index < this.list.length) this.commit(this.list.map((p, i) => i === index ? { ...point } : p)); }
  clear() { if (this.list.length) this.commit([]); }
  undo() {
    const previous = this.past.pop();
    if (!previous) return false;
    this.list = previous;
    this.listeners.forEach(l => l());
    return true;
  }
}

/** The route as the engine laid it out: every corridor turn resolved through position(), never a straight line between the pins. */
export function routeShape(grid: Corridor) {
  const rows = [0, ...grid.gates, grid.levels];
  const geometry = rows.map(row => grid.position(row, 4));
  // User waypoints are stops. Any other gate is an added turn around mapped land.
  const detours = grid.gates.filter(row => !grid.stops.includes(row)).map(row => grid.position(row, 4));
  return { geometry, detours, miles: grid.miles, legs: grid.sections.length };
}

export function routeSummary(shape: ReturnType<typeof routeShape>) {
  const turns = shape.detours.length;
  return shape.miles.toFixed(1) + " NM · " + shape.legs + (shape.legs === 1 ? " leg" : " legs") +
    (turns ? " · " + turns + (turns === 1 ? " added turn" : " added turns") + " around mapped land" : " · no added turns");
}
