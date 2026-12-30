import "maplibre-gl/dist/maplibre-gl.css";
import "./map.css";
import land from "./land.json";

const el = (id: string) => document.getElementById(id)!;
const host = el("map");
const status = el("status");
const resolution = el("resolution");
const button = (id: string) => el(id) as HTMLButtonElement;
let dispose: (() => void) | undefined;

function fallback() {
  dispose?.();
  dispose = undefined;
  host.replaceChildren();
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "-180 -90 360 180");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", land.flat().map(ring => "M" + ring.map(([x,y]) => x + "," + -y!).join("L") + "Z").join(""));
  path.setAttribute("fill", "#f3efdc");
  path.setAttribute("fill-rule", "evenodd");
  svg.append(path);
  host.append(svg);
  status.textContent = "Interactive map unavailable. Showing a static world outline. Reload to retry.";
  resolution.textContent = "Natural Earth · 1:110m";
  el("zoom").textContent = "";
  el("tools").hidden = el("osm").hidden = true;
  for (const id of ["world","ionian","open"]) button(id).disabled = true;
}

async function start() {
  const { mount } = await import("./viewer.js");
  dispose = mount(host, land, fallback);
}
window.addEventListener("pagehide", () => { dispose?.(); dispose = undefined; });
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
start().catch(fallback);
