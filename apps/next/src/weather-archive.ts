/**
 * Saved real forecasts, one hour at a time, from the server on this computer. This is the only file of the app that
 * asks for these forecasts, only after the crew has opened them. Current and historical readings stay separate
 * from observations and simulation. Point inspection remains separate from the opt-in experimental passage calculation.
 */
import type { Demand, Quote } from "./passage-weather/cohort.js";
import type { WeatherHour } from "./passage-weather/projection.js";

export const archivePath = "/weather-archive/";
export type ArchiveEntry = { id: string; retrieved: number; expiresAt: number; /** UTC. */ hours: number[]; bounds: readonly [west: number, south: number, east: number, north: number] };
export type ArchiveHour = Exclude<WeatherHour, { status: "unavailable" }>;
/** Gusts come with the wind and have its direction. */
export type Layer = "wind" | "gusts" | "waves";
export const cellsOf = (view: ArchiveHour, layer: Layer) => view.layers.find((each) => each.layer === (layer === "waves" ? "waves" : "wind"))!.cells;
export const areas = {
  west: [20.03, 20.18], east: [20.18, 20.33], whole: [20.03, 20.18, 20.33],
} as const;
export type Area = keyof typeof areas;
export const latitudes = [39.11, 39.23, 39.35] as const;
export const demandFor = (area: Area) => latitudes.flatMap(latitude =>
  areas[area].map(longitude => ({ latitude, longitude })));
export type AreaQuote = {
  area: Area; units: number; covered: number; first: number; last: number;
  entry: ArchiveEntry | null; message: string; token: string | null; until: number;
};
export type ArchiveReader = {
  passage?: (demand: Demand, signal: AbortSignal, consentToken?: string) => Promise<Quote>;
  quote?: (area: Area, signal: AbortSignal, consentToken?: string) => Promise<AreaQuote>;
  list: (signal: AbortSignal, current?: boolean) => Promise<ArchiveEntry[]>;
  /** Null when nothing is known for that hour. */
  hour: (id: string, at: number, signal: AbortSignal, current?: boolean, area?: Area) => Promise<ArchiveHour | null>;
};
export class ArchiveError extends Error {}

async function ask(path: string, signal: AbortSignal, consentToken?: string, demand?: Demand): Promise<unknown> {
  const consent = demand || consentToken ? { method: "POST",
    headers: { ...(demand ? { "Content-Type": "application/json" } : {}),
      ...(consentToken ? { "X-Area-Consent": consentToken, "X-Noncommercial": "yes" } : {}) },
    body: demand ? JSON.stringify(demand) : undefined } : {};
  const answer = await fetch(archivePath + path, { signal, cache: "no-store", credentials: "omit", redirect: "error", ...consent });
  if (!answer.ok && demand && answer.status !== 403) throw new ArchiveError(answer.status === 409
    ? consentToken ? "Quote expired or replaced. Check the route again." : "Route check busy or invalid. Check the route points and times."
    : consentToken ? "Download not confirmed. Check saved forecasts before requesting again."
    : demand.archive ? "Cannot read this saved forecast. Check local storage or choose another receipt."
    : "Cannot check route weather. Check the local playback service on port 8080 or replay a saved forecast.");
  if (!answer.ok && path.startsWith("area/")) throw new ArchiveError(answer.status === 409
    ? "Quote changed or expired. Check the area again." : "Area weather unavailable. Check the local playback service or use Archived forecast.");
  if (answer.status === 404 && path.startsWith("current/"))
    throw new ArchiveError("This forecast or hour is no longer available. Check for a newer saved forecast.");
  if (answer.status === 403) throw new ArchiveError("Saved forecasts can only be opened on the computer itself");
  if (!answer.ok || !answer.headers.get("content-type")?.startsWith("application/json")) throw new ArchiveError("Saved forecasts cannot be read");
  return answer.json();
}

