/**
 * How long battery and fresh water last if the yacht stays here, and fuel if the engine runs.
 *
 * It only prepares evidence for the balances in resource-outlook and words their results. The outlook is a
 * planning estimate, not an alarm. A missing or old input leaves the future unknown, never fine.
 */
import type { Evidence, EnergyEvidence, WaterEvidence } from "./evidence.js";
import { clock } from "./format.js";
import { viewFuel, type FuelOutlook } from "./fuel.js";
import { predictiveTrend, type Slot } from "./energy-inputs/trend.js";
import { energy, water, type Balance, type Bank, type Evidence as Input, type Tank } from "./resource-outlook/index.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Choices the skipper is only trying out. They change no reading, no report and no advice. */
export type WhatIf = { activities: number; litresPerDay: number | null; engineHours: number };
export const NO_CHANGE: WhatIf = { activities: 0, litresPerDay: null, engineHours: 0 };

/** Battery levels in kWh, or as a share of the same usable capacity. Only the writing differs. */
export type Unit = "kWh" | "%";
export const writeEnergy = (wh: number, capacityWh: number, unit: Unit): string => (unit === "%" ? `${Math.round((wh / capacityWh) * 100)}%` : `${kWh(wh)} kWh`);

export type Point = { hours: number; level: number };
export type Outlook = {
  model?: ReturnType<typeof predictiveTrend>["diagnostics"];
  /** Measured now. Null when there is no usable reading. */
  now: number | null;
  capacity: number | null;
  reserve: number | null;
  /** Expected levels, and the same with less sun or more water use. */
  usual: Point[];
  worse: Point[];
  /** What to plan for, or null. */
  concern: string | null;
  belowNow: boolean;
  /** The result in a few words, whether or not it is a concern. */
  summary: string;
  complete: boolean;
};
export type Resources = { hours: number; energy: Outlook | null; water: Outlook | null; fuel: FuelOutlook | null };

export type ResourceRules = { endsAt: number; staleAfterMs: number; waterSoonMs: number };

const NAMES: Record<string, string> = {
  initialWh: "battery reading",
  capacityWh: "battery capacity",
  reserveWh: "battery reserve",
  essentialWh: "everyday use",
  generationWh: "solar forecast",
  discretionaryWh: "extra use",
  usableL: "water reading",
  reserveL: "water reserve",
  usageLPerDay: "water use",
};

/** The engine's first reason, such as "3.generationWh: stale", in plain words. */
function problem(reasons: readonly string[]): string {
  const [key = "", why = ""] = (reasons[0] ?? "").split(": ");
  const name = NAMES[key.split(".").at(-1)!];
  if (!name) return "Not known";
  if (why === "stale") return `${name[0]!.toUpperCase()}${name.slice(1)} too old`;
  return why === "missing" ? `No ${name}` : `${name[0]!.toUpperCase()}${name.slice(1)} not usable`;
}

/** The newest forecast received. */
export const solarForecast = (inputs: EnergyEvidence) => [...inputs.forecasts].sort((a, b) => a.issuedAt - b.issuedAt).at(-1) ?? null;

const entered = (value: number | null, by: { enteredAt: number; expiresAt: number }): Input | null => value === null ? null : { value, atMs: by.enteredAt, expiresMs: by.expiresAt, quality: "entered" };

/** The next time it is this hour, local time. */
export function nextLocalHour(now: number, hour: number, utcOffsetMinutes: number): number {
  const offset = utcOffsetMinutes * 60_000;
  const today = Math.floor((now + offset) / DAY) * DAY - offset + hour * HOUR;
  return today >= now ? today : today + DAY;
}

/** Whole days, rounded down so that it never promises more time than there is. */
export function writeDays(soonest: number, latest: number): string {
  // Rounding in the sums must not turn 3 days into 2.
  const [from, until] = [soonest, latest].map((days) => Math.floor(days + 1e-6)) as [number, number];
  if (until === 0) return "less than a day";
  return from === until ? `${from} ${from === 1 ? "day" : "days"}` : `${from}–${until} days`;
}

const kWh = (wh: number) => (wh / 1000).toFixed(1);
/** "2 to 3", or one number when both read the same. */
const range = (low: string, high: string) => (low === high ? low : `${low}–${high}`);

