import "../src/styles.css";
import "../src/voyage.css";
import "../src/voyage-wizard.css";
import "./preview.css";
import { renderVoyageWizardMapLibre } from "../src/voyage-wizard-ml-view";
import { coastline } from "../src/voyage-corridor";
import { previewWeather } from "./weather";

declare const __PREVIEW_SHA__: string;
const app = document.querySelector<HTMLElement>("#app")!;
document.querySelector("#revision")!.textContent = __PREVIEW_SHA__.slice(0, 12);

async function start() {
  if (location.origin !== "http://127.0.0.1:19491" || navigator.serviceWorker?.controller ||
      (await navigator.serviceWorker?.getRegistrations())?.length || (await caches.keys()).length)
    throw Error("Unexpected origin or worker storage");
  const note = document.createElement("p");
  note.className = "preview-info";
  note.setAttribute("role", "status");
  note.textContent = "Local coastline only · No chart packs. Use the public example for weather.";
  const consent = document.createElement("label");
  consent.className = "preview-consent";
  consent.innerHTML = '<input type="checkbox" autocomplete="off"> Allow one real forecast download for the public Ionian example when calculating. ' +
    'Sends 21 public positions to Open-Meteo. Requires approved private use. Leave unchecked to reuse matching saved weather. ' +
    'One attempt per Preview profile, including failures.';
  const check = consent.querySelector("input")!;
  check.checked = false;
  const credit = document.createElement("div");
  credit.className = "preview-info";
  credit.innerHTML = 'Five-day forecast · Derived from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> / DWD ICON Global, GWAM, optional ICON-EU ensemble and Marine currents · ' +
    '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. ' +
    'No gusts. Coastal currents are approximate. Unknown conditions cannot establish safe passage.';
  let deadline = 0;
  let timer: number | undefined;
  function expire() {
    if (!deadline || Date.now() < deadline) return;
    deadline = 0;
    wizard.resultsStep.cancel();
    note.textContent = "The saved forecast expired. Weather results cleared.";
  }
  document.addEventListener("visibilitychange", expire);
  window.addEventListener("pageshow", expire);
  const wizard = renderVoyageWizardMapLibre(document, {
    previewWeather: previewWeather({
      storage: localStorage, locks: navigator.locks, now: Date.now, request: fetch.bind(window),
      consent() {
        const requested = check.checked && navigator.onLine;
        check.checked = false;
        return requested;
      },
      note(text, expiresAt) {
        clearTimeout(timer);
        deadline = expiresAt ?? 0;
        if (deadline) timer = window.setTimeout(expire, Math.max(0, deadline - Date.now()));
        note.textContent = text;
      },
    }),
    async attachPacks(map) {
      const rings = await coastline({ mid: { latitude: 39, longitude: 19.8 }, radius: 1.5, scale: .78 });
      map.addSource("preview-land", { type: "geojson", data: { type: "FeatureCollection",
        features: rings.filter(r => r.length >= 3).map(r => ({
          type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...r, r[0]]] },
        })) } });
      map.addLayer({ id: "preview-land", type: "fill", source: "preview-land", paint: { "fill-color": "#55746a" } });
      return { packs: [], usable: [], attached: [], note: "Local coastline only" };
    },
  });
  const preset = document.createElement("button");
  preset.type = "button";
  preset.textContent = "Load Ionian example";
  preset.addEventListener("click", async () => {
    if (wizard.list.points.length) {
      note.textContent = "Clear the existing route before loading the example.";
      return;
    }
    wizard.addPoint({ latitude: 38.3, longitude: 18.9 });
    wizard.addPoint({ latitude: 38.65, longitude: 19.1 });
    await wizard.createRoute();
  });
  wizard.querySelector(".wz-step1")!.prepend(preset);
  wizard.addEventListener("click", event => {
    if ((event.target as Element).closest(".wz-back, .wz-back3")) check.checked = false;
  });
  wizard.querySelector(".wz-next2")!.parentElement!.before(consent);
  app.replaceChildren(note, wizard, credit);
  wizard.remount();
}
start().catch(() => { app.textContent = "Preview could not establish isolated storage or start the planner. Close the window and use a clean Preview profile."; });
