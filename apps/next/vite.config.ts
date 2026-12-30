import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { mapService, readArchive } from "./server/map/service.js";

/** Simulation pages may not open any connection. */
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const isolation: Plugin = {
  name: "simulation-isolation",
  apply: "build",
  transformIndexHtml: (_, ctx) => [{
    tag: "meta",
    attrs: { "http-equiv": "Content-Security-Policy", content: ctx.path === "/map.html"
      ? POLICY.replace("connect-src 'none'", "connect-src 'self'") + "; worker-src 'self'" : POLICY },
    injectTo: "head-prepend",
  }],
};

// This computer only, and its own port, so it can run beside v0.1.
const local = { host: "127.0.0.1", port: 5180, strictPort: true };

/** The app, and its simulation controls in a window of their own. */
const input = ["index.html", "controls.html", "map.html"].map((page) => fileURLToPath(new URL(page, import.meta.url)));

const root = fileURLToPath(new URL("../../", import.meta.url));
const maps: Plugin = {
  name: "local-map-source",
  configureServer(server) { server.middlewares.use(mapService(() => readArchive(root))); },
  configurePreviewServer(server) { server.middlewares.use(mapService(() => readArchive(root))); },
};

export default defineConfig({
  plugins: [isolation, maps],
  build: { modulePreload: { polyfill: false }, rollupOptions: { input } },
  // Keep Vite 6's default denials and exclude raw charts from dev /@fs/ URLs.
  server: { ...local, fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/data/charts/**"] } },
  preview: local,
});
