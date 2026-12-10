import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const command = process.argv[2] ?? "status";
const ps1 = path.join(root, "scripts", "windows", "service.ps1");

if (["install", "uninstall", "start", "stop"].includes(command)) {
  if (process.platform === "win32") {
    const result = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1, command, "-Root", root],
      { stdio: "inherit" },
    );
    process.exit(result.status ?? 1);
  }
  console.log("This command registers a Windows logon task. On the Pi, install the systemd unit instead.");
  console.log("See docs/service.md.");
  process.exit(command === "install" ? 0 : 1);
}

if (command === "status") {
  const file = path.join(root, "data", "supervisor-status.json");
  if (!existsSync(file)) {
    console.log("Sailboat OS supervisor is not running (no status file).");
    process.exit(1);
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
  process.exit(0);
}

if (command === "logs") {
  const dir = path.join(root, "logs");
  if (!existsSync(dir)) {
    console.log("No logs yet.");
    process.exit(0);
  }
  for (const name of readdirSync(dir).filter((item) => item.endsWith(".log"))) {
    const text = readFileSync(path.join(dir, name), "utf8");
    const tail = text.split("\n").slice(-20).join("\n");
    console.log(`--- ${name} ---\n${tail}`);
  }
  process.exit(0);
}

console.error(`Unknown command ${command}. Use install, uninstall, start, stop, status, or logs.`);
process.exit(1);

async function probe(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    if (!response.ok) return `${url} HTTP ${response.status}`;
    const type = response.headers.get("content-type") ?? "";
    if (type.includes("json")) return JSON.stringify(await response.json());
    return "ok";
  } catch {
    return null;
  }
}
