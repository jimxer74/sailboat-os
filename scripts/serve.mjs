import { createReadStream, existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import path from "node:path";
import { weatherBudget } from "./weather-budget.mjs";
import { weatherService } from "./weather-service.mjs";
import { parseByteRange } from "./byte-range.mjs";
import { isRecorderApi } from "./recorder-route.mjs";
import { recorderEnabled } from "./supervisor.mjs";
import { collectSystemHealth } from "./system-health.mjs";
import { discoverPacks } from "./charts-index.mjs";
import {
  artifactsDirFor, downloadPackToInbox, ensureInbox, installFromInbox, listInbox,
} from "./charts-install.mjs";
import { lanAddresses } from "./lan-urls.mjs";
import { staticFile } from "./static-path.mjs";

const dist = process.env.WEB_DIST;
const chartsDir = process.env.CHARTS_DIR || "";
const chartsArtifactsDir = process.env.CHARTS_ARTIFACTS || "";
const port = Number(process.env.WEB_PORT ?? 8080);
const httpsPort = Number(process.env.WEB_HTTPS_PORT ?? 8443);
const desktopWeather = process.argv.includes("--weather");
const serviceWeather = process.env.WINDOWS_DEV_WEATHER === "1";
const weatherDir = path.resolve(process.env.WEATHER_DATA_DIR || "data");
// Only the older standalone --weather trial still downloads in the browser.
const reserveWeather = desktopWeather && weatherBudget(path.join(weatherDir, "desktop-weather-budget.json"));
const host = desktopWeather ? "127.0.0.1" : process.env.WEB_HOST || "::";
const apiPort = Number(process.env.API_PORT ?? 8787);
const recorderPort = Number(process.env.RECORDER_PORT ?? 8790);
const signalkPort = Number(process.env.SIGNALK_PORT ?? 3000);
const supervisorStatus = process.env.SUPERVISOR_STATUS || "";
const tlsCert = process.env.TLS_CERT || "";
const tlsKey = process.env.TLS_KEY || "";
const tlsCa = process.env.TLS_CA || "";

if (!dist) {
  console.error("WEB_DIST is not set.");
  process.exit(1);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".pmtiles": "application/octet-stream",
};

const voyageWeather = weatherService({ enabled: serviceWeather && !desktopWeather, dataDir: weatherDir,
  port: () => server.address().port, httpsPort: tlsCert && tlsKey && existsSync(tlsCert) && existsSync(tlsKey) ? httpsPort : 0 });

const server = createServer((request, response) => {
  const url = request.url ?? "/";
  const pathname = url.split("?")[0];
  if (!desktopWeather && voyageWeather(request, response)) return;
  // An app cached before the shared service existed must not download on its own. This stops it.
  if (url === "/weather-budget" && serviceWeather && !desktopWeather)
    return response.writeHead(410, { "cache-control": "no-store" }).end();
  if (url === "/weather-budget") {
    const { remoteAddress, localPort, encrypted } = request.socket;
    const local = ["127.0.0.1", "::ffff:127.0.0.1", "::1"].includes(remoteAddress);
    const authority = request.headers.host;
    const scheme = encrypted ? "https://" : "http://";
    const names = ["127.0.0.1"];
    response.setHeader("cache-control", "no-store");
    if (!reserveWeather || !local || !names.some(name => authority === name + ":" + localPort) ||
        request.headers["service-worker"] || (request.headers.origin && request.headers.origin !== scheme + authority))
      return response.writeHead(403).end();
    if (request.method !== "POST" || request.headers.origin !== scheme + authority ||
        !/^\d{1,5}$/.test(request.headers["x-weather-units"]) || !/^\d{1,15}$/.test(request.headers["x-weather-until"]))
      return response.writeHead(403).end();
    try {
      const activity = request.headers["x-weather-usage"];
      if (activity !== undefined) {
        if (typeof activity !== "string" || activity.length > 1024 || request.headers["x-weather-quote"] !== undefined ||
            request.headers["x-weather-units"] !== "0" || request.headers["x-weather-until"] !== "0")
          return response.writeHead(403).end();
        if (activity === "read") {
          const report = reserveWeather(0, 0, "usage");
          return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(report));
        }
        reserveWeather.record(JSON.parse(activity));
        return response.writeHead(204).end();
      }
      if (request.headers["x-weather-quote"] !== undefined) {
        if (!/^\d{1,5}$/.test(request.headers["x-weather-quote"]) || request.headers["x-weather-units"] !== "0" || request.headers["x-weather-until"] !== "0")
          return response.writeHead(403).end();
        const status = reserveWeather(Number(request.headers["x-weather-quote"]), 0, true);
        return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(status));
      }
      const reason = reserveWeather(Number(request.headers["x-weather-units"]), Number(request.headers["x-weather-until"]),
        false, request.headers["x-weather-id"]);
      response.writeHead(reason ? 429 : 204, { "content-type": "text/plain" }).end(reason);
    } catch {
      response.writeHead(503).end();
    }
    return;
  }
  if (desktopWeather) {
    const authority = host + ":" + server.address().port;
    response.setHeader("cache-control", "no-store");
    response.setHeader("content-security-policy", "connect-src 'self' https://api.open-meteo.com/v1/forecast https://marine-api.open-meteo.com/v1/marine https://ensemble-api.open-meteo.com/v1/ensemble; frame-ancestors 'none'");
    if (request.headers.host !== authority || request.headers["service-worker"] ||
        request.method !== "GET" || (request.headers.origin && request.headers.origin !== "http://" + authority)) {
      response.writeHead(403).end();
    } else if (pathname === "/" || pathname === "/index.html") {
      const html = readFileSync(path.join(dist, "index.html"), "utf8");
      if (!html.includes("<html ")) return response.writeHead(500).end();
      response.writeHead(200, { "content-type": MIME[".html"] });
      response.end(html.replace("<html ", "<html data-desktop-weather ").replace(/<link rel="manifest"[^>]*>/, ""));
    } else if (pathname === "/charts" || pathname.startsWith("/charts/") && pathname.endsWith(".pmtiles")) {
      serveDesktopCharts(request, response, pathname);
    } else if (pathname === "/charts/catalog") {
      response.writeHead(200, { "content-type": MIME[".json"] }).end('{"version":1,"updated":"","packs":[]}');
    } else if (/^\/(assets\/[\w.-]+\.(js|mjs|css|woff2|svg|png)|favicon\.svg|icon-\d+\.png)$/.test(pathname) &&
               isFile(path.join(dist, pathname))) {
      serveStatic(request, url, response);
    } else response.writeHead(404).end();
    return;
  }
  if (pathname === "/sailboat-ca.crt") {
    if (!tlsCa || !existsSync(tlsCa)) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("No local CA. Run npm run tls:create on the boat computer.");
      return;
    }
    response.writeHead(200, {
      "content-type": "application/x-x509-ca-cert",
      "content-disposition": "attachment; filename=sailboat-ca.crt",
    });
    response.end(readFileSync(tlsCa));
    return;
  }
  if (pathname === "/api/system-health" && request.method === "GET") {
    void collectSystemHealth({
      apiPort,
      recorderPort,
      recorderEnabled: recorderEnabled(process.env.SAILBOAT_RECORDER),
      statusFile: supervisorStatus,
    }).then(
      (body) => {
        response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        response.end(JSON.stringify(body));
      },
      (error) => {
        response.writeHead(500, { "content-type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : "System health failed" }));
      },
    );
    return;
  }
  if (isRecorderApi(pathname)) {
    proxyHttp(request, response, recorderPort);
    return;
  }
  if (url === "/api" || url.startsWith("/api/") || url.startsWith("/api?")) {
    proxyHttp(request, response, apiPort);
    return;
  }
  if (url === "/signalk" || url.startsWith("/signalk/") || url.startsWith("/signalk?")) {
    proxyHttp(request, response, signalkPort);
    return;
  }
  if (url === "/charts" || url.startsWith("/charts/") || url.startsWith("/charts?")) {
    serveCharts(request, response, url);
    return;
  }
  serveStatic(request, url, response);
});

