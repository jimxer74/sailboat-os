import { mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBoatConfig } from "@sailboat/boat-config";
import { loadAisAlarmFile, saveAisAlarmFile } from "./ais-alarm-config.js";
import { AudibleAlarms, loadAlarmSoundFile, saveAlarmSoundFile } from "./audible.js";
import { loadAwaFile, saveAwaFile } from "./awa-config.js";
import { loadAutopilotOverloadFile, saveAutopilotOverloadFile } from "./autopilot-overload-config.js";
import { AlarmRunner, type Notification } from "./runner.js";
import { DEFAULT_QUEUE_MAX_AGE_MS, fanout, LocalNotifier, NtfyNotifier, QueueingNotifier, type Notifier } from "./notifiers.js";
import { createLogbook } from "./logbook.js";
import { createApp } from "./server.js";
import { SignalKClient } from "./signalk.js";
import { maxReadingAgeMs } from "./sensors.js";
import { loadWindSpeedFile, saveWindSpeedFile } from "./wind-speed-config.js";
import { windowsSoundPlayer } from "./sound-player.js";

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 8787);
const configPath =
  process.env.BOAT_CONFIG ?? join(here, "../../../packages/boat-config/boats/hr38.json");
const httpBase = process.env.SIGNALK_HTTP ?? "http://127.0.0.1:3000";
const wsUrl = process.env.SIGNALK_WS ?? `${httpBase.replace(/^http/, "ws")}/signalk/v1/stream?subscribe=self`;
const simulated = process.env.SIMULATED === "1";
const queuePath = process.env.QUEUE_PATH ?? join(tmpdir(), "sailboat-os", "ntfy-queue.jsonl");
const logbookPath = process.env.LOGBOOK_PATH ?? join(process.cwd(), "data", "logbook", "entries.jsonl");
const logbook = createLogbook(logbookPath);

const config = loadBoatConfig(configPath);
const local = new LocalNotifier();
const remote: Notifier[] = [];
let queued: QueueingNotifier | null = null;

const ntfyUrl = process.env.NTFY_URL || config.notifiers.ntfy.url;
if (config.notifiers.ntfy.enabled && ntfyUrl) {
  const ntfy = new NtfyNotifier(ntfyUrl);
  const maxAgeMs = Number(process.env.QUEUE_MAX_AGE_MS ?? DEFAULT_QUEUE_MAX_AGE_MS);
  const wrapped = config.notifiers.ntfy.queueWhenOffline
    ? new QueueingNotifier(ntfy, queuePath, { maxAgeMs: Number.isFinite(maxAgeMs) ? maxAgeMs : DEFAULT_QUEUE_MAX_AGE_MS })
    : ntfy;
  if (wrapped instanceof QueueingNotifier) queued = wrapped;
  remote.push(wrapped);
} else if (config.notifiers.ntfy.enabled) {
  console.log("ntfy uplink is enabled in the boat file, but NTFY_URL is not set. Local alarms still run.");
}

const outbound = remote.length > 0 ? fanout(remote) : null;
for (const notifier of remote) {
  if (notifier instanceof QueueingNotifier) notifier.startRetry();
}
const runner = new AlarmRunner(config, (notification: Notification) => {
  // Local delivery is synchronous up to the first await, so the inbox
  // is updated before listeners see the new state.
  if (config.notifiers.local.enabled) void local.send(notification);
  if (outbound) void outbound.send(notification);
});

// Sound on this computer. On by default for live data; simulated alarms stay silent until switched on.
const soundFile = process.env.ALARM_SOUND_CONFIG_FILE;
const audible = new AudibleAlarms(windowsSoundPlayer(), soundFile ? loadAlarmSoundFile(soundFile, !simulated) : false);
runner.onChange(() => audible.sync(runner.alarms()));
audible.start();

const awaFile = process.env.AWA_CONFIG_FILE;
if (awaFile) runner.setAwa(loadAwaFile(awaFile));

