import WebSocket from "ws";
import type { Reading } from "./engine.js";

export type SignalKSnapshot = {
  readings: Record<string, Reading>;
  streamReceivedAt: number | null;
  connected: boolean;
};

/**
 * A leaf in a Signal K full model is `{ value, timestamp, $source }`.
 * Everything else is a path segment.
 */
export function flattenSignalk(node: unknown, prefix = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  walk(node, prefix, out);
  return out;
}

function walk(node: unknown, prefix: string, out: Record<string, unknown>): void {
  if (!node || typeof node !== "object" || Array.isArray(node)) return;
  const record = node as Record<string, unknown>;
  if ("value" in record && ("timestamp" in record || "$source" in record || "source" in record)) {
    if (prefix) out[prefix] = record.value;
    return;
  }
  for (const [key, child] of Object.entries(record)) {
    if (key.startsWith("$") || key === "meta") continue;
    const next = prefix ? `${prefix}.${key}` : key;
    walk(child, next, out);
  }
}

export type SignalKClientOptions = {
  httpBase: string;
  wsUrl: string;
  onUpdate: (snapshot: SignalKSnapshot) => void;
};

/**
 * Subscribes to the boat's Signal K server. Age is measured from when we
 * received the delta, so a replayed log counts as live while sentences are
 * arriving and goes stale when they stop.
 */
export class SignalKClient {
  private readonly readings: Record<string, Reading> = {};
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

  private async connect(): Promise<void> {
    if (this.stopped) return;
    await this.seedFromRest();
    if (this.stopped) return;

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
    try {
      const response = await fetch(`${this.options.httpBase}/signalk/v1/api/vessels/self`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return;
      const body: unknown = await response.json();
      const now = Date.now();
      for (const [path, value] of Object.entries(flattenSignalk(body))) {
        this.readings[path] = { value, receivedAt: now };
      }
      this.streamReceivedAt = now;
      this.seeded = true;
      this.emit();
    } catch {
      // The websocket retry covers a server that is still booting.
    }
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
      for (const entry of values) {
        if (!entry || typeof entry !== "object") continue;
        const path = (entry as { path?: unknown }).path;
        if (typeof path !== "string" || path.length === 0) continue;
        this.readings[path] = { value: (entry as { value?: unknown }).value, receivedAt: now };
        changed = true;
      }
    }
    if (!changed) return;
    this.streamReceivedAt = now;
    this.emit();
  }
}
