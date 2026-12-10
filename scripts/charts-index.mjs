import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Read chart packs from a directory. Each subdirectory with a valid
 * manifest.json is one pack. Missing or broken manifests are skipped.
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
  return { id, name, bbox, maxzoom, layers, attribution, licence, built, files };
}
