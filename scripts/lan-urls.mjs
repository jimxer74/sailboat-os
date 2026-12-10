import { networkInterfaces } from "node:os";

/** Non-loopback IPv4 addresses. These are the URLs a phone on the LAN can open. */
export function lanAddresses(interfaces = networkInterfaces()) {
  const found = [];
  for (const list of Object.values(interfaces ?? {})) {
    for (const item of list ?? []) {
      if (!item || item.internal) continue;
      if (item.family !== "IPv4" && item.family !== 4) continue;
      if (!found.includes(item.address)) found.push(item.address);
    }
  }
  return found;
}
