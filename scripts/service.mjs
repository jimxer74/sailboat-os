import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureBuild } from "./ensure-build.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const command = process.argv[2] ?? "status";
const ps1 = path.join(root, "scripts", "windows", "service.ps1");

/**
 * Set the exit code and return. process.exit right after fetch(AbortSignal.timeout)
 * trips a libuv assertion on Windows (0xC0000409).
 */
export function finishProcess(code) {
  process.exitCode = code;
}

/** An abort timer that does not keep the process alive after the request ends. */
export function fetchTimeoutSignal(ms, schedule = setTimeout) {
  const controller = new AbortController();
  const timer = schedule(() => controller.abort(), ms);
  if (timer && typeof timer.unref === "function") timer.unref();
  return controller.signal;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  await main();
}

async function main() {
  if (command === "start") {
    try {
      ensureBuild(root);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      finishProcess(1);
      return;
    }
  }

  if (["install", "uninstall", "start", "stop"].includes(command)) {
    if (process.platform === "win32") {
      const result = spawnSync(
        "powershell.exe",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1, command, "-Root", root],
        { stdio: "inherit" },
      );
      finishProcess(result.status ?? 1);
      return;
    }
    console.log("This command registers a Windows logon task. On the Pi, install the systemd unit instead.");
    console.log("See docs/service.md.");
    finishProcess(command === "install" ? 0 : 1);
    return;
  }

  if (command === "status") {
    const file = path.join(root, "data", "supervisor-status.json");
    if (!existsSync(file)) {
      console.log("Sailboat OS supervisor is not running (no status file).");
      finishProcess(1);
      return;
    }
    const status = JSON.parse(readFileSync(file, "utf8"));
    const startedMs = Date.parse(status.startedAt);
    const uptimeS = Number.isFinite(startedMs) ? Math.max(0, Math.round((Date.now() - startedMs) / 1000)) : status.uptimeS;
    console.log(`Supervisor up ${uptimeS}s since ${status.startedAt}${status.stopping ? " (stopping)" : ""}`);
    for (const [name, child] of Object.entries(status.children ?? {})) {
      console.log(`  ${name}: ${child.state} pid=${child.pid ?? "-"} restarts=${child.restarts} since=${child.startedAt ?? "-"}`);
    }
    const health = await probe("http://127.0.0.1:8787/api/health");
    console.log(health ?? "  alarm health: unreachable");
    const web = await probe("http://127.0.0.1:8080/");
    console.log(web ? "  web: up" : "  web: unreachable");
    finishProcess(0);
    return;
  }

  if (command === "logs") {
    const dir = path.join(root, "logs");
    if (!existsSync(dir)) {
      console.log("No logs yet.");
      finishProcess(0);
      return;
    }
    for (const name of readdirSync(dir).filter((item) => item.endsWith(".log"))) {
      const text = readFileSync(path.join(dir, name), "utf8");
      const tail = text.split("\n").slice(-20).join("\n");
      console.log(`--- ${name} ---\n${tail}`);
    }
    finishProcess(0);
    return;
  }

  console.error(`Unknown command ${command}. Use install, uninstall, start, stop, status, or logs.`);
  finishProcess(1);
}

async function probe(url) {
  try {
    const response = await fetch(url, { signal: fetchTimeoutSignal(2000) });
    if (!response.ok) return `${url} HTTP ${response.status}`;
    const type = response.headers.get("content-type") ?? "";
    if (type.includes("json")) return JSON.stringify(await response.json());
    return "ok";
  } catch {
    return null;
  }
}
