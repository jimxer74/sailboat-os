import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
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
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest,ico}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api/, /^\/signalk/],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/signalk": { target: "http://127.0.0.1:3000", ws: true, changeOrigin: true },
    },
  },
});
