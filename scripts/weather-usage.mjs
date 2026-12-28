import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const day = 86400000 + 25000; // Same rolling day and timing allowance as admission.
const limit = 1024;
export const validId = id => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
const layers = ["wind", "waves", "currents", "ensemble", "replayWind", "replayWaves"];
const outcomes = ["ok", "http", "limited", "network", "timeout", "cancelled"];

// Only bounded, enumerated metadata crosses the loopback boundary. Never store
// URLs, coordinates, user-entered names or response bodies in this journal.
function normalize(input) {
  const { id, kind, points, currents, ensemble, replay, outcome, requests } = input;
  if (!validId(id) || !["exact", "window", "refresh", "pair"].includes(kind) ||
      !Number.isInteger(points) || points < 2 || points > 93 ||
      ![currents, ensemble, replay].every(v => typeof v === "boolean") ||
      !["download", "cache", "miss", "denied", "failed", "cancelled", "retained"].includes(outcome) ||
      !Array.isArray(requests) || requests.length > layers.length) throw Error("Invalid weather activity");
  const planned = kind === "pair" ? ["replayWind", "replayWaves"] : ["wind", "waves",
    ...(currents ? ["currents"] : []), ...(ensemble ? ["ensemble"] : []), ...(replay ? ["replayWind", "replayWaves"] : [])];
  const seen = new Set();
  const calls = requests.map(({ layer, status }) => {
    if (!planned.includes(layer) || seen.has(layer) || !outcomes.includes(status)) throw Error("Invalid transport result");
    seen.add(layer);
    return { layer, status };
  });
  const units = layer => points * (layer === "ensemble" ? 8 : 1);
  const estimated = planned.reduce((total, layer) => total + units(layer), 0);
  const dispatched = calls.reduce((total, call) => total + units(call.layer), 0);
  if (calls.length && ["cache", "miss", "denied"].includes(outcome)) throw Error("Conflicting activity");
  return { id, kind, points, currents, ensemble, replay, outcome, requests: calls, estimated, dispatched };
}

// Observations are separate from reservations. A missing, delayed or invalid
// report cannot debit, refund, clear backoff or change admission.
export function weatherUsage(file) {
  function read(now) {
    let rows;
    try {
      if (statSync(file).size > 1024 * 1024) throw Error("Oversized usage log");
      rows = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
    if (!Array.isArray(rows) || rows.length > limit) throw Error("Invalid usage log");
    return rows.map(row => {
      if (!Number.isSafeInteger(row.at) || row.at > now) throw Error("Invalid usage clock");
      return { ...normalize(row), at: row.at };
    }).filter(row => now - row.at < day);
  }
  return {
    record(input, now) {
      const row = normalize(input);
      const rows = read(now);
      if (rows.some(old => old.id === row.id)) return;
      rows.push({ ...row, at: now });
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + ".new", JSON.stringify(rows.slice(-limit)));
      renameSync(file + ".new", file);
    },
    summary(history, status) {
      const { now } = status;
      const reservations = history.filter(r => now - r.at < day);
      const byId = new Map(reservations.filter(r => r.id).map(r => [r.id, r]));
      const seen = new Set();
      const recent = [];
      let truncated = false, unavailable = false;
      try {
        const rows = read(now);
        truncated = rows.length === limit;
        for (const { id, ...row } of rows) {
          const reservation = byId.get(id);
          if (seen.has(id)) continue;
          if (reservation && (reservation.units !== row.estimated || ["cache", "miss", "denied"].includes(row.outcome))) continue;
          if (!reservation && (row.requests.length || row.outcome === "download")) continue;
          seen.add(id);
          recent.push({ ...row, at: reservation?.at ?? row.at, reserved: reservation?.units ?? 0 });
        }
      } catch { unavailable = true; }
      for (const row of reservations) {
        if (!seen.has(row.id)) recent.push({ at: row.at, reserved: row.units, outcome: "unknown" });
      }
      recent.sort((a, b) => b.at - a.at);
      return { ...status, recent, truncated, unavailable };
    },
  };
}
