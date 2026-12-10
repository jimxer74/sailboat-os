import assert from "node:assert/strict";
import { test } from "node:test";
import { lanAddresses } from "./lan-urls.mjs";

test("lan addresses skip loopback and IPv6", () => {
  const addresses = lanAddresses({
    lo: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
    eth0: [
      { address: "192.168.1.40", family: "IPv4", internal: false },
      { address: "fe80::1", family: "IPv6", internal: false },
    ],
    wlan: [{ address: "10.0.0.8", family: 4, internal: false }],
  });
  assert.deepEqual(addresses, ["192.168.1.40", "10.0.0.8"]);
});
