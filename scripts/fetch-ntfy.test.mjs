import assert from "node:assert/strict";
import { test } from "node:test";
import { NTFY_ASSETS, selectAsset, sha256 } from "./fetch-ntfy.mjs";

test("the pinned ntfy assets cover Windows and the Pi", () => {
  assert.equal(selectAsset("win32", "x64").name, "ntfy_2.38.4_windows_amd64.zip");
  assert.equal(selectAsset("linux", "arm64").sha256, NTFY_ASSETS["linux:arm64"].sha256);
  assert.equal(selectAsset("linux", "arm").name.includes("armv7"), true);
  assert.throws(() => selectAsset("linux", "ppc64"), /No pinned ntfy/);
});

test("sha256 matches a known digest", () => {
  assert.equal(sha256(Buffer.from("a")), "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb");
});
