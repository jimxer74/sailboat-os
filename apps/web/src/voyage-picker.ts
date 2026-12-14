import type { Point } from "./ionian-forecast";
import { coastline, coverage, region, type View } from "./voyage-corridor";
import { land } from "./voyage-land";
import { stays } from "./voyage-stays";
import { position } from "./voyage-manoeuvres";

export const places = [
  { name: "Preveza · offshore", ...position(0, 4) },
  { name: "Corfu · offshore", ...position(12, 4) },
  ...stays.map(p => ({ name: p.name + (p.sectors ? " · anchorage" : " · marina"), latitude: p.latitude, longitude: p.longitude })),
];

export function projection(grid?: View & { land: typeof land }) {
  const scale = grid ? 200 / grid.radius : 408;
  const x = (lon: number) => grid ? 205 + (lon - grid.mid.longitude) * grid.scale * scale : (lon - 19.65) * 410 / 1.3;
  const y = (lat: number) => grid ? 202 - (lat - grid.mid.latitude) * scale : 14 + (39.74 - lat) * scale;
  const inverse = (px: number, py: number) => grid ?
    [grid.mid.latitude + (202 - py) / scale, grid.mid.longitude + (px - 205) / scale / grid.scale] :
    [39.74 - (py - 14) / scale, 19.65 + px * 1.3 / 410];
  const source = coverage(grid);
  const shapes = (grid?.land ?? land).map(ring => "M" + ring.map(([lon,lat]) =>
    x(lon).toFixed(2)+","+y(lat).toFixed(2)).join(" ") + "Z").join("");
  const border = source.includes("+") ? `<rect x="${x(region.west)}" y="${y(region.north)}"
    width="${x(region.east) - x(region.west)}" height="${y(region.south) - y(region.north)}"
    fill="none" stroke="var(--muted)" stroke-dasharray="3 5"><title>Ionian detail boundary</title></rect>` : "";
  const coast = `<path d="${shapes}" fill="var(--line)"/>${border}`;
  return { x, y, inverse, coast, source };
}

const labelHit = 27; // SVG units: about 45 px across on a 390 px phone

export type Track = { points: Point[]; at: Point; name: string; selected: boolean };

