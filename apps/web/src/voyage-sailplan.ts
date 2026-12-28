import { hour, type Forecast } from "./ionian-forecast";
import { configurations, transitions, type ConfigurationId, type Equipment } from "./experiments/mvp-004a/configurations";
import { compareSailplans, limits } from "./experiments/mvp-004a/sailplan";
import { validPolar, type PolarTable } from "./voyage-polar";
import { previewWeather } from "./voyage-weather";

/**
 * Sails aboard the 1980 Hallberg-Rassy 38, as stated by the owner. Nothing else is recorded:
 * no areas, condition, wind ranges or handling limits.
 */
export const sailInventory = [
  "Mainsail with three reefs: R1, R2 and R3",
  "Genoa",
  "Staysail",
  "Drifter",
  "Headsails can be poled out",
] as const;

/** Combinations offered for comparison, taken from the placeholder data. One without a usable speed table reads Unknown. */
export const sailplans = [
  { id: "A", label: "Full main and drifter" },
  { id: "B", label: "Full main and genoa" },
  { id: "main-poled-genoa", label: "Full main and poled-out genoa" },
  { id: "C", label: "Poled-out genoa and staysail, main down" },
  { id: "D", label: "R1 main and reduced genoa" },
  { id: "E", label: "R2 main and staysail" },
  { id: "R3", label: "R3 main and staysail" },
] as const;
const labels = new Map<string, string>(sailplans.map(plan => [plan.id, plan.label]));

export type SailplanLeg = { start: number; end: number; course: number; miles: number; motorHours: number };
type Position = { latitude: number; longitude: number };
export type Wind = { windKn: number; windFromDeg: number } | null;
/** Wind at a place and UTC time. Null when the forecast has no value there. */
export type WindAt = (at: Position, utcMs: number) => Wind;

export type PlanResult =
  | { status: "complete"; minutes: number; changes: number; changeMinutes: number }
  | { status: "unknown" | "infeasible"; reason: string };
export type PlanStep = { label: string; utcMs: number; changeMinutes: number };
export type Strategy = PlanResult & { steps?: PlanStep[] };
export type SailplanComparison =
  | { status: "unknown"; reason: string }
  | { status: "compared"; held: { label: string; result: PlanResult }[]; fastest: Strategy; fewestChanges: Strategy;
      /** Legs under engine throughout. Legs with some engine time are compared under sail. */
      motoredLegs: number; partlyMotoredLegs: number; unchecked: boolean };

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const range = (value: unknown, min: number, max: number) => Array.isArray(value) && value.length === 2 &&
  finite(value[0]) && finite(value[1]) && value[0] >= min && value[1] <= max && value[0] < value[1];
const envelope = (value: unknown) => record(value) && range(value.windKn, 0, 100) && range(value.angleDeg, 0, 180);
const equipment = new Set<unknown>(["main", "drifter", "genoa", "staysail", "pole"] satisfies Equipment[]);
const gear = (value: unknown) => Array.isArray(value) && value.length > 0 && value.length <= equipment.size && value.every(v => equipment.has(v));

function table(value: unknown): value is PolarTable {
  if (!record(value) || !Array.isArray(value.winds) || !Array.isArray(value.rows) ||
      value.winds.length > 8 || value.rows.length > 8 || !value.winds.every(finite) ||
      !value.rows.every(row => record(row) && finite(row.angle) && Array.isArray(row.speeds) && row.speeds.every(finite)))
    return false;
  return validPolar(value as PolarTable);
}

type Catalog = { configurations: typeof configurations; transitions: typeof transitions };

/**
 * Runtime contract. Only entries marked synthetic are accepted: there is no review path for
 * measured HR38 tables yet, so one claiming that is refused instead of shown as verified.
 */