export const localArchive: ArchiveReader = {
  async passage(demand, signal, token) {
    const result = await ask("route/" + (token ? "obtain" : "check"), signal, token, demand) as Quote;
    if (demand.local && (!Array.isArray(result.nearby) || result.token || result.nearby.some(c =>
      c.historical !== false || c.routeEligible !== false || c.basis !== "experimental-point-estimate")))
      throw new ArchiveError("Invalid local forecast response");
    if (result.cohort && (result.cohort.routeEligible !== false || result.cohort.basis !== "experimental-point-estimate" ||
        result.cohort.historical !== !!demand.archive || (demand.archive && result.cohort.id !== demand.archive)))
      throw new ArchiveError("Wrong forecast basis");
    return result;
  },
  async quote(area, signal, token) {
    const result = await ask(`area/${area}/${token ? "obtain" : "quote"}`, signal, token) as AreaQuote;
    if (result.area !== area) throw new ArchiveError("Area changed. Check again.");
    return result;
  },
  async list(signal, current) {
    const { version, entries } = (await ask(current ? "current/list" : "list", signal)) as { version: unknown; entries: ArchiveEntry[] };
    if (version !== 1 || !Array.isArray(entries)) throw new ArchiveError("Saved forecasts cannot be read");
    return entries;
  },
  hour: async (id, at, signal, current, area) => checkHour((await ask(`${area ? "area/" + area + "/" : current ? "current/" : ""}${id}/${at}`, signal)) as WeatherHour, id, at, current),
};

/** An answer about another hour or another forecast is none. */
export function checkHour(view: WeatherHour, id: string, at: number, current = false): ArchiveHour | null {
  if (view.routeEligible !== false) throw new ArchiveError("Saved forecasts cannot be read");
  if (view.status === "unavailable") return null;
  if (current && (view.expired || !(view.acquisition.expiresAt > view.assessedAt) || at < view.assessedAt)) return null;
  if (view.status !== (current ? "current-forecast" : "archived-forecast") || view.mode !== (current ? "current" : "historical-inspection") || view.validAt !== at || view.acquisition.id !== id) throw new ArchiveError("Saved forecasts cannot be read");
  return view;
}

/** The newest one that has points in the area, or else the newest. */
export const firstOf = (entries: readonly ArchiveEntry[], [west, south, east, north]: ArchiveEntry["bounds"]): ArchiveEntry | undefined =>
  entries.find(({ bounds }) => bounds[0] <= west && bounds[1] <= south && bounds[2] >= east && bounds[3] >= north) ?? entries[0];

/** What is at one point of the map. Null is not known, and never zero. */
export type Spot = { place: readonly [lon: number, lat: number]; value: number | null; fromDeg: number | null; periodS: number | null; /** The sustained wind, beside a gust. */ windKn: number | null; conflict: boolean };
export const spotsOf = (view: ArchiveHour, layer: Layer): Spot[] =>
  cellsOf(view, layer).map(({ returned, sample, limitation }) => ({
    place: [returned.longitude, returned.latitude],
    value: !sample ? null : sample.layer === "waves" ? sample.heightM : layer === "gusts" ? sample.gustKn : sample.speedKn,
    fromDeg: sample?.fromDeg ?? null,
    periodS: sample?.layer === "waves" ? sample.periodS : null,
    windKn: layer === "gusts" && sample?.layer === "wind" ? sample.speedKn : null,
    conflict: limitation === "conflict",
  }));

export const ARCHIVE_NOTES = [
  "This is a real forecast that v0.1 once saved on this computer. It is an old one: not what was measured, not what is expected now, and not part of the simulation, which has a time of its own. Opening it downloads nothing.",
  "The model was asked for winds 10 m up from ICON Global and for waves from GWAM, both of the German weather service DWD. Which run they came from, and when it was issued, is not known. An arrow points the way the wind goes, and chevrons the way the waves go: larger for higher waves, further apart for a longer period, and a single one when the period is not known.",
  "Each arrow stands where the forecast is for. Nothing is known between them or close to land. Wave height is the significant one, and single waves are higher. What kind of wave period it is, is not given. A question mark is a missing value.",
  "Gusts replace the wind on the arrows, which keep the direction of the wind. A gust is meant to be the strongest one in the hour before the time shown, but from about three days ahead that is not known, and it is never a limit of what can come.",
  "Currents are left out. No route, arrival or direction to sail is worked out from this, and it changes no plan, warning or alarm.",
];
