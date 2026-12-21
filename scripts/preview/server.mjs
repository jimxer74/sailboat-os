import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

export const host = "127.0.0.1";
export const port = 19491;
export const origin = "http://" + host + ":" + port;
const types = { mjs: "text/javascript", js: "text/javascript", css: "text/css", html: "text/html", svg: "image/svg+xml",
  png: "image/png", woff2: "font/woff2", webp: "image/webp" };
const policy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "worker-src 'self' blob:", "font-src 'self'",
  "connect-src 'self' https://api.open-meteo.com/v1/forecast https://marine-api.open-meteo.com/v1/marine https://ensemble-api.open-meteo.com/v1/ensemble",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "object-src 'none'",
].join("; ");

export function previewServer(root) {
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  if (!/^[0-9a-f]{40}$/.test(manifest.sha)) throw Error("Invalid Preview revision");
  const files = new Map();
  for (const [file, hash] of Object.entries(manifest.files)) {
    if (!/^(index\.html|assets\/[a-zA-Z0-9_-]+\.[a-z0-9]+)$/.test(file)) throw Error("Unexpected asset path");
    const mime = types[file.split(".").pop()];
    if (!mime) throw Error("Unknown asset type");
    const body = readFileSync(join(root, "site", file));
    if (createHash("sha256").update(body).digest("hex") !== hash) throw Error("Damaged Preview asset " + file);
    files.set("/" + file, { body, mime });
  }
  if (!files.has("/index.html")) throw Error("Incomplete Preview");
  files.set("/charts/catalog", { body: '{"version":1,"updated":"","packs":[]}', mime: "application/json" });
  return createServer((req, res) => {
    res.setHeader("Content-Security-Policy", policy);
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=(), usb=(), serial=()");
    const reject = code => { res.writeHead(code); res.end(); };
    if (req.headers.host !== host + ":" + port || (req.headers.origin && req.headers.origin !== origin) ||
        req.headers["service-worker"] || req.headers.authorization || req.headers.cookie ||
        !["none", "same-origin", undefined].includes(req.headers["sec-fetch-site"])) return reject(403);
    if (!["GET", "HEAD"].includes(req.method)) return reject(405);
    const asset = files.get(req.url === "/" ? "/index.html" : req.url);
    if (!asset) return reject(404);
    res.setHeader("Content-Type", asset.mime);
    res.end(req.method === "HEAD" ? undefined : asset.body);
  });
}
