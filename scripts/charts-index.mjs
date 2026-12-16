import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/** Reserved names under the charts directory — never treated as packs. */
export const CHART_RESERVED = new Set(["inbox", "artifacts", ".staging", ".done", ".tmp"]);

export function isSafePackId(id) {
  return typeof id === "string"
    && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id)
    && !CHART_RESERVED.has(id)
    && !id.startsWith(".");
}

/**
 * Read chart packs from a directory. Each subdirectory with a valid
 * manifest.json is one pack. Missing or broken manifests are skipped.
 * Reserved folders (inbox, .staging, .done) are never packs.
 */
export function discoverPacks(root, readDir = readdirSync, readText = (file) => readFileSync(file, "utf8"), isDir = (file) => {
  try {
    return statSync(file).isDirectory();
  } catch {
    return false;
  }
}) {
  let names = [];
  try {
    names = readDir(root);
  } catch {
    return [];
  }
  const packs = [];
  for (const name of names) {
    if (CHART_RESERVED.has(name) || !isSafePackId(name)) continue;
    const dir = path.join(root, name);
    if (!isDir(dir)) continue;
    let raw;
    try {
      raw = readText(path.join(dir, "manifest.json"));
    } catch {
      continue;
    }
    const pack = parseManifest(raw, name);
    if (pack) packs.push(pack);
  }
  packs.sort((a, b) => a.name.localeCompare(b.name));
  return packs;
}

export function parseManifest(raw, id) {
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!json || typeof json !== "object") return null;
  const name = typeof json.name === "string" && json.name.trim() ? json.name.trim() : null;
  const bbox = Array.isArray(json.bbox) && json.bbox.length === 4 && json.bbox.every((n) => typeof n === "number" && Number.isFinite(n)) ? json.bbox : null;
  const maxzoom = Number.isInteger(json.maxzoom) ? json.maxzoom : null;
  const layers = Array.isArray(json.layers) && json.layers.every((layer) => typeof layer === "string") ? json.layers : null;
  const attribution = typeof json.attribution === "string" ? json.attribution : "";
  const built = typeof json.built === "string" ? json.built : "";
  const licence = typeof json.licence === "string" ? json.licence : "";
  if (!name || !bbox || maxzoom == null || !layers) return null;
  const files = {};
  if (json.files && typeof json.files === "object") {
    for (const [key, value] of Object.entries(json.files)) {
      if (typeof value === "string" && value && !value.includes("..") && !value.startsWith("/") && !value.includes("\\")) {
        files[key] = value;
      }
    }
  }
  /** Optional per-layer file digests: { base: "<64 hex>", ... }. */
  const sha256 = {};
  if (json.sha256 && typeof json.sha256 === "object") {
    for (const [key, value] of Object.entries(json.sha256)) {
      const hex = normalizeSha256(value);
      if (hex && files[key]) sha256[key] = hex;
    }
  }
  return { id, name, bbox, maxzoom, layers, attribution, licence, built, files, sha256 };
}

/** Accept bare 64-hex or `sha256:`-prefixed digests. */
export function normalizeSha256(value) {
  if (typeof value !== "string") return "";
  const hex = value.trim().toLowerCase().replace(/^sha256:/, "");
  return /^[0-9a-f]{64}$/.test(hex) ? hex : "";
}