function viewEnergy(evidence: Evidence, inputs: EnergyEvidence, activities: number, rules: ResourceRules, unit: Unit): Outlook {
  const { now } = evidence;
  const at = (hours: number) => clock(now + hours * HOUR, evidence.utcOffsetMinutes);
  const charge = evidence.instruments.houseSoc;
  const possible = charge !== null && charge.value >= 0 && charge.value <= 100;
  // The header's battery percentage, as a share of the usable capacity the skipper entered.
  const initialWh: Input | null =
    possible && inputs.usableWh !== null ? { value: (charge.value / 100) * inputs.usableWh, atMs: charge.observedAt, expiresMs: charge.observedAt + rules.staleAfterMs + 1, quality: "simulated" } : null;

  const forecast = solarForecast(inputs);
  const activityAt = inputs.activity && nextLocalHour(now, inputs.activity.localHour, evidence.utcOffsetMinutes);
  const intervals: Bank["intervals"][number][] = [];
  const usual: Balance[] = [];
  const worse: Balance[] = [];
  const slots: Slot[] = [];
  const predictive = inputs.solarArray !== undefined;
  const values = predictive ? forecast?.irradiance?.poaWm2 : forecast?.generationWh;
  if (forecast) values?.forEach((generated, index) => {
    const slot = forecast.startsAt + index * forecast.stepHours * HOUR;
    const slotEnd = slot + forecast.stepHours * HOUR;
    const [from, to] = [Math.max(slot, now), Math.min(slotEnd, rules.endsAt)];
    if (to <= from) return;
    const extraWh = activityAt !== null && activityAt >= from && activityAt < to ? activities * inputs.activity!.wh : 0;
    if (predictive) {
      slots.push({ index, from, to, extraWh });
      return;
    }
    // Part of an interval counts for its share of the time.
    const share = (to - from) / (slotEnd - slot);
    const sun = (wh: number | null): Input | null => (wh === null ? null : { value: wh * share, atMs: forecast.receivedAt, expiresMs: forecast.expiresAt, quality: "forecast" });
    const extra: Input = { value: extraWh, atMs: now, expiresMs: now + 1, quality: "estimated" };
    intervals.push({ startH: (from - now) / HOUR, endH: (to - now) / HOUR, essentialWh: entered(inputs.essentialW === null ? null : (inputs.essentialW * (to - from)) / HOUR, inputs) });
    usual.push({ generationWh: sun(generated), discretionaryWh: extra });
    worse.push({ generationWh: sun(forecast.lowGenerationWh?.[index] ?? null), discretionaryWh: extra });
  });
  const model = predictive && forecast ? predictiveTrend(inputs, forecast, slots, now, rules.endsAt) : null;
  const bank: Bank = { nowMs: now, initialWh, capacityWh: entered(inputs.usableWh, inputs), reserveWh: entered(inputs.reserveWh, inputs), horizonH: (rules.endsAt - now) / HOUR, intervals: model?.intervals ?? intervals };
  const main = energy(bank, model?.usual ?? usual);
  const low = model || forecast?.lowGenerationWh ? energy(bank, model?.worse ?? worse) : null;

  const breach = main.firstKnownBreachH;
  const lowBreach = low?.firstKnownBreachH ?? null;
  const belowNow = breach === 0;
  let concern: string | null = null;
  if (belowNow) concern = "Battery is below your reserve";
  else if (breach !== null) concern = `Battery below reserve by ${at(breach)}`;
  else if (lowBreach !== null) concern = `Battery below reserve by ${at(lowBreach)} if there is less sun`;
  // Less sun that is known for a shorter time says nothing about the rest, so it cannot support "above reserve".
  const lowEnds = low && low.coveredH < main.coveredH ? low.coveredH : null;
  const complete = main.status === "complete" && lowEnds === null;
  const spare = main.minimumCoveredMarginWh;
  const worstSpare = Math.min(spare ?? 0, (lowEnds === null ? low?.minimumCoveredMarginWh : null) ?? spare ?? 0);
  const percent = (wh: number) => String(Math.round((wh / inputs.usableWh!) * 100));
  let summary: string;
  if (concern) {
    summary = concern.replace(/^Battery (is )?b/, "B");
    if (breach && lowBreach && lowBreach < breach) summary += `, ${at(lowBreach)} with less sun`;
  } else if (model && main.currentWh !== null && main.coveredH === 0 && forecast && forecast.expiresAt <= now) {
    summary = "Solar forecast expired";
  } else if (model && main.currentWh !== null && main.coveredH === 0 && model.diagnostics.reasons.some(reason => /^0: (array|retained|limit):/.test(reason))) {
    summary = "Solar configuration unavailable";
  } else if (main.coveredH === 0 || spare === null) summary = !forecast && main.currentWh !== null ? "No solar forecast" : problem(main.reasons);
  else if (main.status !== "complete") summary = `Known only until ${at(main.coveredH)}`;
  else summary = `Lowest ${unit === "%" ? `${range(percent(worstSpare), percent(spare))}%` : `${range(kWh(worstSpare), kWh(spare))} kWh`} above reserve`;
  if (lowEnds !== null) summary += lowEnds === 0 ? ". Less sun not known" : `. Less sun known only until ${at(lowEnds)}`;
  const points = (result: typeof main): Point[] => (result.coveredH > 0 ? result.trajectory.map((step) => ({ hours: step.elapsedH, level: step.energyWh })) : []);
  return { ...(model && { model: model.diagnostics }), now: main.currentWh, capacity: inputs.usableWh, reserve: inputs.reserveWh, usual: points(main), worse: low ? points(low) : [], concern, belowNow, summary, complete };
}

