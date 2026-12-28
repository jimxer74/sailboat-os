import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { validId, weatherUsage } from "./weather-usage.mjs";
import { dirname } from "node:path";

const hour = 3600000;
const day = 24 * hour;
const windows = [[60000, 600], [hour, 5000], [day, 10000], [31 * day, 300000]];

// One loopback process serializes reservations across tabs and profiles.
// IDs link receipts to observations. Observations never drive admission.
export function weatherBudget(file) {
  const started = Date.now();
  const base = performance.now();
  const log = weatherUsage(file + ".usage.json");
  const budget = (units, cooldown = 0, quoteOnly = false, id) => {
    const now = started + Math.floor(performance.now() - base);
    if (Math.abs(now - Date.now()) > 60000) throw Error("Clock changed");
    let state = { history: [], blockedUntil: 0 };
    try {
      state = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (quoteOnly === "usage") return log.summary(state.history, quote(state, now, 0));
    if (quoteOnly) return quote(state, now, units);
    if (id !== undefined && (!validId(id) || cooldown || state.history.some(r => r.id === id)))
      throw Error("Invalid or repeated reservation ID");
    const reason = reserve(state, now, units, cooldown);
    if (!reason) {
      if (id !== undefined) state.history.at(-1).id = id;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + ".new", JSON.stringify(state), { flush: true });
      renameSync(file + ".new", file);
    }
    return reason;
  };
  const now = () => started + Math.floor(performance.now() - base);
  return Object.assign(budget, { record: input => log.record(input, now()),
    // A receipt already debited, in this process or before a restart. Fails closed on a damaged ledger.
    known(id) {
      try { return JSON.parse(readFileSync(file, "utf8")).history.some(row => row.id === id); }
      catch (error) { if (error.code === "ENOENT") return false; throw error; }
    } });
}

export function reserve(state, now, units, cooldown = 0) {
  const { blockedUntil } = state;
  if (!Number.isSafeInteger(blockedUntil) || !Number.isSafeInteger(units) || units < 0 ||
      !Number.isSafeInteger(cooldown) || cooldown < 0 || (!units && !cooldown)) throw Error("Invalid reservation");
  if (cooldown) {
    state.blockedUntil = Math.max(blockedUntil, cooldown, now + hour);
    return "";
  }
  if (units >= 600) return "Too many samples for one minute. Disable ensemble or shorten this passage.";
  if (now < blockedUntil) return "Provider rate limit reached. Try after " + new Date(blockedUntil).toISOString() + ".";
  const { active, retry } = usage(state, now, units);
  if (retry > now) return "Weather limit reached. Try again after " + new Date(retry).toISOString() + ".";
  // Debit before transport, even on cancellation or failure. No automatic retries.
  active.push({ at: now, units });

  state.history = active;
  return "";
}

function usage({ history }, now, units) {
  if (!Array.isArray(history) || history.some(row => !Number.isSafeInteger(row.at) ||
      row.at > now || !Number.isSafeInteger(row.units) || row.units <= 0))
    throw Error("Budget or system time invalid");
  const active = history.filter(r => now - r.at < 31 * day + 25000).sort((a,b) => a.at - b.at);
  let retry = now;
  const allowances = windows.map(([period, limit], index) => {
    const span = period + 25000;
    let used = 0, until = now;
    for (let i = active.length - 1; i >= 0 && now - active[i].at < span; i--) {
      used += active[i].units;
      if (until === now && used + units >= limit) until = active[i].at + span;
    }
    retry = Math.max(retry, until);
    return { window: ["minute", "hour", "day", "31 days"][index],
      remaining: Math.max(0, limit - 1 - used), until };
  });
  return { active, retry, allowances };
}

// Read the same ledger and use the exact admission calculation without writing it.
export function quote(state, now, units) {
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(units) || units < 0 ||
      !Number.isSafeInteger(state.blockedUntil) || state.blockedUntil < 0) throw Error("Invalid quote");
  const { retry, allowances } = usage(state, now, units);
  const providerUntil = state.blockedUntil > now ? state.blockedUntil : null;
  const binding = allowances.filter(w => w.until === retry && retry > now).map(w => w.window);
  return { now, units, allowances, binding, providerUntil,
    admissibleAt: units >= 600 ? null : Math.max(retry, providerUntil ?? now) };
}
