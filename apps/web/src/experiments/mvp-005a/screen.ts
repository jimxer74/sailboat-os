const bounds = { routes: 3, intervals: 64, minutes: 48 * 60, limits: 8 } as const;

export type Reading = {
  value: number;
  unit: string;
  frame: string;
  quality: "supported" | "partial" | "unknown" | "invalid";
};
type Metric = "sustained" | "gust" | "hs";
const metrics = {
  sustained: { unit: "kn", frame: "true-wind-10m-sustained", max: 200 },
  gust: { unit: "kn", frame: "true-wind-10m-preceding-hour-max", max: 200 },
  hs: { unit: "m", frame: "significant-wave-height", max: 40 },
} as const;
const keys = Object.keys(metrics) as Metric[];
export type SyntheticLimit = {
  metric: Metric;
  upper: number;
  unit: string;
  frame: string;
  source: string;
  review: "synthetic-reviewed" | "unreviewed";
  applicability: "fixture-only" | "unknown";
};
export type Exposure = {
  startMinute: number;
  endMinute: number;
  source: string;
  revision: string;
  coverage: "supported" | "partial" | "unknown" | "invalid";
  sustained?: Reading;
  gust?: Reading;
  gustWindowEndMinute?: number;
  hs?: Reading;
  period?: Reading;
  waveFrom?: Reading;
  heading?: Reading;
  speed?: Reading;
  depth?: Reading;
  current?: Reading;
};
export type Route = {
  id: string;
  durationMinutes: number;
  intervals: readonly Exposure[];
  resilience?: { source: string; revision: string; note: string };
};

const isFiniteRange = (value: number, lower: number, upper: number) =>
  Number.isFinite(value) && value >= lower && value <= upper;
const minute = (value: number) => Number.isSafeInteger(value) && isFiniteRange(value, 0, bounds.minutes);
const text = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 160;

function validate(routes: readonly Route[], limits: readonly SyntheticLimit[]) {
  if (!Array.isArray(routes) || !routes.length || routes.length > bounds.routes ||
      !Array.isArray(limits) || limits.length > bounds.limits)
    throw new RangeError("Synthetic screening input exceeds fixture bounds");
  const seenLimits = new Set<Metric>();
  for (const limit of limits as readonly SyntheticLimit[]) {
    if (!limit || !keys.includes(limit.metric) || seenLimits.has(limit.metric) || !text(limit.source))
      throw new RangeError("Invalid or duplicate synthetic limit");
    seenLimits.add(limit.metric);
  }
  const seenRoutes = new Set<string>();
  for (const route of routes as readonly Route[]) {
    if (!route || !text(route.id) || seenRoutes.has(route.id) || !minute(route.durationMinutes) ||
        !route.durationMinutes || !Array.isArray(route.intervals) || route.intervals.length > bounds.intervals ||
        (route.resilience && ![route.resilience.source, route.resilience.revision, route.resilience.note].every(text)))
      throw new RangeError("Invalid synthetic route");
    seenRoutes.add(route.id);
    let end = 0;
    for (const interval of route.intervals as readonly Exposure[]) {
      if (!interval || !minute(interval.startMinute) || !minute(interval.endMinute) ||
          interval.startMinute < end || interval.endMinute <= interval.startMinute ||
          interval.endMinute > route.durationMinutes || !text(interval.source) || !text(interval.revision) ||
          !["supported", "partial", "unknown", "invalid"].includes(interval.coverage))
        throw new RangeError("Invalid, unordered or overlapping exposure interval");
      end = interval.endMinute;
    }
  }
}

type Evidence =
  | { quality: "supported" | "partial"; value: number }
  | { quality: "unknown" | "invalid"; reason: string };

function read(value: Reading | undefined, unit: string, frame: string, max: number, min = 0): Evidence {
  if (!value || value.quality === "unknown") return { quality: "unknown", reason: "missing evidence" };
  if ((value.quality !== "supported" && value.quality !== "partial") || !isFiniteRange(value.value, min, max))
    return { quality: "invalid", reason: "invalid evidence" };
  if (value.unit !== unit || value.frame !== frame)
    return { quality: "invalid", reason: "incompatible units or reference frame" };
  return { quality: value.quality, value: value.value };
}

function exposure(interval: Exposure, metric: Metric, stress: boolean): Evidence {
  if (interval.coverage === "unknown" || interval.coverage === "invalid")
    return { quality: interval.coverage, reason: "interval coverage is " + interval.coverage };
  const { unit, frame, max } = metrics[metric];
  const evidence = read(interval[metric], unit, frame, max);
  if (!("value" in evidence)) return evidence;
  if (metric === "gust") {
    const end = interval.gustWindowEndMinute;
    // The sample describes its preceding hour. A partial overlap cannot
    // localize the maximum to passage time, so do not claim that exposure.
    if (end === undefined || !minute(end) || end < 60 || end % 60 !== 0 ||
        interval.startMinute !== end - 60 || interval.endMinute !== end)
      return { quality: "unknown", reason: "gust window does not match the exposure interval" };
  }
  return { quality: interval.coverage === "partial" ? "partial" : evidence.quality,
    value: evidence.value + (stress && metric !== "hs" ? 10 : 0) };
}