server.on("upgrade", (request, socket, head) => {
  if (desktopWeather) return socket.destroy();
  const url = request.url ?? "/";
  if (!(url === "/signalk" || url.startsWith("/signalk/") || url.startsWith("/signalk?"))) {
    socket.destroy();
    return;
  }
  const headers = { ...request.headers, host: `127.0.0.1:${signalkPort}` };
  const upstream = httpRequest({
    hostname: "127.0.0.1",
    port: signalkPort,
    path: url,
    method: request.method,
    headers,
  });
  upstream.on("upgrade", (upstreamResponse, upstreamSocket, upstreamHead) => {
    const lines = [`HTTP/1.1 ${upstreamResponse.statusCode} ${upstreamResponse.statusMessage}`];
    for (const [key, value] of Object.entries(upstreamResponse.headers)) {
      if (Array.isArray(value)) {
        for (const item of value) lines.push(`${key}: ${item}`);
      } else if (value != null) {
        lines.push(`${key}: ${value}`);
      }
    }
    socket.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (upstreamHead.length) socket.write(upstreamHead);
    if (head.length) upstreamSocket.write(head);
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
    upstreamSocket.on("error", () => socket.destroy());
    socket.on("error", () => upstreamSocket.destroy());
  });
  upstream.on("error", () => socket.destroy());
  upstream.end();
});

