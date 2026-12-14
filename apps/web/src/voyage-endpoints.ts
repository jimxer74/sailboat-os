import { corridor, type Corridor } from "./voyage-corridor";
import { position } from "./voyage-manoeuvres";
import { land } from "./voyage-land";

export function projection(grid?: Corridor) {
  const scale = grid ? 200 / grid.radius : 408;
  const x = (lon: number) => grid ? 205 + (lon - grid.mid.longitude) * grid.scale * scale : (lon - 19.65) * 410 / 1.3;
  const y = (lat: number) => grid ? 202 - (lat - grid.mid.latitude) * scale : 14 + (39.74 - lat) * scale;
  const inverse = (px: number, py: number) => grid ?
    [grid.mid.latitude + (202 - py) / scale, grid.mid.longitude + (px - 205) / scale / grid.scale] :
    [39.74 - (py - 14) / scale, 19.65 + px * 1.3 / 410];
  const coast = (grid?.land ?? land).map(ring => `<polygon points="${ring.map(([lon,lat]) =>
    x(lon).toFixed(2)+","+y(lat).toFixed(2)).join(" ")}" fill="var(--line)" stroke="var(--muted)" stroke-width=".7"/>`).join("");
  return { x, y, inverse, coast };
}

export function endpointView(doc: Document, invalidate: () => void, apply: (grid?: Corridor) => void) {
  const panel = doc.createElement("fieldset");
  panel.className = "voyage-endpoints";
  panel.innerHTML = `<legend>Passage endpoints</legend>
    <div class="endpoint-pair">${["Departure", "Arrival"].map((label, i) => {
      const p = position(i * 12, 4);
      return `<div><b>${i ? "B" : "A"} · ${label}</b>
        <label>Latitude<input aria-label="${label} latitude" name="lat-${i}" type="number" step="any" value="${p.latitude.toFixed(5)}"></label>
        <label>Longitude<input aria-label="${label} longitude" name="lon-${i}" type="number" step="any" value="${p.longitude.toFixed(5)}"></label></div>`;
    }).join("")}</div>
    <p>Decimal degrees · Use negative values for south and west. Offshore points 1–180 NM apart, up to 80° latitude.</p>
    <details><summary>Pick points on the current map</summary>
      <p>Choose A or B and tap the map. Enter coordinates above and apply to move to a different area.</p>
      <button type="button" aria-pressed="true">A · Departure</button>
      <button type="button" aria-pressed="false">B · Arrival</button>
      <svg viewBox="0 0 410 405" role="img" aria-label="North-up endpoint picker with coarse land outlines"></svg>
    </details>
    <button type="button" class="apply-trip">Plan these points</button>
    <button type="button" class="swap-trip">Swap</button>
    <button type="button" class="demo-trip">Preveza → Corfu demo</button>
    <p role="status"></p>`;
  const inputs = Array.from(panel.querySelectorAll("input"));
  const defaults = inputs.map(el => el.value);
  const status = panel.querySelector("p[role]")!;
  const svg = panel.querySelector("svg")!;
  const buttons = panel.querySelectorAll("details button");
  let map = projection();
  let active = 0;
  function select(index: number) {
    active = index;
    buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
  }
  buttons.forEach((button, i) => button.addEventListener("click", () => select(i)));
  function point(index: number) {
    const value = (i: number) => inputs[i].value.trim() ? Number(inputs[i].value) : NaN;
    return { latitude: value(index * 2), longitude: value(index * 2 + 1) };
  }
  function draw() {
    svg.innerHTML = map.coast + [0, 1].map(i => {
      const p = point(i);
      if (!Number.isFinite(p.latitude + p.longitude)) return "";
      return `<g transform="translate(${map.x(p.longitude)} ${map.y(p.latitude)})"><circle r="10" fill="var(--sail)"/>
        <text y="4" text-anchor="middle" fill="var(--bg)" font-size="12">${i ? "B" : "A"}</text></g>`;
    }).join("");
  }
  function change() {
    invalidate();
    status.textContent = "Points changed. Choose Plan these points to search.";
    draw();
  }
  panel.addEventListener("input", change);
  svg.addEventListener("click", event => {
    const matrix = svg.getScreenCTM();
    if (!matrix || panel.disabled) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    map.inverse(p.x, p.y).forEach((value, i) => inputs[active * 2 + i].value = value.toFixed(5));
    select(1 - active);
    change();
  });
  async function plan() {
    invalidate();
    panel.disabled = true;
    status.textContent = "Checking coastline…";
    try {
      const grid = await corridor(point(0), point(1));
      map = projection(grid);
      draw();
      status.textContent = `${grid.miles.toFixed(1)} NM direct · Search uses mapped land only. See route options below the settings.`;
      apply(grid);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Could not load coastline.";
    } finally { panel.disabled = false; }
  }
  panel.querySelector(".apply-trip")!.addEventListener("click", plan);
  panel.querySelector(".swap-trip")!.addEventListener("click", () => {
    const values = inputs.map(el => el.value);
    inputs.forEach((el, i) => el.value = values[(i + 2) % 4]);
    void plan();
  });
  panel.querySelector(".demo-trip")!.addEventListener("click", () => {
    inputs.forEach((el, i) => el.value = defaults[i]);
    map = projection();
    draw();
    status.textContent = "";
    apply();
  });
  draw();
  return panel;
}
