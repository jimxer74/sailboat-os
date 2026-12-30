/**
 * The water and fuel the yacht would arrive with, for one start time of a passage idea.
 *
 * It adds up what would be used while waiting and on the way, and leaves the balance to resource-outlook. Use at anchor
 * says nothing about use on passage, and sailing legs say nothing about engine hours, so both have to be given.
 * Nothing is refilled. The weather is not looked at here, and nothing here changes how the weather fits.
 */
import type { Evidence } from "./evidence.js";
import { fuelTank, type Remaining } from "./fuel.js";
import { waterTank } from "./resources.js";
import { water as tankBalance, type Tank } from "./resource-outlook/index.js";
import type { PassagePlan } from "./scenario.js";

const HOUR = 3_600_000;
const DAY_H = 24;
/** Rounding in the sums is not a breach. */
const SLACK_L = 1e-6;

export type Arrival = {
  /** What is in the tank now, which is all that is really known. */
  now: number | null;
  reserve: number | null;
  /** Known now, whatever can be said about the arrival. */
  belowNow: boolean;
  /** What would be left on arrival, and how far that is from the reserve. */
  usual: Remaining | null;
  higher: Remaining | null;
  /** Why there is no usual figure, or no higher one. */
  problem: string | null;
};
export type PassageReserves = { water: Arrival; fuel: Arrival };

type Uses = { usual: number | null; higher: number | null; problem: string | null };
type Validity = { enteredAt: number; expiresAt: number };

const UNKNOWN: Arrival = { now: null, reserve: null, belowNow: false, usual: null, higher: null, problem: "Tank not set up" };

function arrive(tank: Tank, stock: string, reserve: number | null, { usual, higher, problem }: Uses, elapsedH: number): Arrival {
  const balance = (litres: number | null) => {
    // The tank calculation takes one steady rate. Only the total by arrival matters, and the level never rises before it.
    const rate = litres ? { value: (litres / elapsedH) * DAY_H, atMs: tank.nowMs, expiresMs: tank.nowMs + 1, quality: "estimated" as const } : null;
    return tankBalance(tank, rate, [elapsedH]);
  };
  const now = balance(null);
  const left = (litres: number | null): Remaining | null => {
    // Using nothing is a statement of its own. It is not a rate.
    if (litres === 0) return now.currentL === null || now.marginL === null ? null : { left: now.currentL, margin: now.marginL };
    const step = balance(litres).arrivals[0];
    return step ? { left: step.remainingL, margin: step.marginL } : null;
  };
  const known = now.currentL === null ? `${stock} level not known` : now.marginL === null ? `${stock} reserve not known` : null;
  return { now: now.currentL, reserve, belowNow: now.atOrBelowReserve === true, usual: left(usual), higher: left(higher), problem: known ?? problem };
}

/**
 * Null when the plan says nothing about supplies. The engine hours the crew gave are used, or the estimate from the wind
 * when that is more. An estimate never stands in for hours that were not given.
 */
export function viewReserves({ now, resources }: Evidence, plan: PassagePlan, departure: number, arrival: number, staleAfterMs: number, motoringH = 0): PassageReserves | null {
  const { supplies } = plan;
  if (!supplies) return null;
  const waitH = (departure - now) / HOUR;
  const passageH = (arrival - departure) / HOUR;
  // What was assumed has to hold for the whole time it is used for.
  const holds = ({ enteredAt, expiresAt }: Validity) => enteredAt <= now && expiresAt >= arrival;
  const planned = { enteredAt: plan.enteredAt, expiresAt: supplies.expiresAt };
  const unknown = (problem: string): Uses => ({ usual: null, higher: null, problem });

  const water = (): Arrival => {
    const inputs = resources.water;
    if (!inputs) return UNKNOWN;
    const use = supplies.water;
    const total = (waiting: number | null, passage: number | null) => (waiting === null || passage === null ? null : (waiting * waitH + passage * passageH) / DAY_H);
    const uses = (): Uses => {
      if (!holds(inputs) || !holds(planned)) return unknown("Figures not valid until arrival");
      if (inputs.usualLPerDay === null) return unknown("Water use at anchor not given");
      if (!use || use.usualLPerDay === null) return unknown("Water use on passage not given");
      const higher = total(inputs.higherLPerDay, use.higherLPerDay);
      return { usual: total(inputs.usualLPerDay, use.usualLPerDay), higher, problem: higher === null ? "Higher use not given" : null };
    };
    return arrive(waterTank(inputs, now, staleAfterMs), "Water", inputs.reserveL, uses(), waitH + passageH);
  };

  const fuel = (): Arrival => {
    const inputs = resources.fuel;
    if (!inputs) return UNKNOWN;
    const use = supplies.fuel;
    const total = (hours: number | null, engineLPerH: number | null | undefined): number | null => {
      if (hours === null || !use || use.engineOffLPerDay === null) return null;
      // Without engine hours the burn does not matter. With them, everything that burns while it runs has to be known.
      const burn = hours === 0 ? 0 : engineLPerH == null || inputs.otherLPerH === null ? null : engineLPerH + inputs.otherLPerH;
      return burn === null ? null : hours * burn + (use.engineOffLPerDay * (waitH + passageH - hours)) / DAY_H;
    };
    const uses = (): Uses => {
      if (!holds(inputs) || !holds(planned)) return unknown("Figures not valid until arrival");
      if (!use || use.engineHoursUsual === null) return unknown("Engine hours not given");
      if (use.engineOffLPerDay === null) return unknown("Other diesel use not given");
      const atLeast = (hours: number | null) => (hours === null ? null : Math.max(hours, motoringH));
      const usual = total(atLeast(use.engineHoursUsual), inputs.engine?.usualLPerH);
      const higher = total(atLeast(use.engineHoursHigher), inputs.engine?.higherLPerH);
      return { usual, higher, problem: usual === null ? "Engine burn not known" : higher === null ? "Higher use not given" : null };
    };
    return arrive(fuelTank(inputs, now), "Fuel", inputs.reserveL, uses(), waitH + passageH);
  };
  return { water: water(), fuel: fuel() };
}

/** In a few words for the line under a start time. A concern is never hidden by something else that is missing. */
export function writeArrival({ belowNow, usual, higher, problem }: Arrival): { amount: string; note: string; concern: boolean } {
  const at = (margin: number) => (margin < -SLACK_L ? "below reserve" : margin <= SLACK_L ? "at reserve" : null);
  const litres = (value: number) => Math.round(value);
  if (!usual) return { amount: "--", note: [belowNow ? "at or below reserve now" : null, problem].filter(Boolean).join(". "), concern: belowNow };
  const amounts = [usual, ...(higher ? [higher] : [])].map(({ left }) => litres(left)).sort((a, b) => a - b);
  const amount = `${amounts[0] === amounts.at(-1) ? amounts[0] : `${amounts[0]}–${amounts.at(-1)}`} L`;
  const worse = higher && at(higher.margin);
  const breach = at(usual.margin) ?? (worse ? `${worse} at higher use` : null);
  return { amount, note: [breach, higher ? null : "higher use not known"].filter(Boolean).join(". "), concern: breach !== null };
}