// Bind every interface unless WEB_HOST says otherwise. On Windows, "localhost"
// is often ::1 first, and a 127.0.0.1-only socket would refuse that connection.
// "::" with ipv6Only false is the dual-stack equivalent of 0.0.0.0 plus IPv6.
server.listen({ port, host, ipv6Only: false }, () => {
  announce("http", server.address().port);
});

if (!desktopWeather && tlsCert && tlsKey && existsSync(tlsCert) && existsSync(tlsKey)) {
  const httpsServer = createHttpsServer(
    { cert: readFileSync(tlsCert), key: readFileSync(tlsKey) },
    server.listeners("request")[0],
  );
  httpsServer.on("upgrade", server.listeners("upgrade")[0]);
  httpsServer.listen({ port: httpsPort, host, ipv6Only: false }, () => {
    announce("https", httpsPort);
  });
}

function announce(protocol, listenPort) {
  if (desktopWeather) {
    console.log("Desktop weather test · http://127.0.0.1:" + listenPort + "/#voyage/maplibre · No vessel or notification services");
    return;
  }
  console.log(`Sailboat OS is at ${protocol}://localhost:${listenPort}`);
  for (const address of lanAddresses()) {
    console.log(`  phone: ${protocol}://${address}:${listenPort}`);
  }
}

function proxyHttp(request, response, targetPort) {
  const headers = { ...request.headers, host: `127.0.0.1:${targetPort}` };
  const upstream = httpRequest(
    {
      hostname: "127.0.0.1",
      port: targetPort,
      path: request.url,
      method: request.method,
      headers,
    },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
      upstreamResponse.pipe(response);
    },
  );
  upstream.on("error", () => {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    response.end("The fake boat is still starting. Reload in a moment.");
  });
  request.pipe(upstream);
}

// The desktop trial reads installed tiles only. No inbox, installer, artifacts or arbitrary files.
function serveDesktopCharts(request, response, pathname) {
  const packs = chartsDir ? discoverPacks(chartsDir).filter(pack =>
    lstatSync(path.join(chartsDir, pack.id), { throwIfNoEntry: false })?.isDirectory()) : [];
  if (pathname === "/charts") return jsonCharts(response, 200, packs);
  const match = /^\/charts\/([\w-]+)\/([\w-]+\.pmtiles)$/.exec(pathname);
  const pack = match && packs.find(p => p.id === match[1]);
  if (pack && ["base", "seamarks", "contours"].some(key => pack.files[key] === match[2])) {
    const file = path.join(chartsDir, pack.id, match[2]);
    if (lstatSync(file, { throwIfNoEntry: false })?.isFile())
      return sendFile(request, response, file, MIME[".pmtiles"], { "cache-control": "no-store" });
  }
  response.writeHead(404).end();
}

