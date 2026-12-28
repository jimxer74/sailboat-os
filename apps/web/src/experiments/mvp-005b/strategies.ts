import { screenPassages, type Exposure, type Route, type SyntheticLimit } from "../mvp-005a/screen";

const bounds = { options: 3, minutes: 48 * 60, windows: 48, barriers: 8, dependencies: 8, prerequisites: 8 } as const;

export type Option = {
  id: string;
  kind: "original" | "delay" | "alternate";
  departureMinute: number;
  durationMinutes: number;
};
type Status = "available" | "unavailable" | "unknown";
export type Dependency = { id: string; status: Status; review: "synthetic-reviewed" | "unreviewed"; source: string; revision: string };
export type Barrier = {
  id: string;
  category: "steering-fallback" | "communications" | "refuge" | "conventional-drogue" | "series-drogue" | "sea-anchor";
  source: string;
  revision: string;
  applicability: "synthetic-reviewed" | "inapplicable" | "unknown";
  condition: "supported" | "failed" | "unknown";
  prerequisites: readonly string[];
};
type Fixture = {
  decisionMinute: number;
  weather: readonly Exposure[];
  options: readonly Option[];
  limits: readonly SyntheticLimit[];
  barriers: readonly Barrier[];
  dependencies: readonly Dependency[];
};

const label = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 160;
const hourAligned = (value: number) => Number.isSafeInteger(value) && value >= 0 && value % 60 === 0;
const categories = ["steering-fallback", "communications", "refuge", "conventional-drogue", "series-drogue", "sea-anchor"];

function validate(fixture: Fixture) {
  const { decisionMinute, weather, options, barriers, dependencies } = fixture;
  if (!hourAligned(decisionMinute) || decisionMinute >= bounds.minutes ||
      !Array.isArray(options) || !options.length || options.length > bounds.options ||
      !Array.isArray(weather) || weather.length > bounds.windows ||
      !Array.isArray(barriers) || barriers.length > bounds.barriers ||
      !Array.isArray(dependencies) || dependencies.length > bounds.dependencies)
    throw new RangeError("Synthetic comparison exceeds fixture bounds");

  const ids = new Set<string>();
  for (const option of options as readonly Option[]) {
    if (!option || !label(option.id) || ids.has(option.id) || !["original", "delay", "alternate"].includes(option.kind) ||
        !hourAligned(option.departureMinute) || option.departureMinute < decisionMinute ||
        !hourAligned(option.durationMinutes) || option.durationMinutes === 0 || option.durationMinutes > bounds.minutes ||
        !Number.isSafeInteger(option.departureMinute + option.durationMinutes))
      throw new RangeError("Invalid synthetic passage timing or identity");
    ids.add(option.id);
  }
  const originals = options.filter(option => option.kind === "original");
  if (originals.length !== 1 || options.some(option => option.kind === "delay" &&
      (option.departureMinute <= originals[0].departureMinute || option.durationMinutes !== originals[0].durationMinutes)))
    throw new RangeError("One original and comparable delayed timings required");

  let end = 0;
  for (const window of weather as readonly Exposure[]) {
    if (!window || !hourAligned(window.startMinute) || window.startMinute < end ||
        window.endMinute !== window.startMinute + 60 || window.endMinute > bounds.minutes ||
        !label(window.source) || !label(window.revision) ||
        !["supported", "partial", "unknown", "invalid"].includes(window.coverage))
      throw new RangeError("Invalid, unordered or overlapping shared weather window");
    end = window.endMinute;
  }

  validateReadiness(barriers, dependencies);
}

function validateReadiness(barriers: readonly Barrier[], dependencies: readonly Dependency[]) {
  const ids = new Set<string>();
  for (const dependency of dependencies) {
    if (!dependency || ![dependency.id, dependency.source, dependency.revision].every(label) ||
        ids.has(dependency.id) || !["available", "unavailable", "unknown"].includes(dependency.status) ||
        !["synthetic-reviewed", "unreviewed"].includes(dependency.review))
      throw new RangeError("Invalid or duplicate dependency");
    ids.add(dependency.id);
  }
  ids.clear();
  for (const barrier of barriers) {
    if (!barrier || ![barrier.id, barrier.source, barrier.revision].every(label) ||
        ids.has(barrier.id) || !categories.includes(barrier.category) ||
        !["synthetic-reviewed", "inapplicable", "unknown"].includes(barrier.applicability) ||
        !["supported", "failed", "unknown"].includes(barrier.condition) ||
        !Array.isArray(barrier.prerequisites) || !barrier.prerequisites.length || barrier.prerequisites.length > bounds.prerequisites)
      throw new RangeError("Invalid or duplicate synthetic barrier");
    const seenPrerequisites = new Set<string>();
    for (let index = 0; index < barrier.prerequisites.length; index++) {
      const prerequisite = barrier.prerequisites[index];
      if (!Object.hasOwn(barrier.prerequisites, index) || !label(prerequisite) || seenPrerequisites.has(prerequisite))
        throw new RangeError("Invalid or duplicate synthetic prerequisite");
      seenPrerequisites.add(prerequisite);
    }
    ids.add(barrier.id);
  }
}

