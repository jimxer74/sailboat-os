/**
 * Saved real forecasts, one hour at a time, from the server on this computer. This is the only file of the app that
 * asks for these forecasts, only after the crew has opened them. Current and historical readings stay separate
 * from observations and simulation. No route, time or advice is worked out from them.
 */
import type { WeatherHour } from "./passage-weather/projection.js";

export const archivePath = "/weather-archive/";
export type ArchiveEntry = { id: string; retrieved: number; expiresAt: number; /** UTC. */ hours: number[]; bounds: readonly [west: number, south: number, east: number, north: number] };
export type ArchiveHour = Exclude<WeatherHour, { status: "unavailable" }>;
export type Layer = "wind" | "waves";
export type ArchiveReader = {
  list: (signal: AbortSignal, current?: boolean) => Promise<ArchiveEntry[]>;
  /** Null when nothing is known for that hour. */
  hour: (id: string, at: number, signal: AbortSignal, current?: boolean) => Promise<ArchiveHour | null>;
};
export class ArchiveError extends Error {}

async function ask(path: string, signal: AbortSignal): Promise<unknown> {
  const answer = await fetch(archivePath + path, { signal, cache: "no-store", credentials: "omit", redirect: "error" });
  if (answer.status === 404 && path.startsWith("current/"))
    throw new ArchiveError("This forecast or hour is no longer available. Check for a newer saved forecast.");
  if (answer.status === 403) throw new ArchiveError("Saved forecasts can only be opened on the computer itself");
  if (!answer.ok || !answer.headers.get("content-type")?.startsWith("application/json")) throw new ArchiveError("Saved forecasts cannot be read");
  return answer.json();
}

export const localArchive: ArchiveReader = {
  async list(signal, current) {
    const { version, entries } = (await ask(current ? "current/list" : "list", signal)) as { version: unknown; entries: ArchiveEntry[] };
    if (version !== 1 || !Array.isArray(entries)) throw new ArchiveError("Saved forecasts cannot be read");
    return entries;
  },
  hour: async (id, at, signal, current) => checkHour((await ask(`${current ? "current/" : ""}${id}/${at}`, signal)) as WeatherHour, id, at, current),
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
export type Spot = { place: readonly [lon: number, lat: number]; value: number | null; fromDeg: number | null; periodS: number | null; conflict: boolean };
export const spotsOf = (view: ArchiveHour, layer: Layer): Spot[] =>
  view.layers.find((each) => each.layer === layer)!.cells.map(({ returned, sample, limitation }) => ({
    place: [returned.longitude, returned.latitude],
    value: !sample ? null : sample.layer === "wind" ? sample.speedKn : sample.heightM,
    fromDeg: sample?.fromDeg ?? null,
    periodS: sample?.layer === "waves" ? sample.periodS : null,
    conflict: limitation === "conflict",
  }));

export const ARCHIVE_NOTES = [
  "This is a real forecast that v0.1 once saved on this computer. It is an old one: not what was measured, not what is expected now, and not part of the simulation, which has a time of its own. Opening it downloads nothing.",
  "The model was asked for winds 10 m up from ICON Global and for waves from GWAM, both of the German weather service DWD. Which run they came from, and when it was issued, is not known. An arrow points the way the wind or the waves go.",
  "Each arrow stands where the forecast is for. Nothing is known between them or close to land. Wave height is the significant one, and single waves are higher. What kind of wave period it is, is not given. A question mark is a missing value.",
  "Gusts and currents are left out. No route, arrival or direction to sail is worked out from this, and it changes no plan, warning or alarm.",
];
