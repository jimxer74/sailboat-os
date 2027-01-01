/**
 * The departures that were worked out for the route on the map, as windows on the same timeline as a passage idea.
 *
 * It works out nothing. Departures in a row that are within the limits are one window, what is not known stays apart,
 * and what is over a limit or late is no opportunity and leaves its place empty.
 */
import { alternativesOf, figuresOf, paired, type Alternative } from "./alternatives.js";
import { writeProblem, type Routes } from "./routes.js";
import { onePerDeparture, stateOf, type DepartureMark } from "./timing.js";

type Criteria = Routes["criteria"];
type Gap = { from: number; until: number };
/** `until` is the last departure in it, and `end` is where it ends on the line. */
export type WindowPart = Gap & { end: number; level: "good" | "catch" | "unknown"; why: readonly string[]; rows: Alternative[]; /** Hours in it that were not worked out. They have no colour. */ skipped: Gap[] };
export type DepartureWindow = Gap & { kind: "window" | "unknown"; end: number; parts: WindowPart[] };

const HOUR = 3_600_000;
const why = (mark: DepartureMark): readonly string[] => {
  const { arrival, candidate: { failure }, judged } = mark;
  if (mark.kind !== "unknown") return judged.notes;
  return arrival === null ? [writeProblem(failure?.reason ?? "")] : ["Not all of the weather is known"];
};
/** Alike when they come to the same for the same reasons, whatever the figures. */
const alike = (a: DepartureMark, b: DepartureMark) => stateOf(a) === stateOf(b) && (a.kind === "unknown" || b.kind === "unknown" ? a.kind === b.kind && why(a).join() === why(b).join() : a.judged.key === b.judged.key);

/** `dark` is where there is no weather. `marks` are all ways at all departures. */
export function windowsOf(marks: readonly DepartureMark[], dark: readonly Gap[], criteria: Criteria): DepartureWindow[] {
  type Piece = { from: number; until: number; end: number; first: DepartureMark | null; why: readonly string[]; skipped: Gap[] };
  const pieces: Piece[] = [];
  const blank = (from: number, end: number, text: string) => {
    const last = pieces.at(-1);
    // Departures that need weather from after its end are not known for the same reason.
    if (last && last.end >= from && (!last.first || stateOf(last.first) === "unknown") && last.why.join() === text) Object.assign(last, { until: end, end });
    else pieces.push({ from, until: end, end, first: null, why: [text], skipped: [] });
  };
  const noWeather = writeProblem("forecast-gap");
  const list = onePerDeparture(marks);
  list.forEach((mark, index) => {
    const next = list[index + 1];
    const apart = next ? next.departure - mark.departure : HOUR;
    // One full hour that was left out, between two that are alike, does not break a window, but it stays marked as not worked out. More than that is not known.
    const bridged = !!next && apart > HOUR && apart <= 2 * HOUR && alike(mark, next) && !dark.some(({ from, until }) => from < next.departure && until > mark.departure);
    const end = mark.departure + (bridged ? apart : Math.min(apart, HOUR));
    const skipped = bridged ? [{ from: mark.departure + HOUR, until: next.departure }] : [];
    const last = pieces.at(-1);
    if (last?.first && last.end === mark.departure && alike(last.first, mark)) Object.assign(last, { until: mark.departure, end, skipped: [...last.skipped, ...skipped] });
    else pieces.push({ from: mark.departure, until: mark.departure, end, first: mark, why: why(mark), skipped });
    if (next && end < next.departure) blank(end, next.departure, dark.some(({ from, until }) => from < next.departure && until > end) ? noWeather : "Not worked out");
  });
  const lastEnd = pieces.at(-1)?.end ?? -Infinity;
  for (const { from, until } of dark) if (until > lastEnd) blank(Math.max(from, lastEnd), until, noWeather);

  const windows: DepartureWindow[] = [];
  for (const { first, why, skipped, ...times } of pieces) {
    const level = first ? stateOf(first) : "unknown";
    if (level === "none") continue;
    const kind = level === "unknown" ? "unknown" : "window";
    const part: WindowPart = { ...times, level, why, rows: [], skipped };
    const last = windows.at(-1);
    if (kind === "window" && last?.kind === kind && last.end === times.from) {
      last.parts.push(part);
      Object.assign(last, { until: times.until, end: times.end });
    } else windows.push({ kind, ...times, parts: [part] });
  }
  for (const { from, end, parts } of windows) {
    // What begins at the end belongs to the next one, or an option would stand in both.
    const inside = marks.filter((mark) => mark.departure >= from && mark.departure < end && stateOf(mark) !== "none");
    const { list: different, within } = alternativesOf(inside, criteria);
    for (const part of parts) {
      const here = ({ departure }: DepartureMark) => departure >= part.from && departure < part.end;
      part.rows = within ? different.filter(({ mark }) => here(mark)) : [];
      // Each part says what it is like, also when nothing in it stands out.
      if (!part.rows.length) part.rows = paired(list.filter((mark) => here(mark) && stateOf(mark) === part.level).flatMap((mark) => figuresOf(mark, criteria) ?? []).sort((a, b) => a.arrival - b.arrival).slice(0, 1), inside.filter(here).flatMap((mark) => figuresOf(mark, criteria) ?? []));
    }
  }
  return windows;
}

/** When there is no window: the departure that goes past a limit, or the latest arrival, by the smallest part of it. */
export function closestOf(marks: readonly DepartureMark[], criteria: Criteria): Alternative | null {
  const past = ({ mark: { candidate: { sample, marginMinutes } }, ms }: Alternative) => Math.max(0, ...sample.steps.flatMap(({ gustKn, waveM, periodS }) => [
    ...(gustKn === null ? [] : [gustKn / criteria.maxGustKn - 1]),
    ...(waveM === null ? [] : [waveM / criteria.maxWaveM - 1]),
    ...(periodS ? [criteria.minPeriodS / periodS - 1] : []),
  ]), marginMinutes === null ? 0 : (-marginMinutes * 60_000) / ms);
  const all = marks.filter((mark) => stateOf(mark) === "none").flatMap((mark) => figuresOf(mark, criteria) ?? []);
  return all.reduce<Alternative | null>((best, each) => (!best || past(each) < past(best) || (past(each) === past(best) && each.arrival < best.arrival) ? each : best), null);
}
