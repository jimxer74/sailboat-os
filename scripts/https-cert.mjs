import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lanAddresses } from "./lan-urls.mjs";

/**
 * OpenSSL config for a local CA and a server certificate.
 * The server name list must include every address the phone will open.
 */
export function sanConfig({ dns, ips }) {
  const names = [...dns.map((name) => `DNS:${name}`), ...ips.map((ip) => `IP:${ip}`)];
  return [
    "[req]",
    "distinguished_name=req_distinguished_name",
    "x509_extensions=v3_ca",
    "prompt=no",
    "[req_distinguished_name]",
    "[v3_ca]",
    "basicConstraints=critical,CA:TRUE",
    "keyUsage=critical,keyCertSign,cRLSign",
    "subjectKeyIdentifier=hash",
    "[v3_req]",
    "basicConstraints=CA:FALSE",
    "keyUsage=critical,digitalSignature,keyEncipherment",
    "extendedKeyUsage=serverAuth",
    `subjectAltName=${names.join(",")}`,
    "",
  ].join("\n");
}

export const DEFAULT_OPENSSL_CANDIDATES = [
  "openssl",
  "C:\\Program Files\\Git\\usr\\bin\\openssl.exe",
  "C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe",
];

/** True only when `candidate version` exits 0. A name on PATH is not enough. */
export function opensslRuns(candidate, spawn = spawnSync) {
  const result = spawn(candidate, ["version"], { encoding: "utf8", stdio: "ignore", windowsHide: true });
  return result.status === 0;
}

/**
 * The first candidate whose `openssl version` succeeds.
 * `OPENSSL` is tried first, then PATH, then Git for Windows.
 */
export function opensslBinary(options = {}) {
  const spawn = options.spawn ?? spawnSync;
  const envValue = "envValue" in options ? options.envValue : process.env.OPENSSL;
  const candidates = options.candidates ?? DEFAULT_OPENSSL_CANDIDATES;
  const list = [];
  if (envValue) list.push(envValue);
  for (const candidate of candidates) {
    if (!list.includes(candidate)) list.push(candidate);
  }
  for (const candidate of list) {
    if (opensslRuns(candidate, spawn)) return candidate;
  }
  return null;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  createLocalCerts(root);
}

export function createLocalCerts(root) {
  const openssl = opensslBinary();
  if (!openssl) {
    console.error("openssl was not found. Git for Windows includes it at");
    console.error("  C:\\Program Files\\Git\\usr\\bin\\openssl.exe");
    console.error("Put that directory on PATH, or set OPENSSL to the executable.");
    process.exit(1);
  }
  const dir = path.join(root, "data", "tls");
  mkdirSync(dir, { recursive: true });
  const dns = ["localhost", hostname()];
  const ips = ["127.0.0.1", ...lanAddresses()];
  const config = path.join(dir, "openssl.cnf");
  writeFileSync(config, sanConfig({ dns, ips }));
  const caKey = path.join(dir, "ca.key");
  const caCert = path.join(dir, "ca.crt");
  const serverKey = path.join(dir, "server.key");
  const serverCsr = path.join(dir, "server.csr");
  const serverCert = path.join(dir, "server.crt");
  run(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", caKey, "-out", caCert, "-days", "3650", "-subj", "/CN=Sailboat OS local CA", "-extensions", "v3_ca", "-config", config]);
  run(openssl, ["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", serverKey, "-out", serverCsr, "-subj", `/CN=${hostname()}`, "-config", config]);
  run(openssl, ["x509", "-req", "-in", serverCsr, "-CA", caCert, "-CAkey", caKey, "-CAcreateserial", "-out", serverCert, "-days", "825", "-sha256", "-extensions", "v3_req", "-extfile", config]);
  console.log(`CA:     ${caCert}`);
  console.log(`Server: ${serverCert}`);
  console.log(`Names:  ${[...dns, ...ips].join(", ")}`);
  console.log("Restart Sailboat OS. The phone downloads the CA from http://<pc>:8080/sailboat-ca.crt");
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
