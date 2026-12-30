import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

// Only the bench and installed distribution assets are served, on loopback.
const dist = fileURLToPath(import.meta.resolve("maplibre-gl"));
const files = new Map([["/bench.js", readFileSync(new URL("./scene.js", import.meta.url))]]);
for (const name of ["maplibre-gl.mjs","maplibre-gl-shared.mjs","maplibre-gl-worker.mjs","maplibre-gl.css"]) {
  files.set("/"+name, readFileSync(dist.replace(/maplibre-gl.mjs$/, name)));
}
const server = createServer((req,res) => {
  const path = req.url;
  if (path === "/result" && req.method === "POST") {
    let report = "";
    req.on("data", chunk => { if (report.length < 8192) report += chunk; });
    req.on("end", () => { res.end(); server.emit("report", report); });
    return;
  }
  if (path === "/") {
    res.setHeader("Content-Type","text/html");
    res.setHeader("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'self' blob:");
    res.end('<!doctype html><div id="map" style="width:800px;height:480px"></div><script type="module" src="/bench.js"></script>');
  } else if (files.has(path)) {
    res.setHeader("Content-Type",path.endsWith("css") ? "text/css" : "text/javascript");
    res.end(files.get(path));
  } else res.writeHead(404).end();
});
server.listen(0,"127.0.0.1");
await once(server,"listening");
const url = "http://127.0.0.1:" + server.address().port + "/";
try {
  for (const mode of ["svg","gl","fallback"]) {
    const child = spawn(process.argv[2] || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
      "--headless","--disable-background-networking","--disable-sync","--no-first-run",
      "--enable-precise-memory-info","--window-size=960,640","--force-device-scale-factor=1",
      ...(mode === "fallback" ? ["--disable-webgl"] : []), url+"#"+mode
    ], { windowsHide: true, stdio: "ignore" });
    try {
      const [report] = await once(server,"report",{ signal: AbortSignal.timeout(60000) });
      console.log(mode, JSON.parse(report));
    } finally { child.kill(); }
  }
} finally { server.close(); }
