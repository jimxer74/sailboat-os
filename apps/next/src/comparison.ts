/**
 * Two start times side by side, as the passage idea judges them now.
 *
 * What is compared is only what is looked at. It is no report, chooses nothing and is not kept. A time that is compared
 * stays the same when the forecast changes: only what it comes to changes.
 */
import { splitHours, type PassageHour, type PassageView } from "./passage.js";

export type Pair = readonly [number, number | null];
export type Option = { departure: number; hour: PassageHour | null; problem: string | null };

const hoursOf = (view: PassageView): PassageHour[] => view.periods.flatMap(({ hours }) => hours);

/** The best start, and what another window, another part of the same one or an hour later would be. Null when nothing is possible. */
export function suggestPair(view: PassageView): Pair | null {
  const first = view.best?.best.departure;
  if (first === undefined) return null;
  const others = [
    ...view.windows.filter((window) => window !== view.best).map(({ best }) => best.departure),
    ...splitHours(view.best!.hours).map(({ best }) => best.departure),
    ...view.best!.hours.map(({ departure }) => departure),
  ].filter((departure) => departure !== first);
  return inOrder(first, others[0] ?? null);
}

export const inOrder = (a: number, b: number | null): Pair => (b !== null && b < a ? [b, a] : [a, b]);

export function lookAt(view: PassageView, departure: number, now: number): Option {
  const hour = view.vintage ? hoursOf(view).find((entry) => entry.departure === departure) ?? null : null;
  const problem = hour ? null : departure < now ? "This time has passed" : view.vintage ? "The forecast does not reach this time" : view.problem ?? "Not known";
  return { departure, hour, problem };
}

/** The next hour that was judged, before or after this one, that is not compared already. Also when it is over a limit. */
export function stepFrom(view: PassageView, departure: number, by: -1 | 1, taken: number | null): number | null {
  const times = hoursOf(view).map((hour) => hour.departure).filter((time) => time !== taken && (by < 0 ? time < departure : time > departure));
  return (by < 0 ? times.at(-1) : times[0]) ?? null;
}
