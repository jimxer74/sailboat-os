import type { Demand, Point } from "./index.js";

const hour = 3600000;
const model = "dwd_icon_global";
const fields = ["wind_speed_10m","wind_direction_10m","wind_gusts_10m"] as const;
const timestamp = (t:number) => Number.isSafeInteger(t) && t > 0 && t <= 8.64e15;
const validPoint = (p:Point) => p && Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 &&
  Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180;

export type RunDemand = Demand & { initializedAt:number };
/** Local capture metadata, never read from the provider's JSON. UTC ms.
 * retrievedAt starts the retrieval, receivedAt closes the complete response. */
export type RunReceipt = {
  basis:"synthetic-contract"|"recorded";
  request:string;
  retrievedAt:number;
  receivedAt:number;
  raw:string;
  sha256:string;
};

/** Exact GET identity for comparison only. One model, one cycle, 2–8 locations.
 * Restrict to the documented post-migration native ICON grid. */
export function windRequest(initializedAt:number, points:readonly Point[]) {
  if (!timestamp(initializedAt) || initializedAt < Date.UTC(2026,11,1) || initializedAt % (6*hour) ||
      !Array.isArray(points) || points.length < 2 || points.length > 8 || !Array.from(points).every(validPoint))
    throw RangeError("Invalid ICON Global cycle or points");
  return "https://single-runs-api.open-meteo.com/v1/forecast?latitude="+points.map(p => p.latitude).join(",")+
    "&longitude="+points.map(p => p.longitude).join(",")+"&models="+model+
    "&run="+new Date(initializedAt).toISOString().slice(0,16)+"&hourly="+fields.join(",")+
    "&timeformat=unixtime&wind_speed_unit=kn&timezone=GMT&cell_selection=sea&elevation="+
    points.map(() => "nan").join(",");
}

function reject(reason:string) {
  return { status:"rejected" as const,routeEligible:false as const,reasons:[reason],cells:[] as never[] };
}

function record(value:unknown, allowed:readonly string[]) {
  if (!value || Array.isArray(value) || typeof value !== "object" ||
      Object.keys(value).some(key => !allowed.includes(key))) throw RangeError("Unexpected response field");
  return value as Record<string,unknown>;
}

function readCell(input:unknown, index:number, demand:RunDemand, reasons:Set<string>) {
  const cell = record(input,["location_id","latitude","longitude","elevation","generationtime_ms",
    "timezone","timezone_abbreviation","utc_offset_seconds","hourly_units","hourly"]);
  const returned = { latitude:cell.latitude as number, longitude:cell.longitude as number };
  const location = cell.location_id === undefined ? 0 : cell.location_id;
  if (!validPoint(returned) || location !== index || cell.utc_offset_seconds !== 0 ||
      (cell.timezone !== "GMT" && cell.timezone !== "UTC"))
    throw RangeError("Invalid cell or UTC basis");
  const requested = demand.points[index]!;
  if (requested.latitude !== returned.latitude || requested.longitude !== returned.longitude)
    reasons.add("returned-cell-offset");
  const units = record(cell.hourly_units,["time",...fields]);
  const data = record(cell.hourly,["time",...fields]);
  const times = data.time;
  if (units.time !== "unixtime" || !Array.isArray(times) || !times.length || times.length > 181)
    throw RangeError("Invalid time axis");
  const series = fields.map((name,i) => {
    const values = data[name];
    if (values === undefined && units[name] === undefined) return null;
    if (units[name] !== (i === 1 ? "°" : "kn") || !Array.isArray(values) || values.length !== times.length)
      throw RangeError("Incompatible units or series");
    return values;
  });
  const samples = [];
  let previous = -1;
  for (const [i,seconds] of times.entries()) {
    if (!Number.isSafeInteger(seconds)) throw RangeError("Invalid Unix time");
    const at = seconds*1000;
    const lead = (at-demand.initializedAt)/hour;
    if (!timestamp(at) || !Number.isInteger(lead) ||
        lead < 0 || lead > 180 || at <= previous) throw RangeError("Invalid validity");
    previous = at;
    const value = (column:number, max:number) => {
      const n:unknown = series[column]?.[i] ?? null;
      if (n !== null && (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > max))
        throw RangeError("Invalid wind data");
      return n;
    };
    const speedKn = value(0,200), fromDeg = value(1,360), gustKn = value(2,250);
    if (at < demand.first || at > demand.last) continue;
    if (speedKn === null || fromDeg === null) reasons.add("wind-gap");
    // Keep the reported number for diagnostics. Beyond the hourly source
    // cadence the maximum's actual support cannot be established.
    const hourlyGust = gustKn !== null && lead > 0 && lead <= 78;
    if (!hourlyGust) reasons.add("gust-gap");
    if (lead > 78) reasons.add("three-hour-source");
    // Cadence inferred from the model documentation, not per-value provenance.
    const spacing = lead <= 78 ? "hourly" as const : lead % 3 ? "interpolated" as const : "three-hourly" as const;
    samples.push({ at,spacing,speedKn,fromDeg,reportedGustKn:gustKn,
      precedingGust:hourlyGust ? { from:at-hour,until:at,maxKn:gustKn } : null });
  }
  if (samples.length !== 1+(demand.last-demand.first)/hour) {
    reasons.add("temporal-gap");
    reasons.add("wind-gap");
    reasons.add("gust-gap");
  }
  return { index,requested,returned,samples };
}

