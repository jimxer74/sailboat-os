import { assessDepartures, type Criteria, type Screening } from "./index.js";

const criteriaKeys: readonly (keyof Criteria)[] = [
  "revision", "preferredWindMinKn", "preferredWindMaxKn", "preferredAngleMinDeg",
  "preferredAngleMaxDeg", "maxGustKn", "maxWaveM", "minPeriodS",
];

// Equal missing minutes can hide a gap moving to a different encounter.
function gaps(sample: ReturnType<typeof assessDepartures>["samples"][number]) {
  const spans: { from: number; until: number }[] = [];
  for (const encounter of sample.encounters) {
    if (!encounter.unknown.length) continue;
    const last = spans.at(-1);
    if (last && last.until === encounter.from) last.until = encounter.until;
    else spans.push({ from: encounter.from, until: encounter.until });
  }
  return spans;
}

function mismatch(before: Screening, after: Screening) {
  const a = before.candidate, b = after.candidate;
  if (a.id !== b.id) return "Candidate changed";
  if (a.routeRevision !== b.routeRevision || a.segments.length !== b.segments.length ||
      a.segments.some((leg,i) => leg.id !== b.segments[i]!.id || leg.headingDeg !== b.segments[i]!.headingDeg))
    return "Route changed";
  if (a.assumptionsRevision !== b.assumptionsRevision || a.segments.some((leg,i) => {
    const next = b.segments[i]!;
    return leg.durationMinutes !== next.durationMinutes || leg.assumedSpeedKn !== next.assumedSpeedKn ||
      leg.propulsion !== next.propulsion;
  })) return "Timing or propulsion changed";
  if (criteriaKeys.some(key => before.criteria[key] !== after.criteria[key])) return "Criteria changed";
  const old = before.forecast, latest = after.forecast;
  if (old.model !== latest.model || old.source !== latest.source) return "Model or source changed";
  if (latest.issuedAt <= old.issuedAt || latest.receivedAt < old.receivedAt) return "Vintages out of order";
  return null;
}

/** Compare only matched samples. The earlier vintage is reconstructed at
 * receipt for history, never offered as a current fallback. A missing row
 * or changed coverage cannot establish a gained or lost possibility. */
export function compareDepartures(before: Screening, after: Screening, now: number) {
  const current = assessDepartures(after, now);
  const blocked = (reason: string) => ({ comparable: false as const, reason, current });
  if (current.reason) return blocked(current.reason);
  const received = before.forecast.receivedAt;
  if (!Number.isSafeInteger(received) || received < 0 || received > now) return blocked("Prior forecast unavailable");
  const history = assessDepartures(before, received);
  const reason = history.reason ?? mismatch(before, after);
  if (reason) return blocked(reason);
  const prior = new Map(history.samples.map(s => [s.departure, s]));
  const matches = current.samples.flatMap(latest => {
    const earlier = prior.get(latest.departure);
    if (!earlier) return [];
    const change: "unknown" | "unchanged" | "lost" | "gained" =
      latest.status === "unknown" || earlier.status === "unknown" ? "unknown" :
      earlier.status === latest.status ? "unchanged" :
      latest.status === "review" ? "lost" : "gained";
    return [{ departure: latest.departure, change, earlier, latest,
      coverageChanged: JSON.stringify(gaps(earlier)) !== JSON.stringify(gaps(latest)) }];
  });
  if (!matches.length) return blocked("No matching departure samples");
  return {
    comparable: true as const, current, previousVintage: history.vintage, matches,
    gained: matches.filter(m => m.change === "gained").map(m => m.departure),
    lost: matches.filter(m => m.change === "lost").map(m => m.departure),
    onlyEarlier: before.departures.filter(at => !after.departures.includes(at)),
    onlyLater: after.departures.filter(at => !prior.has(at)),
  };
}
