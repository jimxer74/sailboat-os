import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Pinned to the v2.38.4 checksums.txt published with the release. */
export const NTFY_VERSION = "2.38.4";

export const NTFY_ASSETS = {
  "win32:x64": {
    name: "ntfy_2.38.4_windows_amd64.zip",
    sha256: "49ff1a154945c7440d8502bc75a1db18ca08151a5a94dd2909a7c69e5508d201",
  },
  "linux:x64": {
    name: "ntfy_2.38.4_linux_amd64.tar.gz",
    sha256: "067d17fda524519d44ed7b416739ee0e91ee6e6f35f1f403d66d0f9b42947ebe",
  },
  "linux:arm64": {
    name: "ntfy_2.38.4_linux_arm64.tar.gz",
    sha256: "1e381f852f231a08e6f989dc9a6c6450017bbc092bf53da4b915a4ee68a354a7",
  },
  "linux:arm": {
    name: "ntfy_2.38.4_linux_armv7.tar.gz",
    sha256: "e60047373dab1332971398b9419441fb83e556c50273a060950d0ac9713e41d7",
  },
};

const RELEASE = `https://github.com/binwiederhier/ntfy/releases/download/v${NTFY_VERSION}`;

export function selectAsset(platform = process.platform, arch = process.arch) {
  const asset = NTFY_ASSETS[`${platform}:${arch}`];
  if (!asset) throw new Error(`No pinned ntfy ${NTFY_VERSION} binary for ${platform} ${arch}.`);
  return asset;
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function ntfyBinaryPath(root, platform = process.platform) {
  return path.join(root, "tools", "ntfy", platform === "win32" ? "ntfy.exe" : "ntfy");
}

export async function fetchNtfy(root, platform = process.platform, arch = process.arch) {
  const asset = selectAsset(platform, arch);
  const destination = ntfyBinaryPath(root, platform);
  mkdirSync(path.dirname(destination), { recursive: true });
  const archiveUrl = `${RELEASE}/${asset.name}`;
  console.log(`Downloading ${archiveUrl}`);
  const response = await fetch(archiveUrl);
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${archiveUrl}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = sha256(bytes);
  if (digest !== asset.sha256) {
    throw new Error(`Checksum mismatch for ${asset.name}.\n  expected ${asset.sha256}\n  got      ${digest}`);
  }
  console.log(`Checksum ok ${digest}`);
  const scratch = mkdtempSync(path.join(tmpdir(), "ntfy-"));
  try {
    const archive = path.join(scratch, asset.name);
    const extracted = path.join(scratch, "out");
    writeFileSync(archive, bytes);
    mkdirSync(extracted);
    const unpack = spawnSync("tar", ["-xf", archive, "-C", extracted], { stdio: "inherit" });
    if (unpack.status !== 0) {
      throw new Error("tar could not unpack the ntfy archive. Windows 10 and later include tar.");
    }
    const binaryName = platform === "win32" ? "ntfy.exe" : "ntfy";
    const found = findBinary(extracted, binaryName);
    if (!found) throw new Error(`Archive did not contain ${binaryName}.`);
    copyFileSync(found, destination);
    if (platform !== "win32") chmodSync(destination, 0o755);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  console.log(`Installed ${destination}`);
  return destination;
}

function findBinary(directory, name) {
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) {
      const nested = findBinary(full, name);
      if (nested) return nested;
    } else if (entry === name) {
      return full;
    }
  }
  return null;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  await fetchNtfy(root);
}
