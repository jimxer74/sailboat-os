import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Notification } from "./runner.js";

export type Notifier = {
  id: string;
  send(notification: Notification): Promise<void>;
};

export class LocalNotifier implements Notifier {
  readonly id = "local";
  readonly inbox: Notification[] = [];

  constructor(private readonly limit = 50) {}

  async send(notification: Notification): Promise<void> {
    this.inbox.unshift(notification);
    if (this.inbox.length > this.limit) this.inbox.length = this.limit;
  }
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number }>;

/**
 * ntfy-compatible POST. The body is the message. Priority 5 is an alarm raise.
 * This is the outward uplink. It is not on the path that decides the alarm.
 */
export class NtfyNotifier implements Notifier {
  readonly id = "ntfy";

  constructor(
    private readonly url: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async send(notification: Notification): Promise<void> {
    const response = await this.fetchImpl(this.url, {
      method: "POST",
      headers: {
        Title: notification.message,
        Priority: notification.kind === "raised" && notification.severity === "alarm" ? "5" : "3",
        Tags: "sailboat",
      },
      body: notification.message,
    });
    if (!response.ok) {
      throw new Error(`ntfy responded ${response.status}`);
    }
  }
}

/** Drop anything older than this, and keep only the newest copy of each alarm. */
export const DEFAULT_QUEUE_MAX_AGE_MS = 120_000;

export function compactNotifications(items: Notification[], nowMs: number, maxAgeMs: number): Notification[] {
  const fresh = items.filter((item) => {
    const at = Date.parse(item.at);
    return Number.isFinite(at) && nowMs - at <= maxAgeMs;
  });
  const newest = new Map<string, Notification>();
  for (const item of fresh) {
    const previous = newest.get(item.id);
    if (!previous || Date.parse(item.at) >= Date.parse(previous.at)) newest.set(item.id, item);
  }
  return fresh.filter((item) => newest.get(item.id) === item);
}

/**
 * Persist first, then try to deliver the whole queue in order.
 * A failed send leaves that item and everything after it on disk.
 * Stale copies are dropped before a send, so a reconnect does not replay them.
 */
export class QueueingNotifier implements Notifier {
  readonly id: string;
  private tail: Promise<void> = Promise.resolve();
  private retry: NodeJS.Timeout | null = null;
  private offlineLogged = false;
  private dropLogged = false;
  private readonly maxAgeMs: number;
  private readonly now: () => number;

  constructor(
    private readonly inner: Notifier,
    private readonly queuePath: string,
    options: { maxAgeMs?: number; now?: () => number } = {},
  ) {
    this.id = `queue:${inner.id}`;
    this.maxAgeMs = options.maxAgeMs ?? DEFAULT_QUEUE_MAX_AGE_MS;
    this.now = options.now ?? Date.now;
  }

  /** Retry the disk queue until the uplink accepts it, including across restarts. */
  startRetry(intervalMs = 5000): void {
    const kick = () => {
      this.tail = this.tail.then(() => this.flush()).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[${this.id}] ${message}`);
      });
    };
    kick();
    this.retry = setInterval(kick, intervalMs);
    this.retry.unref();
  }

  send(notification: Notification): Promise<void> {
    this.tail = this.tail
      .then(() => this.enqueueAndFlush(notification))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[${this.id}] ${message}`);
      });
    return this.tail;
  }

  async pending(): Promise<Notification[]> {
    return readQueue(this.queuePath);
  }

  private async enqueueAndFlush(notification: Notification): Promise<void> {
    await appendQueue(this.queuePath, notification);
    await this.flush();
  }

  private async flush(): Promise<void> {
    const pending = await readQueue(this.queuePath);
    if (pending.length === 0) return;
    const fresh = compactNotifications(pending, this.now(), this.maxAgeMs);
    const dropped = pending.length - fresh.length;
    if (dropped > 0 && !this.dropLogged) {
      console.error(`[${this.id}] dropped ${dropped} stale notification(s); older copies are not sent`);
      this.dropLogged = true;
    }
    if (fresh.length === 0) {
      await writeQueue(this.queuePath, []);
      this.offlineLogged = false;
      return;
    }
    const remaining: Notification[] = [];
    let blocked = false;
    for (const item of fresh) {
      if (blocked) {
        remaining.push(item);
        continue;
      }
      try {
        await this.inner.send(item);
      } catch {
        blocked = true;
        remaining.push(item);
      }
    }
    await writeQueue(this.queuePath, remaining);
    if (blocked) {
      if (!this.offlineLogged) {
        console.error(`[${this.id}] uplink unavailable; ${remaining.length} notification(s) queued`);
        this.offlineLogged = true;
      }
      return;
    }
    this.offlineLogged = false;
    this.dropLogged = false;
  }
}

export function fanout(notifiers: Notifier[]): Notifier {
  return {
    id: "fanout",
    async send(notification) {
      await Promise.all(
        notifiers.map(async (notifier) => {
          try {
            await notifier.send(notification);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[${notifier.id}] ${message}`);
          }
        }),
      );
    },
  };
}

async function readQueue(path: string): Promise<Notification[]> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
  const items: Notification[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    items.push(JSON.parse(line) as Notification);
  }
  return items;
}

async function appendQueue(path: string, notification: Notification): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(notification)}\n`, "utf8");
}

async function writeQueue(path: string, notifications: Notification[]): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const body = notifications.map((item) => JSON.stringify(item)).join("\n");
  const next = body.length > 0 ? `${body}\n` : "";
  const temporary = `${path}.tmp`;
  await writeFile(temporary, next, "utf8");
  await rename(temporary, path);
}

function isNotFound(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}