export function acceptCatalog(plans: unknown, edges: unknown): Catalog {
  const list = Array.isArray(plans) && plans.length <= 16 ? plans : [];
  const count = new Map<unknown, number>();
  for (const plan of list) if (record(plan)) count.set(plan.id, (count.get(plan.id) ?? 0) + 1);
  const accepted = list.filter(plan => record(plan) && typeof plan.id === "string" && labels.has(plan.id) &&
    count.get(plan.id) === 1 && plan.evidence === "synthetic" && gear(plan.equipment) &&
    typeof plan.clearForedeck === "boolean" && envelope(plan.envelope) && table(plan.polar));
  const ids = new Set(accepted.map(plan => plan.id));
  const changes = (Array.isArray(edges) && edges.length <= 64 ? edges : []).filter(edge => record(edge) &&
    ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to && gear(edge.equipment) &&
    typeof edge.clearForedeck === "boolean" && envelope(edge.envelope) &&
    Number.isInteger(edge.minutes) && (edge.minutes as number) >= 1 && (edge.minutes as number) <= 60 &&
    finite(edge.workload) && edge.workload >= 0);
  return structuredClone({ configurations: accepted, transitions: changes }) as unknown as Catalog;
}

export function forecastWind(batch: Forecast[]): WindAt {
  return (at, utcMs) => {
    const { wind, windFrom } = previewWeather(batch, at, utcMs, false);
    return wind === null || windFrom === null ? null : { windKn: wind, windFromDeg: windFrom };
  };
}

const maxChangePoints = 6;
const minLegNm = .01;
const underEngine = (leg: SailplanLeg) => leg.motorHours >= leg.end - leg.start - 1e-6;
const unknown = (reason: string) => ({ status: "unknown" as const, reason });

/**
 * Compares sail combinations over one planned track. Display only: the result never feeds back
 * into routing, ranking or alarms. Wind is looked up again for each combination's own timing.
 */
