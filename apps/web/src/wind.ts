import {
  metersPerSecondToKnots,
  radiansToDegrees,
  trueWindFromApparent,
  wrapDegrees,
} from "./units";

export type SpeedUnit = "kn" | "m/s";
export type DepthUnit = "m" | "ft";
export type DepthReference = "belowTransducer" | "belowSurface";

export type Stamped = { value: unknown; at: number };

export type WindReadings = {
  awa?: Stamped;
  aws?: Stamped;
  twaWater?: Stamped;
  twaGround?: Stamped;
  tws?: Stamped;
  sog?: Stamped;
  stw?: Stamped;
  heading?: Stamped;
  cog?: Stamped;
  depth?: Stamped;
  depthSurface?: Stamped;
};

export type WindModel = {
  now: number;
  staleAfterMs: number;
  speedUnit: SpeedUnit;
  depthUnit: DepthUnit;
  depthReference: DepthReference;
  readings: WindReadings;
};

const history: number[] = [];
let dialReady = false;

export function paintWind(model: WindModel): void {
  ensureDial();
  const fresh = (reading: Stamped | undefined) => freshNumber(reading, model.now, model.staleAfterMs);
  const awa = fresh(model.readings.awa);
  const aws = fresh(model.readings.aws);
  const stw = fresh(model.readings.stw);
  const publishedWater = fresh(model.readings.twaWater);
  const publishedGround = fresh(model.readings.twaGround);
  const publishedSpeed = fresh(model.readings.tws);

  let twa: number | null = null;
  let tws: number | null = null;
  let computed = false;
  if (publishedWater != null && publishedSpeed != null) {
    twa = publishedWater;
    tws = publishedSpeed;
  } else if (publishedGround != null && publishedSpeed != null) {
    twa = publishedGround;
    tws = publishedSpeed;
  } else if (awa != null && aws != null && stw != null) {
    const derived = trueWindFromApparent(awa, aws, stw);
    twa = derived.twaRad;
    tws = derived.twsMps;
    computed = true;
  }

  const heading = fresh(model.readings.heading);
  const cog = fresh(model.readings.cog);
  const sog = fresh(model.readings.sog);
  const depth =
    model.depthReference === "belowSurface" ? fresh(model.readings.depthSurface) : fresh(model.readings.depth);

  setPointer("awa-pointer", awa);
  setPointer("twa-pointer", twa);
  paintTrail(twa);
  const ring = document.getElementById("compass-ring");
  if (ring) {
    if (heading == null) {
      ring.setAttribute("visibility", "hidden");
    } else {
      ring.setAttribute("visibility", "visible");
      ring.setAttribute("transform", `rotate(${-radiansToDegrees(heading)} 120 120)`);
    }
  }

  setReadout("wind-hdg", heading == null ? null : formatCompass(heading), heading == null);
  setReadout("wind-cog", cog == null ? null : formatCompass(cog), cog == null);
  setReadout("wind-aws", formatSpeed(aws, model.speedUnit), aws == null);
  setReadout("wind-tws", formatSpeed(tws, model.speedUnit), tws == null);
  setReadout("wind-sog", formatSpeed(sog, model.speedUnit), sog == null);
  setReadout("wind-stw", formatSpeed(stw, model.speedUnit), stw == null);
  setReadout("wind-depth", formatDepth(depth, model.depthUnit), depth == null);

  const speedName = model.speedUnit === "kn" ? "kn" : "m/s";
  setText("wind-aws-unit", speedName);
  setText("wind-tws-unit", speedName);
  setText("wind-sog-unit", speedName);
  setText("wind-stw-unit", speedName);
  setText("wind-depth-unit", model.depthUnit);
  setText(
    "wind-depth-ref",
    model.depthReference === "belowSurface" ? "below surface" : "below transducer",
  );

  const trueLabel = document.getElementById("legend-true");
  if (trueLabel) trueLabel.textContent = computed ? "True, computed" : "True";
  const hint = document.getElementById("wind-hint");
  if (hint) {
    hint.textContent =
      awa == null && twa == null
        ? "No wind instrument is confirmed on this boat. The dial stays blank until Signal K publishes wind."
        : computed
          ? "True wind is computed from apparent wind and speed through the water."
          : "";
  }

  const summary = document.getElementById("wind-summary");
  if (summary) {
    summary.textContent = [
      `Heading ${heading == null ? "missing" : formatCompass(heading)}.`,
      `Apparent wind ${aws == null ? "missing" : `${formatSpeed(aws, model.speedUnit)} ${speedName}`} from ${awa == null ? "an unknown angle" : formatSigned(awa)}.`,
      `True wind ${tws == null ? "missing" : `${formatSpeed(tws, model.speedUnit)} ${speedName}`}${computed ? ", computed," : ""} from ${twa == null ? "an unknown angle" : formatSigned(twa)}.`,
    ].join(" ");
  }
}

