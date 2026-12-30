/**
 * The one line under the main message that says what the crew could do, as opposed to what they have to know.
 *
 * It reads results that are worked out elsewhere, and nothing reads it. Whether it is there, new or opened changes no
 * advice, alarm or warning.
 */
import type { PassageRow, PassageView } from "./passage.js";
import { writeArrival, type Arrival, type PassageReserves } from "./passage-reserves.js";

/** What each start time came to when the crew last had the suggestion open. */
export type Seen = ReadonlyMap<number, string>;
export type Suggestion = { text: string; mark: "New" | "Changed" | null; seen: Seen };

const fits = (row: PassageRow): boolean => row.sample.status === "favorable-for-exploration";
const stock = (arrival: Arrival): string => {
  if (!writeArrival(arrival).concern) return arrival.usual ? "enough" : "not known";
  return arrival.belowNow || (arrival.usual && arrival.usual.margin <= 0) ? "short" : "may be short";
};

/** Days when that is enough to tell them apart: Tue, Wed. Otherwise Mon 09:00, 15:00. */
function times(rows: readonly PassageRow[], at: (time: number) => string, among = rows): string {
  const written = rows.map(({ departure }) => at(departure));
  const days = written.map((time) => time.slice(0, 3));
  if (among.length > 1 && new Set(among.map(({ departure }) => at(departure).slice(0, 3))).size === among.length) return days.join(", ");
  return written.map((time, index) => (index > 0 && days[index] === days[index - 1] ? time.slice(4) : time)).join(", ");
}

/**
 * Null when there is nothing to suggest. Something that does not fit is said only to a crew that had looked at it,
 * until they have seen that too. A start time that has passed is not a change.
 */
export function suggestPassage(view: PassageView, reserves: ReadonlyMap<PassageRow, PassageReserves | null>, at: (time: number) => string, seen: Seen | null, open: boolean): Suggestion | null {
  const stocks = (row: PassageRow) => { const left = reserves.get(row); return left ? { water: stock(left.water), fuel: stock(left.fuel) } : null; };
  const now = new Map(view.rows.map((row) => { const left = stocks(row); return [row.departure, fits(row) ? `fits ${left?.water} ${left?.fuel}` : "does not fit"]; }));
  const changed = seen !== null && [...now].some(([departure, result]) => seen.get(departure) !== result);
  if (!view.status.fits && !open && !changed) return null;

  const fitting = view.rows.filter(fits);
  const notes = (["water", "fuel"] as const).flatMap((name) => {
    const found = fitting.map((row) => ({ row, state: stocks(row)?.[name] ?? "enough" }));
    // The worst is said, and for which start times when it is not the same for all.
    const worst = (["short", "may be short", "not known"] as const).find((state) => found.some((entry) => entry.state === state));
    if (!worst) return [];
    const rows = found.filter(({ state }) => state === worst).map(({ row }) => row);
    return [`${name} ${worst}${rows.length === fitting.length ? "" : ` ${times(rows, at, fitting)}`}`];
  });
  const fitted = seen !== null && [...seen.values()].some((result) => result !== "does not fit");
  const status = view.status.fits ? `weather fits ${times(fitting, at)}` : view.status.text === "Weather does not fit" && fitted && changed ? "weather no longer fits" : `${view.status.text[0]!.toLowerCase()}${view.status.text.slice(1)}`;
  return { text: [view.name, status, ...notes].join(" · "), mark: open ? null : seen === null ? "New" : changed ? "Changed" : null, seen: now };
}
