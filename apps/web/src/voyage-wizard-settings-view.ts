import { defaultSettings, describeSettings, engineSupport, instantOf, instantToLocal, isZone, MIN_SAILING_BOUNDS, nextFullHour, utcText, validateSettings, zoneLabel,
  type Errors, type Mode, type Settings, type SupportKey, type TimeKind } from "./voyage-wizard-settings";

export type SettingsDeps = { now: () => number; deviceZone: () => string };
export const defaultSettingsDeps = (): SettingsDeps => ({
  now: () => Date.now(),
  deviceZone: () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } },
});

const chip = (key: SupportKey) => {
  const row = engineSupport[key];
  return row.short ? '<p class="wz-support-chip" data-status="' + row.status + '" data-key="' + key + '"><span class="wz-chip-mark">' + (row.status === "missing" ? "Needs engine support (requested)" : "Partly supported") + "</span> " + row.short.replace(/^Needs engine support \(requested\): /, "") + "</p>" : "";
};

/** Sets a select's value. Real browsers have a setter. The test DOM does not, so mark the option instead. */
function pick(select: HTMLSelectElement, value: string) {
  try { select.value = value; } catch { for (const o of Array.from(select.options)) { if (o.value === value) o.setAttribute("selected", ""); else o.removeAttribute("selected"); } }
}

const modeLabel: Record<Mode, string> = { motor: "Motoring", sail: "Sailing", fallback: "Sailing with motoring fallback" };

