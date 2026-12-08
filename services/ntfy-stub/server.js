import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 8789);
let online = process.env.START_OFFLINE !== "1";
const inbox = [];

function send(response, status, body, type = "application/json; charset=utf-8") {
  response.writeHead(status, { "content-type": type });
  response.end(typeof body === "string" ? body : JSON.stringify(body));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (request.method === "GET" && url.pathname === "/health") {
    send(response, 200, { ok: true, online, count: inbox.length });
    return;
  }
  if (request.method === "GET" && url.pathname === "/inbox") {
    send(response, 200, inbox);
    return;
  }
  if (request.method === "POST" && url.pathname === "/control") {
    void readBody(request).then((raw) => {
      const body = raw ? JSON.parse(raw) : {};
      if (typeof body.online === "boolean") online = body.online;
      send(response, 200, { online });
    });
    return;
  }
  if (request.method === "POST" || request.method === "PUT") {
    void readBody(request).then((raw) => {
      if (!online) {
        send(response, 503, "offline", "text/plain");
        return;
      }
      inbox.unshift({
        at: new Date().toISOString(),
        topic: url.pathname,
        title: request.headers.title ?? null,
        priority: request.headers.priority ?? null,
        body: raw,
      });
      if (inbox.length > 100) inbox.pop();
      send(response, 200, "ok", "text/plain");
    });
    return;
  }
  send(response, 404, { error: "Not found." });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`ntfy stub listening on ${port}, online=${online}`);
});
