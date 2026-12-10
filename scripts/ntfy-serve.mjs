import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ntfyBinaryPath } from "./fetch-ntfy.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = process.env.NTFY_PORT || process.env.PORT || "8789";
const mode = process.env.NTFY_MODE || "auto";
const binary = ntfyBinaryPath(root);
const useBinary = mode === "bin" || (mode === "auto" && existsSync(binary));

if (mode === "bin" && !existsSync(binary)) {
  console.error("NTFY_MODE=bin but tools/ntfy/ntfy is missing. Run: npm run ntfy:fetch");
  process.exit(1);
}

if (!useBinary) {
  console.log("ntfy stub is serving. Phone alerts stay on this PC until you run npm run ntfy:fetch.");
  console.log("Tests and CI use this stub. It does not open a socket the Android app can subscribe to.");
  const stub = spawn(process.execPath, [path.join(root, "services", "ntfy-stub", "server.js")], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: "inherit",
  });
  forward(stub);
} else {
  const dir = path.join(root, "data", "ntfy");
  mkdirSync(dir, { recursive: true });
  const config = path.join(dir, "server.yml");
  writeFileSync(
    config,
    [
      `listen-http: ":${port}"`,
      `cache-file: "${path.join(dir, "cache.db").replaceAll("\\", "/")}"`,
      `auth-default-access: "read-write"`,
      "",
    ].join("\n"),
  );
  console.log(`ntfy ${binary} listening on 0.0.0.0:${port}, topic sailboat-hr38, no account.`);
  const child = spawn(binary, ["serve", "--config", config], {
    cwd: root,
    stdio: "inherit",
  });
  forward(child);
}

function forward(child) {
  const stop = () => child.kill("SIGTERM");
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  child.on("exit", (code, signal) => {
    if (signal) process.exit(0);
    process.exit(code ?? 0);
  });
}
