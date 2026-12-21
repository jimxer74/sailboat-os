import { boundedPoints, runGustReplay, type Context, type ScenarioRow } from "../../voyage-gust-replay";
import { position, type Route } from "../../voyage-planner";
import type { Forecast } from "../../ionian-forecast";
import { buildTwoDayFixture } from "./fixture";

export { mvp003bLimits, scenarios, type ScenarioRow, type GustWindow } from "../../voyage-gust-replay";

export function runRetimedResilience(route: Route, context: Context, batch?: Forecast[], midnight?: number,
    locate = context.grid?.position ?? position, maxReplayFieldCalls?: number) {
  if (batch === undefined && midnight === undefined) {
    const fixture = buildTwoDayFixture(boundedPoints(locate));
    batch = fixture.forecasts;
    midnight = fixture.midnightUtcMs;
  }
  if (!batch || midnight === undefined) throw new RangeError("Supply both batch and midnight");
  return runGustReplay(route, context, batch, midnight, locate, maxReplayFieldCalls);
}

export function comparisonTable(rows: ScenarioRow[]) {
  const format = (value?: number) => value === undefined ? "—" : value.toFixed(2);
  return [
    "scenario | status | arrival | sustained kn | Hs m | original gust | retimed gust | limitation",
    ...rows.map(row => [
      row.scenario.id, row.status, format(row.arrival), format(row.peakSustainedKn), format(row.peakHsM),
      `${row.originalGust.status}/${format(row.originalGust.peakKn)}/${row.originalGust.covered}/${row.originalGust.required}`,
      `${row.retimedGust.status}/${format(row.retimedGust.peakKn)}/${row.retimedGust.covered}/${row.retimedGust.required}/${row.retimedGust.replayCompleted ? "replay-completed" : "replay-incomplete"}/${row.retimedGust.coverageBasis}`,
      row.limitation,
    ].join(" | ")),
  ].join("\n");
}
