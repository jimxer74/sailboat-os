import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const hour = 3600000;
const day = 24 * hour;
const windows = [[60000, 600], [hour, 5000], [day, 10000], [31 * day, 300000]];

// One loopback process serializes reservations across tabs and profiles.
// Only costs, timestamps and provider backoff survive an app restart.
export function weatherBudget(file) {
  const started = Date.now();
  const base = performance.now();
  return (units, cooldown = 0) => {
    const now = started + Math.floor(performance.now() - base);
    if (Math.abs(now - Date.now()) > 60000) throw Error("Clock changed");
    let state = { history: [], blockedUntil: 0 };
    try {
      state = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const reason = reserve(state, now, units, cooldown);
    if (!reason) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + ".new", JSON.stringify(state), { flush: true });
      renameSync(file + ".new", file);
    }
    return reason;
  };
}

export function reserve(state, now, units, cooldown = 0) {
  const { history, blockedUntil } = state;
  if (!Number.isSafeInteger(blockedUntil) || !Number.isSafeInteger(units) || units < 0 ||
      !Number.isSafeInteger(cooldown) || cooldown < 0 || (!units && !cooldown)) throw Error("Invalid reservation");
  if (cooldown) {
    state.blockedUntil = Math.max(blockedUntil, cooldown, now + hour);
    return "";
  }
  if (units >= 600) return "Too many samples for one minute. Disable ensemble or shorten this passage.";
  if (now < blockedUntil) return "Provider rate limit reached. Try after " + new Date(blockedUntil).toISOString() + ".";
  if (!Array.isArray(history) || history.some(row => !Number.isSafeInteger(row.at) ||
      row.at > now || !Number.isSafeInteger(row.units) || row.units <= 0))
    throw Error("Budget or system time invalid");
  const active = history.filter(r => now - r.at < 31 * day + 25000).sort((a,b) => a.at - b.at);
  let retry = now;
  for (const [period, limit] of windows) {
    // Primary and gust batches can start up to two 12-second timeouts apart.
    const span = period + 25000;
    let used = units;
    for (let i = active.length - 1; i >= 0 && now - active[i].at < span; i--) {
      used += active[i].units;
      if (used >= limit) {
        retry = Math.max(retry, active[i].at + span);
        break;
      }
    }
  }
  if (retry > now) return "Weather limit reached. Try again after " + new Date(retry).toISOString() + ".";
  // Debit before transport, even on cancellation or failure. No automatic retries.
  active.push({ at: now, units });

  state.history = active;
  return "";
}
