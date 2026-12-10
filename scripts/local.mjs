import { spawn, spawnSync } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPlaybackFeed, writePlaybackSettings } from "./playback-feed.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const children = [];
let stopping = false;
let playback = null;

const ports = {
  web: 8080,
  signalk: 3000,
  alarm: 8787,
  ntfy: 8789,
  playback: Number(process.env.PLAYBACK_PORT ?? 10112),
};

const tsc = path.join(root, "node_modules", "typescript", "lib", "tsc.js");
const vite = path.join(root, "node_modules", "vite", "bin", "vite.js");
const signalkPackage = path.join(root, "node_modules", "signalk-server", "package.json");

if (!existsSync(tsc) || !existsSync(vite) || !existsSync(signalkPackage)) {
  console.error("Dependencies are not installed. From the repo root, run: npm ci");
  process.exit(1);
}

await main();

async function main() {
  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
  try {
    runNode(tsc, ["-p", "packages/boat-config"]);
    runNode(tsc, ["-p", "packages/layout"]);
    runNode(tsc, ["-p", "services/alarm-engine"]);
    runNode(vite, ["build"], path.join(root, "apps", "web"));
    await assertPortFree(ports.web);
    await assertPortFree(ports.signalk);
    await assertPortFree(ports.alarm);
    await assertPortFree(ports.ntfy);
    await assertPortFree(ports.playback);
    await startStack();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    shutdown(1);
  }
}

async function startStack() {

const dataDir = path.join(root, "data");
const signalkHome = path.join(dataDir, "signalk");
mkdirSync(signalkHome, { recursive: true });

const signalkBin = path.join(
  root,
  "node_modules",
  "signalk-server",
  JSON.parse(readFileSync(signalkPackage, "utf8")).bin["signalk-server"],
);
const logFile = path.join(root, "deploy", "signalk", "hr38.log");

start("ntfy", [path.join(root, "services", "ntfy-stub", "server.js")], {
  PORT: String(ports.ntfy),
});

playback = await startPlaybackFeed({
  logPath: logFile,
  port: ports.playback,
  speed: process.env.PLAYBACK_SPEED,
});
writePlaybackSettings(signalkHome, playback.port);
console.log(`Replaying ${path.basename(logFile)} continuously (${Math.round(playback.loopMs / 1000)}s loop, wall-clock timestamps).`);

start("signalk", [signalkBin, "--override-timestamps"], {
  PORT: String(ports.signalk),
  SIGNALK_NODE_CONFIG_DIR: signalkHome,
});

console.log("Waiting for Signal K to start playback...");
await waitFor(`http://127.0.0.1:${ports.signalk}/signalk`, 90_000);
if (stopping) return;

start("alarm", [path.join(root, "services", "alarm-engine", "dist", "index.js")], {
  PORT: String(ports.alarm),
  BOAT_CONFIG: path.join(root, "packages", "boat-config", "boats", "hr38.json"),
  SIGNALK_HTTP: `http://127.0.0.1:${ports.signalk}`,
  SIGNALK_WS: `ws://127.0.0.1:${ports.signalk}/signalk/v1/stream?subscribe=self`,
  NTFY_URL: `http://127.0.0.1:${ports.ntfy}/sailboat-hr38`,
  AUTO_ANCHOR_FILE: path.join(root, "deploy", "signalk", "anchor.json"),
  AWA_CONFIG_FILE: path.join(dataDir, "awa-alarm.json"),
  SIMULATED: "1",
  QUEUE_PATH: path.join(dataDir, "ntfy-queue.jsonl"),
  LAYOUT_DIR: path.join(dataDir, "layouts"),
});

const boatFile = JSON.parse(readFileSync(path.join(root, "packages", "boat-config", "boats", "hr38.json"), "utf8"));
const chartsDir = path.resolve(root, boatFile.charts?.directory || "data/charts");
mkdirSync(chartsDir, { recursive: true });

start("web", [path.join(root, "scripts", "serve.mjs")], {
  WEB_DIST: path.join(root, "apps", "web", "dist"),
  WEB_PORT: String(ports.web),
  API_PORT: String(ports.alarm),
  SIGNALK_PORT: String(ports.signalk),
  CHARTS_DIR: chartsDir,
});

console.log("Ctrl+C stops the fake boat.");
}

function runNode(script, args, cwd = root) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function start(name, args, env) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  child.on("exit", (code, signal) => {
    if (stopping) return;
    console.error(`${name} stopped (${signal ?? code ?? "unknown"}). Stopping the rest.`);
    shutdown(1);
  });
  children.push(child);
}

function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode == null && !child.killed) child.kill();
  }
  const closed = playback ? playback.close() : Promise.resolve();
  closed.finally(() => {
    setTimeout(() => process.exit(code), 400).unref();
  });
}

function assertPortFree(port) {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.once("error", (error) => {
      if (error && error.code === "EADDRINUSE") {
        reject(new Error(`Port ${port} is already in use. Stop the other process, then run npm run local again.`));
        return;
      }
      reject(error);
    });
    probe.listen(port, "127.0.0.1", () => {
      probe.close(() => resolve());
    });
  });
}

async function waitFor(url, timeoutMs) {
  const started = Date.now();
  let lastError = "no response";
  while (Date.now() - started < timeoutMs) {
    if (stopping) return;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  console.error(`Signal K did not become ready (${lastError}).`);
  shutdown(1);
}
