/**
 * How many engine hours the reported fuel lasts before the skipper's reserve.
 *
 * Time at anchor uses no fuel here, and engine hours are never days, distance or arrival times. The balance is the
 * tank calculation in resource-outlook, given engine hours as its hours. Only a crew report changes the stock.
 */
import type { FuelEvidence } from "./evidence.js";
import { clock } from "./format.js";
import type { Outlook, Point } from "./resources.js";
import { water as tankBalance, type Evidence as Input, type Tank } from "./resource-outlook/index.js";

const HOURS_A_DAY = 24;
/** Lengths of the picture, in engine hours. */
const SPANS = [6, 12, 24, 48, 120, 240, 480, 960, 2400, 4800, 8760];
export const MAX_ENGINE_HOURS = 99;

/** What is left after some engine hours, and how far that is from the reserve. */
export type Remaining = { left: number; margin: number };
export type FuelOutlook = Outlook & {
  /** Engine hours to the reserve. Null when they cannot be worked out. */
  hours: { usual: number; higher: number | null } | null;
  /** The choice being tried. It is never a warning. */
  tried: { hours: number; usual: Remaining; higher: Remaining | null } | null;
  /** How many engine hours the picture covers. */
  span: number;
  /** Said on every page when the fuel left is not known. */
  unknown: string | null;
};

const LABELS: Record<string, string> = { usableL: "Fuel report", reserveL: "Fuel reserve", usageLPerDay: "Fuel burn" };

function problem(reasons: readonly string[]): string {
  const [key = "", why = ""] = (reasons[0] ?? "").split(": ");
  const name = LABELS[key];
  if (!name) return "Engine hours not known";
  return why === "stale" ? `${name} too old` : why === "missing" ? `No ${name.toLowerCase()}` : `${name} not usable`;
}

/** 8.6 or 12. */
export const writeHours = (hours: number): string => String(Math.round(hours * 10) / 10);
const range = (low: string, high: string) => (low === high ? low : `${low}–${high}`);

const byCrew = (value: number | null, inputs: FuelEvidence): Input | null => (value === null ? null : { value, atMs: inputs.enteredAt, expiresMs: inputs.expiresAt, quality: "entered" });
/** More than the tank holds is a mistake, not a full tank. */
const isPossible = ({ report, capacityL }: FuelEvidence): boolean => report !== null && (capacityL === null || report.litres <= capacityL);

/** The crew's last report and reserve, as the tank calculation takes them. */
export function fuelTank(inputs: FuelEvidence, now: number): Tank {
  const { report } = inputs;
  return { nowMs: now, usableL: report && { value: isPossible(inputs) ? report.litres : NaN, atMs: report.at, expiresMs: report.expiresAt, quality: "entered" }, reserveL: byCrew(inputs.reserveL, inputs) };
}

export function viewFuel(inputs: FuelEvidence, now: number, utcOffsetMinutes: number, engineHours = 0): FuelOutlook {
  const { report, engine, otherLPerH, capacityL } = inputs;
  const tank = fuelTank(inputs, now);
  // Everything that burns diesel while the engine runs. Unknown other use leaves the total unknown.
  const burn = (engineLPerH: number | null | undefined) => (engineLPerH == null || otherLPerH === null ? null : engineLPerH + otherLPerH);
  const [usualBurn, higherBurn] = [burn(engine?.usualLPerH), burn(engine?.higherLPerH)];
  const balance = (litresPerHour: number | null, hours: readonly number[]) => tankBalance(tank, byCrew(litresPerHour === null ? null : litresPerHour * HOURS_A_DAY, inputs), hours);
  const toReserve = (days: number | null) => (days === null ? null : days * HOURS_A_DAY);

  const main = balance(usualBurn, []);
  const usualHours = toReserve(main.daysToReserve);
  const higherHours = higherBurn === null ? null : toReserve(balance(higherBurn, []).daysToReserve);
  const hours = usualHours === null ? null : { usual: usualHours, higher: higherHours };

  const wanted = Math.max(hours && main.currentL !== null ? main.currentL / usualBurn! : 0, engineHours);
  const span = SPANS.find((length) => length >= wanted) ?? SPANS.at(-1)!;
  // The moments of reaching the reserve are included, so the picture turns amber exactly there.
  const times = [...Array.from({ length: 25 }, (_, index) => (index * span) / 24), usualHours ?? 0, higherHours ?? 0].filter((time) => time <= span).sort((a, b) => a - b);
  const line = (litresPerHour: number | null): Point[] => (hours ? balance(litresPerHour, times).arrivals.map((step) => ({ hours: step.elapsedH, level: step.remainingL })) : []);
  const after = (litresPerHour: number | null): Remaining | null => {
    const step = balance(litresPerHour, [engineHours]).arrivals[0];
    return step ? { left: step.remainingL, margin: step.marginL } : null;
  };
  const usualAfter = engineHours > 0 && hours ? after(usualBurn) : null;

  const belowNow = main.atOrBelowReserve === true;
  let summary: string;
  if (belowNow) summary = "At or below reserve";
  else if (hours) summary = `Reserve in ${range(writeHours(hours.higher ?? hours.usual), writeHours(hours.usual))} engine hours${hours.higher === null ? ". Higher burn not known" : ""}`;
  else if (main.currentL !== null && main.marginL !== null && engine?.usualLPerH != null && otherLPerH === null) summary = "Other diesel use not known";
  else summary = problem(main.reasons);

  let unknown: string | null = null;
  if (main.currentL === null) {
    unknown = "How much fuel is left is not known.";
    if (report && isPossible(inputs) && report.at <= now) {
      unknown = `The last fuel report, ${Math.round(report.litres)} L at ${clock(report.at, utcOffsetMinutes)}, is too old to use.`;
      if (inputs.reserveL !== null && report.litres <= inputs.reserveL) unknown += " It was at or below your reserve, and that has not been ruled out.";
    }
  }
  // An old reserve must not quietly take a warning away with it.
  if (main.currentL !== null && main.marginL === null) unknown = `There are ${Math.round(main.currentL)} L of fuel, but ${inputs.reserveL === null ? "no reserve has been entered" : "the reserve entered can no longer be used"}.`;
  return {
    now: main.currentL,
    capacity: capacityL,
    reserve: inputs.reserveL,
    usual: line(usualBurn),
    worse: higherHours === null ? [] : line(higherBurn),
    concern: belowNow ? "Fuel is at or below your reserve" : null,
    belowNow,
    summary,
    complete: hours !== null && hours.higher !== null,
    hours,
    tried: usualAfter && { hours: engineHours, usual: usualAfter, higher: higherHours === null ? null : after(higherBurn) },
    span,
    unknown,
  };
}
