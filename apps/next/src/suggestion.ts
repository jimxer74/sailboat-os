/**
 * The one line under the main message that says what the crew could do, as opposed to what they have to know.
 *
 * It reads results that are worked out elsewhere, and nothing reads it. Whether it is there, new or opened changes no
 * advice, alarm or warning.
 */
import { span, summary, writeMotoring, type PassageHour, type PassageView } from "./passage.js";

/** What each start time came to when the crew last had the suggestion open. */
export type Seen = ReadonlyMap<number, string>;
export type Suggestion = { text: string; mark: "New" | "Changed" | null; seen: Seen };

/** Windows move by an hour or two with every forecast. That is no news, but this many hours in a row are. */
const NEWS_H = 3;
const NOTHING = "nothing";

/** Good weather with a tank that is not known is worth saying. Not possible and no forecast are both nothing to suggest. */
const unsure = (hour: PassageHour): boolean => hour.level === "unknown" && hour.sample.unknown.length === 0;
const said = (hour: PassageHour): string => (hour.level === "none" || (hour.level === "unknown" && !unsure(hour)) ? NOTHING : summary(hour));
/** The best that a day has. */
const best = (hours: readonly string[]): string => ["good", "catch", "unknown"].find((level) => hours.some((hour) => hour.startsWith(level))) ?? NOTHING;

/**
 * Null when there is nothing to suggest. That there is no window any more is said only to a crew that had looked at
 * one, until they have seen that too. A start time that has passed is not a change, and nor is a new day at the end.
 */
export function suggestPassage(view: PassageView, at: (time: number) => string, seen: Seen | null, open: boolean, chosen: { departure: number; review: boolean } | null = null): Suggestion | null {
  const hours = view.periods.flatMap((period) => period.hours);
  const changed = seen !== null && view.days.slice(0, -1).some((start, day) => {
    const both = hours.filter(({ departure }) => departure >= start && departure < view.days[day + 1]! && seen.has(departure)).map((hour) => ({ was: seen.get(hour.departure)!, is: said(hour) }));
    let run = 0;
    const moved = both.some(({ was, is }) => (run = was === is ? 0 : run + 1) >= NEWS_H);
    return moved || best(both.map(({ was }) => was)) !== best(both.map(({ is }) => is));
  });
  const unsettled = view.periods.find((period) => unsure(period.hours[0]!));
  if (!view.best && !unsettled && !open && !changed && !chosen) return null;
  // Every time that was possible is over a limit now. That is known, whatever is not known about other times.
  const had = hours.filter(({ departure }) => { const was = seen?.get(departure); return was !== undefined && was !== NOTHING; });
  const closed = had.length > 0 && had.every(({ level }) => level === "none");
  // Once the crew has chosen a time, the line keeps to that one, also when another looks better.
  const words = chosen
    ? [`chosen ${at(chosen.departure)}`, ...(chosen.review ? ["needs review"] : [])]
    : view.best
    ? [`${view.best.best.level === "good" ? "best" : "possible"} ${span(view.best.core.from, view.best.core.until, at)}`, ...writeMotoring(view.best.best), ...view.best.best.catches.map(({ short }) => short)]
    : unsettled ? [`weather ${unsettled.hours[0]!.catches.length ? "possible" : "fits"} ${span(unsettled.from, unsettled.until, at)}`, ...unsettled.hours[0]!.catches.map(({ short }) => short), ...unsettled.hours[0]!.missing.map((text) => text.toLowerCase())]
    : [closed ? "no longer possible" : view.problem!.toLowerCase()];
  return {
    text: [view.name, ...words].join(" · "),
    mark: open ? null : seen === null ? "New" : changed ? "Changed" : null,
    seen: new Map(hours.map((hour) => [hour.departure, said(hour)] as const)),
  };
}
