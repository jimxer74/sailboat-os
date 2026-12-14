import type { Point } from "./ionian-forecast";
import { CorridorError, type Corridor } from "./voyage-corridor";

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

/** The engine returned geometry, but the route is not shown because its coastline coverage is unknown. */
export class RouteNotShown extends Error {}

/** Draw only the engine's checked preview. */
export function routeShape(grid: Corridor) {
  if (!grid.route?.length) throw Error("No route geometry was returned.");
  if (!grid.coverage?.covered) throw new RouteNotShown(grid.coverage?.reason ?? "Coastline coverage is unknown.");
  const geometry = grid.route.map(v => v.position);
  const detours = grid.route.filter(v => v.kind === "turn").map(v => v.position);
  return { geometry, detours, miles: grid.routeNm, legs: grid.legs.length };
}

export function routeSummary(shape: ReturnType<typeof routeShape>) {
  const turns = shape.detours.length;
  return shape.miles.toFixed(1) + " NM · " + shape.legs + (shape.legs === 1 ? " leg" : " legs") +
    (turns ? " · " + turns + (turns === 1 ? " added turn" : " added turns") + " around mapped land" : " · no added turns");
}

/** Clear wizard wording for the engine's typed corridor failures. The engine's own text is kept as the detail. */
const codeMessages: Record<string, string> = {
  "too-many-waypoints": "Too many waypoints for the route engine.",
  "too-long": "The passage is longer than the route engine allows.",
  "too-close": "Two successive points are too close together.",
  "no-passage": "The route engine found no continuous passage around mapped land.",
  "invalid-coordinate": "A point has coordinates the route engine cannot use.",
  "invalid-margin": "The shore margin is outside the range the route engine allows.",
  "date-line": "The route engine cannot search across the date line.",
};

/** What the wizard shows when Create route fails. Never hides the engine's message. */
export function routeErrorText(error: unknown): string {
  if (error instanceof RouteNotShown) return "Route not shown: coastline coverage is unknown, so land clearance cannot be confirmed. " + error.message;
  // point-conflict keeps the engine's text as is: it already names the point, and the nearby-point choices follow it.
  if (error instanceof CorridorError && error.code === "point-conflict") return error.message;
  if (error instanceof CorridorError) {
    let text = (codeMessages[error.code] ?? "The route engine could not create the route.") + " " + error.message;
    if (error.code === "too-long" && error.limitNm !== undefined && error.actualNm !== undefined)
      text += " (limit " + error.limitNm + " NM, requested " + error.actualNm.toFixed(1) + " NM)";
    return text;
  }
  return error instanceof Error ? error.message : "Could not create the route.";
}