function assessReadiness(barriers: readonly Barrier[], dependencies: readonly Dependency[]) {
  const records = new Map(dependencies.map(dependency => [dependency.id, dependency]));
  return barriers.map(barrier => {
    const prerequisites = barrier.prerequisites.map(id => {
      const record = records.get(id);
      if (!record) return { id, status: "unknown" as const, reason: "dependency evidence missing" };
      return record.review === "synthetic-reviewed" ? { ...record } :
        { ...record, status: "unknown" as const, reason: "dependency evidence unreviewed" };
    });
    const unavailableReasons = [
      ...(barrier.condition === "failed" ? ["condition failed"] : []),
      ...(barrier.applicability === "inapplicable" ? ["inapplicable"] : []),
      ...prerequisites.filter(p => p.status === "unavailable").map(p => "unavailable: " + p.id),
    ];
    const unknownReasons = [
      ...(barrier.condition === "unknown" ? ["condition unknown"] : []),
      ...(barrier.applicability === "unknown" ? ["applicability unreviewed"] : []),
      ...prerequisites.filter(p => p.status === "unknown").map(p => "unknown: " + p.id),
    ];
    const status: Status = unavailableReasons.length ? "unavailable" : unknownReasons.length ? "unknown" : "available";
    return { ...barrier, prerequisites, status, unavailableReasons, unknownReasons };
  });
}

function toRoute(option: Option, weather: readonly Exposure[]): Route {
  const { departureMinute, durationMinutes, id } = option;
  const arrival = departureMinute + durationMinutes;
  return { id, durationMinutes,
    intervals: weather.filter(window => window.startMinute >= departureMinute && window.endMinute <= arrival).map(window => ({
      ...window,
      startMinute: window.startMinute - departureMinute,
      endMinute: window.endMinute - departureMinute,
      // Preserve the supplied preceding-hour end; never align a bad sample to the route window.
      gustWindowEndMinute: Number.isSafeInteger(window.gustWindowEndMinute) && window.gustWindowEndMinute! <= bounds.minutes
        ? window.gustWindowEndMinute! - departureMinute : undefined,
    })),
  };
}

/** All times share one clock. Planner timestamps can include fractional minutes. */
export function strategyTiming(decisionMinute: number, departureMinute: number, plannedArrivalMinute: number) {
  return {
    waitMinutes: departureMinute - decisionMinute,
    plannedElapsedMinutes: plannedArrivalMinute - decisionMinute,
  };
}

export function compareStrategies(fixture: Fixture) {
  validate(fixture);
  const routes = fixture.options.map(option => toRoute(option, fixture.weather));
  const scenarios = screenPassages(routes, fixture.limits).map(scenario => {
    const options = scenario.routes.map((route, index) => {
      const option = fixture.options[index];
      const plannedArrivalMinute = option.departureMinute + option.durationMinutes;
      return { ...route, kind: option.kind, departureMinute: option.departureMinute, plannedArrivalMinute,
        ...strategyTiming(fixture.decisionMinute, option.departureMinute, plannedArrivalMinute),
        knownBreaches: route.margins.filter(row => row.status === "exceeded").map(row => row.metric),
        requiredUnknowns: route.margins.filter(row => !row.complete).map(row => row.metric),
        weatherHorizonExceeded: plannedArrivalMinute > bounds.minutes };
    });
    const positiveAssessedOptions = options.filter(option => option.assessedLimits === "positive-assessed-margins")
      .map(option => option.id);
    return { scenario: scenario.scenario, options, positiveAssessedOptions,
      outcome: positiveAssessedOptions.length ? "positive-assessed-margin-option-exists" : "no-established-assessed-option" };
  });
  return { scenarios, contingencyReadiness: assessReadiness(fixture.barriers, fixture.dependencies),
    limitation: "Synthetic evidence only. Assessed margins and contingency readiness provide no passage clearance." };
}
