/**
 * One fictional, common-plane array feeding a verified house DC boundary.
 * Call with simultaneous simulation observations, before display rounding.
 * The present replay lacks measured POA and acceptance/load evidence.
 * Neither forecast POA nor the shunt nor the all-source total fills these gaps.
 */
interface Evidence {
  source: string;
  arrayId: string;
  quality: "valid" | "missing" | "invalid" | "estimated" | "stale";
  observedAt: number;
  receivedAt: number;
  expiresAt: number;
}

export interface SolarComparison {
  mode: "simulation";
  now: number;
  config: (Evidence & {
    /** One non-overlapping output per controller. The aggregate cap must
     * account for any branch constraints under these lighting conditions. */
    controllers: readonly string[];
    boundary: "house-dc" | "unverified";
    ratedWp: number;
    retainedLow: number;
    retainedHigh: number;
    capW: number;
    toleranceW: number;
    minimumSignalW: number;
  }) | null;
  irradiance: (Evidence & {
    kind: "measurement" | "forecast";
    unit: "POA W/m2";
    value: number | null;
    /** Whole array, including current alignment, temperature allowance and shading. */
    representative: boolean;
  }) | null;
  outputs: readonly (Evidence & {
    controller: string;
    reference: "solar-to-house-dc";
    unit: "W";
    value: number | null;
  })[] | null;
  harvest: (Evidence & {
    stage: "bulk" | "absorption" | "float" | "full" | "unknown";
    bms: "accepting" | "limited" | "unknown";
    controller: "tracking" | "configured-cap" | "curtailed" | "unknown";
    /** Concurrent, independently qualified sink capacity at the same bus,
     * after accounting for every competing input. Never infer from solar output. */
    availableChargeW: number | null;
    remainingLoadW: number | null;
    boundary: "house-dc" | "unverified";
  }) | null;
}

type Band = { lowW: number; highW: number };
export interface Performance {
  status: "unassessed" | "within-expected" | "below-expected" | "above-expected";
  reason: string;
  actualW: number | null;
  /** Conditional DC potential after the configured cap, before acceptance. */
  potential: Band | null;
  /** Harvestable DC range before meter tolerance. */
  expected: Band | null;
  /** Signed distance outside the raw expected band, zero inside. */
  deviationW: number | null;
  /** Exclusive end of this assessment's validity, Unix ms. */
  validUntil: number | null;
  basis: SolarComparison;
}

// DATA-01 fixture timing only. A 20 s old sample is still usable at exactly 20 s.
const MAX_AGE = 20_000;
const MAX_SKEW = 1_000;
const clock = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 8.64e15;
const bounded = (v: unknown, max = 100_000): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const id = (v: string) => typeof v === "string" && v.length > 0 && v.length <= 128 && v.trim() === v;

function problem(e: Evidence, now: number, config = false): string | null {
  if (!id(e.source) || !id(e.arrayId) || e.quality !== "valid") return "unqualified source";
  if (![e.observedAt, e.receivedAt, e.expiresAt].every(clock) ||
      e.observedAt > e.receivedAt || e.receivedAt > now) return "invalid or future time";
  if (now >= e.expiresAt || (!config && now - e.observedAt > MAX_AGE)) return "expired or stale";
  return null;
}

