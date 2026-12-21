import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { previewServer, origin, host, port } from "./server.mjs";

const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA]
  .filter(Boolean).map(base => join(base, "Microsoft", "Edge", "Application", "msedge.exe")).find(existsSync);
if (!edge || !process.env.LOCALAPPDATA) throw Error("Microsoft Edge and a Windows user profile are required.");
const root = fileURLToPath(new URL(".", import.meta.url));
const server = previewServer(root);
server.on("error", err => {
  console.error("Preview unavailable. Close any earlier Preview console first.", err.code);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log("Voyage Preview at " + origin + ". Keep this console open. Close it to stop Preview.");
  const profile = join(process.env.LOCALAPPDATA, "SailboatOS-Preview-49", "Browser");
  const browser = spawn(edge, ["--user-data-dir=" + profile, "--no-first-run", "--disable-sync",
    "--disable-extensions", "--disable-background-networking", "--no-default-browser-check",
    "--app=" + origin + "/"], { windowsHide: false, stdio: "ignore" });
  browser.on("error", () => { console.error("Cannot open Edge."); server.close(); process.exitCode = 1; });
});
