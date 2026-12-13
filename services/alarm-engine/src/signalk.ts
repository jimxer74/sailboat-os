import WebSocket from "ws";
import { z } from "zod";
import type { Reading } from "./engine.js";

export type SignalKSnapshot = {
  readings: Record<string, Reading>;
  streamReceivedAt: number | null;
  connected: boolean;
};

const instant = z.string().datetime({ offset: true });

function sourceId(record: Record<string, unknown>): string | undefined {
  const source = record.source;
  const details = source && typeof source === "object" ? source as Record<string, unknown> : {};
  for (const id of [record.$source, source, details.label]) {
    if (typeof id === "string" && id.trim()) return id.trim();
  }
  return undefined;
}

/** One Signal K update can carry several paths with the same source and clock. */
export function updateMetadata(record: Record<string, unknown>, receivedAt: number): Omit<Reading, "value"> {
  const source = sourceId(record);
  const stamp = record.timestamp;
  const base = { source, receivedAt };
  if (stamp == null) return { ...base, timestampStatus: "missing" };
  const parsed = instant.safeParse(stamp);
  const observedAt = parsed.success ? Date.parse(parsed.data) : NaN;
  if (!Number.isFinite(observedAt)) return { ...base, timestampStatus: "invalid" };
  return { ...base, observedAt, timestampStatus: observedAt > receivedAt ? "future" : "present" };
}

/**
 * A leaf in a Signal K full model is `{ value, timestamp, $source }`.
 * Everything else is a path segment.
 */
export function seedSnapshot(
  node: unknown, readings: Record<string, Reading>, now: number,
  maxAgeMs: (path: string) => number, prefix = "",
): void {
  if (!node || typeof node !== "object" || Array.isArray(node)) return;
  const record = node as Record<string, unknown>;
  if ("value" in record && ("timestamp" in record || "$source" in record || "source" in record)) {
    if (!prefix || Object.hasOwn(readings, prefix) || typeof record.timestamp !== "string") return;
    const metadata = updateMetadata(record, now);
    if (metadata.timestampStatus !== "present" || metadata.observedAt == null ||
        now - metadata.observedAt > maxAgeMs(prefix)) return;
    readings[prefix] = { value: record.value, origin: "snapshot", ...metadata };
    return;
  }
  for (const [key, child] of Object.entries(record)) {
    if (key.startsWith("$") || key === "meta") continue;
    const next = prefix ? `${prefix}.${key}` : key;
    seedSnapshot(child, readings, now, maxAgeMs, next);
  }
}

export type SignalKClientOptions = {
  httpBase: string;
  wsUrl: string;
  maxAgeMs: (path: string) => number;
  onUpdate: (snapshot: SignalKSnapshot) => void;
};

/**
 * Subscribes to the boat's Signal K server. Age is measured from when we
 * received the delta, so a replayed log counts as live while sentences are
 * arriving and goes stale when they stop.
 */
export class SignalKClient {
  private readonly readings: Record<string, Reading> = Object.create(null);
  private streamReceivedAt: number | null = null;
  private connected = false;
  private stopped = false;
  private seeded = false;
  private socket: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;

  constructor(private readonly options: SignalKClientOptions) {}

  start(): void {
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.socket?.close();
  }

  snapshot(): SignalKSnapshot {
    return {
      readings: this.readings,
      streamReceivedAt: this.streamReceivedAt,
      connected: this.connected,
    };
  }

  private emit(): void {
    this.options.onUpdate(this.snapshot());
  }

  private connect(): void {
    if (this.stopped) return;
    void this.seedFromRest();

    const socket = new WebSocket(this.options.wsUrl, { handshakeTimeout: 8000 });
    this.socket = socket;
    socket.on("open", () => {
      this.connected = true;
      this.emit();
    });
    socket.on("message", (data) => {
      this.applyDelta(typeof data === "string" ? data : data.toString());
    });
    socket.on("close", () => {
      this.connected = false;
      this.emit();
      this.scheduleReconnect();
    });
    socket.on("error", () => {
      socket.close();
    });
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, 2000);
  }

  private async seedFromRest(): Promise<void> {
    if (this.seeded) return;
    this.seeded = true;
    try {
      const response = await fetch(`${this.options.httpBase}/signalk/v1/api/vessels/self`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        this.seeded = false;
        return;
      }
      const body: unknown = await response.json();
      if (this.stopped) return;
      seedSnapshot(body, this.readings, Date.now(), this.options.maxAgeMs);
    } catch {
      this.seeded = false;
      // The websocket retry covers a server that is still booting.
      return;
    }
    if (this.streamReceivedAt !== null) this.emit();
  }

  private applyDelta(raw: string): void {
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (!message || typeof message !== "object" || !("updates" in message)) return;
    const updates = (message as { updates?: unknown }).updates;
    if (!Array.isArray(updates)) return;
    const now = Date.now();
    let changed = false;
    for (const update of updates) {
      if (!update || typeof update !== "object" || !("values" in update)) continue;
      const values = (update as { values?: unknown }).values;
      if (!Array.isArray(values)) continue;
      const metadata = updateMetadata(update, now);
      for (const entry of values) {
        if (!entry || typeof entry !== "object" || !("value" in entry)) continue;
        const path = (entry as { path?: unknown }).path;
        if (typeof path !== "string" || path.length === 0) continue;
        this.readings[path] = { value: entry.value, origin: "stream", ...metadata };
        changed = true;
      }
    }
    if (!changed) return;
    this.streamReceivedAt = now;
    this.emit();
  }
}