/** One comparison is a review observation only. No fault, alarm or control inference. */
export function assessSolar(input: SolarComparison): Performance {
  const { config, irradiance, outputs, harvest, now } = input;
  let actualW: number | null = null;
  let potential: Band | null = null;
  const unknown = (reason: string): Performance => ({
    status: "unassessed", reason, basis: input, actualW, potential,
    expected: null, deviationW: null, validUntil: null,
  });
  if (input.mode !== "simulation" || !clock(now)) return unknown("Invalid simulation context");
  if (!config) return unknown("Missing array configuration");
  const invalid = problem(config, now, true);
  if (invalid) return unknown("Configuration: " + invalid);
  const { ratedWp, retainedLow, retainedHigh, capW, toleranceW, minimumSignalW, controllers } = config;
  if (config.boundary !== "house-dc") return unknown("Unverified DC boundary");
  if (!Array.isArray(controllers) || !controllers.length || controllers.length > 16 ||
      !Array.from(controllers).every(id) || new Set(controllers).size !== controllers.length)
    return unknown("Invalid controller coverage");
  if (!bounded(ratedWp) || !ratedWp || !bounded(capW) || !capW ||
      !bounded(retainedLow, 1) || !bounded(retainedHigh, 1) || retainedLow > retainedHigh ||
      !bounded(minimumSignalW, capW) || !minimumSignalW || !bounded(toleranceW, minimumSignalW) ||
      toleranceW >= minimumSignalW) return unknown("Invalid array parameters or measurement thresholds");

  function check(sample: Evidence) {
    return problem(sample, now) ?? (sample.arrayId !== config!.arrayId ? "array mismatch" :
      sample.observedAt < config!.observedAt ? "sample predates configuration" : null);
  }
  if (!Array.isArray(outputs) || outputs.length !== controllers.length)
    return unknown("Incomplete solar output coverage");
  const missing = new Set(controllers);
  let total = 0;
  for (const meter of outputs) {
    if (!meter || !missing.delete(meter.controller)) return unknown("Duplicate or unknown controller");
    const issue = check(meter);
    if (issue) return unknown("Output: " + issue);
    if (meter.reference !== "solar-to-house-dc" || meter.unit !== "W" || !bounded(meter.value))
      return unknown("Missing or incompatible solar DC measurement");
    total += meter.value;
  }
  const times = outputs.map(m => m.observedAt);
  if (Math.max(...times) - Math.min(...times) > MAX_SKEW) return unknown("Output meters not aligned");
  actualW = total;

  if (!irradiance || irradiance.kind !== "measurement") return unknown("Measured irradiance required");
  const sunIssue = check(irradiance);
  if (sunIssue) return unknown("Irradiance: " + sunIssue);
  if (irradiance.representative !== true || irradiance.unit !== "POA W/m2" || !bounded(irradiance.value, 2500))
    return unknown("Missing or unrepresentative array-plane measurement");
  times.push(irradiance.observedAt);
  if (Math.max(...times) - Math.min(...times) > MAX_SKEW) return unknown("Irradiance and output not aligned");

  // RES-02 reference at 1000 W/m². This snapshot has no energy integration.
  const referenceW = irradiance.value / 1000 * ratedWp;
  const lowW = Math.min(capW, referenceW * retainedLow);
  const highW = Math.min(capW, referenceW * retainedHigh);
  potential = { lowW, highW };
  if (lowW < minimumSignalW) return unknown("Insufficient solar signal");
  if (!harvest) return unknown("Missing acceptance and load evidence");
  const acceptanceIssue = check(harvest);
  if (acceptanceIssue) return unknown("Acceptance: " + acceptanceIssue);
  times.push(harvest.observedAt);
  if (Math.max(...times) - Math.min(...times) > MAX_SKEW) return unknown("Acceptance and output not aligned");
  if (harvest.boundary !== "house-dc") return unknown("Unverified load boundary");
  if (harvest.stage !== "bulk") return unknown("Charge stage does not establish bulk acceptance");
  if (harvest.bms !== "accepting") return unknown("BMS limiting or unknown");
  if (harvest.controller !== "tracking" && harvest.controller !== "configured-cap")
    return unknown("Controller curtailed or unknown");
  if (harvest.controller === "configured-cap" && highW < capW)
    return unknown("Controller limit inconsistent with available potential");
  if (!bounded(harvest.remainingLoadW) || !bounded(harvest.availableChargeW) ||
      harvest.remainingLoadW + harvest.availableChargeW < highW)
    return unknown("Insufficient or unknown load and charge headroom");

  const deviationW = actualW - Math.max(lowW, Math.min(highW, actualW));
  const status = deviationW < -toleranceW ? "below-expected" :
    deviationW > toleranceW ? "above-expected" : "within-expected";
  return {
    status, actualW, potential, expected: { lowW, highW }, deviationW, basis: input,
    validUntil: Math.min(config.expiresAt, Math.min(...times) + MAX_AGE + 1,
      irradiance.expiresAt, harvest.expiresAt, ...outputs.map(m => m.expiresAt)),
    reason: status === "within-expected" ? "Within measurement tolerance" : "Review single observation",
  };
}
