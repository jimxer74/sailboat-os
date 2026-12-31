import { randomUUID } from "node:crypto";
import { hostname, networkInterfaces } from "node:os";
import path from "node:path";
import { lanAddresses } from "./lan-urls.mjs";
import { weatherBudget } from "./weather-budget.mjs";
import { pairing, weatherDevices } from "./weather-devices.mjs";
import { weatherSnapshots } from "./weather-snapshots.mjs";

export const prefix = "/voyage-weather/";
const cookie = "sailboat-weather";
const maxBody = 16 * 1024;
const loopback = ["127.0.0.1", "::ffff:127.0.0.1", "::1"];

/** Boat Wi-Fi only: RFC 1918, link-local and IPv6 unique-local clients. */
export function privateAddress(address = "") {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.\d+\.\d+$/i.exec(address);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return /^(?:f[cd]|fe[89ab])/i.test(address);
}

/**
 * Who is asking, or undefined when the request must be refused. The Host check stops a public web
 * page from reaching this service through a name that resolves to the laptop.
 */
export function caller(request, interfaces = networkInterfaces(), machine = hostname()) {
  const { headers } = request;
  const { remoteAddress, localPort, encrypted } = request.socket;
  const authority = String(headers.host ?? "").toLowerCase();
  const local = loopback.includes(remoteAddress);
  if (!local && !privateAddress(remoteAddress)) return;
  const names = local ? ["127.0.0.1", "localhost", "[::1]"]
    : [...lanAddresses(interfaces), machine.toLowerCase(), machine.toLowerCase() + ".local"];
  const standard = localPort === (encrypted ? 443 : 80);
  if (!names.some(name => authority === name + ":" + localPort || (standard && authority === name))) return;
  const origin = (encrypted ? "https://" : "http://") + authority;
  if (headers["service-worker"] || headers.forwarded || headers["x-forwarded-for"] || headers["x-forwarded-host"] ||
      (headers.origin !== undefined && headers.origin !== origin) ||
      (headers["sec-fetch-site"] !== undefined && headers["sec-fetch-site"] !== "same-origin")) return;
  if (request.method !== "GET" && (headers.origin !== origin || headers["x-voyage-weather"] !== "1" ||
      !/^application\/json(?:;|$)/i.test(headers["content-type"] ?? ""))) return;
  return { local, encrypted: !!encrypted };
}

function keyOf(request) {
  for (const part of String(request.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (part.slice(0, at).trim() === cookie) return part.slice(at + 1).trim();
  }
}

async function body(request) {
  const timer = setTimeout(() => request.destroy(), 5000);
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > maxBody) throw Object.assign(Error("Request too large."), { status: 413 });
      chunks.push(chunk);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error();
    return data;
  } catch (error) {
    throw error.status ? error : Object.assign(Error("Invalid request."), { status: 400 });
  } finally { clearTimeout(timer); }
}

/**
 * The shared Voyage weather service for Windows playback. Disabled, it answers only its capability.
 * `transport` replaces the provider in tests.
 */