export function sailplanComparison(option: {
  legs?: readonly SailplanLeg[]; positions?: readonly Position[]; leaveUtc: string;
}, windAt: WindAt | undefined, plans: unknown = configurations, edges: unknown = transitions): SailplanComparison {
  const { legs, positions } = option;
  const departure = Date.parse(option.leaveUtc);
  if (!windAt) return unknown("No forecast for this route.");
  if (!Array.isArray(legs) || !legs.length || !Array.isArray(positions) || positions.length !== legs.length + 1 ||
      !Number.isFinite(departure) || positions.some(p => !p || !finite(p.latitude) || !finite(p.longitude)) ||
      legs.some(leg => !leg || ![leg.start, leg.end, leg.course, leg.miles, leg.motorHours].every(finite) ||
        leg.end < leg.start || leg.miles < 0 || leg.motorHours < 0 ||
        // Distance without time, or more than a minute with almost no distance, is not a usable leg.
        (leg.miles >= minLegNm ? leg.end <= leg.start : leg.end - leg.start > 1 / 60 + 1e-9)))
    return unknown("Route details are incomplete.");
  // A leg too short to compare passes its distance on, so later wind lookups keep their time.
  const kept: { leg: SailplanLeg; i: number }[] = [];
  let carried = 0;
  for (const [i, leg] of legs.entries()) {
    if (leg.miles < minLegNm) { carried += leg.miles; continue; }
    kept.push({ leg: { ...leg, miles: leg.miles + carried }, i });
    carried = 0;
  }
  if (kept.length) kept[kept.length - 1].leg.miles += carried;
  if (!kept.length || kept.length > limits.trackLegs) return unknown("Route has too many or too few legs to compare.");
  if (kept.some(({ leg }) => leg.miles > 100)) return unknown("A route leg is longer than the 100 NM this comparison supports.");
  const catalog = acceptCatalog(plans, edges);
  if (!catalog.configurations.length) return unknown("No usable speed tables.");
  const sailing = kept.flatMap(({ leg }, i) => underEngine(leg) ? [] : [i]);
  if (!sailing.length) return unknown("This route is planned under engine, so there are no sailing legs to compare.");

  const hours = limits.minutes / 60;
  const engineLegs = kept.map(({ leg, i }) => {
    const a = positions[i], b = positions[i + 1];
    const middle = { latitude: (a.latitude + b.latitude) / 2, longitude: (a.longitude + b.longitude) / 2 };
    const motored = underEngine(leg);
    return {
      distanceNm: leg.miles, courseDeg: ((leg.course % 360) + 360) % 360,
      ...(motored ? { motorKn: leg.miles / (leg.end - leg.start) } : {}),
      periods: motored ? [] : Array.from({ length: hours }, (_, h) => {
        const wind = windAt(middle, departure + (h + .5) * hour);
        const usable = !!wind && finite(wind.windKn) && wind.windKn >= 0 && wind.windKn <= 100 && finite(wind.windFromDeg);
        return { untilMinute: (h + 1) * 60,
          weather: usable ? { windKn: wind.windKn, windFromDeg: ((wind.windFromDeg % 360) + 360) % 360 } : null };
      }),
    };
  });

  // Every combination may be set at departure without a change. Later changes are tried at evenly
  // spaced sailing legs, with fewer of them when the search would exceed its budget.
  function search(points: number) {
    const changeAt = [...new Set(Array.from({ length: points }, (_, n) =>
      sailing[Math.floor((n + 1) * sailing.length / (points + 1))]))].filter(index => index !== sailing[0]);
    return catalog.configurations.map(plan => ({ plan, ...compareSailplans({
      departureMinute: 0, initial: plan.id as ConfigurationId, equipment: ["main", "genoa", "staysail", "drifter", "pole"],
      clearForedeck: true, legs: engineLegs, changeAt,
    }, catalog.configurations, catalog.transitions) }));
  }
  let runs: ReturnType<typeof search>;
  try {
    let points = Math.min(maxChangePoints, sailing.length - 1);
    runs = search(points);
    while (points > 0 && runs.some(run => run.truncated)) runs = search(--points);
  } catch (error) {
    if (error instanceof RangeError) return unknown("Route or wind values are outside the range this comparison supports.");
    throw error;
  }

  type Alternative = (typeof runs)[number]["fixed"];
  const result = (value: Alternative): PlanResult => value.status === "complete"
    ? { status: "complete", minutes: value.arrivalMinute, changes: value.changes, changeMinutes: value.changeMinutes }
    : { status: value.status, reason: value.reason };
  function best(key: "fastest" | "lowWorkload"): Strategy {
    const complete = runs.flatMap(run => { const value = run[key]; return value.status === "complete" ? [{ run, value }] : []; });
    if (!complete.length) {
      const failed = runs.map(run => run[key]);
      return result(failed.find(value => value.status === "unknown") ?? failed[0]);
    }
    complete.sort(({ value: a }, { value: b }) => key === "fastest"
      ? a.arrivalMinute - b.arrivalMinute || a.workload - b.workload
      : a.workload - b.workload || a.changes - b.changes || a.arrivalMinute - b.arrivalMinute);
    const { run, value } = complete[0];
    const steps: PlanStep[] = [{ label: labels.get(run.plan.id)!, utcMs: departure, changeMinutes: 0 }];
    for (const leg of value.legs) if (leg.change) steps.push({ label: labels.get(leg.configuration)!,
      utcMs: departure + leg.change.startMinute * 60000, changeMinutes: leg.change.endMinute - leg.change.startMinute });
    return { ...result(value), steps };
  }
  const held = sailplans.map(({ id, label }) => {
    const run = runs.find(candidate => candidate.plan.id === id);
    return { label, result: run ? result(run.fixed) : unknown("no speed table") };
  });
  return { status: "compared", held, fastest: best("fastest"), fewestChanges: best("lowWorkload"),
    motoredLegs: kept.length - sailing.length,
    partlyMotoredLegs: kept.filter(({ leg }) => leg.motorHours > 0 && !underEngine(leg)).length, unchecked: runs.some(run => run.truncated || run.unknownBranches > 0) };
}

type SailplanCard = { sailplanLegs?: SailplanLeg[]; positions?: readonly Position[]; leaveUtc: string };
/** Shared by the route panel and the Compare dialog, so each route is compared once per forecast. */
const memo = new WeakMap<SailplanLeg[], { windAt: WindAt; comparison: SailplanComparison }>();

/** The result when it needs no search: already compared, or no legs to compare. */
export function knownSailplans(card: SailplanCard, windAt: WindAt | undefined): SailplanComparison | undefined {
  if (!windAt || !card.sailplanLegs) return sailplanComparison({ positions: card.positions, leaveUtc: card.leaveUtc }, windAt);
  const entry = memo.get(card.sailplanLegs);
  return entry?.windAt === windAt ? entry.comparison : undefined;
}

export function cardSailplans(card: SailplanCard, windAt: WindAt | undefined): SailplanComparison {
  const known = knownSailplans(card, windAt);
  if (known) return known;
  const comparison = sailplanComparison({ legs: card.sailplanLegs, positions: card.positions, leaveUtc: card.leaveUtc }, windAt);
  memo.set(card.sailplanLegs!, { windAt: windAt!, comparison });
  return comparison;
}
