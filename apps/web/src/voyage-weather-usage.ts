type Plan = {
  kind: "pair" | "refresh" | "window" | "exact";
  points: number; currents: boolean; ensemble: boolean; replay: boolean;
};
type Call = {
  layer: "wind" | "waves" | "currents" | "ensemble" | "replayWind" | "replayWaves";
  status: "ok" | "http" | "limited" | "network" | "timeout" | "cancelled";
};
export type Activity = Plan & {
  id: string; requests: Call[];
  outcome: "cache" | "miss" | "denied" | "failed" | "cancelled" | "retained" | "download";
};
type Row = Omit<Activity, "id"> & { estimated: number; dispatched: number };
export type Usage = {
  now: number; providerUntil: number | null;
  allowances: { window: string; remaining: number }[];
  truncated: boolean; unavailable: boolean;
  recent: ((Row | { outcome: "unknown" }) & { at: number; reserved: number })[];
};

function layerOf(input: RequestInfo | URL): Call["layer"] {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.hostname.startsWith("ensemble-")) return "ensemble";
  if (url.searchParams.get("hourly")?.includes("ocean_current")) return "currents";
  const waves = url.hostname.startsWith("marine-");
  return url.searchParams.get("forecast_days") === "2"
    ? waves ? "replayWaves" : "replayWind" : waves ? "waves" : "wind";
}

// Count fetch attempts and HTTP outcomes independently of forecast validation.
// A sibling request can still be settling when the loader returns.
export class Observation {
  constructor(readonly id: string = crypto.randomUUID()) {}
  plan?: Plan;
  outcome: Activity["outcome"] = "failed";
  private calls: Promise<Call>[] = [];
  async send(request: typeof fetch, input: RequestInfo | URL, init?: RequestInit) {
    const layer = layerOf(input);
    let resolve!: (call: Call) => void;
    this.calls.push(new Promise(done => { resolve = done; }));
    try {
      const response = await request(input, init);
      resolve({ layer, status: response.ok ? "ok" : response.status === 429 ? "limited" : "http" });
      return response;
    } catch (error) {
      const signal = init?.signal;
      resolve({ layer, status: signal?.aborted ?
        signal.reason?.name === "TimeoutError" ? "timeout" : "cancelled" : "network" });
      throw error;
    }
  }
  finish(record: (event: Activity) => Promise<void>, aborted: boolean) {
    const { plan, id, outcome } = this;
    if (!plan) return;
    void Promise.all(this.calls).then(requests =>
      record({ ...plan, id, requests, outcome: aborted ? "cancelled" : outcome })
    ).catch(() => { /* An unmatched reservation remains unknown. */ });
  }
}

async function usagePost(value: string) {
  const response = await fetch("/weather-budget", {
    method: "POST", mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-store",
    headers: { "X-Weather-Units": "0", "X-Weather-Until": "0", "X-Weather-Usage": value },
    signal: AbortSignal.timeout(3000), keepalive: true,
  });
  if (!response.ok) throw Error("Weather activity unavailable");
  return response;
}
export async function recordUsage(event: Activity) {
  await usagePost(JSON.stringify(event));
}
export async function readUsage(): Promise<Usage> {
  return (await usagePost("read")).json();
}
