/** Modelled underway configuration changes only. A complete trace with no
 * changes says nothing about preparation, other crew work or safe rest. */
import type { Place } from "./angle.js";
import type { Daylight } from "./opportunity.js";
import { storyOf, TRANSITIONS, type SailsSet } from "./sail-configurations.js";
import { lightOf } from "./sail-plan.js";

export type SailActivities = ReturnType<typeof sailActivities>;
type Step = { from: number; until: number; sails?: SailsSet; start?: Place };
type Passage = {
  id: string;
  departure: number;
  estimate: { arrival: number } | null;
  steps: readonly Step[];
};

/** Use the same change intervals as the option card and the same half-open
 * daylight bands as Simulate. Stop at a gap rather than invent a new start
 * for a change that might already be under way when the trace resumes. */
export function sailActivities({ id, departure, estimate, steps }: Passage, daylight: Daylight | null) {
  const known: Step[] = [];
  let next = departure;
  for (const step of steps) {
    const previous = known.at(-1)?.sails;
    const { sails, from, until } = step;
    if (!sails || from !== next || !Number.isSafeInteger(from) || !Number.isSafeInteger(until) || until <= from ||
        (estimate && until > estimate.arrival)) break;
    if (previous && !(previous.set === sails.set && previous.to === sails.to) &&
        (previous.to ?? previous.set) !== sails.set) break;
    known.push(step);
    next = until;
  }
  const changes = (storyOf(known)?.changes ?? []).map(({ at, until, to }) => {
    const step = known.find(({ from }) => from === at)!;
    const from = step.sails!.set;
    const transition = TRANSITIONS.find((item) => item.from === from && item.to === to);
    const parts = lightOf(at, until, daylight);
    const duration = (kind: "dark" | "light" | "unknown") =>
      parts.reduce((sum, part) => sum + (part.kind === kind ? part.until - part.from : 0), 0);
    return {
      at, until, from, to, start: step.start ?? null, startsIn: parts[0]!.kind,
      lightMs: duration("light"), darkMs: duration("dark"), unknownMs: duration("unknown"),
      complete: !!transition && until - at === transition.minutes * 60_000,
    };
  });
  const complete = known.length > 0 && known.length === steps.length && next === estimate?.arrival &&
    changes.every((change) => change.complete);
  const lightKnown = !!daylight && departure >= daylight.from && next <= daylight.until && known.length > 0;
  return {
    id, changes, complete, lightKnown,
    night: complete && lightKnown ? {
      starts: changes.filter(({ startsIn }) => startsIn === "dark").length,
      ms: changes.reduce((sum, change) => sum + change.darkMs, 0),
    } : null,
  };
}
