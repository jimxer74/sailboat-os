import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import path from "node:path";
import { staticFile } from "./static-path.mjs";

const dist = process.env.WEB_DIST;
const port = Number(process.env.WEB_PORT ?? 8080);
const apiPort = Number(process.env.API_PORT ?? 8787);
const signalkPort = Number(process.env.SIGNALK_PORT ?? 3000);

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
};

const server = createServer((request, response) => {
  const url = request.url ?? "/";
  if (url === "/api" || url.startsWith("/api/") || url.startsWith("/api?")) {
    proxyHttp(request, response, apiPort);
    return;
  }
  if (url === "/signalk" || url.startsWith("/signalk/") || url.startsWith("/signalk?")) {
    proxyHttp(request, response, signalkPort);
    return;
  }
  serveStatic(url, response);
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

// Bind every interface. On Windows, "localhost" is often ::1 first, and a
// 127.0.0.1-only socket would refuse that connection.
server.listen({ port, host: "::", ipv6Only: false }, () => {
  console.log(`Sailboat OS is at http://localhost:${port}`);
});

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

function serveStatic(url, response) {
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
  const headers = { "content-type": type };
  if (candidate.endsWith(`${path.sep}index.html`) || candidate.endsWith(`${path.sep}sw.js`)) {
    headers["cache-control"] = "no-cache";
  }
  response.writeHead(200, headers);
  createReadStream(candidate).pipe(response);
}

function isFile(file) {
  if (!existsSync(file)) return false;
  return statSync(file).isFile();
}