/** Step 2: date and weather settings. It only collects and stores settings. It never downloads a forecast or runs the planner. */
export function renderSettingsStep(doc: Document, deps: SettingsDeps = defaultSettingsDeps()) {
  const device = isZone(deps.deviceZone()) ? deps.deviceZone() : "UTC";
  let settings: Settings = defaultSettings(deps.now(), device);
  let timeEdited = false;
  let touched = { time: false, speed: false };
  const listeners: (() => void)[] = [];

  const root = doc.createElement("section");
  root.className = "wz-step wz-step2";
  root.setAttribute("data-step", "2");
  root.setAttribute("aria-labelledby", "wz-s2-title");
  const zones = device === "UTC" ? ["UTC"] : [device, "UTC"];
  root.innerHTML =
    '<h2 id="wz-s2-title" class="wz-step-title" tabindex="-1">Date and weather</h2>' +
    '<p class="wz-recap"></p>' +
    '<fieldset class="wz-group wz-when"><legend>When</legend>' +
      '<div class="wz-seg" role="radiogroup" aria-label="What the time means">' +
        '<label><input type="radio" name="wz-kind" value="depart"><span>Depart at</span></label>' +
        '<label><input type="radio" name="wz-kind" value="arrive"><span>Arrive by</span></label></div>' +
      '<label class="wz-field"><span class="wz-time-label"></span><input type="datetime-local" name="wz-time" step="60" aria-describedby="wz-time-help wz-time-error"></label>' +
      '<label class="wz-field"><span>Time zone</span><select name="wz-zone">' + zones.map(z => '<option value="' + z + '">' + z + "</option>").join("") + "</select></label>" +
      '<p class="wz-utc" id="wz-time-help"></p>' +
      '<p class="wz-error" id="wz-time-error" role="alert" hidden></p>' +
      '<p class="wz-default-note"></p><div class="wz-time-chips"></div>' +
    "</fieldset>" +
    '<fieldset class="wz-group wz-weather"><legend>Weather</legend>' +
      '<label class="wz-check wz-switch"><input type="checkbox" name="wz-weather"><span>Use weather routing</span></label>' + chip("weather") +
      '<div class="wz-weather-opts" hidden>' +
        '<label class="wz-check"><input type="checkbox" name="wz-ensemble"><span>Wind ensemble</span></label><p class="wz-hint2">Compares 40 forecast members on the candidate routes.</p>' +
        '<label class="wz-check"><input type="checkbox" name="wz-currents"><span>Ocean currents</span></label><p class="wz-hint2">Adds surface currents to the speed over ground.</p>' +
        '<label class="wz-check"><input type="checkbox" name="wz-turns"><span>Include tacks and gybes</span></label><p class="wz-hint2">Only when sailing. Each tack and gybe costs time.</p>' +
        '<p class="wz-kept">Choices here are kept if you switch weather routing off.</p>' +
      "</div>" +
      '<p class="wz-nofetch">Nothing is downloaded here. A forecast is only fetched when you ask for it in a later step.</p>' +
    "</fieldset>" +
    '<fieldset class="wz-group wz-mode"><legend>How you travel</legend>' +
      '<div class="wz-modes" role="radiogroup" aria-label="Propulsion">' + (["motor", "sail", "fallback"] as Mode[]).map(m =>
        '<label class="wz-radio"><input type="radio" name="wz-mode" value="' + m + '"><span>' + modeLabel[m] + "</span></label>").join("") + "</div>" +
      '<div class="wz-mode-chips"></div>' +
      '<div class="wz-minspeed" hidden><label class="wz-field"><span>Minimum sailing speed (kn)</span>' +
        '<input type="number" name="wz-minspeed" inputmode="decimal" min="' + MIN_SAILING_BOUNDS.min + '" max="' + MIN_SAILING_BOUNDS.max + '" step="0.1" placeholder="required" aria-describedby="wz-speed-help wz-speed-error"></label>' +
        '<p class="wz-hint2" id="wz-speed-help">The engine is used when the sailing speed would be below this. No default: enter your own value, ' + MIN_SAILING_BOUNDS.min + " to " + MIN_SAILING_BOUNDS.max + " kn.</p>" +
        '<p class="wz-error" id="wz-speed-error" role="alert" hidden></p>' + chip("minSpeed") + "</div>" +
      '<p class="wz-mode-why"></p>' +
    "</fieldset>" +
    '<p class="wz-saved" role="status"></p>' +
    '<details class="wz-support"><summary>What the engine supports today</summary><table><thead><tr><th>Option</th><th>Engine</th><th>Name in the engine</th></tr></thead><tbody>' +
      (Object.values(engineSupport)).map(r => "<tr><td>" + r.option + '</td><td class="wz-st-' + r.status + '">' + { supported: "Supported", partial: "Partly", missing: "Missing, requested" }[r.status] + "</td><td>" + r.engine + "</td></tr>").join("") +
    "</tbody></table></details>";

  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const time = $<HTMLInputElement>('[name="wz-time"]'), zone = $<HTMLSelectElement>('[name="wz-zone"]');
  const weather = $<HTMLInputElement>('[name="wz-weather"]'), ensemble = $<HTMLInputElement>('[name="wz-ensemble"]');
  const currents = $<HTMLInputElement>('[name="wz-currents"]'), turns = $<HTMLInputElement>('[name="wz-turns"]');
  const speed = $<HTMLInputElement>('[name="wz-minspeed"]');
  const kinds = Array.from(root.querySelectorAll<HTMLInputElement>('[name="wz-kind"]'));
  const modes = Array.from(root.querySelectorAll<HTMLInputElement>('[name="wz-mode"]'));
  const timeError = $("#wz-time-error"), speedError = $("#wz-speed-error");

  const show = (el: HTMLElement, text: string | undefined) => { el.hidden = !text; el.textContent = text ?? ""; };
  function errors(): Errors { return validateSettings(settings, deps.now()); }

  function paint() {
    const kind: TimeKind = settings.timeKind;
    kinds.forEach(k => { k.checked = k.value === kind; });
    modes.forEach(m => { m.checked = m.value === settings.mode; });
    $(".wz-time-label").textContent = kind === "depart" ? "Departure date and time" : "Arrival date and time";
    if (time.value !== settings.local) time.value = settings.local;
    if (zone.value !== settings.zone) pick(zone, settings.zone);
    weather.checked = settings.weather; ensemble.checked = settings.ensemble; currents.checked = settings.currents; turns.checked = settings.turns;
    if (speed.value !== settings.minSailingKn) speed.value = settings.minSailingKn;
    $(".wz-weather-opts").hidden = !settings.weather;
    $(".wz-minspeed").hidden = settings.mode !== "fallback";
    const at = instantOf(settings);
    $(".wz-utc").textContent = at === undefined ? "Time zone: " + settings.zone + "." : "Entered in " + zoneLabel(settings.zone, at) + " · that is " + utcText(at) + (settings.zone === "UTC" ? "" : ". The engine works in UTC.");
    $(".wz-default-note").textContent = timeEdited ? "" : kind === "depart" ? "Suggested: departing at the next full hour. Change it or switch to Arrive by." : "Placeholder: the next full hour. Set the time you want to arrive by, or switch to Depart at.";
    $(".wz-time-chips").innerHTML = chip(kind === "depart" ? "depart" : "arrive");
    $(".wz-mode-chips").innerHTML = settings.mode === "motor" ? "" : chip(settings.mode);
    $(".wz-mode-why").textContent = settings.mode === "fallback" ? "The minimum speed tells the engine when to switch from sailing to motoring." :
      settings.mode === "sail" ? "Sailing only never uses the engine, so there is no speed to switch at." :
      "Motoring only never sails, so there is no speed to switch at.";
    const e = errors();
    show(timeError, touched.time || timeEdited ? e.time : undefined);
    time.setAttribute("aria-invalid", String(!!e.time && (touched.time || timeEdited)));
    show(speedError, touched.speed ? e.minSailingKn : undefined);
    speed.setAttribute("aria-invalid", String(!!e.minSailingKn && touched.speed));
    const bad = e.time || e.minSailingKn;
    $(".wz-saved").textContent = bad ? "Settings are not complete yet: " + [e.time, e.minSailingKn].filter(Boolean).join(" ") : "Saved in the wizard · " + describeSettings(settings);
    $(".wz-saved").classList.toggle("wz-bad", !!bad);
  }

  function change(patch: Partial<Settings>) {
    settings = { ...settings, ...patch };
    paint();
    listeners.forEach(l => l());
  }

  kinds.forEach(k => k.addEventListener("change", () => { if (k.checked) change({ timeKind: k.value as TimeKind }); }));
  modes.forEach(m => m.addEventListener("change", () => { if (m.checked) change({ mode: m.value as Mode }); }));
  const onTime = () => { timeEdited = true; touched.time = true; change({ local: time.value }); };
  time.addEventListener("input", onTime); time.addEventListener("change", onTime);
  zone.addEventListener("change", () => {
    // Keep the same instant and show it in the new zone, so changing the zone never changes what time is meant.
    const at = instantOf(settings);
    change({ zone: zone.value, local: at === undefined ? settings.local : instantToLocal(at, zone.value) });
  });
  weather.addEventListener("change", () => change({ weather: weather.checked }));
  ensemble.addEventListener("change", () => change({ ensemble: ensemble.checked }));
  currents.addEventListener("change", () => change({ currents: currents.checked }));
  turns.addEventListener("change", () => change({ turns: turns.checked }));
  const onSpeed = () => { touched.speed = true; change({ minSailingKn: speed.value }); };
  speed.addEventListener("input", onSpeed); speed.addEventListener("change", onSpeed);
  speed.addEventListener("blur", () => { touched.speed = true; paint(); });

  paint();
  return Object.defineProperties(Object.assign(root, {
    /** Called when the wizard shows step 2. An untouched suggested time moves forward so it is never already past. */
    enter() {
      if (!timeEdited) settings = { ...settings, local: instantToLocal(nextFullHour(deps.now()), settings.zone) };
      paint();
    },
    /** Shows the whole problem list, as when the skipper tries to continue. */
    revealErrors() { touched = { time: true, speed: true }; paint(); },
    setRecap(text: string) { $(".wz-recap").textContent = text; },
    onChange(listener: () => void) { listeners.push(listener); },
    change,
  }), {
    settings: { get: () => settings },
    errors: { get: errors },
  }) as HTMLElement & { settings: Settings; errors: Errors; enter(): void; revealErrors(): void; setRecap(text: string): void; onChange(l: () => void): void; change(p: Partial<Settings>): void };
}


