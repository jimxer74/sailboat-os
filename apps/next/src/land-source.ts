/** Asks the app's own server for one cell of land. Nothing else is told than which cell. */
import { SNAPSHOT, type LandSource, type Names } from "./passage-geography/land.js";

export const landPath = "/land-source/v1/";
/** The first cell of a new area takes some seconds, because the whole archive is read for it. */
const WAIT_MS = 90_000;

/** Names of places and main roads, which are only on the map. Empty where there is no chart file, and when they could not be read. */
export async function localNames(x: number, y: number, signal: AbortSignal): Promise<Names> {
  const none: Names = { names: [], roads: [] };
  try {
    const answer = await fetch(`${landPath}names/${x}_${y}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]), cache: "no-store", credentials: "omit", redirect: "error" });
    if (!answer.ok || !answer.headers.get("content-type")?.startsWith("application/json")) return none;
    const { names, roads } = (await answer.json()) as Partial<Names>;
    return Array.isArray(names) && Array.isArray(roads) ? { names, roads } : none;
  } catch { return none; }
}

export const localLand: LandSource = async (x, y, signal) => {
  const answer = await fetch(`${landPath}${SNAPSHOT}/${x}_${y}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(WAIT_MS)]), cache: "no-store", credentials: "omit", redirect: "error" });
  return answer.ok && answer.headers.get("content-type")?.startsWith("text/plain") ? answer.text() : null;
};
