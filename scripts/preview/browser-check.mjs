// Offline packaged browser test. Use a disposable browser, never attach to an existing profile.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";
import { previewServer, host, port, origin } from "./server.mjs";

const profile = mkdtempSync(join(tmpdir(), "voyage-preview-check-"));
const server = previewServer(process.argv[2]);
server.listen(port, host);
await once(server, "listening");
const browser = spawn(process.platform === "win32" ?
  join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe") : "google-chrome",
  ["--headless=new", "--disable-background-networking", "--no-first-run", "--disable-sync",
    "--user-data-dir=" + profile, "--remote-debugging-port=0", "--proxy-server=http://127.0.0.1:1",
    "--enable-unsafe-swiftshader", "--disable-extensions", "about:blank"],
  { windowsHide: true, stdio: "ignore" });
async function until(fn, name) {
  for (let i=0; i<150; i++) {
    if (await fn()) return;
    if (i === 30 && socket) console.log(name, await inspect());
    await pause(150);
  }
  throw Error("Timeout at " + name);
}
let socket;
let inspect = async () => "";
try {
  let target;
  await until(async () => {
    try {
      const debug = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
      const pages = await (await fetch("http://127.0.0.1:" + debug + "/json/list")).json();
      target = pages.find(p => p.type === "page" && p.url === "about:blank");
      return target;
    } catch { return false; }
  }, "test browser");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, "open");
  let id = 0;
  const replies = new Map();
  socket.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id) { replies.get(m.id)?.(m); replies.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") console.error(m.params.exceptionDetails.exception?.description);
  };
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const key = ++id;
      replies.set(key, m => m.error ? reject(Error(m.error.message)) : resolve(m.result));
      socket.send(JSON.stringify({ id: key, method, params }));
    });
  }
  async function evaluate(expression) {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  }
  inspect = () => evaluate('[window.calls?.length,document.querySelector(".preview-info")?.textContent,document.querySelector(".wz-s3-status")?.textContent,navigator.onLine]');
  await send("Runtime.enable");
  await send("Page.enable");
  // Inject only in this throwaway test page. Browser network blocking remains in force.
  const mock = () => {
    const original = window.fetch;
    window.calls = [];
    window.fetch = async (input, init) => {
      const url = new URL(String(input), location.href);
      if (url.origin === location.origin) return original(input, init);
      if (!url.hostname.endsWith(".open-meteo.com")) throw Error("Unexpected origin");
      window.calls.push(url.href);
      const q = url.searchParams;
      const lon = q.get("longitude").split(",").map(Number);
      const midnight = Math.floor(Date.now()/86400000)*86400;
      return Response.json(q.get("latitude").split(",").map((lat, i) => {
        const h = { time: Array.from({length:120},(_,j) => midnight + j*3600) };
        const u = { time: "unixtime" };
        for (const key of q.get("hourly").split(",")) {
          const [unit, value] = key.includes("direction") ? ["°",90] :
            key.includes("height") ? ["m",.3] : key.includes("period") ? ["s",7] :
            key.includes("current") ? ["kn",.1] : ["kn",10];
          const count = url.hostname.startsWith("ensemble") ? 40 : 1;
          for (let j=0;j<count;j++) {
            const field = key + (j ? "_member"+String(j).padStart(2,"0") : "");
            u[field] = unit;
            h[field] = h.time.map(() => value);
          }
        }
        return { latitude:Number(lat), longitude:lon[i], location_id:i, utc_offset_seconds:0, hourly:h, hourly_units:u };
      }));
    };
  };
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "(" + mock.toString() + ")()" });
  await send("Network.enable");
  await send("Network.setBlockedURLs", { urls: ["https://*", "ws://*", "wss://*"] });
  await send("Page.navigate", { url: origin + "/" });
  await until(() => evaluate('!!document.querySelector(".wz-next")'), "planner mount");
  assert.ok(await evaluate('document.querySelector("#revision").textContent.length === 12'));
  assert.equal(await evaluate('navigator.serviceWorker.getRegistrations().then(a => a.length)'), 0);
  assert.equal(await evaluate('caches.keys().then(a => a.length)'), 0);
  assert.equal(await evaluate('document.querySelector(".preview-consent input").checked'), false);
  await evaluate('document.querySelector(".wz-step1 > button").click()');
  await until(() => evaluate('!document.querySelector(".wz-next").disabled'), "public route");
  await evaluate('document.querySelector(".wz-next").click();document.querySelector("[name=wz-weather]").click();document.querySelector(".wz-next2").click()');
  await until(() => evaluate('!!document.querySelector(".wz-selected")'), "offline timing");
  assert.equal(await evaluate('performance.getEntriesByType("resource").some(r=>r.name.includes("open-meteo"))'), false);
  console.log("Packaged MapLibre public passage and offline timing passed with zero provider resources.");
  await evaluate('document.querySelector(".wz-back3").click();document.querySelector("[name=wz-weather]").click();document.querySelector(".preview-consent input").click();document.querySelector(".wz-next2").click()');
  await until(() => evaluate('document.querySelector(".preview-info").textContent.startsWith("Downloaded") && !!document.querySelector(".wz-selected")'), "mock weather passage");
  const calls = await evaluate("window.calls");
  assert.equal(calls.length, 4);
  assert.ok(calls.every(url => !url.includes("gust")));
  await send("Page.navigate", { url: "about:blank" });
  await until(() => evaluate('location.href === "about:blank"'), "unload");
  await send("Page.navigate", { url: origin + "/" });
  await until(() => evaluate('!!document.querySelector(".wz-next")'), "restart");
  await evaluate('document.querySelector(".wz-step1 > button").click()');
  await until(() => evaluate('!document.querySelector(".wz-next").disabled'), "reopened route");
  await evaluate('document.querySelector(".wz-next").click();document.querySelector(".wz-next2").click()');
  await until(() => evaluate('document.querySelector(".preview-info").textContent.startsWith("Saved") && !!document.querySelector(".wz-selected")'), "saved weather passage");
  assert.equal(await evaluate("window.calls.length"), 0);
  console.log("Mocked default layers and saved passage after reload passed. No provider traffic.");
  await evaluate('caches.open("untrusted-old-preview").then(() => true)');
  await send("Page.reload");
  await until(() => evaluate('document.querySelector("#app")?.textContent.includes("could not establish isolated storage")'), "foreign cache rejection");
  assert.equal(await evaluate('!!document.querySelector(".wz-next")'), false);
  console.log("Unexpected Cache Storage blocked planner startup.");
  await send("Browser.close");
} finally {
  socket?.close();
  if (browser.exitCode === null) browser.kill();
  server.close();
}
