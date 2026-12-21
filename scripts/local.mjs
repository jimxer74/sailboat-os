import { spawnSync } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recorderEnabled, runAppliance } from "./supervisor.mjs";
import { sourceMode } from "./signalk-source.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ports = {
  web: 8080,
  signalk: 3000,
  alarm: 8787,
  ntfy: 8789,
  playback: Number(process.env.PLAYBACK_PORT ?? 10112),
  recorder: Number(process.env.RECORDER_PORT ?? 8790),
};
const withRecorder = recorderEnabled(process.env.SAILBOAT_RECORDER);
// Live mode starts no playback feed, so its port does not have to be free.
const withPlayback = sourceMode(process.env.SAILBOAT_SOURCE) === "simulated";

const tsc = path.join(root, "node_modules", "typescript", "lib", "tsc.js");
const vite = path.join(root, "node_modules", "vite", "bin", "vite.js");
const signalkPackage = path.join(root, "node_modules", "signalk-server", "package.json");

if (!existsSync(tsc) || !existsSync(vite) || !existsSync(signalkPackage)) {
  console.error("Dependencies are not installed. From the repo root, run: npm ci");
  process.exit(1);
}

await main();

async function main() {
  try {
    runNode(tsc, ["-p", "packages/boat-config"]);
    runNode(tsc, ["-p", "packages/data-quality"]);
    runNode(tsc, ["-p", "packages/layout"]);
    runNode(tsc, ["-p", "services/alarm-engine"]);
    if (withRecorder) runNode(tsc, ["-p", "services/recorder"]);
    runNode(vite, ["build"], path.join(root, "apps", "web"));
    await assertPortFree(ports.web);
    // Serve the same development app without starting playback, Signal K, alarms or ntfy.
    if (process.argv.includes("--weather")) {
      const boat = JSON.parse(readFileSync(path.join(root, "packages/boat-config/boats/hr38.json"), "utf8"));
      process.env.CHARTS_DIR = path.resolve(root, boat.charts?.directory || "data/charts");
      process.env.WEB_DIST = path.join(root, "apps", "web", "dist");
      process.env.WEB_PORT = String(ports.web);
      await import("./serve.mjs");
      return;
    }
    await assertPortFree(ports.signalk);
    await assertPortFree(ports.alarm);
    await assertPortFree(ports.ntfy);
    if (withPlayback) await assertPortFree(ports.playback);
    if (withRecorder) await assertPortFree(ports.recorder);
    runAppliance(root);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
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
