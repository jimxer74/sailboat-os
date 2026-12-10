/**
 * Parse one HTTP Range header against a file size.
 * Returns null when the header is absent. Returns { unsatisfiable: true }
 * when the header is present but cannot be served.
 */
export function parseByteRange(header, size) {
  if (header == null || header === "") return null;
  if (typeof header !== "string" || !header.toLowerCase().startsWith("bytes=")) return { unsatisfiable: true };
  const spec = header.slice(header.indexOf("=") + 1).split(",")[0].trim();
  const dash = spec.indexOf("-");
  if (dash < 0) return { unsatisfiable: true };
  const startRaw = spec.slice(0, dash);
  const endRaw = spec.slice(dash + 1);
  if (size <= 0) return { unsatisfiable: true };
  if (startRaw === "") {
    const suffix = Number(endRaw);
    if (!Number.isInteger(suffix) || suffix <= 0) return { unsatisfiable: true };
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }
  const start = Number(startRaw);
  if (!Number.isInteger(start) || start < 0 || start >= size) return { unsatisfiable: true };
  const end = endRaw === "" ? size - 1 : Number(endRaw);
  if (!Number.isInteger(end) || end < start) return { unsatisfiable: true };
  return { start, end: Math.min(end, size - 1) };
}
