import { build } from "vite";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { previewServer } from "./server.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const destination = resolve(root, "apps/web/dist", "Voyage-Preview-" + sha.slice(0, 12));
const site = join(destination, "site");
mkdirSync(destination, { recursive: true });
await build({
  configFile: false, envFile: false, publicDir: false, mode: "preview",
  root: join(root, "apps/web/preview"), define: { __PREVIEW_SHA__: JSON.stringify(sha) },
  build: { outDir: site, emptyOutDir: true, target: "es2022" }, logLevel: "warn",
  plugins: [{
    name: "preview-boundary",
    generateBundle(_, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type !== "chunk") continue;
        for (const id of Object.keys(item.modules)) {
          if (/\/src\/(main|signalk|alarms?|notifications?|watchkeeper[^/]*)\.ts$|\/services\/|virtual:pwa-register/.test(id))
            this.error("Operational dependency in Preview: " + id);
        }
      }
    },
  }],
});
const files = {};
for (const name of ["index.html", ...readdirSync(join(site, "assets")).map(n => "assets/" + n)]) {
  const data = readFileSync(join(site, name));
  files[name] = createHash("sha256").update(data).digest("hex");
}
for (const name of ["Launch Preview.cmd", "launch.mjs", "server.mjs", "README.md"])
  copyFileSync(join(root, "scripts/preview", name), join(destination, name));
writeFileSync(join(destination, "manifest.json"), JSON.stringify({
  sha, files, checks: ["Vite module boundary", "static asset integrity on launch"],
  limitations: ["Experimental advisory only", "No operational services or chart packs", "Gusts disabled", "One approved public weather download per profile"],
}, null, 2));
previewServer(destination);
console.log(destination);
