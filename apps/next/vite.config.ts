import { readdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isIP } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { archiveService, readForecasts } from "./server/weather/archive-service.js";
import { archivePath } from "./src/weather-archive.js";
import { landPath } from "./src/land-source.js";
import { landService, localNameStore, localStore } from "./server/land/service.js";
import { mapService, readArchive } from "./server/map/service.js";

/**
 * Simulation pages may not open any connection. The app itself may start one worker, which draws its map, and may ask
 * its own server for a saved forecast. The server narrows both further, see below.
 */
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const isolation: Plugin = {
  name: "simulation-isolation",
  apply: "build",
  transformIndexHtml: (_, ctx) => [{
    tag: "meta",
    attrs: { "http-equiv": "Content-Security-Policy", content: ctx.path === "/map.html"
      ? POLICY.replace("connect-src 'none'", "connect-src 'self'") + "; worker-src 'self'"
      : ctx.path === "/index.html" ? POLICY.replace("connect-src 'none'", "connect-src 'self'") + "; worker-src 'self'" : POLICY },
    injectTo: "head-prepend",
  }],
};

/**
 * A page cannot name its own address in its policy, so the server narrows `worker-src 'self'` to the one file and
 * `connect-src 'self'` to the saved forecasts and the cells of land, and gives that worker a policy of its own under which it can load and connect to nothing.
 */
export function workerPolicy(assets: () => string[]) {
  return ({ url = "", headers: { host = "" } }: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = url.split("?")[0]!;
    const workers = assets().filter((name) => /^maplibre-gl-worker-[\w-]+\.mjs$/.test(name));
    if (path === "/" || path === "/index.html") {
      const name = host.replace(/:\d+$/, "");
      const known = name === "localhost" || isIP(name) === 4;
      const only = (path: string | false) => (path ? `http://${host}${path}` : "'none'");
      res.setHeader("Content-Security-Policy", `worker-src ${only(known && workers.length === 1 && `/assets/${workers[0]}`)}; connect-src ${known ? [archivePath, landPath].map(only).join(" ") : "'none'"}`);
    } else if (workers.some((name) => path === `/assets/${name}`)) res.setHeader("Content-Security-Policy", "default-src 'none'");
    next();
  };
}
const mapWorker: Plugin = {
  name: "map-worker-policy",
  configurePreviewServer(server) {
    const assets = resolve(server.config.root, server.config.build.outDir, "assets");
    server.middlewares.use(workerPolicy(() => {
      try { return readdirSync(assets); } catch { return []; }
    }));
  },
};

// This computer only, and its own port, so it can run beside v0.1.
const local = { host: "127.0.0.1", port: 5180, strictPort: true };

/** The app, and its simulation controls in a window of their own. */
const input = ["index.html", "controls.html", "map.html"].map((page) => fileURLToPath(new URL(page, import.meta.url)));

const root = fileURLToPath(new URL("../../", import.meta.url));
const maps: Plugin = {
  name: "local-map-source",
  configureServer(server) { server.middlewares.use(mapService(() => readArchive(root))); server.middlewares.use(landService(() => localStore(root), () => localNameStore(root))); },
  configurePreviewServer(server) { server.middlewares.use(mapService(() => readArchive(root))); server.middlewares.use(landService(() => localStore(root), () => localNameStore(root))); },
};

const forecasts: Plugin = {
  name: "local-forecast-archive",
  configureServer(server) { server.middlewares.use(archiveService(() => readForecasts(root))); },
  configurePreviewServer(server) { server.middlewares.use(archiveService(() => readForecasts(root))); },
};

export default defineConfig({
  plugins: [isolation, maps, forecasts, mapWorker],
  build: { modulePreload: { polyfill: false }, rollupOptions: { input } },
  // Keep Vite 6's default denials and exclude raw charts from dev /@fs/ URLs.
  server: { ...local, fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/data/charts/**", "**/data/voyage-weather/**"] } },
  preview: local,
});
