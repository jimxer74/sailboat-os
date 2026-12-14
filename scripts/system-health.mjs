/**
 * GET /api/system-health, served by the web server because it is the one process that can see all
 * the others: the alarm engine (data quality, Signal K, notifier queue), the recorder, and the
 * supervisor's status file. The alarm engine never calls the recorder. Read only.
 */
import { readFile } from "node:fs/promises";
import { systemHealth } from "@sailboat/data-quality";

export async function fetchJson(url, timeoutMs) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

export async function readSupervisorStatus(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

export async function collectSystemHealth({
  apiPort,
  recorderPort,
  recorderEnabled,
  statusFile,
  now = () => Date.now(),
  getJson = fetchJson,
  readStatus = readSupervisorStatus,
}) {
  const api = "http://127.0.0.1:" + apiPort;
  const [alarmHealth, dataQuality, recorder, supervisor] = await Promise.all([
    getJson(api + "/api/health", 2000),
    getJson(api + "/api/data-quality", 2000),
    recorderEnabled ? getJson("http://127.0.0.1:" + recorderPort + "/api/recorder/status", 1500) : Promise.resolve("off"),
    statusFile ? readStatus(statusFile) : Promise.resolve(null),
  ]);
  return systemHealth({ now: now(), supervisor, alarmHealth, dataQuality, recorder });
}
