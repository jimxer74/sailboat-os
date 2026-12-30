import type { Planning, SearchInput } from "./index.js";

// Local fictional metres only. Two 3-4-5 triangles, no geographic coordinates.
export function example(): Planning {
  const now = Date.UTC(2026,0,1,6);
  const hour = 3_600_000;
  const origin = [0,0] as const;
  const bend = [4 * 1852,3 * 1852] as const;
  const destination = [0,6 * 1852] as const;
  const revision = "triangles-1";
  const edges = [
    { id: "north", from: origin, to: destination, eligibility: "allowed" },
    { id: "out", from: origin, to: bend, eligibility: "allowed" },
    { id: "back", from: bend, to: destination, eligibility: "allowed" },
  ] as const;
  return {
    now, departures: [now,now + 3 * hour],
    corridor: { kind: "fictional", revision, origin, destination, edges, paths: [
      { id: "direct", edges: ["north"] }, { id: "via-bend", edges: ["out","back"] },
    ] },
    model: {
      revision: "bench-1", current: { speedKn: 0, towardDeg: 0 },
      propulsion: { kind: "motor-fallback", motorKn: 6 },
      polar: { winds: [8,12], rows: [
        { angle: 45, speeds: [4,6] }, { angle: 90, speeds: [4,6] }, { angle: 180, speeds: [3,5] },
      ] },
    },
    criteria: { revision: "crew-1", preferredWindMinKn: 5, preferredWindMaxKn: 16,
      preferredAngleMinDeg: 45, preferredAngleMaxDeg: 150, maxGustKn: 20, maxWaveM: 2, minPeriodS: 5 },
    forecast: {
      kind: "simulated-forecast", revision: "run-1", routeRevision: revision, source: "fixture",
      model: "uniform per edge", issuedAt: now - hour, receivedAt: now, expiresAt: now + hour,
      intervals: edges.flatMap(({ id }) => [0,90].map((windFromDeg,i) => ({
        segmentId: id, from: now + 3*i*hour, until: now + 3*(i+1)*hour,
        windKn: 10, windFromDeg, gustKn: id === "north" && !i ? 23 : 14,
        waveM: 1, waveFromDeg: 90, periodS: 7,
      }))),
    },
  };
}

/** Two separate snapshots, each with only its received run. Before 06:00
 * the revision moves the crosswind from the later sample to the early one. */
export function searchExample(revised = false): SearchInput {
  const { corridor: { paths, ...corridor }, ...p } = example();
  const start = p.now;
  const now = start - (revised ? 10 : 30) * 60_000;
  const f = p.forecast!;
  return {
    ...p, now, corridor,
    forecast: {
      ...f, receivedAt: now, issuedAt: now - 5 * 60_000, revision: revised ? "run-2" : "run-1",
      intervals: f.intervals.map(row => {
        const early = row.from === start;
        const headwind = revised ? !early : early;
        return { ...row, windFromDeg: headwind ? 0 : 90,
          gustKn: row.segmentId === "north" && headwind ? 23 : 14 };
      }),
    },
  };
}
