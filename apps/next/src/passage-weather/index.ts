/** Read-only audit of a single immutable v0.1 acquisition. No route forecast
 * is emitted. Synthetic support is limited to exact point/hour evidence. */
export type Snapshot = { id: string; raw: string; retrieved: number; version?: number; sha256?: string };
export type Point = { latitude: number; longitude: number };
export type Demand = { now: number; points: readonly Point[]; first: number; last: number };
const hour = 3_600_000;
const layers = ["wind","waves","currents"] as const;
type Layer = typeof layers[number];
const units = {
  wind: { wind_speed_10m: "kn", wind_direction_10m: "°", wind_gusts_10m: "kn" },
  waves: { wave_height: "m", wave_direction: "°", wave_period: "s" },
  currents: { ocean_current_velocity: "kn", ocean_current_direction: "°" },
} as const;
const sourceKey = { wind: "windSource", waves: "waveSource", currents: "currentSource" };
const models = { wind: "icon_global", waves: "gwam", currents: null };
const convention = { wind: "from", waves: "from", currents: "toward" } as const;

const clock = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 8.64e15;
const label = (v: unknown): v is string => typeof v === "string" && !!v.trim() && v.length <= 128;
const point = (p: Point) => p && Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 &&
  Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180;
const same = (a: Point,b: Point) => a.latitude === b.latitude && a.longitude === b.longitude;

// Exact five-day desktop primary shape from apps/web/src/ionian-forecast.ts.
// These strings are only compared, never requested.
export function expectedSources(points: readonly Point[]) {
  const query = "latitude=" + points.map(p => p.latitude).join(",") +
    "&longitude=" + points.map(p => p.longitude).join(",") +
    "&forecast_days=5&timeformat=unixtime&cell_selection=sea&hourly=";
  const marine = "https://marine-api.open-meteo.com/v1/marine?" + query;
  return {
    wind: "https://api.open-meteo.com/v1/forecast?" + query +
      "wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn&models=icon_global",
    waves: marine + "wave_height,wave_direction,wave_period&models=gwam",
    currents: marine + "ocean_current_velocity,ocean_current_direction&wind_speed_unit=kn",
  };
}

type Fields = Record<string, unknown>;
function object(v: unknown): Fields {
  if (typeof v !== "object" || !v || Array.isArray(v)) throw Error("Malformed record");
  return v as Fields;
}
function decode(v: unknown) {
  if (typeof v !== "string") throw Error("Missing serialized record");
  return JSON.parse(v) as unknown;
}

