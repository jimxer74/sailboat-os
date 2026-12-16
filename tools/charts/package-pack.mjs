#!/usr/bin/env node
/**
 * Shore helper: stamp file digests into a pack manifest, zip it, print catalog fields.
 *
 * Usage:
 *   node tools/charts/package-pack.mjs <pack-dir> [--out <dir>] [--id <id>] [--no-digest]
 *
 * Example (after build-pack.sh):
 *   node tools/charts/package-pack.mjs data/charts/ionian --out dist/chart-publish
 *
 * Then host the zip, copy downloadUrl + sha256 into tools/charts/catalog.json.
 * Nothing here is a navigation chart.
 */
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  rmSync, statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isSafePackId, parseManifest } from "../../scripts/charts-index.mjs";
import { sha256File } from "../../scripts/charts-install.mjs";

const execFileAsync = promisify(execFile);

export function approxMbOf(bytes) {
  return Math.max(1, Math.round(bytes / (1024 * 1024)));
}

/** SHA-256 digests for each manifest tile file. */
export async function computeFileDigests(packDir, files) {
  const sha256 = {};
  for (const [key, file] of Object.entries(files || {})) {
    const full = path.join(packDir, file);
    if (!existsSync(full)) continue;
    sha256[key] = await sha256File(full);
  }
  return sha256;
}

/**
 * Rewrite manifest.json with up-to-date sha256 digests for listed files.
 * Returns the parsed pack (id from folder name).
 */
export async function stampManifestDigests(packDir, idHint) {
  const id = isSafePackId(idHint) ? idHint : null;
  if (!id) throw new Error("Invalid pack id");
  const manifestPath = path.join(packDir, "manifest.json");
  const raw = readFileSync(manifestPath, "utf8");
  const pack = parseManifest(raw, id);
  if (!pack) throw new Error("Invalid manifest.json");
  const sha256 = await computeFileDigests(packDir, pack.files);
  const json = JSON.parse(raw);
  json.sha256 = sha256;
  if (!json.attribution || !/not for navigation/i.test(json.attribution)) {
    const base = typeof json.attribution === "string" ? json.attribution.trim() : "";
    json.attribution = (base ? base.replace(/\.\s*$/, "") + ". " : "") + "Not for navigation.";
  }
  writeFileSync(manifestPath, JSON.stringify(json, null, 2) + "\n");
  return parseManifest(readFileSync(manifestPath, "utf8"), id);
}

export async function zipDirectory(sourceDir, zipPath, run = execFileAsync) {
  mkdirSync(path.dirname(zipPath), { recursive: true });
  if (existsSync(zipPath)) rmSync(zipPath, { force: true });
  if (process.platform === "win32") {
    const ps = [
      "-NoProfile",
      "-Command",
      `Compress-Archive -LiteralPath ${psLiteral(sourceDir)} -DestinationPath ${psLiteral(zipPath)} -Force`,
    ];
    await run("powershell.exe", ps);
  } else {
    await run("zip", ["-rq", zipPath, path.basename(sourceDir)], { cwd: path.dirname(sourceDir) });
  }
}

/**
 * Package a built pack directory into <id>.zip with optional manifest digests.
 */
export async function packageChartPack(packDir, opts = {}) {
  const abs = path.resolve(packDir);
  if (!existsSync(path.join(abs, "manifest.json"))) {
    throw new Error("Pack directory needs manifest.json");
  }
  const id = isSafePackId(opts.id) ? opts.id : path.basename(abs);
  if (!isSafePackId(id)) throw new Error("Invalid pack id");

  let pack = parseManifest(readFileSync(path.join(abs, "manifest.json"), "utf8"), id);
  if (!pack) throw new Error("Invalid manifest.json");

  if (opts.stampDigests !== false) {
    pack = await stampManifestDigests(abs, id);
  }

  const outDir = path.resolve(opts.outDir || path.join(abs, "..", ".publish"));
  mkdirSync(outDir, { recursive: true });
  const zipPath = path.join(outDir, `${id}.zip`);

  const stageRoot = mkdtempSync(path.join(tmpdir(), "chart-pkg-"));
  const staged = path.join(stageRoot, id);
  try {
    cpSync(abs, staged, { recursive: true });
    await (opts.zipFn || zipDirectory)(staged, zipPath);
  } finally {
    rmSync(stageRoot, { recursive: true, force: true });
  }

  const sha256 = await sha256File(zipPath);
  const bytes = statSync(zipPath).size;
  const approxMb = approxMbOf(bytes);
  const catalogSnippet = {
    id,
    name: pack.name,
    bbox: pack.bbox,
    approxMb,
    licence: pack.licence || "Open data — not for navigation",
    attribution: pack.attribution,
    downloadUrl: opts.downloadUrl || `/charts/artifacts/${id}.zip`,
    sha256,
    notes: opts.notes || `Packaged ${new Date().toISOString().slice(0, 10)}. Not for navigation.`,
  };
  const snippetPath = path.join(outDir, `${id}.catalog.json`);
  writeFileSync(snippetPath, JSON.stringify(catalogSnippet, null, 2) + "\n");
  return { id, zipPath, snippetPath, sha256, approxMb, bytes, catalogSnippet, pack };
}

function psLiteral(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function parseArgs(argv) {
  const args = { packDir: "", outDir: "", id: "", stampDigests: true, downloadUrl: "" };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--out") args.outDir = argv[++i] || "";
    else if (a === "--id") args.id = argv[++i] || "";
    else if (a === "--download-url") args.downloadUrl = argv[++i] || "";
    else if (a === "--no-digest") args.stampDigests = false;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (a.startsWith("-")) throw new Error(`Unknown flag ${a}`);
    else rest.push(a);
  }
  args.packDir = rest[0] || "";
  return args;
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args.help || !args.packDir) {
    console.log(`Usage: node tools/charts/package-pack.mjs <pack-dir> [--out dir] [--id id] [--download-url url] [--no-digest]

Stamps optional per-file sha256 into manifest.json, zips the pack as <id>.zip,
and writes <id>.catalog.json fields to merge into tools/charts/catalog.json.

Not for navigation.`);
    process.exit(args.help ? 0 : 2);
  }
  const result = await packageChartPack(args.packDir, {
    outDir: args.outDir || undefined,
    id: args.id || undefined,
    stampDigests: args.stampDigests,
    downloadUrl: args.downloadUrl || undefined,
  });
  console.log(`Packaged ${result.id}`);
  console.log(`  zip:      ${result.zipPath}`);
  console.log(`  sha256:   ${result.sha256}`);
  console.log(`  size:     ${result.approxMb} MB (${result.bytes} bytes)`);
  console.log(`  catalog:  ${result.snippetPath}`);
  console.log("Merge downloadUrl + sha256 into tools/charts/catalog.json after hosting the zip.");
  console.log("Never use for navigation.");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
