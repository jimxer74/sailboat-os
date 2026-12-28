import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const day = 86400000;
export const pairing = { codeMs: 5 * 60000, attempts: 5, deviceMs: 30 * day, devices: 8 };
const digest = value => createHash("sha256").update(value).digest();
const text = value => typeof value === "string" && value.length > 0 && value.length <= 40;

/**
 * Phones the owner has paired on the laptop. Nothing is paired until the owner creates a code there.
 * Only a hash of each device key is stored.
 */
export function weatherDevices(file, now = Date.now) {
  let code;
  function load() {
    let data;
    try { data = JSON.parse(readFileSync(file, "utf8")); }
    catch (error) { if (error.code === "ENOENT") return []; throw Error("Paired device list unreadable"); }
    if (data?.version !== 1 || !Array.isArray(data.devices) || data.devices.length > pairing.devices ||
        data.devices.some(d => typeof d.id !== "string" || !text(d.name) || !/^[a-f0-9]{64}$/.test(d.hash) ||
          !Number.isSafeInteger(d.created) || !Number.isSafeInteger(d.expires) || typeof d.download !== "boolean"))
      throw Error("Paired device list unreadable");
    return data.devices.filter(d => now() < d.expires && now() >= d.created - day);
  }
  function save(devices) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file + ".new", JSON.stringify({ version: 1, devices }), { flush: true, mode: 0o600 });
    renameSync(file + ".new", file);
  }
  return {
    /** The device behind a key, or undefined. A damaged list trusts nobody. */
    find(key) {
      if (typeof key !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(key)) return;
      const hash = digest(key);
      try { return load().find(d => timingSafeEqual(Buffer.from(d.hash, "hex"), hash)); }
      catch { return; }
    },
    list: () => load().map(({ hash: _hash, ...device }) => device),
    start(download) {
      if (load().length >= pairing.devices) return;
      code = { value: String(randomInt(1e8)).padStart(8, "0"), expires: now() + pairing.codeMs, left: pairing.attempts, download };
      return { code: code.value, expires: code.expires };
    },
    cancel() { code = undefined; },
    /** Exchange a code once. Every wrong attempt counts, from any device. */
    pair(value, name, previous) {
      if (!code || now() >= code.expires || typeof value !== "string") return;
      if (!timingSafeEqual(digest(value), digest(code.value))) {
        if (--code.left <= 0) code = undefined;
        return;
      }
      const { download } = code;
      code = undefined;
      // Pairing again replaces this device's earlier permission.
      const devices = load().filter(d => d.id !== previous);
      if (devices.length >= pairing.devices) return;
      const key = randomBytes(32).toString("base64url");
      devices.push({ id: randomUUID(), name: text(name) ? name : "Phone", hash: digest(key).toString("hex"),
        created: now(), expires: now() + pairing.deviceMs, download });
      save(devices);
      return key;
    },
    revoke(id) { save(load().filter(d => d.id !== id)); },
  };
}
