import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import path from "node:path";
import { parseByteRange } from "./byte-range.mjs";
import { isRecorderApi } from "./recorder-route.mjs";
import { recorderEnabled } from "./supervisor.mjs";
import { collectSystemHealth } from "./system-health.mjs";
import { discoverPacks } from "./charts-index.mjs";
import { lanAddresses } from "./lan-urls.mjs";
import { staticFile } from "./static-path.mjs";

const dist = process.env.WEB_DIST;
const chartsDir = process.env.CHARTS_DIR || "";
const port = Number(process.env.WEB_PORT ?? 8080);
const httpsPort = Number(process.env.WEB_HTTPS_PORT ?? 8443);
const host = process.env.WEB_HOST || "::";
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

const server = createServer((request, response) => {
  const url = request.url ?? "/";
  const pathname = url.split("?")[0];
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
  announce("http", port);
});

if (tlsCert && tlsKey && existsSync(tlsCert) && existsSync(tlsKey)) {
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

function serveCharts(request, response, url) {
  const pathname = url.split("?")[0];
  if (!chartsDir) {
    response.writeHead(404, { "content-type": "application/json; charset=utf-8" });
    response.end("[]");
    return;
  }
  if (pathname === "/charts" || pathname === "/charts/") {
    const packs = discoverPacks(chartsDir).map((pack) => ({
      ...pack,
      files: Object.fromEntries(Object.entries(pack.files).map(([key, file]) => [key, file])),
    }));
    response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" });
    response.end(JSON.stringify(packs));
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