/** Offline diagnostics only. A matching digest binds the local record, but
 * does not authenticate the response, publication time or actual model run. */
export async function inspectWindRun(receipt:RunReceipt, input:RunDemand) {
  const { now,first,last,initializedAt,points } = input;
  if (![now,first,last,initializedAt].every(timestamp) || first%hour || last%hour || first > last ||
      first < initializedAt || last > initializedAt+180*hour) return reject("invalid-demand");
  let expected:string;
  try { expected = windRequest(initializedAt,points); } catch { return reject("invalid-demand"); }
  const { basis,request,retrievedAt,receivedAt,raw,sha256 } = receipt;
  if (!timestamp(receivedAt) || receivedAt > now) return reject("not-received");
  if (!timestamp(retrievedAt) || retrievedAt < initializedAt || receivedAt < retrievedAt ||
      (basis !== "synthetic-contract" && basis !== "recorded")) return reject("invalid-receipt");
  if (request !== expected) return reject("request-mismatch");
  if (typeof raw !== "string" || raw.length > 512*1024 || !globalThis.crypto?.subtle)
    return reject("invalid-capture");
  const demand = { now,first,last,initializedAt,points:points.map(({latitude,longitude}) => ({latitude,longitude})) };
  const bytes = new TextEncoder().encode(JSON.stringify(["single-run-v1",basis,request,retrievedAt,receivedAt,raw]));
  const digest = await crypto.subtle.digest("SHA-256",bytes);
  if (Array.from(new Uint8Array(digest),n => n.toString(16).padStart(2,"0")).join("") !== sha256)
    return reject("digest-mismatch");
  const expiresAt = retrievedAt+6*hour;
  const reasons = new Set(["publication-unknown","run-not-independently-verified","gust-unqualified",
    "waves-missing","currents-missing","whole-edge-coverage-unverified","engine-basis-unsupported"]);
  if (now >= expiresAt) reasons.add("expired");
  if (now > last) reasons.add("past-validity-window");
  if (basis === "synthetic-contract") reasons.add("synthetic-only");
  try {
    const body:unknown = JSON.parse(raw);
    if (!Array.isArray(body) || body.length !== demand.points.length) return reject("location-count");
    const cells = body.map((cell,i) => readCell(cell,i,demand,reasons));
    return { status:"wind-diagnostic" as const,routeEligible:false as const,basis,model,request,
      initializedAt,publishedAt:null,retrievedAt,receivedAt,expiresAt,sha256,asOf:now,first,last,
      expired:now >= expiresAt,windGap:reasons.has("wind-gap"),gustGap:reasons.has("gust-gap"),
      direction:"meteorological-from-degrees" as const,gridKm:13,cells,reasons:[...reasons] };
  } catch { return reject("invalid-response"); }
}

export type WindDiagnostic = Awaited<ReturnType<typeof inspectWindRun>>;
