import type { PhysicalContext } from "./scenario.js";

/** The parts of the front page that the crew may move, in the recommended order. A new one is added here. */
export const COMPONENTS = ["weather", "anchor-alarm", "energy", "water", "fuel"] as const;
export type ComponentId = (typeof COMPONENTS)[number];
/** Two columns, read top to bottom. A narrow screen shows the second under the first. */
export type Arrangement = readonly [readonly ComponentId[], readonly ComponentId[]];
/** One arrangement for each page. A page without one uses the default. Kept under the names of before: at-anchor is Stay, departure is Plan and underway is Sail. */
export type Layouts = Partial<Record<PhysicalContext, Arrangement>>;
export type Direction = "up" | "down" | "left" | "right";

export const DEFAULT: Arrangement = [COMPONENTS, []];
const CONTEXTS: readonly PhysicalContext[] = ["at-anchor", "departure", "underway"];

export const isDefault = (arrangement: Arrangement): boolean => arrangement[1].length === 0 && arrangement[0].join() === COMPONENTS.join();

/** Every component exactly once, whatever was saved. One that is missing goes after the one it follows by default. */
export function repair(saved: unknown): Arrangement {
  const seen = new Set<ComponentId>();
  const columns = [0, 1].map((index) => {
    const column: unknown = Array.isArray(saved) ? saved[index] : null;
    return (Array.isArray(column) ? column : []).filter((id): id is ComponentId => {
      if (!COMPONENTS.includes(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }) as [ComponentId[], ComponentId[]];
  COMPONENTS.forEach((id, index) => {
    if (seen.has(id)) return;
    const column = columns.find((ids) => ids.includes(COMPONENTS[index - 1]!)) ?? columns[0];
    column.splice(column.indexOf(COMPONENTS[index - 1]!) + 1, 0, id);
  });
  return leftFirst(columns);
}

/** With nothing on the left there is only one column. */
const leftFirst = ([left, right]: Arrangement): Arrangement => (left.length ? [left, right] : [right, left]);

export function parseLayouts(raw: string | null): Layouts {
  let saved: Record<string, unknown> | null = null;
  try {
    saved = JSON.parse(raw ?? "");
  } catch {
    // Fall through to the defaults.
  }
  const layouts: Layouts = {};
  for (const context of CONTEXTS) if (Array.isArray(saved?.[context])) layouts[context] = repair(saved[context]);
  return layouts;
}

/** Puts a component before another one, or last in the column. */
export function put(arrangement: Arrangement, id: ComponentId, column: 0 | 1, before: ComponentId | null): Arrangement {
  if (id === before) return arrangement;
  const columns = arrangement.map((ids) => ids.filter((other) => other !== id)) as [ComponentId[], ComponentId[]];
  const at = before === null ? -1 : columns[column].indexOf(before);
  columns[column].splice(at < 0 ? columns[column].length : at, 0, id);
  return leftFirst(columns);
}

/** One step past what is shown, or null when there is nowhere to go. On a narrow screen up and down run through both columns. */
export function move(arrangement: Arrangement, id: ComponentId, direction: Direction, shown: ReadonlySet<ComponentId>, wide: boolean): Arrangement | null {
  const columns = arrangement.map((ids) => ids.filter((other) => shown.has(other)));
  const column = columns[0]!.includes(id) ? 0 : 1;
  const own = columns[column]!;
  const other = columns[1 - column]!;
  const index = own.indexOf(id);
  if (index < 0) return null;
  if (direction === "left" || direction === "right") {
    const target = direction === "left" ? 0 : 1;
    // The only one shown has no other column to go to.
    return !wide || target === column || own.length + other.length < 2 ? null : put(arrangement, id, target, other[index] ?? null);
  }
  if (direction === "up") {
    if (index > 0) return put(arrangement, id, column, own[index - 1]!);
    return !wide && column === 1 && other.length ? put(arrangement, id, 0, null) : null;
  }
  if (index < own.length - 1) return put(arrangement, id, column, own[index + 2] ?? null);
  return !wide && column === 0 && other.length ? put(arrangement, id, 1, other[0]!) : null;
}
