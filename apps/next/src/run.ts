import type { Evidence } from "./evidence.js";
import type { PhysicalContext, Scenario } from "./scenario.js";
import { evidenceAt, type Report } from "./world.js";

/** One run of one scenario. Same scenario, reports and time always give the same evidence. */
export type Run = {
  readonly scenario: Scenario;
  readonly now: number;
  /** The latest time reached, which is where a replay stops. */
  readonly furthest: number;
  readonly reports: readonly Report[];
};

type NewReport = Report extends infer R ? (R extends Report ? Omit<R, "at"> : never) : never;

export const startRun = (scenario: Scenario): Run => ({ scenario, now: scenario.start, furthest: scenario.start, reports: [] });

export function step(run: Run): Run {
  const now = Math.min(run.scenario.end, run.now + run.scenario.stepMs);
  return { ...run, now, furthest: Math.max(run.furthest, now) };
}

/** Back to the start, keeping what the skipper reported so it happens again at the same times. */
export const rewind = (run: Run): Run => ({ ...run, now: run.scenario.start });

/** A new report during a replay starts a different history, so the old one from here on is dropped. */
export function report(run: Run, entry: NewReport): Run {
  // Adjusting the same thing several times at one moment counts as one report.
  const kept = run.reports.filter((old) => old.at < run.now || (old.at === run.now && old.kind !== entry.kind));
  return { ...run, furthest: run.now, reports: [...kept, { ...entry, at: run.now } as Report] };
}

/** At anchor or at a marina, as last reported by now. At anchor when nobody has said, because that keeps the anchor alarm in sight. */
export function heldOf({ scenario, reports, now }: Run): PhysicalContext {
  const last = reports.filter((entry) => entry.kind === "physical-context" && entry.at <= now).at(-1);
  const known = last?.kind === "physical-context" ? [last.value, last.held] : [scenario.initial.physicalContext];
  return known.includes("moored") ? "moored" : "at-anchor";
}

export const atEnd = (run: Run): boolean => run.now >= run.scenario.end;
export const evidenceOf = (run: Run): Evidence => evidenceAt(run.scenario, [...run.reports], run.now);
