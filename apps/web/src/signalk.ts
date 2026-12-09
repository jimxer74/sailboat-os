export type LinkStatus = "live" | "reconnecting";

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
    walk(child, prefix ? `${prefix}.${key}` : key, out);
  }
}

export function connectSignalk(
  onValue: (path: string, value: unknown, context?: string) => void,
  onStatus: (status: LinkStatus) => void,
): () => void {
  let stopped = false;
  let socket: WebSocket | null = null;
  let timer = 0;

  const open = () => {
    if (stopped) return;
    const protocol = location.protocol === "https:" ? "wss" : "ws";
    socket = new WebSocket(`${protocol}://${location.host}/signalk/v1/stream?subscribe=all`);
    socket.addEventListener("open", () => onStatus("live"));
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      let message: unknown;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!message || typeof message !== "object" || !("updates" in message)) return;
      const context = (message as { context?: unknown }).context;
      const vessel = typeof context === "string" ? context : "vessels.self";
      const updates = (message as { updates?: unknown }).updates;
      if (!Array.isArray(updates)) return;
      for (const update of updates) {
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
      if (!stopped) timer = window.setTimeout(open, 2000);
    });
  };

  open();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    socket?.close();
  };
}
