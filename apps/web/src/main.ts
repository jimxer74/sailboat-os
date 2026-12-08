import { registerSW } from "virtual:pwa-register";
import { connectSignalk, flattenSignalk, type LinkStatus } from "./signalk";

registerSW({ immediate: true });

type Severity = "warning" | "alarm";

type Alarm = {
  id: string;
  severity: Severity;
  message: string;
  acknowledged: boolean;
};

type Anchor = {
  set: boolean;
  latitude: number | null;
  longitude: number | null;
  rodeOut_m: number | null;
  distance_m: number | null;
  radius_m: number | null;
  dragging: boolean;
  gpsFresh: boolean;
};

type Notice = { kind: string; message: string; at: string };

type BoatState = {
  boat: { name: string; builder: string; model: string; year: number };
  simulated: boolean;
  signalkConnected: boolean;
  paths: {
    position: string;
    depth: string;
    houseSoc: string;
    starterVoltage: string;
  };
  maxRode_m: number | null;
  swingTolerance_m: number;
  thresholds: {
    houseWarn: number;
    houseAlarm: number;
    starterWarnV: number;
    starterAlarmV: number;
  };
  alarms: Alarm[];
  anchor: Anchor;
  notifications: Notice[];
};

type View = "now" | "alarms" | "anchor";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Missing #app");

const live = new Map<string, unknown>();
let boat: BoatState | null = null;
let view: View = "now";
let link: LinkStatus = "reconnecting";
let apiOnline = false;
let rodeTouched = false;
let anchorError = "";
let lastAlarmKey = "";
let lastNoticeKey = "";

app.innerHTML = `
  <header>
    <div>
      <p class="eyebrow">Sailboat OS</p>
      <h1 id="boat-name">Connecting</h1>
    </div>
    <p id="link-status" class="status">Looking for the boat</p>
  </header>
  <p id="sim-banner" class="banner" hidden></p>
  <p class="safety">Watch only. This app does not steer, start the engine, or run pumps.</p>
  <main>
    <section id="view-now">
      <div class="grid">
        <article>
          <h2>Latitude</h2>
          <p id="lat" class="value">—</p>
        </article>
        <article>
          <h2>Longitude</h2>
          <p id="lon" class="value">—</p>
        </article>
        <article class="wide">
          <h2>Depth</h2>
          <p id="depth" class="value large">—</p>
          <p class="unit">Below the transducer</p>
        </article>
        <article class="wide">
          <h2>House battery</h2>
          <p id="soc" class="value large">—</p>
          <div class="bar" aria-hidden="true"><div id="soc-bar"></div></div>
        </article>
        <article class="wide">
          <h2>Starter battery</h2>
          <p id="starter" class="value large">—</p>
          <p class="unit">Volts</p>
        </article>
      </div>
    </section>
    <section id="view-alarms" hidden>
      <div id="alarm-list"></div>
      <h2>Recent</h2>
      <ul id="recent" class="recent"></ul>
    </section>
    <section id="view-anchor" hidden>
      <article class="panel">
        <h2>Anchor watch</h2>
        <p id="anchor-summary" class="value">No watch set</p>
        <dl>
          <dt>Distance</dt><dd id="anchor-distance">—</dd>
          <dt>Radius</dt><dd id="anchor-radius">—</dd>
          <dt>Drop</dt><dd id="anchor-drop">—</dd>
        </dl>
        <form id="anchor-form">
          <label>Rode out, meters
            <input id="rode" name="rode" inputmode="decimal" min="1" step="0.5" value="30" required />
          </label>
          <button class="action" id="set-anchor" type="submit">Set anchor watch</button>
        </form>
        <button class="action secondary" id="clear-anchor" type="button">Clear watch</button>
        <p id="anchor-error" class="error" role="alert"></p>
        <p class="hint">The circle is the horizontal reach of the rode at the current depth, plus swing room. Setting a watch records the drop. It does not deploy the anchor.</p>
      </article>
    </section>
  </main>
  <nav>
    <button type="button" data-view="now" aria-current="page">Now</button>
    <button type="button" data-view="alarms">Alarms <span id="alarm-count" class="badge" hidden>0</span></button>
    <button type="button" data-view="anchor">Anchor</button>
  </nav>
`;

const byId = <T extends HTMLElement>(id: string) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
};

app.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const nav = target.closest<HTMLButtonElement>("nav button[data-view]");
  if (nav?.dataset.view === "now" || nav?.dataset.view === "alarms" || nav?.dataset.view === "anchor") {
    view = nav.dataset.view;
    paintView();
    return;
  }
  const ack = target.closest<HTMLButtonElement>("button[data-ack]");
  if (ack?.dataset.ack) void acknowledge(ack.dataset.ack);
});

byId<HTMLFormElement>("anchor-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void setAnchor();
});
byId<HTMLButtonElement>("clear-anchor").addEventListener("click", () => {
  void clearAnchor();
});
byId<HTMLInputElement>("rode").addEventListener("input", () => {
  rodeTouched = true;
});

