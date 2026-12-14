// Run from the repository root with node --import tsx. Bench geometry only.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

const source = name => import(pathToFileURL(resolve("apps/web/src", name + ".ts")).href);
const { corridor } = await source("voyage-corridor");
const { planTrip } = await source("voyage-planner");
const cases = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url), "utf8"));
const point = ([latitude, longitude]) => ({ latitude, longitude });
const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 48, windLimit: 30, waveLimit: 4 };
const field = () => ({ wind: 10, windFrom: 270, wave: 0.3, waveFrom: 270, period: 6 });
console.log("| Case | Direction | Direct via points (NM) | Shortest option (NM) | Bends added | Outcome |");
console.log("|---|---|---:|---:|---:|---|");
for (const { id, points } of cases) {
  for (const reverse of [false, true]) {
    const path = points.map(point);
    if (reverse) path.reverse();
    const prefix = "| " + id + " | " + (reverse ? "B to A" : "A to B") + " | ";
    try {
      const grid = await corridor(path[0], path.at(-1), path.slice(1, -1));
      const { options } = planTrip(trip, 120, field, "fixed", false, undefined, undefined, grid);
      const shortest = options.length ? Math.min(...options.map(o => o.route.miles)).toFixed(2) : "—";
      console.log(prefix + [grid.miles.toFixed(2), shortest, grid.gates.length - grid.stops.length,
        options.length ? "Route returned" : "Empty shortlist"].join(" | ") + " |");
    } catch (error) {
      console.log(prefix + "— | — | — | " + error.message + " |");
      if (!/touches mapped land|No continuous passage|Too many coastal turns/.test(error.message)) process.exitCode = 1;
    }
  }
}