function read(snapshot: Snapshot, demand: Demand, sha256: string) {
  const envelope = object(decode(snapshot.raw));
  const key = decode(envelope.key);
  if (envelope.origin !== "open-meteo/icon_global/v1" || !Array.isArray(key) || key.length !== 3 ||
      !Array.isArray(key[0]) || key[0].length < 2 || key[0].length > 93 || !key[0].every(point) ||
      typeof key[1] !== "boolean" || key[2] !== false) return rejected("unsupported-envelope");
  const points: Point[] = key[0].map(({latitude,longitude}: Point) => ({latitude,longitude}));
  const primary = object(decode(envelope.primary));
  if (primary.retrieved !== snapshot.retrieved) return rejected("retrieval-mismatch");
  const fixture = primary.simulatedBench === "synthetic-qualification-v1";
  if (primary.simulated !== undefined || (!fixture && primary.simulatedBench !== undefined))
    return rejected("unsupported-simulation");
  const expected = expectedSources(points);
  const reasons = new Set<string>();
  const expiresAt = snapshot.retrieved + 6*hour;
  if (demand.now >= expiresAt) reasons.add("expired");
  if (envelope.candidate !== undefined) reasons.add("sidecar-unassessed");
  if (!fixture) {
    reasons.add("no-verified-provider-run-contract");
    reasons.add("five-day-gust-research-only");
  }
  // Match requested occurrences one to one, including repeated endpoints.
  const selected = new Set<number>();
  for (const p of demand.points) {
    const index = points.findIndex((q,i) => !selected.has(i) && same(p,q));
    if (index < 0) reasons.add("spatial-gap");
    else selected.add(index);
  }
  const midnight = Math.floor(snapshot.retrieved/(24*hour))*24*hour;
  const evidence = layers.map(layer => {
    const problems = new Set<string>();
    const source = primary[sourceKey[layer]];
    const cells = primary[layer];
    const matched = source === expected[layer];
    if (!matched) problems.add("source-mismatch");
    if (layer === "currents" && (!key[1] || !cells)) problems.add("missing-current");
    if (layer === "currents" && !fixture) problems.add("model-unconfirmed");
    const seen = new Set<number>();
    let cohort: string | undefined;
    if (!Array.isArray(cells) || cells.length !== points.length) problems.add("location-count");
    const rows = (Array.isArray(cells) && cells.length <= points.length ? cells : []).map(raw => {
      const c = object(raw);
      const index = c.location_id === undefined ? 0 : c.location_id;
      if (typeof index !== "number" || !Number.isInteger(index) || !points[index] || seen.has(index))
        throw Error("Ambiguous cell");
      seen.add(index);
      const requested = points[index]!;
      const returned = { latitude: c.latitude as number, longitude: c.longitude as number };
      if (!point(returned)) throw Error("Invalid location");
      if (!same(requested,returned)) problems.add("returned-cell-offset");

      // Only a labelled bench fixture has an explicit per-cell metadata
      // contract. No unrecognized archived field can establish issuance.
      const meta = fixture ? object(c.fixture ?? {}) : {};
      const runIds = [c.model_run,c.run_id,c.runId].filter(id => id !== undefined);
      const run = runIds.find(label) ?? null;
      if (!run) problems.add("missing-run");
      if (runIds.some(id => !label(id) || id !== run)) problems.add("conflicting-run");
      const issuedAt = clock(meta.issuedAt) ? meta.issuedAt : null;
      if (issuedAt === null) problems.add("missing-issue");
      if (issuedAt !== null && issuedAt > snapshot.retrieved) throw Error("Future issue");
      if (fixture && meta.model !== (models[layer] ?? "fixture-current")) problems.add("model-mismatch");
      const bound = JSON.stringify([run,issuedAt]);
      if (cohort !== undefined && cohort !== bound) problems.add("mixed-run");
      cohort = bound;
      if (fixture && meta.direction !== convention[layer]) problems.add("direction-mismatch");
      const u = object(c.hourly_units), data = object(c.hourly);
      const times = data.time;
      if (c.utc_offset_seconds !== 0 || u.time !== "unixtime" || !Array.isArray(times) ||
          !times.length || times.length > 120) throw Error("Invalid time axis");
      const valid = times.map((t,i) => {
        if (!Number.isSafeInteger(t) || t % 3600 || t*1000 < midnight || t*1000 >= midnight+120*hour ||
            (i && t <= times[i-1])) throw Error("Invalid validity");
        return t*1000;
      });
      const needed = demand.points.length === 0 || selected.has(index);
      if (needed) for (let at = demand.first; at <= demand.last; at += hour)
        if (!valid.includes(at)) problems.add("temporal-gap");
      const fields = Object.entries(units[layer]).map(([name,unit]) => {
        const series = data[name];
        const unitMatches = u[name] === unit;
        if (!unitMatches) problems.add("units:"+name);
        const values = valid.map((at,i) => {
          const v = unitMatches && Array.isArray(series) && series.length === valid.length ? series[i] : null;
          if (!Number.isFinite(v) || v < 0 || (unit === "°" && v > 360) || (name === "wave_period" && v === 0)) {
            if (needed && at >= demand.first && at <= demand.last) problems.add("missing:"+name);
            return null;
          }
          return v as number;
        });
        return { name, unit: unitMatches ? unit : null, values };
      });
      return { index, requested, returned, needed, run, issuedAt, valid, fields,
        direction: fixture && meta.direction === convention[layer] ? convention[layer] : null,
        model: fixture && meta.model === (models[layer] ?? "fixture-current") ? meta.model : null };
    });
    for (const p of problems) reasons.add(layer+":"+p);
    return { layer, source: matched ? expected[layer] : null, requestedModel: matched ? models[layer] : null,
      expectedDirection: convention[layer], rows, problems: [...problems] };
  });
  return {
    status: fixture && reasons.size === 0 ? "supported-synthetic-points" as const : "unavailable" as const,
    basis: fixture ? "synthetic" as const : "archive" as const,
    reasons: [...reasons], evidence, id: snapshot.id, sha256, retrieved: snapshot.retrieved, expiresAt,
    gustInterval: "preceding-hour-maximum" as const, routeEligible: false as const,
  };
}

function rejected(reason: string) {
  return { status: "unavailable" as const, reasons: [reason], routeEligible: false as const, evidence: [] as never[] };
}

/** Milliseconds UTC. first and last are inclusive requested hourly timestamps.
 * No acquisition identity or payload is returned before the receipt clock. */
export async function qualify(input: Snapshot, request: Demand) {
  if (!Array.isArray(request.points) || !request.points.length) return rejected("invalid-demand");
  return assess(input,request);
}

/** Inspect all returned cells without inventing route vertices or a replay clock. */
export async function qualifyArchiveHour(input: Required<Snapshot>, at: number) {
  if (input.version !== 1 || !input.sha256) return rejected("invalid-snapshot");
  return assess(input,{ now:Date.now(),first:at,last:at,points:[] });
}

async function assess(input: Snapshot, request: Demand) {
  if (!clock(request.now) || !clock(request.first) || !clock(request.last) || request.first % hour ||
      request.last % hour || request.first > request.last || request.last-request.first >= 120*hour ||
      request.points.length > 93 ||
      !request.points.every(point)) return rejected("invalid-demand");
  if (!clock(input.retrieved) || input.retrieved > request.now) return rejected("not-received");
  if (!label(input.id) || typeof input.raw !== "string" || input.raw.length > 4*1024*1024 ||
      (input.version !== undefined && (input.version !== 1 || !input.sha256))) return rejected("invalid-snapshot");
  const snapshot = { ...input }, demand = { ...request, points: request.points.map(({latitude,longitude}) => ({latitude,longitude})) };
  if (!globalThis.crypto?.subtle) return rejected("digest-unavailable");
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(snapshot.raw));
  const digest = Array.from(new Uint8Array(bytes),b => b.toString(16).padStart(2,"0")).join("");
  if (snapshot.sha256 !== undefined && snapshot.sha256 !== digest) return rejected("digest-mismatch");
  try { return read(snapshot,demand,digest); }
  catch { return rejected("invalid-evidence"); }
}

export type Qualification = Awaited<ReturnType<typeof qualify>>;
