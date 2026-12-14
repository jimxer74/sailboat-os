import WebSocket from "ws";
import type { LiveReading } from "./sampler.js";

function sourceId(record: Record<string, unknown>): string | undefined {
  const source = record.source;
  const details = source && typeof source === "object" ? (source as Record<string, unknown>) : {};
  for (const id of [record.$source, source, details.label]) {
    if (typeof id === "string" && id.trim()) return id.trim();
  }
  return undefined;
}

function observedAt(stamp: unknown): number | null {
  if (typeof stamp !== "string") return null;
  const ms = Date.parse(stamp);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Apply one Signal K delta message to the readings. Only our own vessel is kept. Values are stored
 * as delivered (SI). Exported for tests.
 */
export function applyDelta(readings: Map<string, LiveReading>, message: unknown, self: string | null, now: number): number {
  if (!message || typeof message !== "object") return 0;
  const record = message as { context?: unknown; updates?: unknown };
  if (!Array.isArray(record.updates)) return 0;
  const context = record.context;
  if (typeof context === "string" && context !== "vessels.self" && self && context !== self && "vessels." + self !== context) return 0;
  let applied = 0;
  for (const update of record.updates) {
    if (!update || typeof update !== "object") continue;
    const values = (update as { values?: unknown }).values;
    if (!Array.isArray(values)) continue;
    const source = sourceId(update as Record<string, unknown>);
    const observed = observedAt((update as { timestamp?: unknown }).timestamp);
    for (const entry of values) {
      if (!entry || typeof entry !== "object" || !("value" in entry)) continue;
      const path = (entry as { path?: unknown }).path;
      if (typeof path !== "string" || !path) continue;
      readings.set(path, { value: (entry as { value: unknown }).value, source, observedAt: observed, receivedAt: now });
      applied++;
    }
  }
  return applied;
}

export type RecorderClientOptions = { wsUrl: string; now?: () => number };

/**
 * The recorder's own Signal K connection. It shares nothing with the alarm engine's connection, and
 * the alarm engine never reads from it.
 */
export class RecorderSignalK {
  readonly readings = new Map<string, LiveReading>();
  connected = false;
  lastMessageAt: number | null = null;
  private socket: WebSocket | null = null;
  private self: string | null = null;
  private paths: string[] = [];
  private stopped = true;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly options: RecorderClientOptions) {}

  private now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  start(paths: readonly string[]): void {
    this.paths = [...paths];
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.socket?.close();
    this.socket = null;
    this.connected = false;
  }

  private connect(): void {
    if (this.stopped) return;
    const socket = new WebSocket(this.options.wsUrl, { handshakeTimeout: 8000 });
    this.socket = socket;
    socket.on("open", () => {
      this.connected = true;
      socket.send(JSON.stringify({
        context: "vessels.self",
        subscribe: this.paths.map((path) => ({ path, policy: "instant" })),
      }));
    });
    socket.on("message", (data) => {
      let message: unknown;
      try {
        message = JSON.parse(typeof data === "string" ? data : data.toString());
      } catch {
        return;
      }
      if (message && typeof message === "object" && !("updates" in message)) {
        const self = (message as { self?: unknown }).self;
        if (typeof self === "string" && self.trim()) this.self = self.trim();
        return;
      }
      const now = this.now();
      if (applyDelta(this.readings, message, this.self, now) > 0) this.lastMessageAt = now;
    });
    socket.on("close", () => {
      this.connected = false;
      if (this.socket === socket) this.socket = null;
      if (!this.stopped && !this.timer) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.connect();
        }, 2000);
      }
    });
    socket.on("error", () => socket.close());
  }
}
