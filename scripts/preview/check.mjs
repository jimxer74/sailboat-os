import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { previewServer, host, port, origin } from "./server.mjs";

const root = process.argv[2];
if (!root) throw Error("Supply the packaged Preview directory");
function get(path, headers = {}, method = "GET") {
  return new Promise((resolve, reject) => {
    const req = request(origin, { path, headers, method, agent: false }, response => {
      response.resume();
      response.on("end", () => resolve(response));
    });
    req.on("error", reject);
    req.end();
  });
}
for (const iteration of [1, 2]) {
  const server = previewServer(root);
  server.listen(port, host);
  await once(server, "listening");
  try {
    assert.equal(server.address().address, "127.0.0.1");
    assert.ok(![8080, 8443].includes(port));
    const page = await get("/");
    assert.equal(page.statusCode, 200);
    assert.equal(page.headers["cache-control"], "no-store");
    assert.match(page.headers["content-security-policy"], /default-src 'none'/);
    assert.doesNotMatch(page.headers["content-security-policy"], /8080|8443|wss?:|unsafe-eval/);
    for (const path of ["/sw.js", "/manifest.json", "/signalk", "/signalk/v1/stream", "/api/control",
      "/alarms", "/notify", "/config", "/.env", "/../server.mjs", "/%2e%2e/credentials", "/charts"])
      assert.equal((await get(path)).statusCode, 404, path);
    for (const headers of [{ Host: "localhost:8080" }, { Origin: "http://127.0.0.1:8080" },
      { "Service-Worker": "script" }, { Cookie: "owner=test" }, { Authorization: "Bearer test" },
      { "Sec-Fetch-Site": "cross-site" }]) assert.equal((await get("/", headers)).statusCode, 403);
    assert.equal((await get("/", {}, "POST")).statusCode, 405);
    console.log("Isolated static server checks passed on start", iteration);
  } finally { server.close(); await once(server, "close"); }
}