export function weatherService({
  enabled, dataDir, port, httpsPort = 0, transport = fetch, now = Date.now, online,
  singleRunPolicy = /** @type {import("../apps/next/server/weather/capture.js").CapturePolicy | undefined} */ (undefined),
}) {
  const devices = enabled && weatherDevices(path.join(dataDir, "voyage-weather-devices.json"), now);
  // The same ledger file as before, so earlier usage and cooldowns still count.
  const ledger = enabled && weatherBudget(path.join(dataDir, "desktop-weather-budget.json"));
  let verification;
  const connected = online ?? (() => lanAddresses().some(address => !address.startsWith("169.254.")));
  let engine;
  function start() {
    // Shared with the browser build. Loaded on first use, so a fault here cannot stop the web server.
    engine ??= import("tsx/esm/api").then(({ tsImport }) => Promise.all(["voyage-weather-engine", "voyage-weather-cache"].map(file =>
      tsImport("../apps/web/src/" + file + ".ts", import.meta.url)))).then(([{ weatherEngine }, cache]) => {
      const store = weatherSnapshots(path.join(dataDir, "voyage-weather", "playback-v1"), cache);
      if (store.damaged) console.log("Voyage weather: ignored " + store.damaged + " damaged or surplus forecast files.");
      return weatherEngine({ store, ledger, request: transport, now, id: randomUUID,
        online: connected });
    });
    engine.catch(error => { engine = undefined; console.error("Voyage weather unavailable: " + error.message); });
    return engine;
  }

  /** Handles every path below the prefix. Returns false for anything else. */
  return function handle(request, response) {
    const [pathname, query] = (request.url ?? "/").split("?");
    if (!pathname.startsWith(prefix)) return false;
    const send = (status, data, headers = {}) => {
      if (response.destroyed) return;
      response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
        "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin", ...headers });
      response.end(JSON.stringify(data));
    };
    const refuse = (status, error) => send(status, { error });
    void (async () => {
      // Off is no secret, and lets the ordinary planner work under any host name.
      if (!enabled) return pathname === prefix + "capability" && request.method === "GET" ?
        send(200, { version: 1, service: "off", role: "unpaired", read: false, download: false, now: now() }) :
        refuse(404, "Voyage weather service is off");
      const from = query === undefined && caller(request);
      if (!from) return refuse(403, "Refused");
      const action = pathname.slice(prefix.length);
      const device = !from.local ? devices.find(keyOf(request)) : undefined;
      const access = { version: 1, service: "playback",
        role: from.local ? "owner" : device ? "device" : "unpaired",
        read: from.local || !!device, download: from.local || !!device?.download, now: now() };
      if (action === "capability" && request.method === "GET") return send(200, access);
      if (request.method !== "POST") return refuse(405, "Use POST");
      if (action === "single-run-quote" || action === "single-run-capture") {
        if (!from.local || !access.download) return refuse(403, "Owner only");
        const input = await body(request);
        const controller = new AbortController();
        response.once("close", () => controller.abort());
        verification ??= import("tsx/esm/api").then(({ tsImport }) =>
          tsImport("../apps/next/server/weather/capture.ts", import.meta.url)).then(({ singleRunCapture, verificationFile }) =>
          singleRunCapture({ ledger, transport, now, online: connected,
            policy: singleRunPolicy && { ...singleRunPolicy, store: verificationFile(dataDir) } }));
        const trial = await verification;
        if (response.destroyed) return;
        return send(200, action === "single-run-quote" ? trial.quote() : await trial.capture(input, controller.signal));
      }
      if (action === "pair" && !from.local) {
        const { code, name } = await body(request);
        const key = devices.pair(code, name, device?.id);
        if (!key) return refuse(403, "Code not accepted. Create a new code on the SailboatOS computer.");
        return send(200, { paired: true }, { "set-cookie": cookie + "=" + key + "; HttpOnly; SameSite=Strict; Path=" + prefix +
          "; Max-Age=" + pairing.deviceMs / 1000 + (from.encrypted ? "; Secure" : "") });
      }
      if (!access.read) return refuse(401, "Pair this device first");
      if (["pairing", "devices", "revoke"].includes(action)) {
        if (!from.local) return refuse(403, "Only on the SailboatOS computer");
        const input = await body(request);
        if (action === "pairing") {
          if (input.cancel === true) { devices.cancel(); return send(200, {}); }
          if (typeof input.download !== "boolean") return refuse(400, "Invalid request.");
          const code = devices.start(input.download);
          if (!code) return refuse(409, "Device limit reached. Remove a device first.");
          const addresses = lanAddresses().filter(address => !address.startsWith("169.254."))
            .flatMap(address => ["http://" + address + ":" + port(), ...(httpsPort ? ["https://" + address + ":" + httpsPort] : [])]);
          return send(200, { ...code, addresses });
        }
        if (action === "revoke") {
          if (typeof input.id !== "string") return refuse(400, "Invalid request.");
          devices.revoke(input.id);
        }
        return send(200, { devices: devices.list() });
      }
      // Reading saved weather and spending the shared allowance are separate permissions.
      if (action === "acquire" && !access.download) return refuse(403, "Downloads are not allowed on this device");
      if (!["quote", "read", "acquire", "budget", "usage"].includes(action)) return refuse(404, "Unknown request");
      const input = await body(request);
      const run = await start();
      if (action === "usage") return send(200, run.usage());
      if (action === "budget") return send(200, { now: now(), budget: run.budget(input.units) });
      return send(200, await run[action](input));
    })().catch(error => {
      // Never echo or log request contents. They hold route positions.
      if (error.status) return refuse(error.status, error.message);
      console.error("Voyage weather request failed: " + (error.code || error.name || "error"));
      refuse(503, "Weather service unavailable");
    });
    return true;
  };
}
