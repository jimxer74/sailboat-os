import { qualifyArchiveHour, type Point, type Qualification, type Snapshot } from "./index.js";

type Evidence = Qualification["evidence"][number];
type Row = Evidence["rows"][number];

function sample(layer: "wind" | "waves", row: Row, at: number) {
  const i = row.valid.indexOf(at);
  if (i < 0) return null;
  const value = (name:string) => row.fields.find(f => f.name === name)?.values[i] ?? null;
  if (layer === "waves") return {
    layer, heightM:value("wave_height"), fromDeg:value("wave_direction"),
    periodS:value("wave_period"), periodType:null,
  };
  // As reported. The time it is the maximum of is not verified for the run.
  const speedKn = value("wind_speed_10m"), fromDeg = value("wind_direction_10m"), gustKn = value("wind_gusts_10m");
  const radians = fromDeg === null ? null : fromDeg*Math.PI/180;
  const vector = radians === null || speedKn === null ? null :
    { eastKn:-speedKn*Math.sin(radians), northKn:-speedKn*Math.cos(radians) };
  return { layer,speedKn,fromDeg,vector,gustKn };
}

const withoutGust = (data:ReturnType<typeof sample>) => data?.layer === "wind" ? { ...data,gustKn:null } : data;

type Cell = {
  returned: Point;
  requests: { index:number; requested:Point; offset:boolean }[];
  sample: ReturnType<typeof sample>;
  limitation: "hour-missing" | "partial" | "conflict" | null;
};

function project(layer:"wind" | "waves", evidence:Evidence, at:number) {
  const cells = new Map<string,Cell>();
  // No positional guesses for an incomplete or unverified response.
  if (evidence.source && !evidence.problems.includes("location-count")) {
    for (const row of evidence.rows) {
      const { returned,requested,index } = row;
      const key = JSON.stringify([returned.latitude,returned.longitude]);
      const data = sample(layer,row,at);
      let cell = cells.get(key);
      if (!cell) {
        const partial = data && (data.fromDeg === null || (data.layer === "wind" ?
          data.speedKn === null : data.heightM === null || data.periodS === null));
        cell = { returned,requests:[],sample:data,limitation:!data ? "hour-missing" : partial ? "partial" : null };
        cells.set(key,cell);
      } else if (JSON.stringify(withoutGust(cell.sample)) !== JSON.stringify(withoutGust(data))) {
        cell.sample = null;
        cell.limitation = "conflict";
      } else if (cell.sample?.layer === "wind" && data?.layer === "wind" && cell.sample.gustKn !== data.gustKn) {
        // Two gusts for one place are none, and the wind is not in doubt because of them.
        cell.sample = { ...cell.sample,gustKn:null };
      }
      cell.requests.push({ index,requested,offset:requested.latitude !== returned.latitude ||
        requested.longitude !== returned.longitude });
    }
  }
  return { layer,requestedModel:evidence.requestedModel,direction:"from-true-north-clockwise" as const,
    problems:evidence.problems,cells:[...cells.values()] };
}

/** Has to be shown wherever the values are. */
export const attribution = "Weather data by Open-Meteo.com · DWD ICON and GWAM · CC BY 4.0";

/** One checksummed acquisition, one UTC hour. Never a source of route estimates. */
export async function inspectWeatherHour(row:Required<Snapshot>, mode:"historical-inspection" | "current", at:number) {
  const unavailable = (reason:string) => ({ status:"unavailable" as const,reason,routeEligible:false as const });
  if (mode !== "historical-inspection" && mode !== "current") return unavailable("invalid-mode");
  const result = await qualifyArchiveHour(row,at);
  if (!("basis" in result)) return unavailable(result.reasons[0]!);
  if (result.basis !== "archive") return unavailable("simulation-excluded");
  const { id,sha256,retrieved,expiresAt,evidence,reasons } = result;
  const assessedAt = Date.now();
  const expired = assessedAt >= expiresAt;
  if (mode === "current" && (expired || at < assessedAt)) return unavailable(expired ? "expired" : "past-hour");
  const layers = (["wind","waves"] as const).map(layer =>
    project(layer,evidence.find(e => e.layer === layer)!,at));
  if (!layers.some(l => l.cells.some(({sample:s}) => s && (s.fromDeg !== null ||
    (s.layer === "wind" ? s.speedKn !== null : s.heightM !== null || s.periodS !== null)))))
    return unavailable("no-verified-hour");
  const view = { status:mode === "current" ? "current-forecast" as const : "archived-forecast" as const,mode,assessedAt,validAt:at,expired,
    acquisition:{ id,sha256,retrieved,expiresAt,provider:"Open-Meteo" as const,issuedAt:null,run:null },
    attribution, reasons,
    layers, gusts:null,currents:null, routeEligible:false as const };
  if (new TextEncoder().encode(JSON.stringify(view)).length > 96*1024) return unavailable("output-limit");
  return view;
}

export type WeatherHour = Awaited<ReturnType<typeof inspectWeatherHour>>;
