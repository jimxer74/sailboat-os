import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mapService, readArchive } from "../server/map/service.js";
import { bytesPath, coveragePath, etag, maxRange, size } from "../src/map/archive.js";
import { openShared } from "../src/map/shared.js";

async function serve(t: TestContext, load: () => Promise<Buffer>) {
  const handle = mapService(load);
  const server = createServer((req, res) => void handle(req, res, () => {
    res.statusCode = 404;
    res.end();
  }));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  return (path: string, headers = {}, method = "GET") =>
    new Promise<{ status: number; body: Buffer; headers: NodeJS.Dict<string | string[]> }>((resolve, reject) => {
      request({ host: "127.0.0.1", port, path, headers, method }, res => {
        const parts: Buffer[] = [];
        res.on("data", chunk => parts.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode!, body: Buffer.concat(parts), headers: res.headers }));
      }).on("error", reject).end();
    });
}

test("fixed archive rejects absent, unsupported and same-length tampered files", async t => {
  const root = await mkdtemp(join(tmpdir(), "map-test-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const dir = join(root, "data", "charts", "ionian");
  await mkdir(dir, { recursive: true });
  const path = join(dir, "base.pmtiles");
  await assert.rejects(readArchive(root), { code: "ENOENT" });
  await writeFile(path, "wrong");
  await assert.rejects(readArchive(root), /Unsupported/);
  await writeFile(path, Buffer.alloc(size));
  await assert.rejects(readArchive(root), /digest/);
});

test("failed verification is explicit and cached without leaking paths", async t => {
  let loads = 0;
  const get = await serve(t, async () => { loads++; throw Error("private path"); });
  const result = await get(coveragePath);
  assert.equal(JSON.parse(result.body.toString()).detail, null);
  assert.equal((await get(bytesPath)).status, 503);
  assert.equal(loads, 1);
});

test("two clients share verification and get only bounded matching ranges", async t => {
  let loads = 0;
  const fixture = Buffer.alloc(maxRange + 1, 42);
  fixture[1] = 7;
  const get = await serve(t, async () => { loads++; return fixture; });
  const headers = { "If-Match": etag, Range: "bytes=1-2" };
  const clients = await Promise.all([get(bytesPath, headers), get(bytesPath, headers)]);
  for (const result of clients) {
    assert.equal(result.status, 206);
    assert.deepEqual(result.body, Buffer.from([7,42]));
    assert.equal(result.headers.etag, etag);
    assert.equal(result.headers["content-range"], "bytes 1-2/" + fixture.length);
    assert.equal(result.headers["access-control-allow-origin"], undefined);
  }
  assert.equal((await get(bytesPath, { ...headers, Range: "bytes=1-" + maxRange })).body.length, maxRange);
  for (const Range of ["","bytes=-2","bytes=1-","bytes=2-1","bytes=1-2,4-5","bytes=0-" + maxRange,
    "bytes=1-" + fixture.length, "bytes=0-99999999999999999999", "items=0-1"]) {
    const result = await get(bytesPath, { ...headers, Range });
    assert.equal(result.status, 416);
    assert.equal(result.headers["content-range"], "bytes */" + fixture.length);
  }
  assert.equal((await get(bytesPath, { ...headers, "If-Match": "old" })).status, 412);
  assert.equal(loads, 1);
});

test("untrusted requests never trigger archive reads", async t => {
  let loads = 0;
  const get = await serve(t, async () => { loads++; return Buffer.alloc(1); });
  for (const path of [coveragePath + "?url=https://example.invalid", "/map-source/v2/coverage",
    "/map-source/../secret", "/map-source/%2e%2e/secret", bytesPath + "/", "//example.invalid/",
    "http://example.invalid/map-source/v1/coverage"]) assert.ok((await get(path)).status >= 400);
  for (const method of ["POST","DELETE","OPTIONS"]) assert.equal((await get(coveragePath, {}, method)).status, 405);
  for (const headers of [{ Origin: "https://example.invalid" }, { Host: "example.invalid" }, { "Sec-Fetch-Site": "cross-site" }])
    assert.equal((await get(coveragePath, headers)).status, 403);
  assert.equal(loads, 0);
});

test("viewer rejects unexpected versions and never follows manifest URLs", async t => {
  const calls = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ version: 2, detail: { url: "https://example.invalid" } }));
  await assert.rejects(openShared(), /unavailable/);
  assert.equal(calls.mock.callCount(), 1);
  assert.equal(calls.mock.calls[0]!.arguments[0], coveragePath);
});
