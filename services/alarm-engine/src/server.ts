import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
import { houseBatteryCurrents, houseCurrentPath, houseVoltagePath, maxRodeM, type BoatConfig } from "@sailboat/boat-config";
import { loadLayout } from "@sailboat/layout";
import type { AudibleAlarms } from "./audible.js";
import { createLayoutStore } from "./layouts.js";
import { aisAlarmConfigSchema, type AisAlarmConfig } from "./ais-alarm-config.js";
import { awaConfigSchema } from "./awa-config.js";
import { autopilotOverloadConfigSchema, type AutopilotOverloadConfig } from "./autopilot-overload-config.js";
import type { AwaConfig } from "./awa-config.js";
import { windSpeedConfigSchema, type WindSpeedConfig } from "./wind-speed-config.js";
import type { AlarmId } from "./engine.js";
import { captureSnapshot, parseEntryInput, type LogbookStore } from "./logbook.js";
import { LocalNotifier } from "./notifiers.js";
import type { AlarmRunner } from "./runner.js";
import { dataQualityReport } from "./data-quality.js";
import { sensorDiagnostics } from "./sensors.js";

const ALARM_IDS: readonly AlarmId[] = [
  "anchor-drag",
  "stale-gps",
  "stale-data",
  "data-lost",
  "house-soc",
  "starter-voltage",
  "bilge-float",
  "awa-range",
  "aws-high",
  "tws-high",
  "aws-lost",
  "tws-lost",
  "ais-cpa",
  "autopilot-overload",
];

export type AppDeps = {
  config: BoatConfig;
  runner: AlarmRunner;
  local: LocalNotifier;
  simulated: boolean;
  signalkConnected: () => boolean;
  persistAwa?: (config: AwaConfig) => void;
  persistWindSpeed?: (config: WindSpeedConfig) => void;
  /** The saved wind speed settings could not be read at start, so those alarms are off. */
  windSpeedProblem?: () => boolean;
  persistAisAlarm?: (config: AisAlarmConfig) => void;
  persistAutopilotOverload?: (config: AutopilotOverloadConfig) => void;
  notifierPending?: () => Promise<number>;
  /** Absent in tests that do not exercise the log. The boat process always sets it. */
  logbook?: LogbookStore;
  /** Sound on this computer. Absent in tests that do not exercise it. */
  audible?: AudibleAlarms;
  persistAlarmSound?: (enabled: boolean) => void;
};

