import { example } from "../passage-planning/example.js";
import { candidates, dataset, type Geography, type Study } from "./index.js";

/** Bench case only. The local wind and waves are invented for this experiment. */
export function studyExample(revised = false): Study {
  const geography: Geography = {
    origin: [20.075,39.20], destination: [20.285,39.20],
    bounds: [20.04,39.11,20.31,39.31], marginM: 150, dataset, revision: "ionian-probe-1",
  };
  const { model, criteria, now } = example();
  const hour = 3_600_000;
  const receivedAt = now + (revised ? hour : 0);
  return {
    geography, model, criteria, now: receivedAt, departures: [now + 2*hour,now + 4*hour],
    forecast: {
      kind: "simulated-forecast", basis: "synthetic-whole-edge", revision: revised ? "east" : "north",
      source: "synthetic", model: "uniform per directed edge", routeRevision: geography.revision,
      issuedAt: receivedAt - hour, receivedAt, expiresAt: receivedAt + 2*hour,
      intervals: candidates(geography).map(({ id,from,to }) => {
        const south = Math.min(from[1],to[1]) < 39.19;
        return { segmentId: id, from: now, until: now + 14*hour, windKn: 10,
          windFromDeg: revised ? 90 : 0, gustKn: south ? 23 : 15,
          waveM: south ? 1.5 : 1, waveFromDeg: 90, periodS: 7 };
      }),
    },
  };
}
