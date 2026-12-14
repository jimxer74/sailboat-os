import { corridor, type Corridor } from "./voyage-corridor";
import type { Point } from "./ionian-forecast";
import { position } from "./voyage-manoeuvres";
import { picker, places } from "./voyage-picker";
export { projection } from "./voyage-picker";

export function endpointView(doc: Document, invalidate: () => void, apply: (grid?: Corridor) => void) {
  const panel = doc.createElement("fieldset");
  panel.className = "voyage-endpoints";
  panel.innerHTML = `<legend>Passage endpoints</legend>
    <div class="endpoint-pair"></div>
    <button class="add-via" type="button">+ Add waypoint</button>
    <p>Decimal degrees · Negative south and west. Allow 1 NM between points and 180 NM total, within 80° latitude.</p>
    <details><summary>Search places or pick points on the map</summary>
      <p>Choose the point to set. Drag to pan, zoom with the buttons or mouse wheel, and tap to place a point.</p>
      <div class="pick-target"></div>
      <label>Offline places<input class="place-search" type="search" placeholder="Search Preveza or Corfu stays"></label>
      <div class="place-list"></div>
      <p>Stay locations are approximate. If the coarse map shows land, choose a separate offshore point for review.</p>
      <button type="button" class="zoom-in" aria-label="Zoom in">+</button>
      <button type="button" class="zoom-out" aria-label="Zoom out">−</button>
      <button type="button" class="map-reset">Show passage</button>
      <p class="map-info"></p>
      <svg viewBox="0 0 410 405" role="img" aria-label="North-up endpoint picker with coarse land outlines"></svg>
    </details>
    <button type="button" class="apply-trip">Plan these points</button>
    <button type="button" class="swap-trip">Swap</button>
    <button type="button" class="demo-trip">Preveza → Corfu demo</button>
    <p role="status"></p>`;
  const inputs = panel.querySelector(".endpoint-pair")!;
  const targets = panel.querySelector(".pick-target")!;
  const add = panel.querySelector<HTMLButtonElement>(".add-via")!;
  const status = panel.querySelector("p[role]")!;
  const defaults = [position(0, 4), position(12, 4)];
  let active = 1;
  function read() {
    return Array.from(inputs.children, row => {
      const [lat, lon] = row.querySelectorAll("input");
      return { latitude: lat.value.trim() ? Number(lat.value) : NaN, longitude: lon.value.trim() ? Number(lon.value) : NaN };
    });
  }
  function select(index: number) {
    active = index;
    targets.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === active)));
  }
  function populate(points: Point[], focus: number) {
    targets.replaceChildren();
    inputs.replaceChildren();
    points.forEach((point, i) => {
      const end = i === points.length - 1;
      const label = !i ? "Departure" : end ? "Arrival" : "Waypoint " + i;
      const id = !i ? 0 : end ? 1 : i + 1;
      const name = !i ? "A · Departure" : end ? "B · Arrival" : label;
      const row = doc.createElement("div");
      row.innerHTML = `<b>${name}</b>
        <label>Latitude<input aria-label="${label} latitude" name="lat-${id}" type="number" step="any"></label>
        <label>Longitude<input aria-label="${label} longitude" name="lon-${id}" type="number" step="any"></label>`;
      const [lat, lon] = row.querySelectorAll("input");
      lat.value = Number.isFinite(point.latitude) ? String(+point.latitude.toFixed(7)) : "";
      lon.value = Number.isFinite(point.longitude) ? String(+point.longitude.toFixed(7)) : "";
      if (i && !end) {
        const remove = doc.createElement("button");
        remove.type = "button";
        remove.textContent = "Remove " + label.toLowerCase();
        remove.addEventListener("click", () => {
          populate(read().filter((_, j) => i !== j), points.length - 2);
          change();
        });
        row.append(remove);
      }
      inputs.append(row);
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = name;
      button.addEventListener("click", () => select(i));
      targets.append(button);
    });
    add.disabled = points.length >= 4;
    select(focus);
  }
  populate(defaults, 1);
  const map = picker(panel, read, p => {
    const [lat, lon] = inputs.children[active].querySelectorAll("input");
    lat.value = p.latitude.toFixed(5);
    lon.value = p.longitude.toFixed(5);
    change();
  });
  function change() {
    invalidate();
    status.textContent = "Points changed. Choose Plan these points to search.";
    map.draw();
  }
  inputs.addEventListener("input", change);
  add.addEventListener("click", () => {
    const points = read();
    points.splice(-1, 0, { latitude: NaN, longitude: NaN });
    populate(points, points.length - 2);
    change();
  });
  const search = panel.querySelector<HTMLInputElement>(".place-search")!;
  function matches() {
    const list = panel.querySelector(".place-list")!;
    list.replaceChildren();
    const term = search.value.toLowerCase().trim();
    for (const place of places.filter((p, i) => (p.name + (i >= 2 ? " Corfu" : "")).toLowerCase().includes(term))) {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = place.name;
      button.addEventListener("click", () => {
        const points = read();
        points[active] = place;
        populate(points, active);
        map.center(place);
        change();
      });
      list.append(button);
    }
    if (!list.childElementCount) list.textContent = "No local match. Enter coordinates or use the map.";
  }
  search.addEventListener("input", matches);
  matches();
  panel.querySelector(".map-reset")!.addEventListener("click", map.showPoints);
  async function plan() {
    invalidate();
    panel.disabled = true;
    status.textContent = "Checking coastline…";
    try {
      const points = read();
      const grid = await corridor(points[0], points.at(-1)!, points.slice(1, -1));
      map.fit(grid);
      status.textContent = `${grid.miles.toFixed(1)} NM ${grid.stops.length ? "via waypoints" : "direct"} · Coarse land check only. See route options below the settings.`;
      apply(grid);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Could not load coastline.";
    } finally { panel.disabled = false; }
  }
  panel.querySelector(".apply-trip")!.addEventListener("click", plan);
  panel.querySelector(".swap-trip")!.addEventListener("click", () => {
    const reversed = read().reverse();
    populate(reversed, reversed.length - 1);
    map.draw();
    void plan();
  });
  panel.querySelector(".demo-trip")!.addEventListener("click", () => {
    populate(defaults, 1);
    map.fit();
    status.textContent = "";
    apply();
  });
  return panel;
}