const windSpeedFile = process.env.WIND_SPEED_ALARM_CONFIG_FILE;
const savedWindSpeed = windSpeedFile ? loadWindSpeedFile(windSpeedFile) : null;
let windSpeedProblem = savedWindSpeed?.problem ?? false;
if (savedWindSpeed) runner.setWindSpeed(savedWindSpeed.config);

const aisAlarmFile = process.env.AIS_ALARM_CONFIG_FILE;
if (aisAlarmFile) runner.setAisAlarm(loadAisAlarmFile(aisAlarmFile));

const autopilotOverloadFile = process.env.AUTOPILOT_OVERLOAD_CONFIG_FILE;
if (autopilotOverloadFile) runner.setAutopilotOverload(loadAutopilotOverloadFile(autopilotOverloadFile));

if (process.env.AUTO_ANCHOR_FILE) {
  const anchor = JSON.parse(readFileSync(process.env.AUTO_ANCHOR_FILE, "utf8")) as {
    latitude?: number;
    longitude?: number;
    rodeOut_m?: number;
  };
  if (
    typeof anchor.latitude === "number" &&
    typeof anchor.longitude === "number" &&
    typeof anchor.rodeOut_m === "number"
  ) {
    runner.setAnchor({
      latitude: anchor.latitude,
      longitude: anchor.longitude,
      rodeOutM: anchor.rodeOut_m,
      setAt: new Date().toISOString(),
    });
    console.log(
      `Anchor watch armed at ${anchor.latitude.toFixed(5)}, ${anchor.longitude.toFixed(5)} with ${anchor.rodeOut_m} m of rode.`,
    );
  }
}

let signalkConnected = false;
const signalk = new SignalKClient({
  httpBase,
  wsUrl,
  maxAgeMs: (path) => maxReadingAgeMs(config, path),
  aisDropMs: config.alarms.ais.dropAfterS * 1000,
  onUpdate: (snapshot) => {
    signalkConnected = snapshot.connected;
    // Let the regular tick handle startup silence. A socket opening isn't a delta.
    if (snapshot.streamReceivedAt === null) return;
    runner.ingest({
      now: Date.now(),
      readings: snapshot.readings,
      streamReceivedAt: snapshot.streamReceivedAt,
      aisTargets: snapshot.aisTargets,
      aisSubscribed: snapshot.aisSubscribed,
    });
  },
});

// Stale alarms have to fire even when the stream goes quiet.
const tick = setInterval(() => {
  const snapshot = signalk.snapshot();
  signalkConnected = snapshot.connected;
  runner.ingest({
    now: Date.now(),
    readings: snapshot.readings,
    streamReceivedAt: snapshot.streamReceivedAt,
    aisTargets: snapshot.aisTargets,
    aisSubscribed: snapshot.aisSubscribed,
  });
}, 1000);
tick.unref();

const server = createApp({
  config,
  runner,
  local,
  simulated,
  signalkConnected: () => signalkConnected,
  persistAwa: awaFile ? (next) => saveAwaFile(awaFile, next) : undefined,
  persistWindSpeed: windSpeedFile
    ? (next) => {
        saveWindSpeedFile(windSpeedFile, next);
        windSpeedProblem = false;
      }
    : undefined,
  windSpeedProblem: () => windSpeedProblem,
  persistAisAlarm: aisAlarmFile ? (next) => saveAisAlarmFile(aisAlarmFile, next) : undefined,
  persistAutopilotOverload: autopilotOverloadFile
    ? (next) => saveAutopilotOverloadFile(autopilotOverloadFile, next)
    : undefined,
  notifierPending: async () => (queued ? (await queued.pending()).length : 0),
  logbook,
  audible,
  persistAlarmSound: soundFile ? (enabled) => saveAlarmSoundFile(soundFile, enabled) : undefined,
});

mkdirSync(dirname(queuePath), { recursive: true });
server.listen(port, "0.0.0.0", () => {
  console.log(`Sailboat OS alarm engine for ${config.boat.id} listening on ${port}`);
  console.log(`Signal K at ${wsUrl}`);
});
signalk.start();

function shutdown(): void {
  clearInterval(tick);
  audible.stop();
  signalk.stop();
  server.close();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
