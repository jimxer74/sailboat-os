import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureBuild } from "./ensure-build.mjs";
import { lanAddresses } from "./lan-urls.mjs";
import { writePlaybackSettings } from "./playback-feed.mjs";
import { gpsFromEnv, keepLiveConnections, sourceMode, writeLiveSettings } from "./signalk-source.mjs";

const MAX_LOG_BYTES = 1_000_000;
const LOG_COPIES = 3;

/** 1s, 2s, 4s … capped at 30s. `failures` is how many times this child has already died. */
export function backoffMs(failures) {
  const n = Math.max(1, Math.floor(failures));
  return Math.min(30_000, 1000 * 2 ** (n - 1));
}

export function rotateLogFile(file, maxBytes = MAX_LOG_BYTES, copies = LOG_COPIES) {
  if (!existsSync(file)) return false;
  if (statSync(file).size < maxBytes) return false;
  if (existsSync(`${file}.${copies}`)) rmSync(`${file}.${copies}`);
  for (let i = copies - 1; i >= 1; i -= 1) {
    const from = `${file}.${i}`;
    if (existsSync(from)) renameSync(from, `${file}.${i + 1}`);
  }
  renameSync(file, `${file}.1`);
  return true;
}

/**
 * One child of the appliance. A crash restarts only this child.
 * `spawnImpl` is injectable so tests do not start real servers.
 */
