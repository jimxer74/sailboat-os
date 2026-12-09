import path from "node:path";

/**
 * Map a URL path onto a file inside `distRoot`.
 * `..` and absolute escapes are rejected so a request cannot leave the build.
 */
export function staticFile(distRoot, urlPathname) {
  const pathname = urlPathname.split("?")[0].split("#")[0];
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const parts = [];
  for (const part of decoded.split(/[/\\]/)) {
    if (!part || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  const file = parts.length === 0 ? path.join(distRoot, "index.html") : path.join(distRoot, ...parts);
  const relative = path.relative(distRoot, file);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return file;
}
