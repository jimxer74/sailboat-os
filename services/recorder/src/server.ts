import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { recorderConfigSchema } from "./config.js";
import { exportCsv, exportJsonl, series } from "./export.js";
import type { Recorder } from "./recorder.js";
import { patternRegex } from "./sampler.js";

export const MAX_BUCKETS = 5000;
export const MAX_RAW_ROWS = 50_000;

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

/** Milliseconds since the epoch, or an ISO 8601 time. */
export function parseTime(value: string | null, fallback: number): number | null {
  if (value == null || value === "") return fallback;
  if (/^-?\d+$/.test(value)) return Number(value);
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function readBody(request: IncomingMessage, limit = 65_536): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("Body too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function range(url: URL, now: number, defaultSpanMs: number): { from: number; to: number } | string {
  const to = parseTime(url.searchParams.get("to"), now);
  if (to == null) return "to must be milliseconds or an ISO time";
  const from = parseTime(url.searchParams.get("from"), to - defaultSpanMs);
  if (from == null) return "from must be milliseconds or an ISO time";
  if (!(from < to)) return "from must be before to";
  return { from, to };
}

/** Read-only history API plus the recorder's own config. It never touches the alarm engine. */
export function createRecorderApp(recorder: Recorder): Server {
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const method = request.method ?? "GET";
    try {
      if (method === "GET" && url.pathname === "/api/recorder/status") {
        send(response, 200, recorder.status());
        return;
      }
      if (method === "GET" && url.pathname === "/api/recorder/config") {
        send(response, 200, recorder.config);
        return;
      }
      if (method === "PUT" && url.pathname === "/api/recorder/config") {
        let body: unknown;
        try {
          body = JSON.parse(await readBody(request));
        } catch {
          send(response, 400, { error: "Send the config as JSON." });
          return;
        }
        const parsed = recorderConfigSchema.safeParse(body);
        if (!parsed.success) {
          send(response, 400, { error: "Invalid recorder config", issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) });
          return;
        }
        recorder.reconfigure(parsed.data);
        send(response, 200, recorder.config);
        return;
      }
      if (method === "GET" && url.pathname === "/api/history") {
        const path = url.searchParams.get("path");
        if (!path) {
          send(response, 400, { error: "path is required", paths: recorder.database.knownPaths() });
          return;
        }
        const span = range(url, recorder.now(), 3_600_000);
        if (typeof span === "string") {
          send(response, 400, { error: span });
          return;
        }
        const resolutionText = url.searchParams.get("resolution");
        let resolutionMs: number | null = null;
        if (resolutionText) {
          const seconds = Number(resolutionText);
          if (!Number.isFinite(seconds) || seconds < 1) {
            send(response, 400, { error: "resolution is a number of seconds, at least 1" });
            return;
          }
          resolutionMs = Math.round(seconds * 1000);
          if ((span.to - span.from) / resolutionMs > MAX_BUCKETS) {
            send(response, 400, { error: "At most " + MAX_BUCKETS + " buckets. Use a larger resolution or a shorter range." });
            return;
          }
        }
        const limit = Math.min(MAX_RAW_ROWS, Math.max(1, Number(url.searchParams.get("limit") ?? 5000) || 5000));
        send(response, 200, series(recorder.database, { path, from: span.from, to: span.to, resolutionMs, limit }));
        return;
      }
      if (method === "GET" && url.pathname === "/api/history/export") {
        const span = range(url, recorder.now(), 24 * 3_600_000);
        if (typeof span === "string") {
          send(response, 400, { error: span });
          return;
        }
        const format = url.searchParams.get("format") ?? "jsonl";
        if (format !== "jsonl" && format !== "csv") {
          send(response, 400, { error: "format is jsonl or csv" });
          return;
        }
        const patterns = (url.searchParams.get("paths") ?? "").split(",").map((p) => p.trim()).filter(Boolean);
        const query = { ...span, include: patternRegex(patterns), patterns };
        response.writeHead(200, {
          "content-type": format === "csv" ? "text/csv; charset=utf-8" : "application/x-ndjson; charset=utf-8",
          "content-disposition": "attachment; filename=recorder-" + span.from + "-" + span.to + "." + format,
          "cache-control": "no-store",
        });
        const lines = format === "csv" ? exportCsv(recorder.database, query) : exportJsonl(recorder.database, query);
        for (const line of lines) {
          if (!response.write(line + "\n")) await new Promise((resolve) => response.once("drain", resolve));
        }
        response.end();
        return;
      }
      send(response, 404, { error: "Not found" });
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      send(response, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
}
