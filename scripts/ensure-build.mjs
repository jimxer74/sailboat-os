import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

export const OUTPUT_FILES = [
  "packages/boat-config/dist/index.js",
  "packages/data-quality/dist/index.js",
  "packages/layout/dist/index.js",
  "services/alarm-engine/dist/index.js",
  "services/recorder/dist/index.js",
  "apps/web/dist/index.html",
];

export const INPUT_FILES = [
  "package.json",
  "package-lock.json",
  "packages/boat-config/package.json",
  "packages/boat-config/tsconfig.json",
  "packages/data-quality/package.json",
  "packages/data-quality/tsconfig.json",
  "packages/layout/package.json",
  "packages/layout/tsconfig.json",
  "services/alarm-engine/package.json",
  "services/alarm-engine/tsconfig.json",
  "services/recorder/package.json",
  "services/recorder/tsconfig.json",
  "apps/web/package.json",
  "apps/web/tsconfig.json",
  "apps/web/vite.config.ts",
  "apps/web/index.html",
];

export const INPUT_DIRS = [
  "packages/boat-config/src",
  "packages/data-quality/src",
  "packages/layout/src",
  "services/alarm-engine/src",
  "services/recorder/src",
  "apps/web/src",
];

/** True when a build output is missing or older than the newest input. */
export function outputsAreStale(inputMtimes, outputMtimes) {
  let newest = 0;
  for (const value of inputMtimes) {
    if (typeof value === "number" && value > newest) newest = value;
  }
  if (outputMtimes.length === 0) return true;
  return outputMtimes.some((value) => typeof value !== "number" || value < newest);
}

export function needsBuild(root) {
  const inputs = [];
  for (const file of INPUT_FILES) inputs.push(mtime(path.join(root, file)));
  for (const dir of INPUT_DIRS) inputs.push(...walkMtimes(path.join(root, dir)));
  const outputs = OUTPUT_FILES.map((file) => mtime(path.join(root, file)));
  return outputsAreStale(inputs, outputs);
}

/**
 * Runs `npm run build` when dist is missing or older than the sources or package-lock.
 * Returns true when a build was started.
 */
export function ensureBuild(root, run = defaultRun, log = console.log) {
  if (!needsBuild(root)) return false;
  log("Building Sailboat OS because dist is missing or older than the sources.");
  const status = run(root);
  if (status !== 0) throw new Error(`npm run build exited ${status}`);
  return true;
}

function defaultRun(root) {
  const result = spawnSync("npm", ["run", "build"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: process.env,
  });
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

function mtime(file) {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

function walkMtimes(dir) {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walkMtimes(full));
    else found.push(mtime(full));
  }
  return found;
}
