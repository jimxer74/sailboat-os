import { createReadStream, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { parseByteRange } from "../../scripts/byte-range.mjs";
import { discoverPacks } from "../../scripts/charts-index.mjs";
import { staticFile } from "../../scripts/static-path.mjs";

const chartsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/charts");

function chartsPlugin(): Plugin {
  return {
    name: "sailboat-charts",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? "";
        if (!(url === "/charts" || url.startsWith("/charts/") || url.startsWith("/charts?"))) {
          next();
          return;
        }
        const pathname = url.split("?")[0] ?? "/charts";
        if (pathname === "/charts" || pathname === "/charts/") {
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify(discoverPacks(chartsDir)));
          return;
        }
        const file = staticFile(chartsDir, pathname.slice("/charts".length));
        if (!file) {
          res.statusCode = 404;
          res.end("No chart file.");
          return;
        }
        let size = 0;
        try {
          size = statSync(file).size;
        } catch {
          res.statusCode = 404;
          res.end("No chart file.");
          return;
        }
        const range = parseByteRange(req.headers.range, size);
        res.setHeader("accept-ranges", "bytes");
        res.setHeader("content-type", "application/octet-stream");
        if (range && "unsatisfiable" in range) {
          res.statusCode = 416;
          res.setHeader("content-range", `bytes */${size}`);
          res.end();
          return;
        }
        if (range) {
          res.statusCode = 206;
          res.setHeader("content-range", `bytes ${range.start}-${range.end}/${size}`);
          res.setHeader("content-length", String(range.end - range.start + 1));
          createReadStream(file, { start: range.start, end: range.end }).pipe(res);
          return;
        }
        res.setHeader("content-length", String(size));
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [
    chartsPlugin(),
    VitePWA({
      injectRegister: null,
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "icon-192.png", "icon-512.png"],
      manifest: {
        name: "Sailboat OS",
        short_name: "Sailboat",
        description: "Onboard monitoring, alarms, and anchor watch.",
        lang: "en-US",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#07141c",
        theme_color: "#07141c",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,mjs,css,html,svg,png,webmanifest,ico}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api/, /^\/signalk/, /^\/charts/, /^\/voyage-weather/],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      // System health is assembled by the web server (scripts/serve.mjs), so it needs the supervised stack.
      "/api/system-health": "http://127.0.0.1:8080",
      "/api/history": "http://127.0.0.1:8790",
      "/api/recorder": "http://127.0.0.1:8790",
      "/api": "http://127.0.0.1:8787",
      "/signalk": { target: "http://127.0.0.1:3000", ws: true, changeOrigin: true },
    },
  },
});
