import type { Evidence } from "./evidence.js";
import { clock } from "./format.js";
import type { Current } from "./goals.js";
import type { PassagePlan } from "./scenario.js";
import { compareDepartures } from "./weather-window/compare.js";
import { assessDepartures, type Criteria, type Screening } from "./weather-window/index.js";

type Assessment = ReturnType<typeof assessDepartures>;
type Sample = Assessment["samples"][number];

/** One start time that was checked. Nothing is said about the times between them. */
export type PassageRow = {
  departure: number;
  arrival: number;
  /** What it comes to, and how that changed since the forecast before. */
  result: string;
  /** Every known restriction and everything missing, also when both apply. */
  reasons: string[];
  parts: { from: number; until: number; state: "fits" | "outside" | "unknown" }[];
  sample: Sample;
};

export type PassageView = {
  name: string;
  /** The active cruising goal, only when the crew linked this idea to it. */
  goal: string | null;
  status: { text: string; fits: boolean };
  rows: PassageRow[];
  plan: PassagePlan;
  /** The forecast in use now, or null when there is none that may be used. */
  vintage: Assessment["vintage"];
  /** Said when the last forecast is for something else, such as the route before it was changed. */
  mismatch: boolean;
  /** The forecast it was compared with, or why there was no comparison. */
  compared: { issuedAt: number } | { problem: string } | null;
};

/**
 * An idea for a passage, judged by the weather-window engine at the times the crew is thinking of.
 * Null when there is nothing to think about: no idea, not lying still, or every start time has passed.
 */
export function viewPassage({ passage, now, physicalContext, utcOffsetMinutes }: Evidence, goal: Current | null): PassageView | null {
  const plan = passage?.plans.at(-1);
  if (!passage || !plan || !["at-anchor", "moored"].includes(physicalContext.value) || !plan.departures.some((at) => at >= now)) return null;
  const linked = goal && goal.revision.status === "active" && goal.id === passage.goalId ? goal : null;
  const screening = ({ routeRevision, assumptionsRevision, segments, criteria, departures }: PassagePlan, forecast: Screening["forecast"]): Screening => ({
    candidate: { id: passage.id, routeRevision, assumptionsRevision, segments, ...(linked ? { intentId: linked.id } : {}) },
    criteria,
    departures,
    forecast,
  });
  const base = { name: passage.name, goal: linked?.revision.goal.objective ?? null, plan };
  // The latest issue is the only one in use. An earlier one is history, even while the latest cannot be used.
  const [before, latest] = [passage.forecasts.at(-2), passage.forecasts.at(-1)];
  if (!latest) return { ...base, status: { text: "No forecast", fits: false }, rows: [], vintage: null, mismatch: false, compared: null };

  const assessed = assessDepartures(screening(plan, latest), now);
  // The forecast before is judged by what the crew had entered when it arrived, so a change of mind is not taken for a change in the weather.
  const planThen = before && passage.plans.filter(({ enteredAt }) => enteredAt <= before.receivedAt).at(-1);
  const comparison = before && planThen && !assessed.reason ? compareDepartures(screening(planThen, before), screening(plan, latest), now) : null;
  const changes = new Map(comparison?.comparable ? comparison.matches.map((match) => [match.departure, match]) : []);

  const at = (time: number) => clock(time, utcOffsetMinutes);
  const rows = assessed.samples
    .filter(({ departure }) => departure >= now)
    .map((sample): PassageRow => {
      const match = changes.get(sample.departure);
      const lostCover = match?.coverageChanged && match.earlier.unknownMinutes === 0;
      return {
        departure: sample.departure,
        arrival: sample.arrival,
        result:
          sample.status === "favorable-for-exploration" ? (match?.change === "gained" ? "Weather now fits" : "Weather fits")
          : sample.status === "review" ? (match?.change === "lost" ? "Weather no longer fits" : "Weather does not fit")
          : lostCover ? "Weather no longer known" : "Weather not known",
        reasons: assessed.reason ? [] : [...sample.limits.map((limit) => writeLimit(limit, sample, plan.criteria)), ...writeUnknown(sample, at)],
        parts: sample.encounters.map(({ from, until, limits, unknown }) => ({ from, until, state: unknown.length ? "unknown" : limits.length ? "outside" : "fits" })),
        sample,
      };
    });
  const fitting = rows.filter(({ sample }) => sample.status === "favorable-for-exploration");
  const text =
    assessed.reason === "Forecast expired" ? "Forecast expired"
    : assessed.reason ? "No forecast"
    : fitting.length === 1 ? `Weather fits ${at(fitting[0]!.departure)}`
    : fitting.length ? `Weather fits ${fitting.length} of ${rows.length} times`
    : rows.some(({ sample }) => sample.status === "unknown") ? "Weather not known"
    : "Weather does not fit";
  return {
    ...base,
    status: { text, fits: fitting.length > 0 },
    rows,
    vintage: assessed.vintage,
    mismatch: assessed.reason === "Forecast reference mismatch",
    compared: !comparison ? null : comparison.comparable ? { issuedAt: before!.issuedAt } : { problem: comparison.reason },
  };
}

function writeLimit(limit: string, { knownMax }: Sample, criteria: Criteria): string {
  switch (limit) {
    case "Gust above limit": return `Gusts ${knownMax.gustKn} kn, limit ${criteria.maxGustKn}`;
    case "Wave height above limit": return `Waves ${knownMax.waveM} m, limit ${criteria.maxWaveM}`;
    case "Wind outside preference": return `Wind not ${criteria.preferredWindMinKn}–${criteria.preferredWindMaxKn} kn`;
    case "Wind angle outside preference": return `Wind not ${criteria.preferredAngleMinDeg}–${criteria.preferredAngleMaxDeg}° off the bow`;
    case "Short wave period": return `Waves less than ${criteria.minPeriodS} s apart`;
    default: return limit;
  }
}

function writeUnknown({ encounters, unknown }: Sample, at: (time: number) => string): string[] {
  const gaps: { from: number; until: number }[] = [];
  for (const { from, until, unknown: missing } of encounters) {
    if (!missing.includes("No segment forecast")) continue;
    const last = gaps.at(-1);
    if (last?.until === from) last.until = until;
    else gaps.push({ from, until });
  }
  const others = unknown.filter((reason) => reason !== "No segment forecast").map((reason) => reason.toLowerCase());
  return [...gaps.map(({ from, until }) => `No forecast ${span(from, until, at)}`), ...(others.length ? [`Not usable: ${others.join(", ")}`] : [])];
}

/** Mon 09:00–12:00, or with both days when they differ. */
export function span(from: number, until: number, at: (time: number) => string): string {
  const [a, b] = [at(from), at(until)];
  return `${a}–${a.slice(0, 3) === b.slice(0, 3) && until - from < 24 * 3_600_000 ? b.slice(4) : b}`;
}