export function createApp(deps: AppDeps): Server {
  return createServer((request, response) => {
    void handle(deps, request, response).catch((error: unknown) => {
      if (error instanceof HttpError) {
        sendJson(response, error.status, { error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : "Internal error";
      sendJson(response, 500, { error: message });
    });
  });
}

async function handle(deps: AppDeps, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", "http://localhost");
  const method = request.method ?? "GET";
  response.setHeader("access-control-allow-origin", "*");
  response.setHeader("access-control-allow-methods", "GET, POST, PUT, DELETE, OPTIONS");
  response.setHeader("access-control-allow-headers", "content-type");
  if (method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }

  if (method === "GET" && url.pathname === "/api/layout") {
    sendJson(response, 200, layoutStore().read());
    return;
  }
  if (method === "PUT" && url.pathname === "/api/layout") {
    const body = (await readJson(request, 512_000)) as { layout?: unknown };
    const loaded = loadLayout(body?.layout);
    if (loaded.fallback) {
      sendJson(response, 400, { error: loaded.error ?? "Invalid layout." });
      return;
    }
    layoutStore().write(loaded.layout);
    sendJson(response, 200, { ok: true });
    return;
  }
  if (method === "POST" && url.pathname === "/api/layout/rollback") {
    const body = (await readJson(request)) as { id?: unknown };
    if (typeof body?.id !== "string") {
      sendJson(response, 400, { error: "Missing history id." });
      return;
    }
    const layout = layoutStore().rollback(body.id);
    if (!layout) {
      sendJson(response, 404, { error: "That layout history entry was not found." });
      return;
    }
    sendJson(response, 200, { layout });
    return;
  }
  if (method === "GET" && url.pathname === "/api/sensors") {
    const now = Date.now();
    response.setHeader("cache-control", "no-store");
    sendJson(response, 200, {
      boatId: deps.config.boat.id,
      simulated: deps.simulated,
      signalkConnected: deps.signalkConnected(),
      generatedAt: now,
      sensors: sensorDiagnostics(deps.config, deps.runner.readings(), now),
    });
    return;
  }
  if (method === "GET" && url.pathname === "/api/data-quality") {
    const now = Date.now();
    const ais = deps.runner.aisView();
    response.setHeader("cache-control", "no-store");
    sendJson(response, 200, dataQualityReport(deps.config, {
      readings: deps.runner.readings(),
      now,
      simulated: deps.simulated,
      signalkConnected: deps.signalkConnected(),
      aisSubscribed: ais.subscribed,
      aisTargets: ais.targets,
    }));
    return;
  }
  if (method === "GET" && url.pathname === "/api/health") {
    sendJson(response, 200, await health(deps));
    return;
  }
  if (method === "GET" && url.pathname === "/api/state") {
    sendJson(response, 200, state(deps));
    return;
  }
  if (method === "GET" && url.pathname === "/api/events") {
    streamEvents(deps, request, response);
    return;
  }
  if (method === "POST" && url.pathname === "/api/anchor") {
    const body = await readJson(request);
    const error = validateAnchor(deps.config, body);
    if (error) {
      sendJson(response, 400, { error });
      return;
    }
    const anchor = body as { latitude: number; longitude: number; rodeOut_m: number };
    deps.runner.setAnchor({
      latitude: anchor.latitude,
      longitude: anchor.longitude,
      rodeOutM: anchor.rodeOut_m,
      setAt: new Date().toISOString(),
    });
    sendJson(response, 200, state(deps));
    return;
  }
  if (method === "GET" && url.pathname === "/api/awa") {
    sendJson(response, 200, deps.runner.awaConfig);
    return;
  }
  if (method === "PUT" && url.pathname === "/api/awa") {
    const parsed = awaConfigSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      sendJson(response, 400, { error: parsed.error.issues[0]?.message ?? "Invalid apparent wind alarm." });
      return;
    }
    deps.runner.setAwa(parsed.data);
    deps.persistAwa?.(parsed.data);
    sendJson(response, 200, state(deps));
    return;
  }
  if (method === "GET" && url.pathname === "/api/wind-speed-alarm") {
    response.setHeader("cache-control", "no-store");
    sendJson(response, 200, deps.runner.windSpeedConfig);
    return;
  }
  if (method === "GET" && url.pathname === "/api/wind-speed-alarm/status") {
    response.setHeader("cache-control", "no-store");
    sendJson(response, 200, { ...deps.runner.windSpeedStatus(), settingsProblem: deps.windSpeedProblem?.() ?? false });
    return;
  }
  if (method === "PUT" && url.pathname === "/api/wind-speed-alarm") {
    const parsed = windSpeedConfigSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      sendJson(response, 400, { error: parsed.error.issues[0]?.message ?? "Invalid wind speed alarm." });
      return;
    }
    deps.persistWindSpeed?.(parsed.data);
    deps.runner.setWindSpeed(parsed.data);
    sendJson(response, 200, state(deps));
    return;
  }
  if (method === "GET" && url.pathname === "/api/ais-alarm") {
    sendJson(response, 200, deps.runner.aisAlarmConfig);
    return;
  }
  if (method === "GET" && url.pathname === "/api/ais-alarm/status") {
    response.setHeader("cache-control", "no-store");
    sendJson(response, 200, deps.runner.aisAlarmStatus());
    return;
  }
  if (method === "PUT" && url.pathname === "/api/ais-alarm") {
    const parsed = aisAlarmConfigSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      sendJson(response, 400, { error: parsed.error.issues[0]?.message ?? "Invalid AIS CPA alarm." });
      return;
    }
    deps.persistAisAlarm?.(parsed.data);
    deps.runner.setAisAlarm(parsed.data);
    sendJson(response, 200, state(deps));
    return;
  }
  if (method === "GET" && url.pathname === "/api/autopilot-overload") {
    sendJson(response, 200, deps.runner.autopilotOverloadConfig);
    return;
  }
  if (method === "GET" && url.pathname === "/api/autopilot-overload/status") {
    response.setHeader("cache-control", "no-store");
    sendJson(response, 200, deps.runner.autopilotOverloadStatus());
    return;
  }
  if (method === "PUT" && url.pathname === "/api/autopilot-overload") {
    const parsed = autopilotOverloadConfigSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      sendJson(response, 400, { error: parsed.error.issues[0]?.message ?? "Invalid autopilot overload alarm." });
      return;
    }
    deps.persistAutopilotOverload?.(parsed.data);
    deps.runner.setAutopilotOverload(parsed.data);
    sendJson(response, 200, state(deps));
    return;
  }
  if (url.pathname === "/api/alarm-sound" || url.pathname === "/api/alarm-sound/test") {
    const audible = deps.audible;
    if (!audible) throw new HttpError("Not found.", 404);
    response.setHeader("cache-control", "no-store");
    if (method === "GET" && url.pathname === "/api/alarm-sound") {
      sendJson(response, 200, { alarmSound: audible.status() });
      return;
    }
    if (method === "PUT" && url.pathname === "/api/alarm-sound") {
      const { enabled } = (await readJson(request) ?? {}) as { enabled?: unknown };
      if (typeof enabled !== "boolean") throw new HttpError("Enabled must be true or false.", 400);
      deps.persistAlarmSound?.(enabled);
      audible.setEnabled(enabled);
      sendJson(response, 200, { alarmSound: audible.status() });
      return;
    }
    if (method === "POST" && url.pathname === "/api/alarm-sound/test") {
      const { severity } = (await readJson(request) ?? {}) as { severity?: unknown };
      if (severity !== "alarm" && severity !== "warning") throw new HttpError("Severity must be alarm or warning.", 400);
      const played = audible.playTest(severity);
      if (!played) throw new HttpError("A test tone is already waiting.", 409);
      sendJson(response, 200, { alarmSound: await played });
      return;
    }
  }
  if (method === "DELETE" && url.pathname === "/api/anchor") {
    deps.runner.clearAnchor();
    sendJson(response, 200, state(deps));
    return;
  }
  if (method === "GET" && url.pathname === "/api/logbook.csv") {
    const body = requireLogbook(deps).csv(houseBatteryCurrents(deps.config));
    response.writeHead(200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": "attachment; filename=\"logbook.csv\"",
    });
    response.end(body);
    return;
  }
  if (method === "GET" && url.pathname === "/api/logbook") {
    sendJson(response, 200, { entries: requireLogbook(deps).list() });
    return;
  }
  if (method === "POST" && url.pathname === "/api/logbook") {
    const parsed = parseEntryInput(await readJson(request));
    if (!parsed.ok) {
      sendJson(response, 400, { error: parsed.error });
      return;
    }
    const at = new Date();
    const snapshot = captureSnapshot(deps.config, deps.runner.readings(), at);
    const entry = requireLogbook(deps).create(parsed.input, snapshot);
    sendJson(response, 201, entry);
    return;
  }
  const logEntry = /^\/api\/logbook\/([0-9a-f-]{36})$/.exec(url.pathname);
  if (logEntry && method === "GET") {
    const entry = requireLogbook(deps).get(logEntry[1] ?? "");
    if (!entry) {
      sendJson(response, 404, { error: "That log entry was not found." });
      return;
    }
    sendJson(response, 200, entry);
    return;
  }
  if (logEntry && method === "POST") {
    const parsed = parseEntryInput(await readJson(request));
    if (!parsed.ok) {
      sendJson(response, 400, { error: parsed.error });
      return;
    }
    const entry = requireLogbook(deps).edit(logEntry[1] ?? "", parsed.input);
    if (!entry) {
      sendJson(response, 404, { error: "That log entry was not found." });
      return;
    }
    sendJson(response, 200, entry);
    return;
  }
  const ack = /^\/api\/alarms\/([a-z0-9-]+)\/acknowledge$/.exec(url.pathname);
  if (method === "POST" && ack) {
    const id = ack[1] as AlarmId;
    if (!ALARM_IDS.includes(id)) {
      sendJson(response, 404, { error: "Unknown alarm." });
      return;
    }
    if (!deps.runner.acknowledge(id)) {
      sendJson(response, 409, { error: "That alarm is not active." });
      return;
    }
    sendJson(response, 200, state(deps));
    return;
  }

  sendJson(response, 404, { error: "Not found." });
}

