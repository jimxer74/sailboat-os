import {
  chooseHeaderWind,
  describeCurrent,
  formatHousePercent,
  headerAlarms,
  headerPosition,
  readNumber,
  type Stamp,
} from "./header-status";
import { formatDataAge } from "./signalk";

export type HeaderPaths = {
  position?: string;
  soc?: string;
  current?: string | null;
  awa?: string;
  aws?: string;
  tws?: string;
  stw?: string;
};

export type HeaderPaint = {
  now: number;
  staleAfterMs: number;
  speedUnit: "kn" | "m/s";
  alarms: { severity: string }[];
  readings: Map<string, Stamp>;
  paths: HeaderPaths;
};

export function paintHeader(model: HeaderPaint): void {
  const get = (path: string | null | undefined) => (path ? model.readings.get(path) : undefined);
  const alarms = headerAlarms(model.alarms);
  const alarmButton = document.getElementById("header-alarms");
  const alarmCount = document.getElementById("header-alarm-count");
  if (alarmButton) {
    alarmButton.dataset.active = alarms.active ? "true" : "false";
    const noun = alarms.count === 1 ? "alarm" : "alarms";
    alarmButton.setAttribute("aria-label", alarms.count === 0 ? "No active alarms" : `${alarms.count} active ${noun}`);
  }
  if (alarmCount) alarmCount.textContent = String(alarms.count);

  const socReading = get(model.paths.soc);
  const socFresh = readNumber(socReading, model.now, model.staleAfterMs);
  const socHeld = formatHousePercent(readNumber(socReading, model.now, Number.POSITIVE_INFINITY));
  setField("header-soc", aged(socHeld.text, socFresh == null, socReading, model.now), socFresh == null);

  const currentReading = get(model.paths.current);
  const currentFresh = readNumber(currentReading, model.now, model.staleAfterMs);
  const currentHeld = describeCurrent(readNumber(currentReading, model.now, Number.POSITIVE_INFINITY));
  const currentNode = document.getElementById("header-current");
  setField(
    "header-current",
    aged(currentHeld.direction === "missing" ? "--" : currentHeld.short, currentFresh == null, currentReading, model.now),
    currentFresh == null,
  );
  if (currentNode) {
    currentNode.dataset.direction = currentHeld.direction;
    const house = document.getElementById("header-house");
    const socText = socHeld.text;
    const currentLabel = currentHeld.direction === "missing" ? "current not available" : currentHeld.words;
    house?.setAttribute("aria-label", `House ${socText}, ${currentLabel}`);
  }

  const positionReading = get(model.paths.position);
  const position = headerPosition(positionReading, model.now, model.staleAfterMs);
  const positionHeld = headerPosition(positionReading, model.now, Number.POSITIVE_INFINITY);
  setField("header-position", aged(positionHeld.text, position.stale, positionReading, model.now), position.stale);

  const wind = chooseHeaderWind({
    now: model.now,
    staleAfterMs: model.staleAfterMs,
    speedUnit: model.speedUnit,
    awa: get(model.paths.awa),
    aws: get(model.paths.aws),
    tws: get(model.paths.tws),
    stw: get(model.paths.stw),
  });
  setText("header-wind-speed-label", wind.speedLabel);
  const windHeld = chooseHeaderWind({ ...model, staleAfterMs: Number.POSITIVE_INFINITY, awa: get(model.paths.awa), aws: get(model.paths.aws), tws: get(model.paths.tws), stw: get(model.paths.stw) });
  const windReading = get(model.paths.tws) ?? get(model.paths.aws);
  setField("header-wind-speed", aged(windHeld.speed, wind.stale, windReading, model.now), wind.stale);
  const windChip = document.getElementById("header-wind");
  if (windChip) {
    windChip.dataset.source = wind.source;
    const kind = wind.computed ? "computed true wind" : wind.source === "true" ? "true wind" : "apparent wind";
    windChip.setAttribute("aria-label", `${kind}, ${wind.speedLabel} ${wind.speed}`);
  }
}

function aged(text: string, stale: boolean, reading: Stamp | undefined, now: number): string {
  if (!stale || !reading || text === "--") return text;
  return `${text} · ${formatDataAge(now - reading.at)}`;
}

function setField(id: string, text: string, stale: boolean): void {
  const node = document.getElementById(id);
  if (!node) return;
  node.textContent = text;
  node.classList.toggle("is-stale", stale);
}

function setText(id: string, text: string): void {
  const node = document.getElementById(id);
  if (node) node.textContent = text;
}
