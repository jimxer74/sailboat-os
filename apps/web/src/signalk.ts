export type LinkStatus = "live" | "reconnecting";

/** Own-boat values older than this, with the socket still open, are not "live". */
export const OWN_DATA_QUIET_MS = 5_000;

export type LinkLabelInput = {
  apiOnline: boolean;
  signalkConnected: boolean;
  link: LinkStatus;
  now: number;
  /** When the current socket opened. Null while reconnecting. */
  linkOpenedAt: number | null;
  /** When the last own-boat delta arrived on this socket. */
  lastOwnDeltaAt: number | null;
};

export function formatDataAge(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min`;
}

/** Connection loss wins. Otherwise say how long own-boat data has been quiet. */
export function boatBanner(input: {
  apiOnline: boolean;
  link: LinkStatus;
  now: number;
  lastOwnDeltaAt: number | null;
  linkOpenedAt: number | null;
}): string | null {
  if (!input.apiOnline || input.link !== "live") return "Lost connection to boat server";
  const since = input.lastOwnDeltaAt ?? input.linkOpenedAt;
  if (since == null) return null;
  const age = input.now - since;
  if (age <= 5_000) return null;
  return `No boat data for ${formatDataAge(age)}`;
}

export function linkLabel(input: LinkLabelInput): { text: string; className: string } {
  if (!input.apiOnline) return { text: "Alarm service offline", className: "status bad" };
  if (!input.signalkConnected || input.link !== "live") return { text: "Signal K reconnecting", className: "status bad" };
  const since = input.lastOwnDeltaAt ?? input.linkOpenedAt;
  if (since == null || input.now - since > OWN_DATA_QUIET_MS) {
    return { text: "Signal K connected, no boat data", className: "status quiet" };
  }
  return { text: "Signal K live", className: "status live" };
}

/**
 * Signal K 2.38 names our boat `vessels.urn:mrn:signalk:uuid:…` in deltas.
 * The hello `self` may be that full context or the bare urn. Both, plus
 * `vessels.self` and a missing context, are our boat. Anything else is a target.
 */
export function isOwnBoat(context: unknown, self: string | null): boolean {
  if (context == null || typeof context !== "string") return true;
  if (context === "vessels.self") return true;
  if (!self) return false;
  const bare = self.startsWith("vessels.") ? self.slice("vessels.".length) : self;
  return context === self || context === bare || context === `vessels.${bare}`;
}

/** A slow HTTP response must never replace a reading already supplied by the stream. */
export function seedReadings(
  tree: unknown,
  readings: Map<string, { value: unknown; at: number }>,
  now: number,
  staleAfterMs: number,
): void {
  walk(tree, "", (path, record) => {
    if (readings.has(path) || typeof record.timestamp !== "string") return;
    const at = Date.parse(record.timestamp);
    if (!Number.isFinite(at) || at > now || now - at > staleAfterMs) return;
    readings.set(path, { value: record.value, at });
  });
}

function walk(node: unknown, prefix: string, visit: (path: string, record: Record<string, unknown>) => void): void {
  if (!node || typeof node !== "object" || Array.isArray(node)) return;
  const record = node as Record<string, unknown>;
  if ("value" in record && ("timestamp" in record || "$source" in record || "source" in record)) {
    if (prefix) visit(prefix, record);
    return;
  }
  for (const [key, child] of Object.entries(record)) {
    if (key.startsWith("$") || key === "meta") continue;
    walk(child, prefix ? `${prefix}.${key}` : key, visit);
  }
}

type SignalkSocket = {
  addEventListener(type: "open" | "message" | "close", listener: (event: { data?: unknown }) => void): void;
  close(): void;
};

export type ConnectSignalkOptions = {
  url?: string;
  connect?: (url: string) => SignalkSocket;
  schedule?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancel?: (id: ReturnType<typeof setTimeout>) => void;
  /** Hello `self`, raw, so the caller can recognise our boat if a context slips through. */
  onHello?: (self: string) => void;
};

export function connectSignalk(
  onValue: (path: string, value: unknown, context?: string) => void,
  onStatus: (status: LinkStatus) => void,
  options: ConnectSignalkOptions = {},
): () => void {
  let stopped = false;
  let socket: SignalkSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let self: string | null = null;
  const schedule = options.schedule ?? ((fn, ms) => setTimeout(fn, ms));
  const cancel = options.cancel ?? ((id) => clearTimeout(id));

  const open = () => {
    if (stopped) return;
    self = null;
    const loc = (globalThis as { location?: { protocol?: string; host?: string } }).location;
    const protocol = loc?.protocol === "https:" ? "wss" : "ws";
    const url = options.url ?? `${protocol}://${loc?.host ?? "127.0.0.1"}/signalk/v1/stream?subscribe=all`;
    const connect = options.connect ?? ((address: string) => new WebSocket(address));
    socket = connect(url);
    socket.addEventListener("open", () => onStatus("live"));
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      let message: unknown;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!message || typeof message !== "object") return;
      const record = message as { self?: unknown; context?: unknown; updates?: unknown };
      if (typeof record.self === "string" && record.self.length > 0 && !Array.isArray(record.updates)) {
        self = record.self;
        options.onHello?.(record.self);
        return;
      }
      if (typeof record.self === "string" && record.self.length > 0) {
        self = record.self;
        options.onHello?.(record.self);
      }
      if (!Array.isArray(record.updates)) return;
      const vessel = isOwnBoat(record.context, self) ? "vessels.self" : typeof record.context === "string" ? record.context : "vessels.self";
      for (const update of record.updates) {
        if (!update || typeof update !== "object" || !("values" in update)) continue;
        const values = (update as { values?: unknown }).values;
        if (!Array.isArray(values)) continue;
        for (const entry of values) {
          if (!entry || typeof entry !== "object") continue;
          const path = (entry as { path?: unknown }).path;
          if (typeof path !== "string") continue;
          onValue(path, (entry as { value?: unknown }).value, vessel);
        }
      }
    });
    socket.addEventListener("close", () => {
      onStatus("reconnecting");
      if (!stopped) timer = schedule(open, 2000);
    });
  };

  open();
  return () => {
    stopped = true;
    if (timer != null) cancel(timer);
    socket?.close();
  };
}