function intervalMargin(metric: Metric, evidence: Evidence, limit?: SyntheticLimit) {
  const { unit, frame, max } = metrics[metric];
  if (!("value" in evidence))
    return { metric, evidence, status: "unknown" as const, reason: evidence.reason };
  if (!limit || limit.review !== "synthetic-reviewed" || limit.applicability !== "fixture-only" ||
      limit.unit !== unit || limit.frame !== frame || !isFiniteRange(limit.upper, 0, max))
    return { metric, evidence, status: "unknown" as const, reason: "missing or incompatible reviewed fixture limit" };
  const margin = limit.upper - evidence.value;
  const status = margin < 0 ? "exceeded" : evidence.quality === "partial" ? "unknown" : margin === 0 ? "at-limit" : "positive";
  return { metric, evidence, limit, margin, status };
}

function assessSea(interval: Exposure) {
  const inputs = {
    hs: read(interval.hs, "m", metrics.hs.frame, 40),
    period: read(interval.period, "s", "intrinsic-peak-period", 40, 0.5),
    depth: read(interval.depth, "m", "water-depth", 12000, 0.1),
    current: read(interval.current, "kn", "current-magnitude", 30),
    waveFrom: read(interval.waveFrom, "deg", "true-wave-from", 359.999999),
    heading: read(interval.heading, "deg", "true-water-relative-heading", 359.999999),
    speed: read(interval.speed, "kn", "speed-through-water", 50),
  };
  if (interval.coverage !== "supported") return { inputs,
    dispersion: { status: "unknown", reason: "interval coverage incomplete" },
    direction: { status: "unknown", reason: "interval coverage incomplete" } };
  const { hs, period, depth, current, waveFrom, heading } = inputs;
  const angle = "value" in waveFrom && "value" in heading
    ? Math.abs((waveFrom.value - heading.value + 540) % 360 - 180) : undefined;
  const direction = waveFrom.quality === "supported" && heading.quality === "supported" && angle !== undefined
    ? { status: "supported", relativeWaveFromDeg: angle, sector: angle === 180 ? "following" :
      angle >= 135 ? "aft quarter" : "outside aft quarter" }
    : { status: "unknown", reason: "comparable wave-from direction and true heading required" };
  if (!("value" in period) || period.quality !== "supported" || !("value" in depth) || depth.quality !== "supported" ||
      !("value" in current) || current.quality !== "supported" || current.value !== 0)
    return { inputs, direction, dispersion: { status: "unknown", reason: "intrinsic peak period, depth and explicit zero-current fixture evidence required" } };
  const wavelengthM = 9.81 * period.value ** 2 / (2 * Math.PI);
  if (depth.value < wavelengthM / 2)
    return { inputs, direction, dispersion: { status: "unknown", reason: "deep-water approximation unsupported by depth" } };
  return { inputs, direction, dispersion: { status: "deep-water-approximation", wavelengthM,
    hsOverWavelength: "value" in hs && hs.quality === "supported" ? hs.value / wavelengthM : undefined,
    note: "Hs is significant wave height. Wavelength and Hs/L are screening indicators." } };
}

const mechanisms = [
  ["knockdown", ["margins.sustained", "margins.gust", "margins.hs"], "Loaded righting behavior and rig configuration"],
  ["capsize", ["margins.hs", "sea.dispersion"], "Loaded stability and dynamic response"],
  ["broaching", ["sea.direction", "margins.hs"], "Directional control and dynamics"],
  ["pitchpole", ["sea.direction", "sea.dispersion"], "Pitch response and loading"],
  ["severe rolling", ["sea.direction", "sea.inputs.period"], "Roll response and damping"],
  ["structural, rig or steering overload", ["margins.sustained", "margins.gust", "margins.hs"], "Load capacity and steering response"],
] as const;

export function screenPassages(routes: readonly Route[], limits: readonly SyntheticLimit[]) {
  validate(routes, limits);
  const byMetric = new Map(limits.map(limit => [limit.metric, limit]));
  return [false, true].map(stress => ({
    scenario: stress ? "synthetic +10 kn sustained and gust" : "synthetic baseline",
    routes: routes.map(route => {
      let lastEnd = 0;
      let continuous = true;
      const intervals = route.intervals.map(interval => {
        if (interval.startMinute !== lastEnd) continuous = false;
        lastEnd = interval.endMinute;
        const margins = keys.map(metric => intervalMargin(metric, exposure(interval, metric, stress), byMetric.get(metric)));
        return { interval, margins, sea: assessSea(interval) };
      });
      const timeCovered = continuous && lastEnd === route.durationMinutes;
      const margins = keys.map((metric, index) => {
        const observed = intervals.map(row => row.margins[index]);
        const complete = timeCovered && observed.every(row => row.evidence.quality === "supported" && row.status !== "unknown");
        const exceeded = observed.some(row => row.status === "exceeded");
        const known = observed.flatMap(row => "margin" in row ? [row.margin!] : []);
        return { metric, complete, sampledMinimum: known.length ? Math.min(...known) : undefined,
          status: exceeded ? "exceeded" : !complete ? "unknown" :
            observed.some(row => row.status === "at-limit") ? "at-limit" : "positive" };
      });
      const assessedLimits = margins.some(row => row.status === "exceeded") ? "excluded-by-assessed-limit" :
        margins.some(row => row.status === "unknown") ? "no-established-assessment" :
        margins.some(row => row.status === "at-limit") ? "assessed-limit-reached" : "positive-assessed-margins";
      return { id: route.id, durationMinutes: route.durationMinutes, assessedLimits, timeCovered, margins, intervals,
        vesselSusceptibility: "unassessed",
        resilience: route.resilience ? { status: "synthetic-evidence", ...route.resilience } : { status: "unknown" },
        mechanisms: mechanisms.map(([mechanism, intervalEvidenceFields, missingSusceptibility]) =>
          ({ mechanism, intervalEvidenceFields, missingSusceptibility, status: "unassessed" })) };
    }),
  }));
}
