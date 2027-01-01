/** Asks the app's own server for one cell of land. Nothing else is told than which cell. */
import { SNAPSHOT, type LandSource } from "./passage-geography/land.js";

export const landPath = "/land-source/v1/";
/** The first cell of a new area takes some seconds, because the whole archive is read for it. */
const WAIT_MS = 90_000;

export const localLand: LandSource = async (x, y, signal) => {
  const answer = await fetch(`${landPath}${SNAPSHOT}/${x}_${y}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(WAIT_MS)]), cache: "no-store", credentials: "omit", redirect: "error" });
  return answer.ok && answer.headers.get("content-type")?.startsWith("text/plain") ? answer.text() : null;
};