export function createSupervisor({
  specs,
  logDir,
  statusPath,
  spawnImpl = defaultSpawn,
  now = () => Date.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
}) {
  mkdirSync(logDir, { recursive: true });
  const children = new Map();
  let stopping = false;
  const startedAt = now();

  function status() {
    return {
      startedAt: new Date(startedAt).toISOString(),
      uptimeS: Math.round((now() - startedAt) / 1000),
      stopping,
      children: Object.fromEntries(
        [...children.entries()].map(([name, child]) => [
          name,
          {
            state: child.proc ? "running" : "stopped",
            pid: child.proc?.pid ?? null,
            restarts: child.restarts,
            startedAt: child.startedAt ? new Date(child.startedAt).toISOString() : null,
          },
        ]),
      ),
    };
  }

  function writeStatus() {
    const dir = path.dirname(statusPath);
    mkdirSync(dir, { recursive: true });
    writeFileSync(statusPath, `${JSON.stringify(status(), null, 2)}\n`);
  }

  function startOne(spec) {
    const child = children.get(spec.name) ?? { restarts: 0, proc: null, startedAt: 0, timer: null };
    children.set(spec.name, child);
    if (child.timer) {
      clearTimeout(child.timer);
      child.timer = null;
    }
    const logPath = path.join(logDir, `${spec.name}.log`);
    rotateLogFile(logPath);
    const log = createWriteStream(logPath, { flags: "a" });
    const proc = spawnImpl(process.execPath, [spec.script, ...(spec.args ?? [])], {
      cwd: spec.cwd,
      env: { ...process.env, ...spec.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.proc = proc;
    child.startedAt = now();
    const stamp = () => {
      log.write(`\n[${new Date(now()).toISOString()}] start pid=${proc.pid ?? "?"}\n`);
    };
    stamp();
    proc.stdout?.on("data", (chunk) => log.write(chunk));
    proc.stderr?.on("data", (chunk) => log.write(chunk));
    proc.on("exit", (code, signal) => {
      log.write(`[${new Date(now()).toISOString()}] exit ${signal ?? code ?? "unknown"}\n`);
      log.end();
      if (child.proc === proc) child.proc = null;
      writeStatus();
      if (stopping) return;
      child.restarts += 1;
      const delay = backoffMs(child.restarts);
      logPathNote(logDir, spec.name, `restart ${child.restarts} in ${delay} ms`);
      child.timer = schedule(() => {
        child.timer = null;
        if (!stopping) startOne(spec);
      }, delay);
      if (typeof child.timer.unref === "function") child.timer.unref();
      writeStatus();
    });
    writeStatus();
    return proc;
  }

  function startAll() {
    for (const spec of specs) startOne(spec);
    writeStatus();
  }

  function stopAll() {
    stopping = true;
    for (const child of children.values()) {
      if (child.timer) clearTimeout(child.timer);
      if (child.proc && child.proc.exitCode == null && !child.proc.killed) child.proc.kill();
    }
    writeStatus();
  }

  return { startAll, stopAll, status, writeStatus };
}

function logPathNote(logDir, name, line) {
  try {
    const file = path.join(logDir, `${name}.log`);
    writeFileSync(file, `[${new Date().toISOString()}] ${line}\n`, { flag: "a" });
  } catch {
    // Logging must not take the supervisor down.
  }
}

function defaultSpawn(command, args, options) {
  return spawn(command, args, options);
}

/**
 * The children of the appliance. `env` is only a test seam; it defaults to the real environment.
 *
 * SAILBOAT_SOURCE picks the data source. "simulated" (the default) replays the fake boat. "live" starts
 * no playback feed, leaves Signal K's own connections alone and tells the alarm engine and the recorder
 * that the data is not simulated, which is what /api/sensors, /api/health and the UI report.
 */
export function stackSpecs(root, env = process.env) {
  const mode = sourceMode(env.SAILBOAT_SOURCE);
  const simulated = mode === "simulated";
  const dataDir = path.join(root, "data");
  const signalkHome = path.join(dataDir, "signalk");
  mkdirSync(signalkHome, { recursive: true });
  const ports = {
    web: Number(env.WEB_PORT ?? 8080),
    signalk: Number(env.SIGNALK_PORT ?? 3000),
    alarm: Number(env.ALARM_PORT ?? 8787),
    ntfy: Number(env.NTFY_PORT ?? 8789),
    playback: Number(env.PLAYBACK_PORT ?? 10112),
    recorder: Number(env.RECORDER_PORT ?? 8790),
  };
  const signalkPackage = JSON.parse(readFileSync(path.join(root, "node_modules", "signalk-server", "package.json"), "utf8"));
  const signalkBin = path.join(root, "node_modules", "signalk-server", signalkPackage.bin["signalk-server"]);
  // PLAYBACK_LOG replays another multiplexed log, for example one made by npm run recorder -- replay-log.
  const logFile = env.PLAYBACK_LOG ? path.resolve(root, env.PLAYBACK_LOG) : path.join(root, "deploy", "signalk", "hr38.log");
  const boatFile = JSON.parse(readFileSync(path.join(root, "packages", "boat-config", "boats", "hr38.json"), "utf8"));
  const chartsDir = path.resolve(root, boatFile.charts?.directory || "data/charts");
  mkdirSync(chartsDir, { recursive: true });
  // Simulated: Signal K reads only the fake boat. Live: the fake boat is removed and every other connection stays.
  if (simulated) {
    keepLiveConnections(signalkHome);
    writePlaybackSettings(signalkHome, ports.playback);
  } else writeLiveSettings(signalkHome, gpsFromEnv(env));
  const playbackSpec = {
    name: "playback",
    script: path.join(root, "scripts", "playback-serve.mjs"),
    cwd: root,
    env: {
      PLAYBACK_PORT: String(ports.playback),
      PLAYBACK_LOG: logFile,
      PLAYBACK_SPEED: env.PLAYBACK_SPEED ?? "1",
    },
  };
  const specs = [
    {
      name: "ntfy",
      script: path.join(root, "scripts", "ntfy-serve.mjs"),
      cwd: root,
      env: { NTFY_PORT: String(ports.ntfy), NTFY_MODE: env.NTFY_MODE || "auto" },
    },
    ...(simulated ? [playbackSpec] : []),
    {
      name: "signalk",
      script: signalkBin,
      cwd: root,
      env: { PORT: String(ports.signalk), SIGNALK_NODE_CONFIG_DIR: signalkHome },
      // --override-timestamps exists to replay old log files as if they were now. Live data keeps the timestamps
      // the source gives it, so `npm run sensors` can show a Pi clock that disagrees with the GPS.
      args: simulated ? ["--override-timestamps"] : [],
    },
    {
      name: "alarm",
      script: path.join(root, "services", "alarm-engine", "dist", "index.js"),
      cwd: root,
      env: {
        PORT: String(ports.alarm),
        BOAT_CONFIG: path.join(root, "packages", "boat-config", "boats", "hr38.json"),
        SIGNALK_HTTP: `http://127.0.0.1:${ports.signalk}`,
        SIGNALK_WS: `ws://127.0.0.1:${ports.signalk}/signalk/v1/stream?subscribe=self`,
        NTFY_URL: `http://127.0.0.1:${ports.ntfy}/sailboat-hr38`,
        // The demo anchor watch arms on the fake boat's drop point. An empty value keeps it off in live mode,
        // even if the unit file or the shell sets AUTO_ANCHOR_FILE.
        AUTO_ANCHOR_FILE: simulated ? path.join(root, "deploy", "signalk", "anchor.json") : "",
        AWA_CONFIG_FILE: path.join(dataDir, "awa-alarm.json"),
        // One file per source: limits tried on the simulation must never replace the live ones.
        WIND_SPEED_ALARM_CONFIG_FILE: path.join(dataDir, `wind-speed-alarm-${mode}.json`),
        AIS_ALARM_CONFIG_FILE: path.join(dataDir, "ais-alarm.json"),
        // One file per source: silencing the simulation must never silence live alarms.
        ALARM_SOUND_CONFIG_FILE: path.join(dataDir, `alarm-sound-${mode}.json`),
        AUTOPILOT_OVERLOAD_CONFIG_FILE: path.join(dataDir, "autopilot-overload.json"),
        SIMULATED: simulated ? "1" : "0",
        QUEUE_PATH: path.join(dataDir, "ntfy-queue.jsonl"),
        QUEUE_MAX_AGE_MS: env.QUEUE_MAX_AGE_MS || "120000",
        LAYOUT_DIR: path.join(dataDir, "layouts"),
        LOGBOOK_PATH: path.join(dataDir, "logbook", "entries.jsonl"),
      },
    },
    {
      name: "web",
      script: path.join(root, "scripts", "serve.mjs"),
      cwd: root,
      env: {
        WEB_DIST: path.join(root, "apps", "web", "dist"),
        WINDOWS_DEV_WEATHER: process.platform === "win32" && simulated ? "1" : "0",
        WEB_PORT: String(ports.web),
        API_PORT: String(ports.alarm),
        RECORDER_PORT: String(ports.recorder),
        SUPERVISOR_STATUS: path.join(dataDir, "supervisor-status.json"),
        SIGNALK_PORT: String(ports.signalk),
        CHARTS_DIR: chartsDir,
        CHARTS_ARTIFACTS: path.join(chartsDir, "artifacts"),
        WEB_HOST: env.WEB_HOST || "::",
        ...tlsEnv(root),
      },
    },
  ];
  // The recorder is its own child. The alarm engine has no setting that points at it, so a recorder
  // crash or a recorder that is switched off leaves the alarms as they are. SAILBOAT_RECORDER=off
  // leaves it out entirely; PUT /api/recorder/config with enabled false pauses it but keeps the API.
  if (recorderEnabled(env.SAILBOAT_RECORDER)) {
    specs.push({
      name: "recorder",
      script: path.join(root, "services", "recorder", "dist", "index.js"),
      cwd: root,
      env: {
        PORT: String(ports.recorder),
        BOAT_CONFIG: path.join(root, "packages", "boat-config", "boats", "hr38.json"),
        SIGNALK_HTTP: `http://127.0.0.1:${ports.signalk}`,
        SIGNALK_WS: `ws://127.0.0.1:${ports.signalk}/signalk/v1/stream?subscribe=none`,
        RECORDER_DB: path.join(dataDir, "history", "recorder.sqlite"),
        RECORDER_CONFIG_FILE: path.join(dataDir, "recorder.json"),
        SIMULATED: simulated ? "1" : "0",
      },
    });
  }
  return specs;
}

export function recorderEnabled(value) {
  return !/^(off|0|false|no)$/i.test(String(value ?? "").trim());
}

export function runAppliance(root) {
  ensureBuild(root);
  const supervisor = createSupervisor({
    specs: stackSpecs(root),
    logDir: path.join(root, "logs"),
    statusPath: path.join(root, "data", "supervisor-status.json"),
  });
  const stop = (code) => {
    supervisor.stopAll();
    setTimeout(() => process.exit(code), 400).unref();
  };
  process.on("SIGINT", () => stop(0));
  process.on("SIGTERM", () => stop(0));
  supervisor.startAll();
  const webPort = Number(process.env.WEB_PORT ?? 8080);
  console.log("Sailboat OS appliance is up. Logs are in logs/. Ctrl+C stops it.");
  console.log(
    sourceMode(process.env.SAILBOAT_SOURCE) === "live"
      ? "Data source: LIVE. No playback feed. Signal K keeps its own connections."
      : "Data source: SIMULATED (fake boat replay). Set SAILBOAT_SOURCE=live for real data.",
  );
  console.log(`This computer: http://127.0.0.1:${webPort}`);
  const phones = lanAddresses();
  if (phones.length === 0) console.log("No LAN address yet. The phone URL is printed again by the web server.");
  for (const address of phones) console.log(`Phone: http://${address}:${webPort}`);
  return supervisor;
}

function tlsEnv(root) {
  const dir = path.join(root, "data", "tls");
  const cert = path.join(dir, "server.crt");
  const key = path.join(dir, "server.key");
  const ca = path.join(dir, "ca.crt");
  if (!existsSync(cert) || !existsSync(key)) return {};
  return { TLS_CERT: cert, TLS_KEY: key, TLS_CA: ca };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  try {
    runAppliance(root);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
