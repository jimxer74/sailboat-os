import { createHash } from "node:crypto";
import {
  cpSync, createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isSafePackId, normalizeSha256, parseManifest } from "./charts-index.mjs";

export { CHART_RESERVED, isSafePackId, normalizeSha256 } from "./charts-index.mjs";

const execFileAsync = promisify(execFile);

export function inboxDir(chartsDir) {
  return path.join(chartsDir, "inbox");
}

export function ensureInbox(chartsDir) {
  const dir = inboxDir(chartsDir);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * List pending install candidates in charts/inbox.
 * Folders with manifest.json, or .zip files named for a pack id.
 */
export function listInbox(chartsDir, readDir = readdirSync, isDir = dirExists, isFile = fileExists) {
  const root = inboxDir(chartsDir);
  let names = [];
  try {
    names = readDir(root);
  } catch {
    return [];
  }
  const items = [];
  for (const name of names) {
    if (name.startsWith(".")) continue;
    const full = path.join(root, name);
    if (isDir(full)) {
      const id = isSafePackId(name) ? name : null;
      items.push({ name, kind: "dir", id, path: full });
      continue;
    }
    if (isFile(full) && /\.zip$/i.test(name)) {
      const base = name.replace(/\.zip$/i, "");
      const id = isSafePackId(base) ? base : null;
      items.push({ name, kind: "zip", id, path: full });
    }
  }
  items.sort((a, b) => a.name.localeCompare(b.name));
  return items;
}

/**
 * Validate a pack directory: manifest parses and referenced tile files exist.
 * Returns { ok, pack?, error? }.
 */
export function validatePackDir(dir, idHint, readText = (file) => readFileSync(file, "utf8"), isFile = fileExists) {
  const id = isSafePackId(idHint) ? idHint : null;
  if (!id) return { ok: false, error: "Invalid pack id" };
  let raw;
  try {
    raw = readText(path.join(dir, "manifest.json"));
  } catch {
    return { ok: false, error: "Missing manifest.json" };
  }
  const pack = parseManifest(raw, id);
  if (!pack) return { ok: false, error: "Invalid manifest.json" };
  const files = Object.values(pack.files);
  if (!files.length) return { ok: false, error: "Manifest lists no tile files" };
  for (const file of files) {
    if (!isFile(path.join(dir, file))) {
      return { ok: false, error: `Missing file ${file}` };
    }
  }
  if (!(pack.files.base || pack.files.contours || pack.files.seamarks)) {
    return { ok: false, error: "Pack has no usable layers" };
  }
  return { ok: true, pack };
}

/** SHA-256 hex digest of a file (streaming). */
export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(file);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/**
 * When the manifest lists sha256 digests, verify each referenced file.
 * Missing sha256 map is fine (inbox drops from trusted local media).
 */
export async function verifyPackFileHashes(dir, pack) {
  const digests = pack?.sha256 && typeof pack.sha256 === "object" ? pack.sha256 : null;
  if (!digests || !Object.keys(digests).length) return { ok: true };
  for (const [key, expected] of Object.entries(digests)) {
    const file = pack.files?.[key];
    if (!file) continue;
    const hex = normalizeSha256(expected);
    if (!hex) return { ok: false, error: `Invalid checksum entry for ${key}` };
    const actual = await sha256File(path.join(dir, file));
    if (actual !== hex) {
      return { ok: false, error: `Checksum mismatch for ${file}` };
    }
  }
  return { ok: true };
}

export async function verifyFileSha256(file, expected) {
  const hex = normalizeSha256(expected);
  if (!hex) return { ok: false, error: "Invalid expected checksum" };
  const actual = await sha256File(file);
  if (actual !== hex) return { ok: false, error: "Checksum mismatch for download" };
  return { ok: true, sha256: actual };
}

/**
 * Promote a validated pack directory into chartsDir/<id>.
 * Uses staging then rename so a failed install never leaves a half pack.
 */
export async function promotePackDir(chartsDir, sourceDir, id, { replace = false } = {}) {
  if (!isSafePackId(id)) return { ok: false, error: "Invalid pack id" };
  const check = validatePackDir(sourceDir, id);
  if (!check.ok) return check;
  const hashes = await verifyPackFileHashes(sourceDir, check.pack);
  if (!hashes.ok) return hashes;

  const target = path.join(chartsDir, id);
  if (existsSync(target) && !replace) {
    return { ok: false, error: `Pack "${id}" is already installed` };
  }

  const stagingRoot = path.join(chartsDir, ".staging");
  mkdirSync(stagingRoot, { recursive: true });
  const staging = mkdtempSync(path.join(stagingRoot, `${id}-`));
  try {
    cpSync(sourceDir, staging, { recursive: true });
    const again = validatePackDir(staging, id);
    if (!again.ok) {
      rmSync(staging, { recursive: true, force: true });
      return again;
    }
    const againHashes = await verifyPackFileHashes(staging, again.pack);
    if (!againHashes.ok) {
      rmSync(staging, { recursive: true, force: true });
      return againHashes;
    }
    if (existsSync(target)) {
      const backup = path.join(stagingRoot, `${id}-bak-${Date.now()}`);
      renameSync(target, backup);
      try {
        renameSync(staging, target);
        rmSync(backup, { recursive: true, force: true });
      } catch (error) {
        try { renameSync(backup, target); } catch { /* best effort */ }
        rmSync(staging, { recursive: true, force: true });
        return { ok: false, error: error instanceof Error ? error.message : "Promote failed" };
      }
    } else {
      renameSync(staging, target);
    }
    return { ok: true, pack: check.pack };
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    return { ok: false, error: error instanceof Error ? error.message : "Promote failed" };
  }
}

/** Unpack a zip into a temp dir (Windows Expand-Archive / unix unzip). */
export async function unzipTo(zipPath, destDir, run = execFileAsync) {
  mkdirSync(destDir, { recursive: true });
  if (process.platform === "win32") {
    const ps = [
      "-NoProfile",
      "-Command",
      `Expand-Archive -LiteralPath ${psLiteral(zipPath)} -DestinationPath ${psLiteral(destDir)} -Force`,
    ];
    await run("powershell.exe", ps);
  } else {
    await run("unzip", ["-qo", zipPath, "-d", destDir]);
  }
}

/**
 * Find the pack root inside an extracted zip (manifest at root or single child folder).
 */
export function findPackRoot(extractDir, readDir = readdirSync, isDir = dirExists, isFile = fileExists) {
  if (isFile(path.join(extractDir, "manifest.json"))) return extractDir;
  let names = [];
  try {
    names = readDir(extractDir).filter((n) => !n.startsWith("."));
  } catch {
    return null;
  }
  if (names.length === 1 && isDir(path.join(extractDir, names[0]))) {
    const child = path.join(extractDir, names[0]);
    if (isFile(path.join(child, "manifest.json"))) return child;
  }
  for (const name of names) {
    const child = path.join(extractDir, name);
    if (isDir(child) && isFile(path.join(child, "manifest.json"))) return child;
  }
  return null;
}

/**
 * Install every pending inbox item. Returns { installed, errors, skipped }.
 */
export async function installFromInbox(chartsDir, { replace = false, unzip = unzipTo } = {}) {
  ensureInbox(chartsDir);
  const installed = [];
  const errors = [];
  const skipped = [];

  for (const item of listInbox(chartsDir)) {
    try {
      if (item.kind === "dir") {
        const id = item.id;
        if (!id) {
          errors.push({ name: item.name, error: "Folder name is not a safe pack id" });
          continue;
        }
        const result = await promotePackDir(chartsDir, item.path, id, { replace });
        if (!result.ok) {
          errors.push({ name: item.name, error: result.error });
          continue;
        }
        moveToDone(chartsDir, item.path, item.name);
        installed.push(result.pack);
        continue;
      }

      if (item.kind === "zip") {
        const id = item.id;
        if (!id) {
          errors.push({ name: item.name, error: "Zip name is not a safe pack id" });
          continue;
        }
        const extractRoot = path.join(chartsDir, ".staging", `zip-${id}-${Date.now()}`);
        try {
          await unzip(item.path, extractRoot);
          const packRoot = findPackRoot(extractRoot);
          if (!packRoot) {
            errors.push({ name: item.name, error: "Zip has no manifest.json" });
            continue;
          }
          const result = await promotePackDir(chartsDir, packRoot, id, { replace });
          if (!result.ok) {
            errors.push({ name: item.name, error: result.error });
            continue;
          }
          moveToDone(chartsDir, item.path, item.name);
          installed.push(result.pack);
        } finally {
          rmSync(extractRoot, { recursive: true, force: true });
        }
      }
    } catch (error) {
      errors.push({ name: item.name, error: error instanceof Error ? error.message : "Install failed" });
    }
  }

  if (!installed.length && !errors.length) {
    skipped.push("Inbox is empty");
  }
  return { installed, errors, skipped };
}

/** True for http(s) or same-origin absolute path (/charts/artifacts/…). */
export function isPackDownloadUrl(url) {
  return typeof url === "string" && (/^https?:\/\//i.test(url.trim()) || /^\/charts\/artifacts\/[^/]+$/i.test(url.trim()));
}

/**
 * Resolve catalog downloadUrl to an absolute http(s) URL when needed.
 * Relative `/charts/artifacts/…` entries get `baseOrigin` prepended for fetch.
 */
export function resolvePackDownloadUrl(url, baseOrigin = "") {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) {
    const origin = String(baseOrigin || "").replace(/\/$/, "");
    return origin ? origin + trimmed : trimmed;
  }
  return "";
}

/** Map `/charts/artifacts/<file>` to a path under artifactsDir (no traversal). */
export function artifactPathFromUrl(artifactsDir, url) {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  const match = trimmed.match(/^\/charts\/artifacts\/([^/]+)$/i)
    || trimmed.match(/^https?:\/\/[^/]+\/charts\/artifacts\/([^/]+)$/i);
  if (!match) return null;
  const name = match[1];
  if (!name || name.includes("..") || name.includes("\\")) return null;
  const full = path.join(artifactsDir, name);
  if (!full.startsWith(path.resolve(artifactsDir))) return null;
  return full;
}

export function artifactsDirFor(chartsDir, override = "") {
  return override || path.join(chartsDir, "artifacts");
}

/**
 * Copy a local artifact zip into inbox after optional checksum.
 * Used for same-origin `/charts/artifacts/…` without an HTTP round-trip.
 */
export async function stageArtifactToInbox(
  chartsDir,
  id,
  sourceFile,
  { expectedSha256 = "", onProgress } = {},
) {
  if (!isSafePackId(id)) return { ok: false, error: "Invalid pack id" };
  if (!sourceFile || !existsSync(sourceFile) || !statSync(sourceFile).isFile()) {
    return { ok: false, error: "Artifact file not found" };
  }
  ensureInbox(chartsDir);
  const stagingRoot = path.join(chartsDir, ".staging");
  mkdirSync(stagingRoot, { recursive: true });
  const tempZip = path.join(stagingRoot, `${id}-dl-${Date.now()}.zip`);
  try {
    const size = statSync(sourceFile).size;
    cpSync(sourceFile, tempZip);
    onProgress?.({ received: size, total: size });
    const expect = normalizeSha256(expectedSha256);
    if (expect) {
      const check = await verifyFileSha256(tempZip, expect);
      if (!check.ok) {
        rmSync(tempZip, { force: true });
        return check;
      }
    }
    const dest = path.join(inboxDir(chartsDir), `${id}.zip`);
    if (existsSync(dest)) rmSync(dest, { force: true });
    renameSync(tempZip, dest);
    return { ok: true, inboxFile: dest, sha256: expect || undefined };
  } catch (error) {
    rmSync(tempZip, { force: true });
    return { ok: false, error: error instanceof Error ? error.message : "Artifact stage failed" };
  }
}

/**
 * Download a catalog URL into inbox as <id>.zip.
 * When expectedSha256 is set, the zip must match before it is kept.
 * onProgress({ received, total }) is called as bytes arrive.
 * Prefer `localArtifact` / artifactsDir for same-origin paths.
 */
export async function downloadPackToInbox(
  chartsDir,
  id,
  url,
  {
    fetchImpl = fetch,
    signal,
    expectedSha256 = "",
    onProgress,
    baseOrigin = "",
    artifactsDir = "",
    localArtifact = "",
  } = {},
) {
  if (!isSafePackId(id)) return { ok: false, error: "Invalid pack id" };
  if (!isPackDownloadUrl(url) && !localArtifact) {
    return { ok: false, error: "Pack has no download URL yet" };
  }

  const artifactFile = localArtifact
    || artifactPathFromUrl(artifactsDirFor(chartsDir, artifactsDir), url);
  if (artifactFile) {
    return stageArtifactToInbox(chartsDir, id, artifactFile, { expectedSha256, onProgress });
  }

  const absolute = resolvePackDownloadUrl(url, baseOrigin);
  if (!/^https?:\/\//i.test(absolute)) {
    return { ok: false, error: "Pack has no download URL yet" };
  }

  ensureInbox(chartsDir);
  const stagingRoot = path.join(chartsDir, ".staging");
  mkdirSync(stagingRoot, { recursive: true });
  const tempZip = path.join(stagingRoot, `${id}-dl-${Date.now()}.zip`);
  try {
    const response = await fetchImpl(absolute, { signal, redirect: "follow" });
    if (!response.ok) {
      return { ok: false, error: `Download failed (${response.status})` };
    }
    const totalHeader = Number(response.headers?.get?.("content-length") ?? 0);
    const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : 0;
    if (!response.body) {
      const buf = Buffer.from(await response.arrayBuffer());
      writeFileSync(tempZip, buf);
      onProgress?.({ received: buf.length, total: total || buf.length });
    } else {
      let received = 0;
      const counter = new Transform({
        transform(chunk, _enc, callback) {
          received += chunk.length;
          onProgress?.({ received, total });
          callback(null, chunk);
        },
      });
      await pipeline(response.body, counter, createWriteStream(tempZip));
    }
    const expect = normalizeSha256(expectedSha256);
    if (expect) {
      const check = await verifyFileSha256(tempZip, expect);
      if (!check.ok) {
        rmSync(tempZip, { force: true });
        return check;
      }
    }
    const dest = path.join(inboxDir(chartsDir), `${id}.zip`);
    if (existsSync(dest)) rmSync(dest, { force: true });
    renameSync(tempZip, dest);
    return { ok: true, inboxFile: dest, sha256: expect || undefined };
  } catch (error) {
    rmSync(tempZip, { force: true });
    if (signal?.aborted) return { ok: false, error: "Download cancelled" };
    return { ok: false, error: error instanceof Error ? error.message : "Download failed" };
  }
}

function moveToDone(chartsDir, source, name) {
  const done = path.join(chartsDir, "inbox", ".done");
  mkdirSync(done, { recursive: true });
  const dest = path.join(done, `${Date.now()}-${name}`);
  try {
    renameSync(source, dest);
  } catch {
    try {
      if (statSync(source).isDirectory()) cpSync(source, dest, { recursive: true });
      else {
        const data = readFileSync(source);
        writeFileSync(dest, data);
      }
      rmSync(source, { recursive: true, force: true });
    } catch {
      /* leave in inbox if move fails */
    }
  }
}

function psLiteral(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function dirExists(file) {
  try {
    return statSync(file).isDirectory();
  } catch {
    return false;
  }
}

function fileExists(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}