function serveCharts(request, response, url) {
  const pathname = url.split("?")[0];
  const method = (request.method || "GET").toUpperCase();
  if (pathname === "/charts/catalog" || pathname === "/charts/catalog/") {
    if (method !== "GET") {
      response.writeHead(405, { allow: "GET" });
      response.end();
      return;
    }
    serveChartCatalog(response);
    return;
  }
  if (!chartsDir) {
    if (pathname === "/charts/inbox" || pathname === "/charts/install") {
      jsonCharts(response, 503, { error: "Charts directory is not configured" });
      return;
    }
    response.writeHead(404, { "content-type": "application/json; charset=utf-8" });
    response.end("[]");
    return;
  }
  if ((pathname === "/charts" || pathname === "/charts/") && method === "GET") {
    const packs = discoverPacks(chartsDir).map((pack) => ({
      ...pack,
      files: Object.fromEntries(Object.entries(pack.files).map(([key, file]) => [key, file])),
    }));
    response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" });
    response.end(JSON.stringify(packs));
    return;
  }
  if ((pathname === "/charts/inbox" || pathname === "/charts/inbox/") && method === "GET") {
    ensureInbox(chartsDir);
    jsonCharts(response, 200, {
      directory: "inbox",
      items: listInbox(chartsDir).map(({ name, kind, id }) => ({ name, kind, id })),
    });
    return;
  }
  if ((pathname === "/charts/install" || pathname === "/charts/install/") && method === "POST") {
    void handleChartInstall(request, response);
    return;
  }
  if (method !== "GET" && method !== "HEAD") {
    response.writeHead(405, { allow: "GET, HEAD" });
    response.end();
    return;
  }
  if (pathname.startsWith("/charts/artifacts/") || pathname === "/charts/artifacts") {
    const artifactsRoot = chartsArtifactsDir || artifactsDirFor(chartsDir);
    const rel = pathname === "/charts/artifacts" ? "/" : pathname.slice("/charts/artifacts".length);
    const file = staticFile(artifactsRoot, rel);
    if (!file || !isFile(file)) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("No chart artifact.");
      return;
    }
    sendFile(request, response, file, MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream", {
      "cache-control": "no-cache",
    });
    return;
  }
  const file = staticFile(chartsDir, pathname.slice("/charts".length));
  if (!file || !isFile(file)) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("No chart file.");
    return;
  }
  sendFile(request, response, file, MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream", {
    "cache-control": "no-cache",
  });
}

function jsonCharts(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" });
  response.end(JSON.stringify(body));
}

async function readJsonBody(request, limit = 64_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) {
      const error = new Error("Body too large");
      error.code = "BODY_TOO_LARGE";
      throw error;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Invalid JSON");
    error.code = "BAD_JSON";
    throw error;
  }
}

async function handleChartInstall(request, response) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    jsonCharts(response, error.code === "BODY_TOO_LARGE" ? 413 : 400, {
      error: error instanceof Error ? error.message : "Bad request",
    });
    return;
  }
  const action = typeof body.action === "string" ? body.action : "inbox";
  const replace = body.replace === true;
  try {
    if (action === "inbox") {
      const result = await installFromInbox(chartsDir, { replace });
      jsonCharts(response, result.errors.length && !result.installed.length ? 400 : 200, {
        action: "inbox",
        ...result,
        packs: discoverPacks(chartsDir),
      });
      return;
    }
    if (action === "download") {
      await handleChartDownload(request, response, body, replace);
      return;
    }
    jsonCharts(response, 400, { error: "Unknown action. Use inbox or download." });
  } catch (error) {
    jsonCharts(response, 500, { error: error instanceof Error ? error.message : "Install failed" });
  }
}