function ensureDial(): void {
  if (dialReady) return;
  const host = document.getElementById("wind-dial");
  if (!host) return;
  host.replaceChildren();
  const svg = svgEl("svg", { viewBox: "0 0 240 240", role: "img", "aria-hidden": "true" });
  svg.append(sector("port"), sector("stbd"));

  const compass = svgEl("g", { id: "compass-ring", visibility: "hidden" });
  for (const mark of [0, 90, 180, 270]) {
    const label = mark === 0 ? "N" : mark === 90 ? "E" : mark === 180 ? "S" : "W";
    compass.append(ringLabel(mark, label));
  }
  svg.append(compass);

  const ticks = svgEl("g", { id: "boat-ticks" });
  for (let deg = 0; deg < 360; deg += 10) {
    const major = deg % 30 === 0;
    const rad = ((deg - 90) * Math.PI) / 180;
    const inner = major ? 78 : 86;
    const outer = 96;
    ticks.append(
      svgEl("line", {
        x1: (120 + inner * Math.cos(rad)).toFixed(2),
        y1: (120 + inner * Math.sin(rad)).toFixed(2),
        x2: (120 + outer * Math.cos(rad)).toFixed(2),
        y2: (120 + outer * Math.sin(rad)).toFixed(2),
        class: major ? "tick major" : "tick",
      }),
    );
    if (major) ticks.append(tickLabel(deg));
  }
  svg.append(ticks);

  svg.append(svgEl("g", { id: "twa-trail" }));
  svg.append(pointer("twa-pointer", "true-pointer", 34));
  svg.append(pointer("awa-pointer", "apparent-pointer", 50));
  svg.append(
    svgEl("polygon", {
      points: "120,18 114,30 126,30",
      class: "lubber",
    }),
  );
  svg.append(
    svgEl("path", {
      d: "M120,108 L128,132 L120,126 L112,132 Z",
      class: "hull",
    }),
  );
  host.append(svg);
  dialReady = true;
}

function paintTrail(twaRad: number | null): void {
  const group = document.getElementById("twa-trail");
  if (!group) return;
  if (twaRad == null) {
    history.length = 0;
    group.replaceChildren();
    return;
  }
  if (twaRad != null) {
    const deg = wrapDegrees(radiansToDegrees(twaRad));
    const last = history[history.length - 1];
    if (last == null || Math.abs(wrapDegrees(deg - last)) > 0.8) history.push(deg);
    if (history.length > 18) history.shift();
  }
  group.replaceChildren();
  history.forEach((deg, index) => {
    const opacity = ((index + 1) / history.length) * 0.45;
    const rad = ((deg - 90) * Math.PI) / 180;
    group.append(
      svgEl("line", {
        x1: "120",
        y1: "120",
        x2: (120 + 70 * Math.cos(rad)).toFixed(2),
        y2: (120 + 70 * Math.sin(rad)).toFixed(2),
        class: "twa-trail",
        "stroke-opacity": opacity.toFixed(2),
      }),
    );
  });
}

function setPointer(id: string, radians: number | null): void {
  const node = document.getElementById(id);
  if (!node) return;
  if (radians == null) {
    node.setAttribute("visibility", "hidden");
    return;
  }
  node.setAttribute("visibility", "visible");
  node.setAttribute("transform", `rotate(${wrapDegrees(radiansToDegrees(radians))} 120 120)`);
}

function sector(side: "port" | "stbd"): SVGPathElement {
  const sweep = side === "port" ? "0" : "1";
  return svgEl("path", {
    d: `M120,120 L120,22 A98,98 0 0,${sweep} 120,218 Z`,
    class: `sector ${side}`,
  });
}

function pointer(id: string, className: string, tipY: number): SVGElement {
  const group = svgEl("g", { id, visibility: "hidden" });
  group.append(
    svgEl("line", { x1: "120", y1: "120", x2: "120", y2: String(tipY), class: className }),
    svgEl("polygon", {
      points: `120,${tipY - 10} 114,${tipY + 2} 126,${tipY + 2}`,
      class: className,
    }),
  );
  return group;
}

function tickLabel(deg: number): SVGTextElement {
  const shown = deg === 0 ? "0" : deg > 180 ? String(360 - deg) : String(deg);
  const rad = (((deg - 90) * Math.PI) / 180);
  const radius = 68;
  const text = svgEl("text", {
    x: (120 + radius * Math.cos(rad)).toFixed(2),
    y: (120 + radius * Math.sin(rad)).toFixed(2),
    class: "tick-label",
  });
  text.textContent = shown;
  return text;
}

function ringLabel(deg: number, label: string): SVGTextElement {
  const rad = ((deg - 90) * Math.PI) / 180;
  const text = svgEl("text", {
    x: (120 + 108 * Math.cos(rad)).toFixed(2),
    y: (120 + 108 * Math.sin(rad)).toFixed(2),
    class: "cardinal",
  });
  text.textContent = label;
  return text;
}

function freshNumber(reading: Stamped | undefined, now: number, staleAfterMs: number): number | null {
  if (!reading || typeof reading.value !== "number" || !Number.isFinite(reading.value)) return null;
  if (now - reading.at > staleAfterMs) return null;
  return reading.value;
}

function formatSpeed(metersPerSecond: number | null, unit: SpeedUnit): string {
  if (metersPerSecond == null) return "--";
  const value = unit === "kn" ? metersPerSecondToKnots(metersPerSecond) : metersPerSecond;
  return value.toFixed(1);
}

function formatDepth(meters: number | null, unit: DepthUnit): string {
  if (meters == null) return "--";
  const value = unit === "ft" ? meters / 0.3048 : meters;
  return value.toFixed(1);
}

function formatCompass(radians: number): string {
  let degrees = Math.round(radiansToDegrees(radians) % 360);
  if (degrees < 0) degrees += 360;
  return `${degrees}°`;
}

function formatSigned(radians: number): string {
  const degrees = Math.round(wrapDegrees(radiansToDegrees(radians)));
  if (degrees > 0) return `+${degrees}°`;
  return `${degrees}°`;
}

function setReadout(id: string, text: string | null, stale: boolean): void {
  const node = document.getElementById(id);
  if (!node) return;
  node.textContent = text ?? "--";
  node.classList.toggle("is-stale", stale || text == null || text === "--");
}

function setText(id: string, text: string): void {
  const node = document.getElementById(id);
  if (node) node.textContent = text;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}
