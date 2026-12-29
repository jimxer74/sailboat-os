import { defineConfig, type Plugin } from "vite";

/** The built app may load only its own files and may not open any connection. */
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const isolation: Plugin = {
  name: "simulation-isolation",
  apply: "build",
  transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLICY }, injectTo: "head-prepend" }],
};

// This computer only, and its own port, so it can run beside v0.1.
const local = { host: "127.0.0.1", port: 5180, strictPort: true };

export default defineConfig({ plugins: [isolation], build: { modulePreload: { polyfill: false } }, server: local, preview: local });
