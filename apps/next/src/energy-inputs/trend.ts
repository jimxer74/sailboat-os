import type { EnergyEvidence } from "../evidence.js";
import type { SolarForecast } from "../scenario.js";
import { derive, type Input, type Plan, type Scenario } from "./index.js";

const HOUR = 3_600_000;

export type Slot = { index: number; from: number; to: number; extraWh: number };

/** The entered array and continuous load apply throughout the planning horizon.
 * Expiry limits reuse at calculation time. POA is uniform within each supplied
 * interval, including a clipped first/last interval. A meal is a whole battery
 * energy debit in the slot containing its start, never a second inverter loss.
 */
export function predictiveTrend(inputs: EnergyEvidence, forecast: SolarForecast, slots: Slot[], now: number, end: number) {
  const array = inputs.solarArray;
  function setting<U extends string>(unit: U, value: number | null,
    by: { enteredAt: number; expiresAt: number }): Input<U> | null {
    return value === null ? null : {
      unit, value, source: "Fictional installation and demand", quality: "entered",
      issuedMs: by.enteredAt, receivedMs: by.enteredAt, expiresMs: by.expiresAt,
      validFromMs: by.enteredAt, validToMs: end,
    };
  }
  const plan: Plan = {
    nowMs: now, horizonH: (end - now) / HOUR,
    array: array ? {
      rated: setting("Wp", array.ratedWp, array),
      retained: setting("fraction", array.retainedFraction, array),
      chargeLimit: setting("DC W", array.chargeLimitW, array),
    } : null,
    steps: slots.map(({ from, to }) => ({
      startH: (from - now) / HOUR, endH: (to - now) / HOUR,
      base: setting("battery W", inputs.essentialW, inputs),
    })),
  };
  function estimate(key: "poaWm2" | "lowPoaWm2") {
    const name = key === "poaWm2" ? "Simulated POA forecast" : "Simulated lower-sun sensitivity";
    const steps: Scenario["steps"] = slots.map(({ index }) => {
      const value = forecast.irradiance?.[key][index];
      const validFromMs = forecast.startsAt + index * forecast.stepHours * HOUR;
      return {
        irradiance: value == null ? null : {
          value, unit: "POA W/m2", source: name, quality: "forecast",
          issuedMs: forecast.issuedAt, receivedMs: forecast.receivedAt, expiresMs: forecast.expiresAt,
          validFromMs, validToMs: validFromMs + forecast.stepHours * HOUR,
        },
        activities: [],
      };
    });
    const result = derive(plan, { name, steps });
    const balances = result.balances.map(({ generationWh, discretionaryWh }, i) => ({
      generationWh, discretionaryWh: discretionaryWh && { ...discretionaryWh, value: slots[i]!.extraWh },
    }));
    return { ...result, balances };
  }
  const main = estimate("poaWm2");
  const lower = estimate("lowPoaWm2");
  return {
    intervals: main.schedule.intervals, usual: main.balances, worse: lower.balances,
    diagnostics: {
      basis: "interval-average POA" as const, issuedAt: forecast.issuedAt, receivedAt: forecast.receivedAt,
      expiresAt: Math.min(inputs.expiresAt, forecast.expiresAt, array?.expiresAt ?? Infinity),
      reasons: main.reasons, lowerSunReasons: lower.reasons,
      assumption: "Capped DC potential before storage clipping. No BMS acceptance, temperature or additional shade model.",
    },
  };
}
