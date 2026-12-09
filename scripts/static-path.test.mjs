import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { staticFile } from "./static-path.mjs";

const dist = path.resolve("apps", "web", "dist");

test("serves index at the root and keeps asset paths inside the build", () => {
  assert.equal(staticFile(dist, "/"), path.join(dist, "index.html"));
  assert.equal(staticFile(dist, "/assets/app.js"), path.join(dist, "assets", "app.js"));
  assert.equal(staticFile(dist, "/sw.js?v=1"), path.join(dist, "sw.js"));
});

test("rejects paths that try to leave the build directory", () => {
  assert.equal(staticFile(dist, "/../package.json"), null);
  assert.equal(staticFile(dist, "/..\\package.json"), null);
  assert.equal(staticFile(dist, "/%2e%2e/package.json"), null);
  assert.equal(staticFile(dist, "/%"), null);
});
