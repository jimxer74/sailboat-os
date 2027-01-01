import { turnDeg } from "../angle.js";

/** Discrete fictional passage screening only. No routing, speed prediction,
 * clearance or commitment. Times are Unix ms. Bearings are true, wind and
 * waves are FROM directions. Each interval is half open and uniform. */
export interface Segment {
  id: string;
  durationMinutes: number;
  headingDeg: number | null;
  assumedSpeedKn: number | null;
  propulsion: "sail" | "motor";
}

export interface Criteria {
  revision: string;
  preferredWindMinKn: number;
  preferredWindMaxKn: number;
  preferredAngleMinDeg: number;
  preferredAngleMaxDeg: number;
  maxGustKn: number;
  maxWaveM: number;
  minPeriodS: number;
}

export interface Conditions {
  segmentId: string;
  from: number;
  until: number;
  windKn: number | null;
  windFromDeg: number | null;
  gustKn: number | null;
  waveM: number | null;
  waveFromDeg: number | null;
  periodS: number | null;
}

export interface Candidate {
  id: string;
  routeRevision: string;
  assumptionsRevision: string;
  segments: readonly Segment[];
  /** A display link only. Never interpreted as a heading or instruction. */
  intentId?: string;
}

export interface Screening {
  candidate: Candidate;
  criteria: Criteria;
  departures: readonly number[];
  forecast: {
    kind: "simulated-forecast";
    candidateId: string;
    routeRevision: string;
    source: string;
    model: string;
    issuedAt: number;
    receivedAt: number;
    expiresAt: number;
    intervals: readonly Conditions[];
  };
}

