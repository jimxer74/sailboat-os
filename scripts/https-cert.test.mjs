import assert from "node:assert/strict";
import { test } from "node:test";
import { opensslBinary, sanConfig } from "./https-cert.mjs";

test("the server certificate lists the LAN addresses the phone opens", () => {
  const text = sanConfig({ dns: ["localhost", "boat-pc"], ips: ["127.0.0.1", "192.168.1.40"] });
  assert.match(text, /subjectAltName=DNS:localhost,DNS:boat-pc,IP:127.0.0.1,IP:192.168.1.40/);
  assert.match(text, /CA:TRUE/);
  assert.match(text, /serverAuth/);
});

test("a missing openssl on PATH does not hide Git for Windows", () => {
  const tried = [];
  const git = "C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
  const found = opensslBinary({
    envValue: undefined,
    candidates: ["openssl", git],
    spawn(candidate) {
      tried.push(candidate);
      return { status: candidate === git ? 0 : 1 };
    },
  });
  assert.deepEqual(tried, ["openssl", git]);
  assert.equal(found, git);
});

test("OPENSSL is used only when its version command succeeds", () => {
  const found = opensslBinary({
    envValue: "C:\\missing\\openssl.exe",
    candidates: ["openssl"],
    spawn(candidate) {
      return { status: candidate === "openssl" ? 0 : 1 };
    },
  });
  assert.equal(found, "openssl");
});