async function handleChartDownload(request, response, body, replace) {
  const id = typeof body.id === "string" ? body.id : "";
  const entry = catalogEntry(id);
  let url = typeof body.url === "string" ? body.url : "";
  if (!url) url = entry?.downloadUrl || "";
  if (!url) {
    jsonCharts(response, 400, {
      error: "No download URL for this pack yet. Drop a zip into data/charts/inbox/ instead.",
      id,
    });
    return;
  }
  const expectedSha256 = typeof body.sha256 === "string" && body.sha256
    ? body.sha256
    : (entry?.sha256 || "");
  const abort = new AbortController();
  const onClose = () => abort.abort();
  request.on("close", onClose);

  response.writeHead(200, {
    "content-type": "application/x-ndjson; charset=utf-8",
    "cache-control": "no-cache",
  });
  const send = (obj) => {
    if (response.writableEnded) return;
    response.write(`${JSON.stringify(obj)}\n`);
  };
  send({ type: "start", id, approxMb: entry?.approxMb ?? null });

  try {
    const downloaded = await downloadPackToInbox(chartsDir, id, url, {
      signal: abort.signal,
      expectedSha256,
      onProgress: ({ received, total }) => send({ type: "progress", received, total }),
      baseOrigin: `http://127.0.0.1:${port}`,
      artifactsDir: chartsArtifactsDir || artifactsDirFor(chartsDir),
    });
    if (!downloaded.ok) {
      send({ type: "error", error: downloaded.error, id });
      response.end();
      return;
    }
    if (expectedSha256) send({ type: "verified", sha256: expectedSha256 });
    send({ type: "installing", id });
    const result = await installFromInbox(chartsDir, { replace });
    send({
      type: "done",
      action: "download",
      id,
      ...result,
      packs: discoverPacks(chartsDir),
      error: result.errors.length && !result.installed.length
        ? (result.errors[0]?.error || "Install failed")
        : undefined,
    });
    response.end();
  } catch (error) {
    send({ type: "error", error: error instanceof Error ? error.message : "Download failed", id });
    response.end();
  } finally {
    request.off("close", onClose);
  }
}

function catalogEntry(id) {
  const catalogPath = process.env.CHARTS_CATALOG
    || path.resolve(dist, "..", "..", "..", "tools", "charts", "catalog.json");
  try {
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    const entry = Array.isArray(catalog?.packs)
      ? catalog.packs.find((pack) => pack && pack.id === id)
      : null;
    if (!entry) return null;
    return {
      downloadUrl: typeof entry.downloadUrl === "string" ? entry.downloadUrl : "",
      sha256: typeof entry.sha256 === "string" ? entry.sha256 : "",
      approxMb: typeof entry.approxMb === "number" ? entry.approxMb : null,
    };
  } catch {
    return null;
  }
}

/** Shore catalog of downloadable region packs (git-tracked; not boat data/). */
function serveChartCatalog(response) {
  const catalogPath = process.env.CHARTS_CATALOG
    || path.resolve(dist, "..", "..", "..", "tools", "charts", "catalog.json");
  try {
    const raw = readFileSync(catalogPath, "utf8");
    JSON.parse(raw);
    response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" });
    response.end(raw);
  } catch {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" });
    response.end(JSON.stringify({ version: 1, updated: "", packs: [] }));
  }
}

function serveStatic(request, url, response) {
  const file = staticFile(dist, url);
  if (!file) {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    response.end("Bad path.");
    return;
  }
  const candidate = isFile(file) ? file : path.join(dist, "index.html");
  if (!isFile(candidate)) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("The web app has not been built.");
    return;
  }
  const type = MIME[path.extname(candidate).toLowerCase()] ?? "application/octet-stream";
  const headers = {};
  if (candidate.endsWith(`${path.sep}index.html`) || candidate.endsWith(`${path.sep}sw.js`)) {
    headers["cache-control"] = "no-cache";
  }
  sendFile(request, response, candidate, type, headers);
}

function sendFile(request, response, file, type, extra) {
  const size = statSync(file).size;
  const range = parseByteRange(request.headers.range, size);
  if (range && range.unsatisfiable) {
    response.writeHead(416, { "content-range": `bytes */${size}`, "accept-ranges": "bytes" });
    response.end();
    return;
  }
  const headers = { "content-type": type, "accept-ranges": "bytes", ...extra };
  if (range) {
    response.writeHead(206, {
      ...headers,
      "content-range": `bytes ${range.start}-${range.end}/${size}`,
      "content-length": String(range.end - range.start + 1),
    });
    createReadStream(file, { start: range.start, end: range.end }).pipe(response);
    return;
  }
  headers["content-length"] = String(size);
  response.writeHead(200, headers);
  createReadStream(file).pipe(response);
}

function isFile(file) {
  if (!existsSync(file)) return false;
  return statSync(file).isFile();
}