export function picker(panel: HTMLFieldSetElement, points: () => Point[], pick: (point: Point) => void, active: () => number = () => -1) {
  const svg = panel.querySelector("svg")!;
  const info = panel.querySelector(".map-info")!;
  let map = projection();
  let radius = .49;
  let revision = 0;
  let route: Point[] = [];
  let tracks: Track[] = [];
  let choose: ((index: number) => void) | undefined;
  // A selection redraws the tracks in two steps. Remember which label had focus across both.
  let pendingKeep: string | null = null;
  const focusedOption = () => {
    const focused = svg.ownerDocument?.activeElement;
    return focused && svg.contains(focused) ? focused.closest?.("[data-option]")?.getAttribute("data-option") ?? null : null;
  };
  let problem = -1;
  let suggestions: Point[] = [];
  let drag: { id: number; x: number; y: number } | undefined;
  function draw() {
    const current = active();
    const markers = points().map((p, i, all) => {
      if (!Number.isFinite(p.latitude + p.longitude)) return "";
      const name = !i ? "A" : i === all.length - 1 ? "B" : String(i);
      // The point being set gets a dashed ring and a text tag, so it never relies on colour alone.
      const ring = current === i ? `<circle r="16" class="active-point" fill="none" stroke="var(--text)" stroke-width="2" stroke-dasharray="4 3"/>
        <text y="-21" text-anchor="middle" fill="var(--text)" stroke="var(--bg)" stroke-width="3" paint-order="stroke" font-size="11">Setting ${name}</text>` : "";
      return `<g transform="translate(${map.x(p.longitude)} ${map.y(p.latitude)})">${problem === i ? '<circle r="15" class="point-conflict" fill="none" stroke="var(--warn)" stroke-width="3"/>' : ""}${ring}<circle r="10" fill="var(--sail)"/>
        <text y="4" text-anchor="middle" fill="var(--bg)" font-size="12">${name}</text></g>`;
    });
    const path = route.map(p => map.x(p.longitude) + "," + map.y(p.latitude)).join(" ");
    const track = path && !tracks.length ? `<polyline points="${path}" fill="none" stroke="var(--sail)" stroke-width="2.5"/>` : "";
    // Every shortlisted option is drawn through the corridor positions. The selected one is solid, the rest dashed.
    const line = (t: Track, i: number) => `<polyline data-option="${i}" class="option-track" points="${t.points.map(p => map.x(p.longitude) + "," + map.y(p.latitude)).join(" ")}"
      fill="none" stroke="${t.selected ? "var(--sail)" : "var(--muted)"}" stroke-width="${t.selected ? 3.5 : 2}" ${t.selected ? "" : 'stroke-dasharray="5 5"'}/>`;
    const order = tracks.map((t, i) => i).sort((a, b) => Number(tracks[a].selected) - Number(tracks[b].selected));
    const lines = order.map(i => line(tracks[i], i)).join("");
    const tags = order.map(i => {
      const t = tracks[i];
      return `<g class="track-label" data-option="${i}" tabindex="0" role="button" aria-pressed="${t.selected}" aria-label="${t.name.replace(/"/g, "&quot;")}" transform="translate(${map.x(t.at.longitude)} ${map.y(t.at.latitude)})">
        <circle class="hit" r="${labelHit}" fill="transparent"/><title>${t.name.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</title>
        <rect x="-11" y="-11" width="22" height="22" rx="4" fill="${t.selected ? "var(--sail)" : "var(--bg)"}" stroke="var(--sail)" stroke-width="${t.selected ? 2.5 : 1.5}"/>
        <text y="5" text-anchor="middle" font-size="14" font-weight="700" fill="${t.selected ? "var(--bg)" : "var(--text)"}">${i + 1}</text></g>`;
    }).join("");
    const focused = svg.ownerDocument?.activeElement;
    const keep = (focused && svg.contains(focused) ? focused.closest?.("[data-option]")?.getAttribute("data-option") : null) ?? (tracks.length ? pendingKeep : null);
    if (!svg.firstElementChild) svg.innerHTML = "<g>" + map.coast + "<g></g></g>";
    svg.firstElementChild!.removeAttribute("transform");
    svg.firstElementChild!.lastElementChild!.innerHTML = track + lines + markers.join("") + tags + suggestions.map((p, i) =>
      `<g transform="translate(${map.x(p.longitude)} ${map.y(p.latitude)})">
        <circle r="10" fill="var(--warn)"/><text y="4" text-anchor="middle" fill="var(--bg)" font-size="12">${String.fromCharCode(88 + i)}</text></g>`).join("");
    if (keep != null) svg.querySelector<SVGElement>(`.track-label[data-option="${keep}"]`)?.focus();
    info.textContent = `North up · ${(radius * 120).toFixed(1)} NM across · ${map.source}${map.source.includes("+") ? " · Dashed line marks coverage boundary" : ""}`;

  }
  function fit(grid?: View & { land: typeof land }) {
    revision++;
    map = projection(grid);
    svg.replaceChildren();
    radius = grid?.radius ?? .49;
    draw();
  }
  async function move(latitude: number, longitude: number, size: number) {
    const token = ++revision;
    const mid = { latitude: Math.max(-80, Math.min(80, latitude)), longitude: Math.max(-180, Math.min(180, longitude)) };
    const view = { mid, scale: Math.cos(mid.latitude * Math.PI / 180), radius: Math.max(.003, Math.min(4, size)) };
    try {
      const polygons = await coastline(view);
      if (token === revision) fit({ ...view, land: polygons });
    } catch {
      if (token === revision) { draw(); info.textContent = "Could not load coastline. Previous map retained."; }
    }
  }
  function zoom(factor: number, x = 205, y = 202) {
    const ratio = Math.max(.02, Math.min(4, radius * factor)) / radius;
    const [lat, lon] = map.inverse(x + (205 - x) * ratio, y + (202 - y) * ratio);
    void move(lat, lon, radius * ratio);
  }
  function local(event: MouseEvent) {
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  }
  // Nearest numbered label within its touch area, else the nearest track line within a few units.
  function trackAt(x: number, y: number) {
    let best = -1, near = labelHit;
    tracks.forEach((t, i) => {
      const d = Math.hypot(map.x(t.at.longitude) - x, map.y(t.at.latitude) - y);
      if (d <= near) { best = i; near = d; }
    });
    if (best >= 0) return best;
    near = 8;
    tracks.forEach((t, i) => t.points.slice(1).forEach((q, j) => {
      const a = t.points[j];
      const [ax, ay, bx, by] = [map.x(a.longitude), map.y(a.latitude), map.x(q.longitude), map.y(q.latitude)];
      const len = (bx - ax) ** 2 + (by - ay) ** 2;
      const u = len ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len)) : 0;
      const d = Math.hypot(ax + u * (bx - ax) - x, ay + u * (by - ay) - y);
      if (d < near) { best = i; near = d; }
    }));
    return best;
  }
  const labelOf = (event: Event) => (event.target as Element | null)?.closest?.(".track-label") ?? null;
  svg.addEventListener("keydown", event => {
    const label = labelOf(event);
    if (!label || !choose || ((event as KeyboardEvent).key !== "Enter" && (event as KeyboardEvent).key !== " ")) return;
    event.preventDefault();
    choose(Number(label.getAttribute("data-option")));
  });
  // Assistive technology activates a role=button with a click that has no pointer detail.
  svg.addEventListener("click", event => {
    const label = labelOf(event);
    if (label && choose && !(event as MouseEvent).detail) choose(Number(label.getAttribute("data-option")));
  });
  svg.addEventListener("wheel", event => {
    if (panel.disabled || !event.deltaY) return;
    event.preventDefault();
    const p = local(event);
    zoom(event.deltaY > 0 ? 1.35 : 1 / 1.35, p.x, p.y);
  }, { passive: false });
  svg.addEventListener("pointerdown", event => {
    if (panel.disabled || event.button || drag) return;
    const { x, y } = local(event);
    drag = { id: event.pointerId, x, y };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const p = local(event);
    svg.firstElementChild?.setAttribute("transform", `translate(${p.x - drag.x} ${p.y - drag.y})`);
  });
  svg.addEventListener("lostpointercapture", event => {
    if (event.pointerId === drag?.id) { drag = undefined; draw(); }
  });
  svg.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    const p = local(event);
    const dx = p.x - drag.x, dy = p.y - drag.y;
    drag = undefined;
    if (panel.disabled) { draw(); return; }
    if (Math.hypot(dx, dy) > 4) {
      const [lat, lon] = map.inverse(205 - dx, 202 - dy);
      void move(lat, lon, radius);
    } else {
      const choice = suggestions.find(q => Math.hypot(map.x(q.longitude) - p.x, map.y(q.latitude) - p.y) <= 10);
      if (choice) { pick(choice); return; }
      const hit = trackAt(p.x, p.y);
      if (hit >= 0 && choose) { choose(hit); return; }
      const [latitude, longitude] = map.inverse(p.x, p.y);
      pick({ latitude, longitude });
    }
  });
  panel.querySelector(".zoom-in")!.addEventListener("click", () => zoom(.5));
  panel.querySelector(".zoom-out")!.addEventListener("click", () => zoom(2));
  draw();
  function showPoints() {
    // Fit the entered points and every alternative, not just the selected one.
    const valid = [...points(), ...tracks.flatMap(t => t.points)].filter(p => Math.abs(p.latitude) <= 80 && Math.abs(p.longitude) <= 180);
    if (!valid.length) return fit();
    const center = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
    const lat = center(valid.map(p => p.latitude)), lon = center(valid.map(p => p.longitude));
    const size = Math.max(...valid.map(p => Math.max(Math.abs(p.latitude - lat),
      Math.abs(p.longitude - lon) * Math.cos(lat * Math.PI / 180))));
    void move(lat, lon, size ? size * 1.3 : .08);
  }
  return { draw, fit, showPoints,
    highlight(index = -1, choices: Point[] = [], extent = 1) {
      problem = index;
      suggestions = choices;
      draw();
      if (index >= 0) {
        const p = points()[index];
        void move(p.latitude, p.longitude, extent * 1.35 / 60);
      }
    },
    refreshArea() { const [lat, lon] = map.inverse(205, 202); void move(lat, lon, radius); }, preview(path: Point[]) { pendingKeep = focusedOption() ?? pendingKeep; route = path; tracks = []; choose = undefined; draw(); },
    tracks(list: Track[], select: (index: number) => void) { tracks = list; choose = select; draw(); pendingKeep = null; }, center(p: Point) { void move(p.latitude, p.longitude, .08); } };
}
