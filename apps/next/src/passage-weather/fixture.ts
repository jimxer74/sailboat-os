import { expectedSources, type Demand } from "./index.js";

/** Invented values and metadata to exercise the qualification boundary only.
 * fixture is not a provider field. No claim about actual API metadata. */
export function fixture() {
  const hour = 3_600_000;
  const now = Date.UTC(2026,0,1,6);
  const points = [{ latitude: 39.2, longitude: 20.1 },{ latitude: 39.2, longitude: 20.2 }];
  const demand: Demand = { now, points, first: now+hour, last: now+2*hour };
  const time = [demand.first/1000,demand.last/1000];
  const sources = expectedSources(points);
  function cells(model: string, direction: string, fields: Record<string,[string,number,number]>) {
    return points.map((p,i) => ({
      ...p, ...(i ? { location_id: i } : {}), utc_offset_seconds: 0,
      run_id: model+"-fixture-1", fixture: { model, direction, issuedAt: now-hour },
      hourly_units: { time: "unixtime", ...Object.fromEntries(Object.entries(fields).map(([k,v]) => [k,v[0]])) },
      hourly: { time, ...Object.fromEntries(Object.entries(fields).map(([k,v]) => [k,v.slice(1)])) },
    }));
  }
  const primary = {
    simulatedBench: "synthetic-qualification-v1", retrieved: now,
    windSource: sources.wind, waveSource: sources.waves, currentSource: sources.currents,
    wind: cells("icon_global","from",{ wind_speed_10m: ["kn",10,11], wind_direction_10m: ["°",270,275], wind_gusts_10m: ["kn",18,22] }),
    waves: cells("gwam","from",{ wave_height: ["m",1,1.3], wave_period: ["s",6,7], wave_direction: ["°",90,100] }),
    currents: cells("fixture-current","toward",{ ocean_current_velocity: ["kn",0,1], ocean_current_direction: ["°",180,170] }),
  };
  const envelope = { key: JSON.stringify([points,true,false]), origin: "open-meteo/icon_global/v1", primary: JSON.stringify(primary) };
  return { demand, snapshot: { id: "synthetic-1", raw: JSON.stringify(envelope), retrieved: now } };
}
