import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Signal K provider ids that this repository writes. Every other provider belongs to the user. */
export const FAKE_BOAT_ID = "fake-boat";
export const GPS_PROVIDER_ID = "usb-gps";

/**
 * Where the boat data comes from.
 *   simulated (default, also when the variable is unset or empty): the playback feed replays deploy/signalk/hr38.log.
 *   live: nothing is replayed. Signal K keeps whatever data connections the user configured.
 * Anything else throws, so a typo can never leave the stack labelled as live (or simulated) by accident.
 */
export function sourceMode(value) {
  const text = String(value ?? "").trim().toLowerCase();
  if (text === "" || text === "simulated") return "simulated";
  if (text === "live") return "live";
  throw new Error(`SAILBOAT_SOURCE must be "simulated" or "live", not "${String(value).trim()}".`);
}

/**
 * The optional serial GPS from GPS_DEVICE and GPS_BAUD. Returns null when GPS_DEVICE is not set.
 * There is deliberately no default baud rate: units differ (4800 is the NMEA 0183 standard, many
 * u-blox receivers send 9600), and a wrong rate gives garbage instead of an error.
 */
export function gpsFromEnv(env = process.env) {
  const device = String(env.GPS_DEVICE ?? "").trim();
  const baudText = String(env.GPS_BAUD ?? "").trim();
  if (!device) {
    if (baudText) console.warn("GPS_BAUD is set but GPS_DEVICE is not, so no GPS provider is written.");
    return null;
  }
  if (/[\0\r\n]/.test(device)) throw new Error("GPS_DEVICE must be a single device path such as /dev/ttyACM0.");
  if (!baudText) {
    throw new Error(
      `GPS_DEVICE is set (${device}) but GPS_BAUD is not. Find the rate first: see "Find the baud rate" in docs/raspberry-pi-setup.md. ` +
        "Common rates are 4800 and 9600.",
    );
  }
  const baudrate = Number(baudText);
  if (!/^\d+$/.test(baudText) || !Number.isSafeInteger(baudrate) || baudrate < 300 || baudrate > 4_000_000) {
    throw new Error(`GPS_BAUD must be a whole number such as 4800 or 9600, not "${baudText}".`);
  }
  return { device, baudrate };
}

/**
 * A Signal K 2.38 serial NMEA 0183 connection, in the shape the admin UI saves for
 * Connections > Add > NMEA 0183 > Serial. See docs/raspberry-pi-setup.md for the source files.
 */
export function serialGpsProvider({ device, baudrate }) {
  return {
    id: GPS_PROVIDER_ID,
    enabled: true,
    pipeElements: [
      {
        type: "providers/simple",
        options: {
          logging: false,
          type: "NMEA0183",
          subOptions: { type: "serial", device, baudrate },
        },
      },
    ],
  };
}

/**
 * Live mode: take the fake boat out of Signal K's settings.json, keep every other provider exactly as
 * it is, and add or replace the usb-gps provider when a GPS was configured. Returns what it did.
 */
export function writeLiveSettings(configDir, gps = null) {
  mkdirSync(configDir, { recursive: true });
  const file = path.join(configDir, "settings.json");
  let settings = {};
  if (existsSync(file)) {
    try {
      settings = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw new Error(`${file} is not valid JSON. Fix or remove it, then start again. It was not changed.`);
    }
  }
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) settings = {};
  const before = Array.isArray(settings.pipedProviders) ? settings.pipedProviders : [];
  const kept = before.filter((provider) => provider?.id !== FAKE_BOAT_ID);
  const removedFakeBoat = kept.length !== before.length;
  let providers = kept;
  let gpsAction = "none";
  if (gps) {
    const next = serialGpsProvider(gps);
    const index = providers.findIndex((provider) => provider?.id === GPS_PROVIDER_ID);
    gpsAction = index >= 0 ? "replaced" : "added";
    providers = index >= 0 ? providers.map((provider, i) => (i === index ? next : provider)) : [...providers, next];
  }
  settings.pipedProviders = providers;
  if (!settings.interfaces) settings.interfaces = {};
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  return { file, removedFakeBoat, gps: gpsAction, providers: providers.map((provider) => provider?.id) };
}

/**
 * Going back to simulated mode replaces Signal K's connections with the fake boat only. Before that happens,
 * keep a copy of a settings.json that holds real connections, so switching back to live loses nothing.
 * Returns the copy's path, or null when there was nothing worth keeping.
 */
export function keepLiveConnections(configDir) {
  const file = path.join(configDir, "settings.json");
  if (!existsSync(file)) return null;
  let providers;
  try {
    providers = JSON.parse(readFileSync(file, "utf8"))?.pipedProviders;
  } catch {
    return null;
  }
  if (!Array.isArray(providers) || !providers.some((provider) => provider?.id !== FAKE_BOAT_ID)) return null;
  const copy = path.join(configDir, "settings.live-backup.json");
  copyFileSync(file, copy);
  return copy;
}
