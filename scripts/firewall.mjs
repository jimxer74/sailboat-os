import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const command = process.argv[2] === "uninstall" ? "uninstall" : "install";
const ps1 = path.join(root, "scripts", "windows", "firewall.ps1");

if (process.platform !== "win32") {
  console.log("The firewall script is for Windows. On the Pi, open TCP 8080, 8443 and 8789 on the boat LAN only if a host firewall is enabled.");
  console.log("See docs/phone.md.");
  process.exit(0);
}

const result = spawnSync(
  "powershell.exe",
  ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1, "-Command", command],
  { stdio: "inherit" },
);
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status === 0 ? 0 : result.status ?? 1);