type Status = "favorable-for-exploration" | "review" | "unknown";
const minute = 60_000;
const bounded = (v: unknown, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const bearing = (v: unknown): v is number => bounded(v, 360) && v < 360;
const clock = (v: number) => Number.isSafeInteger(v) && bounded(v, 8.64e15);
const label = (v: string) => typeof v === "string" && v.length <= 100 && !!v.trim();

// Malformed requests are caller errors. Missing weather and unsupported
// encounter evidence are ordinary assessment outcomes.
function validate({ candidate: c, criteria: p, departures, forecast: f }: Screening, now: number) {
  if (!clock(now) || ![c.id,c.routeRevision,c.assumptionsRevision,p.revision].every(label) ||
      (c.intentId !== undefined && !label(c.intentId)) ||
      !Array.isArray(c.segments) || !c.segments.length || c.segments.length > 24 ||
      !Array.isArray(departures) || !departures.length || departures.length > 48 ||
      !Array.isArray(f.intervals) || f.intervals.length > 256)
    throw new RangeError("Invalid identity, clock or assessment size");
  if (!bounded(p.preferredWindMinKn, p.preferredWindMaxKn) || !bounded(p.preferredWindMaxKn, 200) ||
      !bounded(p.preferredAngleMinDeg, p.preferredAngleMaxDeg) || !bounded(p.preferredAngleMaxDeg, 180) ||
      !bounded(p.maxGustKn, 250) || !bounded(p.maxWaveM, 40) || !bounded(p.minPeriodS, 60) || !p.minPeriodS)
    throw new RangeError("Invalid skipper criteria");
  const ids = new Set<string>();
  let duration = 0;
  for (const leg of c.segments) {
    if (!label(leg.id) || ids.has(leg.id) || !Number.isInteger(leg.durationMinutes) ||
        leg.durationMinutes <= 0 || !["sail","motor"].includes(leg.propulsion))
      throw new RangeError("Invalid segment identity, propulsion or duration");
    ids.add(leg.id);
    duration += leg.durationMinutes * minute;
  }
  if (duration > 14 * 24 * 60 * minute) throw new RangeError("Passage exceeds fixture horizon");
  let previous = -1;
  for (const at of departures) {
    if (!clock(at) || !clock(at + duration) || at <= previous) throw new RangeError("Departures must increase");
    previous = at;
  }
}

function unavailable({ candidate, forecast: f }: Screening, now: number) {
  if (f.kind !== "simulated-forecast" || !label(f.source) || !label(f.model) ||
      f.candidateId !== candidate.id || f.routeRevision !== candidate.routeRevision)
    return "Forecast reference mismatch";
  if (![f.issuedAt,f.receivedAt,f.expiresAt].every(clock) ||
      f.issuedAt > f.receivedAt || f.receivedAt >= f.expiresAt) return "Invalid vintage times";
  if (f.receivedAt > now) return "Forecast not yet received";
  if (now >= f.expiresAt) return "Forecast expired";
  return null;
}

export function encounter(leg: Segment, p: Criteria, from: number, until: number, row?: Conditions, gap?: string) {
  const unknown: string[] = [];
  const limits: string[] = [];
  const angle = (direction: unknown) => bearing(leg.headingDeg) && bearing(direction)
    ? Math.abs(turnDeg(leg.headingDeg, direction)) : null;
  const windAngleDeg = angle(row?.windFromDeg);
  const waveAngleDeg = angle(row?.waveFromDeg);
  const windKn = bounded(row?.windKn, 200) ? row.windKn : null;
  const gustKn = bounded(row?.gustKn, 250) ? row.gustKn : null;
  const waveM = bounded(row?.waveM, 40) ? row.waveM : null;
  const periodS = bounded(row?.periodS, 60) && row.periodS > 0 ? row.periodS : null;
  if (!bearing(leg.headingDeg)) unknown.push("Heading");
  if (!bounded(leg.assumedSpeedKn, 100) || !leg.assumedSpeedKn) unknown.push("Assumed speed");
  if (!row) unknown.push(gap ?? "No segment forecast");
  else {
    if (windKn === null) unknown.push("Wind");
    else if (windKn < p.preferredWindMinKn || windKn > p.preferredWindMaxKn) limits.push("Wind outside preference");
    if (windAngleDeg === null) unknown.push("Relative wind direction");
    else if (windAngleDeg < p.preferredAngleMinDeg || windAngleDeg > p.preferredAngleMaxDeg)
      limits.push("Wind angle outside preference");
    if (gustKn === null) unknown.push("Gust");
    else if (gustKn > p.maxGustKn) limits.push("Gust above limit");
    if (windKn !== null && gustKn !== null && gustKn < windKn) unknown.push("Inconsistent gust");
    if (waveM === null) unknown.push("Wave height");
    else if (waveM > p.maxWaveM) limits.push("Wave height above limit");
    if (periodS === null) unknown.push("Wave period");
    else if (periodS < p.minPeriodS) limits.push("Short wave period");
    if (waveAngleDeg === null) unknown.push("Relative wave direction");
  }
  return { segmentId: leg.id, from, until, windKn, gustKn, windAngleDeg, waveM, periodS, waveAngleDeg, limits, unknown };
}

type Encounter = ReturnType<typeof encounter>;
function sample(request: Screening, departure: number, reason: string | null, byLeg: Map<string, Conditions[]>) {
  const encounters: Encounter[] = [];
  let cursor = departure;
  for (const leg of request.candidate.segments) {
    const end = cursor + leg.durationMinutes * minute;
    const rows = byLeg.get(leg.id) ?? [];
    const append = (to: number, row?: Conditions, gap?: string) => {
      encounters.push(encounter(leg, request.criteria, cursor, to, row, gap));
      cursor = to;
    };
    if (reason) append(end, undefined, reason);
    else {
      // Split at every validity boundary. Neither gaps nor overlapping
      // predictions can be extended across the rest of the passage.
      const cuts = new Set([end]);
      for (const row of rows) {
        if (row.from > cursor && row.from < end) cuts.add(row.from);
        if (row.until > cursor && row.until < end) cuts.add(row.until);
      }
      for (const to of [...cuts].sort((a,b) => a - b)) {
        const matches = rows.filter(r => r.from <= cursor && r.until >= to);
        if (matches.length > 1) append(to, undefined, "Overlapping segment forecasts");
        else append(to, matches[0]);
      }
    }
  }
  let preferredMinutes = 0, reviewMinutes = 0, unknownMinutes = 0;
  const max = (key: "windKn" | "gustKn" | "waveM") => {
    const values = encounters.flatMap(e => e[key] === null ? [] : [e[key]]);
    return values.length ? Math.max(...values) : null;
  };
  for (const e of encounters) {
    const minutes = (e.until - e.from) / minute;
    if (e.unknown.length) unknownMinutes += minutes;
    else if (e.limits.length) reviewMinutes += minutes;
    else preferredMinutes += minutes;
  }
  const status: Status = unknownMinutes ? "unknown" : reviewMinutes ? "review" : "favorable-for-exploration";
  return {
    departure, arrival: cursor, status, preferredMinutes, reviewMinutes, unknownMinutes, encounters,
    limits: [...new Set(encounters.flatMap(e => e.limits))],
    unknown: [...new Set(encounters.flatMap(e => e.unknown))],
    knownMax: { windKn: max("windKn"), gustKn: max("gustKn"), waveM: max("waveM") },
  };
}

/** Assess one supplied vintage as of now. Expiry governs reuse, while the
 * segment validity intervals must cover the whole encounter, including arrival. */
export function assessDepartures(request: Screening, now: number) {
  validate(request, now);
  const { candidate, criteria, forecast: f } = request;
  const reason = unavailable(request, now);
  const byLeg = new Map<string, Conditions[]>();
  if (!reason) for (const row of f.intervals) {
    if (!clock(row.from) || !clock(row.until) || row.from >= row.until) continue;
    const rows = byLeg.get(row.segmentId) ?? [];
    rows.push(row);
    byLeg.set(row.segmentId, rows);
  }
  const samples = request.departures.map(at =>
    sample(request, at, reason ?? (at < now ? "Departure already passed" : null), byLeg));
  const vintage = reason ? null : {
    model: f.model, source: f.source, issuedAt: f.issuedAt, receivedAt: f.receivedAt, expiresAt: f.expiresAt,
  };
  const scope = samples.some(s => s.status === "favorable-for-exploration") ? "favorable-samples" :
    samples.some(s => s.status === "unknown") ? "incomplete" : "none-favorable-among-samples";
  return { asOf: now, candidate, criteria, vintage, reason, samples, scope };
}