/** The measured level and the crew's reserve, as the tank calculation takes them. */
export function waterTank(inputs: WaterEvidence, now: number, staleAfterMs: number): Tank {
  const { level } = inputs;
  const usableL: Input | null = level && inputs.tankL !== null && level.value <= inputs.tankL ? { value: level.value, atMs: level.observedAt, expiresMs: level.observedAt + staleAfterMs + 1, quality: "simulated" } : null;
  return { nowMs: now, usableL, reserveL: entered(inputs.reserveL, inputs) };
}

function viewWater(evidence: Evidence, inputs: WaterEvidence, litresPerDay: number | null, rules: ResourceRules): Outlook {
  const { now } = evidence;
  const horizonH = (rules.endsAt - now) / HOUR;
  const tank = waterTank(inputs, now, rules.staleAfterMs);
  const times = [...Array.from({ length: Math.ceil(horizonH / 3) }, (_, index) => index * 3), horizonH];
  const rate = litresPerDay ?? inputs.usualLPerDay;
  // The higher use stays as much above the usual as the skipper entered.
  const higher = inputs.higherLPerDay === null || inputs.usualLPerDay === null || rate === null ? null : rate + inputs.higherLPerDay - inputs.usualLPerDay;
  const main = water(tank, entered(rate, inputs), times);
  const more = higher === null ? null : water(tank, entered(higher, inputs), times);

  const soonest = more?.daysToReserve ?? main.daysToReserve;
  const belowNow = main.atOrBelowReserve === true;
  const complete = main.status === "complete";
  const days = soonest === null || main.daysToReserve === null ? null : writeDays(soonest, main.daysToReserve);
  const summary = belowNow ? "At or below reserve" : days === null ? problem(main.reasons) : `Reserve in ${days}`;
  const concern = belowNow ? "Water is at or below your reserve" : days !== null && soonest! * DAY <= rules.waterSoonMs ? `Water reserve reached in ${days}` : null;
  const points = (result: typeof main): Point[] => result.arrivals.map((step) => ({ hours: step.elapsedH, level: step.remainingL }));
  return { now: main.currentL, capacity: inputs.tankL, reserve: inputs.reserveL, usual: points(main), worse: more ? points(more) : [], concern, belowNow, summary, complete };
}

export function viewResources(evidence: Evidence, rules: ResourceRules, whatIf: Partial<WhatIf> = NO_CHANGE, unit: Unit = "kWh"): Resources {
  const inputs = evidence.resources;
  return {
    hours: (rules.endsAt - evidence.now) / HOUR,
    energy: inputs.energy && viewEnergy(evidence, inputs.energy, whatIf.activities ?? 0, rules, unit),
    water: inputs.water && viewWater(evidence, inputs.water, whatIf.litresPerDay ?? null, rules),
    fuel: inputs.fuel ? viewFuel(inputs.fuel, evidence.now, evidence.utcOffsetMinutes, whatIf.engineHours) : null,
  };
}