async function health(deps: AppDeps) {
  const now = Date.now();
  const ageMs = deps.runner.feedAgeMs(now);
  const pending = deps.notifierPending ? await deps.notifierPending() : 0;
  const signalkUp = deps.signalkConnected();
  const feedFresh = ageMs != null && ageMs <= 5_000;
  return {
    ok: signalkUp && feedFresh,
    boatId: deps.config.boat.id,
    simulated: deps.simulated,
    signalk: signalkUp ? "connected" : "disconnected",
    components: {
      signalk: { status: signalkUp ? "up" : "down" },
      alarm: { status: "up" },
      feed: { status: ageMs == null ? "absent" : feedFresh ? "fresh" : "stale", ageS: ageMs == null ? null : Math.round(ageMs / 100) / 10 },
      notifier: { status: pending > 0 ? "queued" : "up", pending },
    },
  };
}

function state(deps: AppDeps) {
  return {
    boat: {
      id: deps.config.boat.id,
      name: deps.config.boat.name,
      builder: deps.config.boat.builder,
      model: deps.config.boat.model,
      year: deps.config.boat.year,
    },
    simulated: deps.simulated,
    signalkConnected: deps.signalkConnected(),
    /** Shown on every page: the wind speed alarms are off because their saved settings were damaged. */
    windSpeedSettingsProblem: deps.windSpeedProblem?.() ?? false,
    paths: deps.config.signalk.paths,
    house: {
      soc: deps.config.signalk.paths.houseSoc,
      voltage: houseVoltagePath(deps.config),
      current: houseCurrentPath(deps.config),
      batteries: houseBatteryCurrents(deps.config),
    },
    units: deps.config.units,
    depthReference: deps.config.display.depthReference,
    staleAfterS: deps.config.alarms.stale.gpsMaxAgeS,
    streamStaleAfterS: deps.config.alarms.stale.streamMaxAgeS,
    ais: deps.config.alarms.ais,
    maxRode_m: maxRodeM(deps.config),
    swingTolerance_m: deps.config.alarms.anchorDrag.swingToleranceM,
    thresholds: {
      houseWarn: deps.config.alarms.houseBattery.warnBelow,
      houseAlarm: deps.config.alarms.houseBattery.alarmBelow,
      starterWarnV: deps.config.alarms.starterBattery.warnBelowV,
      starterAlarmV: deps.config.alarms.starterBattery.alarmBelowV,
    },
    alarms: deps.runner.alarms(),
    anchor: deps.runner.anchorStatus(),
    awa: deps.runner.awaConfig,
    aisAlarm: deps.runner.aisAlarmConfig,
    autopilotOverload: deps.runner.autopilotOverloadConfig,
    alarmSound: deps.audible?.status(),
    notifications: deps.local.inbox.slice(0, 20),
  };
}

