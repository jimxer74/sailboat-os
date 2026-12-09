import {
  chooseHeaderWind,
  formatCourse,
  formatHousePercent,
  formatVolts,
  headerAlarms,
  headerPosition,
  readNumber,
  type Stamp,
} from "./header-status";

export type HeaderPaths = {
  position?: string;
  soc?: string;
  voltage?: string | null;
  awa?: string;
  aws?: string;
  twaWater?: string;
  twaGround?: string;
  tws?: string;
  stw?: string;
  cog?: string;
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
    alarmButton.dataset.severity = alarms.severity;
    alarmButton.setAttribute("aria-label", alarms.count === 0 ? "No active alarms" : `${alarms.count} active alarms`);
  }
  if (alarmCount) alarmCount.textContent = String(alarms.count);

  const soc = formatHousePercent(readNumber(get(model.paths.soc), model.now, model.staleAfterMs));
  setField("header-soc", soc.text, soc.stale);
  const voltsNode = document.getElementById("header-volts");
  if (voltsNode) {
    const hasVoltage = Boolean(model.paths.voltage);
    voltsNode.hidden = !hasVoltage;
    if (hasVoltage) {
      const volts = formatVolts(readNumber(get(model.paths.voltage), model.now, model.staleAfterMs));
      voltsNode.textContent = volts.text;
      voltsNode.classList.toggle("is-stale", volts.stale);
    }
  }

  const position = headerPosition(get(model.paths.position), model.now, model.staleAfterMs);
  setField("header-position", position.text, position.stale);

  const wind = chooseHeaderWind({
    now: model.now,
    staleAfterMs: model.staleAfterMs,
    speedUnit: model.speedUnit,
    awa: get(model.paths.awa),
    aws: get(model.paths.aws),
    twaWater: get(model.paths.twaWater),
    twaGround: get(model.paths.twaGround),
    tws: get(model.paths.tws),
    stw: get(model.paths.stw),
  });
  setText("header-wind-speed-label", wind.speedLabel);
  setText("header-wind-angle-label", wind.angleLabel);
  setField("header-wind-speed", wind.speed, wind.staleSpeed);
  setField("header-wind-angle", wind.angle, wind.staleAngle);
  const note = document.getElementById("header-wind-note");
  if (note) note.hidden = !wind.computed;
  const windChip = document.getElementById("header-wind");
  if (windChip) {
    windChip.dataset.source = wind.source;
    const kind = wind.computed ? "computed true wind" : wind.source === "true" ? "true wind" : "apparent wind";
    windChip.setAttribute("aria-label", `${kind}, ${wind.speedLabel} ${wind.speed}, ${wind.angleLabel} ${wind.angle}`);
  }

  const course = formatCourse(readNumber(get(model.paths.cog), model.now, model.staleAfterMs));
  setField("header-cog", course.text, course.stale);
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