function paintView(): void {
  for (const name of ["now", "alarms", "anchor"] as const) {
    byId<HTMLElement>(`view-${name}`).hidden = view !== name;
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("#app nav button[data-view]")) {
    if (button.dataset.view === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function paintInstruments(): void {
  const paths = boat?.paths;
  const position = paths ? asPosition(live.get(paths.position)) : null;
  byId("lat").textContent = position ? formatCoord(position.latitude, true) : "—";
  byId("lon").textContent = position ? formatCoord(position.longitude, false) : "—";

  const depth = paths ? asNumber(live.get(paths.depth)) : null;
  byId("depth").textContent = depth == null ? "—" : `${formatNumber(depth, 1)} m`;

  const soc = paths ? asRatio(live.get(paths.houseSoc)) : null;
  const socNode = byId("soc");
  const socBar = byId("soc-bar");
  if (soc == null) {
    socNode.textContent = "—";
    socNode.className = "value large";
    socBar.style.width = "0";
    socBar.className = "";
  } else {
    const level = levelFor(soc, boat?.thresholds.houseAlarm ?? 0.2, boat?.thresholds.houseWarn ?? 0.3);
    socNode.textContent = formatPercent(soc);
    socNode.className = `value large ${level}`;
    socBar.style.width = `${Math.round(soc * 100)}%`;
    socBar.className = level === "ok" ? "" : level;
  }

  const starter = paths ? asNumber(live.get(paths.starterVoltage)) : null;
  const starterNode = byId("starter");
  if (starter == null) {
    starterNode.textContent = "—";
    starterNode.className = "value large";
  } else {
    const low = boat?.thresholds.starterAlarmV ?? 12.1;
    const warn = boat?.thresholds.starterWarnV ?? 12.4;
    const level = starter < low ? "alarm" : starter < warn ? "warn" : "ok";
    starterNode.textContent = `${formatNumber(starter, 2)} V`;
    starterNode.className = `value large ${level}`;
  }
}

function paintStatus(): void {
  const status = byId("link-status");
  if (!apiOnline) {
    status.textContent = "Alarm service offline";
    status.className = "status bad";
  } else if (!boat?.signalkConnected || link !== "live") {
    status.textContent = "Signal K reconnecting";
    status.className = "status bad";
  } else {
    status.textContent = "Signal K live";
    status.className = "status live";
  }
  if (boat) {
    byId("boat-name").textContent = `${boat.boat.builder} ${boat.boat.model}`;
  }
  const banner = byId("sim-banner");
  if (boat?.simulated) {
    banner.hidden = false;
    banner.textContent = "Simulated data. This is the fake boat, not a live fix.";
  } else {
    banner.hidden = true;
  }
}

function paintAlarms(): void {
  const alarms = boat?.alarms ?? [];
  const key = JSON.stringify(alarms);
  const list = byId("alarm-list");
  if (key !== lastAlarmKey) {
    lastAlarmKey = key;
    list.replaceChildren();
    if (alarms.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "No active alarms.";
      list.append(empty);
    }
    for (const alarm of alarms) {
      const card = document.createElement("article");
      card.className = `alarm ${alarm.severity}${alarm.acknowledged ? " acked" : ""}`;
      const meta = document.createElement("p");
      meta.className = "meta";
      meta.textContent = `${alarm.severity}${alarm.acknowledged ? " · acknowledged" : ""}`;
      const message = document.createElement("p");
      message.textContent = alarm.message;
      card.append(meta, message);
      if (!alarm.acknowledged) {
        const button = document.createElement("button");
        button.className = "action secondary";
        button.type = "button";
        button.dataset.ack = alarm.id;
        button.textContent = "Acknowledge";
        card.append(button);
      }
      list.append(card);
    }
  }
  const badge = byId("alarm-count");
  const unacked = alarms.filter((alarm) => !alarm.acknowledged).length;
  badge.hidden = unacked === 0;
  badge.textContent = String(unacked);

  const notices = boat?.notifications ?? [];
  const noticeKey = JSON.stringify(notices);
  if (noticeKey !== lastNoticeKey) {
    lastNoticeKey = noticeKey;
    const recent = byId("recent");
    recent.replaceChildren();
    if (notices.length === 0) {
      const item = document.createElement("li");
      item.textContent = "Nothing sent yet.";
      recent.append(item);
    }
    for (const notice of notices) {
      const item = document.createElement("li");
      const when = document.createElement("time");
      when.dateTime = notice.at;
      when.textContent = formatTime(notice.at);
      item.append(when, document.createTextNode(notice.message));
      recent.append(item);
    }
  }
}

function paintAnchor(): void {
  const anchor = boat?.anchor;
  const summary = byId("anchor-summary");
  if (!anchor?.set) {
    summary.textContent = "No watch set";
    summary.className = "value";
  } else if (!anchor.gpsFresh) {
    summary.textContent = "Waiting for GPS";
    summary.className = "value";
  } else if (anchor.dragging) {
    summary.textContent = "Dragging";
    summary.className = "value dragging";
  } else {
    summary.textContent = "Holding";
    summary.className = "value holding";
  }
  byId("anchor-distance").textContent =
    anchor?.distance_m == null ? "—" : `${formatNumber(anchor.distance_m, 0)} m`;
  byId("anchor-radius").textContent =
    anchor?.radius_m == null ? "—" : `${formatNumber(anchor.radius_m, 0)} m`;
  byId("anchor-drop").textContent =
    anchor?.set && anchor.latitude != null && anchor.longitude != null
      ? `${formatCoord(anchor.latitude, true)}  ${formatCoord(anchor.longitude, false)}`
      : "—";
  const rode = byId<HTMLInputElement>("rode");
  if (!rodeTouched && anchor?.rodeOut_m && document.activeElement !== rode) {
    const next = String(anchor.rodeOut_m);
    if (rode.value !== next) rode.value = next;
  }
  if (boat?.maxRode_m) rode.max = String(boat.maxRode_m);
  byId("anchor-error").textContent = anchorError;
  const tolerance = boat?.swingTolerance_m;
  const hint = document.querySelector("#view-anchor .hint");
  if (hint && tolerance != null) {
    hint.textContent = `The circle is the horizontal reach of the rode at the current depth, plus ${formatNumber(tolerance, 0)} m for swing and GPS wander. Setting a watch records the drop. It does not deploy the anchor.`;
  }
}

function paint(): void {
  paintStatus();
  paintInstruments();
  paintAlarms();
  paintAnchor();
}

async function refreshState(): Promise<void> {
  try {
    const response = await fetch("/api/state");
    if (!response.ok) throw new Error(`state ${response.status}`);
    boat = (await response.json()) as BoatState;
    apiOnline = true;
  } catch {
    apiOnline = false;
  }
  paint();
}

async function acknowledge(id: string): Promise<void> {
  anchorError = "";
  const response = await fetch(`/api/alarms/${encodeURIComponent(id)}/acknowledge`, { method: "POST" });
  if (!response.ok) {
    anchorError = "Could not acknowledge that alarm.";
  }
  await refreshState();
}

async function setAnchor(): Promise<void> {
  anchorError = "";
  const paths = boat?.paths;
  const position = paths ? asPosition(live.get(paths.position)) : null;
  if (!position) {
    anchorError = "No GPS fix to mark as the drop.";
    paintAnchor();
    return;
  }
  const rodeOut = Number(byId<HTMLInputElement>("rode").value);
  if (!Number.isFinite(rodeOut) || rodeOut <= 0) {
    anchorError = "Enter how much rode is out, in meters.";
    paintAnchor();
    return;
  }
  const response = await fetch("/api/anchor", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      latitude: position.latitude,
      longitude: position.longitude,
      rodeOut_m: rodeOut,
    }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    anchorError = body?.error ?? "Could not set the anchor watch.";
  }
  await refreshState();
}

async function clearAnchor(): Promise<void> {
  anchorError = "";
  const response = await fetch("/api/anchor", { method: "DELETE" });
  if (!response.ok) anchorError = "Could not clear the watch.";
  await refreshState();
}

function applyTree(tree: unknown): void {
  for (const [path, value] of Object.entries(flattenSignalk(tree))) live.set(path, value);
  paintInstruments();
}

async function seedSignalk(): Promise<void> {
  try {
    const response = await fetch("/signalk/v1/api/vessels/self");
    if (!response.ok) return;
    applyTree(await response.json());
  } catch {
    // The stream will fill values in once Signal K is up.
  }
}

function listenForState(): void {
  const source = new EventSource("/api/events");
  source.addEventListener("state", (event) => {
    if (!(event instanceof MessageEvent)) return;
    try {
      boat = JSON.parse(event.data) as BoatState;
      apiOnline = true;
      paint();
    } catch {
      apiOnline = false;
      paintStatus();
    }
  });
  source.onerror = () => {
    apiOnline = false;
    paintStatus();
  };
}

void refreshState();
void seedSignalk();
listenForState();
connectSignalk(
  (path, value) => {
    live.set(path, value);
    paintInstruments();
  },
  (status) => {
    link = status;
    paintStatus();
  },
);
setInterval(() => {
  if (!apiOnline) void refreshState();
}, 5000);
paintView();

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asRatio(value: unknown): number | null {
  const number = asNumber(value);
  if (number == null) return null;
  if (number >= 0 && number <= 1) return number;
  if (number > 1 && number <= 100) return number / 100;
  return null;
}

function asPosition(value: unknown): { latitude: number; longitude: number } | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { latitude?: unknown; longitude?: unknown };
  if (typeof record.latitude !== "number" || typeof record.longitude !== "number") return null;
  return { latitude: record.latitude, longitude: record.longitude };
}

function levelFor(value: number, alarm: number, warn: number): "ok" | "warn" | "alarm" {
  if (value < alarm) return "alarm";
  if (value < warn) return "warn";
  return "ok";
}

function formatNumber(value: number, digits: number): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function formatPercent(ratio: number): string {
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(ratio * 100)}%`;
}

function formatCoord(degrees: number, latitude: boolean): string {
  const hemisphere = latitude ? (degrees >= 0 ? "N" : "S") : degrees >= 0 ? "E" : "W";
  return `${formatNumber(Math.abs(degrees), 5)}° ${hemisphere}`;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" }).format(date);
}