function streamEvents(deps: AppDeps, request: IncomingMessage, response: ServerResponse): void {
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  const send = () => {
    response.write(`event: state\ndata: ${JSON.stringify(state(deps))}\n\n`);
  };
  send();
  const unsubscribe = deps.runner.onChange(send);
  const ping = setInterval(() => response.write(": ping\n\n"), 15_000);
  request.on("close", () => {
    clearInterval(ping);
    unsubscribe();
  });
}

function validateAnchor(config: BoatConfig, body: unknown): string | null {
  if (!body || typeof body !== "object") return "Expected a JSON object.";
  const record = body as { latitude?: unknown; longitude?: unknown; rodeOut_m?: unknown };
  if (typeof record.latitude !== "number" || record.latitude < -90 || record.latitude > 90) {
    return "Latitude must be a number from -90 to 90.";
  }
  if (typeof record.longitude !== "number" || record.longitude < -180 || record.longitude > 180) {
    return "Longitude must be a number from -180 to 180.";
  }
  if (typeof record.rodeOut_m !== "number" || !Number.isFinite(record.rodeOut_m) || record.rodeOut_m <= 0) {
    return "Rode out must be a positive number of meters.";
  }
  const max = maxRodeM(config);
  if (max != null && record.rodeOut_m > max + 1e-6) {
    return `Rode out cannot exceed the ${max} m of chain and rope on board.`;
  }
  return null;
}

function requireLogbook(deps: AppDeps): LogbookStore {
  if (!deps.logbook) throw new HttpError("Not found.", 404);
  return deps.logbook;
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  if (response.headersSent) return;
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function layoutStore() {
  return createLayoutStore(process.env.LAYOUT_DIR ?? "data/layouts");
}

async function readJson(request: IncomingMessage, limit = 16_384): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += buffer.length;
    if (size > limit) throw new HttpError("Request body is too large.", 413);
    chunks.push(buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError("Request body is not valid JSON.", 400);
  }
}
