/**
 * The one line under the main message that says what the crew could do, as opposed to what they have to know.
 *
 * It reads results that are worked out elsewhere, and nothing reads it. Whether it is there, new or opened changes no
 * advice, alarm or warning.
 */
import { span, type PassageHour, type PassageView } from "./passage.js";

/** What each start time came to when the crew last had the suggestion open. */
export type Seen = ReadonlyMap<number, string>;
export type Suggestion = { text: string; mark: "New" | "Changed" | null; seen: Seen };

/** Windows move by an hour or two with every forecast. That is no news, but this many hours in a row are. */
const NEWS_H = 3;
const NOTHING = "nothing";

const summary = ({ level, catches }: PassageHour): string => (level === "good" || level === "catch" ? [level, ...catches.map(({ short }) => short)].join(", ") : NOTHING);
/** The best that a day has: good, catch or nothing. */
const best = (hours: readonly string[]): string => ["good", "catch"].find((level) => hours.some((hour) => hour.startsWith(level))) ?? NOTHING;

/**
 * Null when there is nothing to suggest. That there is no window any more is said only to a crew that had looked at
 * one, until they have seen that too. A start time that has passed is not a change, and nor is a new day at the end.
 */
export function suggestPassage(view: PassageView, at: (time: number) => string, seen: Seen | null, open: boolean): Suggestion | null {
  const changed = seen !== null && view.days.some(({ hours }) => {
    const both = hours.filter(({ departure }) => seen.has(departure)).map((hour) => ({ was: seen.get(hour.departure)!, is: summary(hour) }));
    let run = 0;
    const moved = both.some(({ was, is }) => (run = was === is ? 0 : run + 1) >= NEWS_H);
    return moved || best(both.map(({ was }) => was)) !== best(both.map(({ is }) => is));
  });
  if (!view.best && !open && !changed) return null;
  const said = view.best
    ? [`${view.best.level === "good" ? "best" : "possible"} ${span(view.best.from, view.best.until, at)}`, ...view.best.catches.map(({ short }) => short)]
    : [view.problem === "Not possible" && changed ? "no longer possible" : view.problem!.toLowerCase()];
  return {
    text: [view.name, ...said].join(" · "),
    mark: open ? null : seen === null ? "New" : changed ? "Changed" : null,
    seen: new Map(view.days.flatMap(({ hours }) => hours.map((hour) => [hour.departure, summary(hour)] as const))),
  };
}
