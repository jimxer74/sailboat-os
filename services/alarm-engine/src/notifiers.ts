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

const UNICODE_DASHES = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D]/g;

/**
 * HTTP header values must be ASCII. The en dash and other non-Latin1
 * characters make fetch throw before the request is sent.
 * The body keeps the original UTF-8 text.
 */
export function asciiTitle(message: string): string {
  const folded = message
    .replace(UNICODE_DASHES, "-")
    .replace(/\u00B0/g, " deg")
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .normalize("NFKD")
    .replace(/\p{M}/gu, "");
  let ascii = "";
  for (const char of folded) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 32 && code <= 126) ascii += char;
    else if (code === 9 || code === 10 || code === 13) ascii += " ";
  }
  const title = ascii.replace(/ {2,}/g, " ").trim();
  return title.length > 0 ? title : "Sailboat alarm";
}

const NETWORK_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "ABORT_ERR",
]);

/** A down uplink stays queued. A header or programming error must not. */
export function isTransientUplinkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (/^ntfy responded \d+/.test(error.message)) return true;
  if (error instanceof TypeError && error.message === "fetch failed") return true;
  const codes = [codeOf(error), codeOf(error.cause)];
  return codes.some((code) => code != null && NETWORK_CODES.has(code));
}

function codeOf(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("code" in value)) return null;
  const code = value.code;
  return typeof code === "string" && code.length > 0 ? code : null;
}

/**
 * ntfy-compatible POST. The body is the full message. Priority 5 is an alarm raise.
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
        Title: asciiTitle(notification.message),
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
      } catch (error) {
        if (isTransientUplinkError(error)) {
          blocked = true;
          remaining.push(item);
          continue;
        }
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[${this.id}] dropped ${item.id}: ${message}`);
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
