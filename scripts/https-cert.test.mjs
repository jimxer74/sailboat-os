import assert from "node:assert/strict";
import { test } from "node:test";
import { sanConfig } from "./https-cert.mjs";

test("the server certificate lists the LAN addresses the phone opens", () => {
  const text = sanConfig({ dns: ["localhost", "boat-pc"], ips: ["127.0.0.1", "192.168.1.40"] });
  assert.match(text, /subjectAltName=DNS:localhost,DNS:boat-pc,IP:127.0.0.1,IP:192.168.1.40/);
  assert.match(text, /CA:TRUE/);
  assert.match(text, /serverAuth/);
});
