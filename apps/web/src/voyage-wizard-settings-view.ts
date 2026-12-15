import {
  defaultSettings, describeSettings, DEPARTURE_WINDOW_MAX_DAYS, engineSupport, instantEndOf, instantOf,
  instantToLocal, isZone, MAX_WAVE_BOUNDS, MAX_WIND_BOUNDS, MIN_SAILING_BOUNDS, MIN_WAVE_PERIOD_BOUNDS,
  nextFullHour, utcText, validateSettings, zoneLabel,
  type Errors, type Mode, type Settings, type SupportKey, type TimeKind, type TimingMode,
} from "./voyage-wizard-settings";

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
const HOUR = 3600000;

/** Step 2: date and weather settings. It only collects and stores settings. It never downloads a forecast or runs the planner. */
export function renderSettingsStep(doc: Document, deps: SettingsDeps = defaultSettingsDeps()) {
  const device = isZone(deps.deviceZone()) ? deps.deviceZone() : "UTC";
  let settings: Settings = defaultSettings(deps.now(), device);
  let timeEdited = false;
  let endEdited = false;
  let touched = { time: false, speed: false, safety: false };
  const listeners: (() => void)[] = [];

  const root = doc.createElement("section");
  root.className = "wz-step wz-step2";
  root.setAttribute("data-step", "2");
  root.setAttribute("aria-labelledby", "wz-s2-title");
  const zones = device === "UTC" ? ["UTC"] : [device, "UTC"];
  /** Date & timing lives on step 1 (after the map). Weather/safety stay on step 2. */
  const timing = doc.createElement("section");
  timing.className = "wz-timing";
  timing.setAttribute("aria-labelledby", "wz-when-title");
  timing.innerHTML =
    '<h2 id="wz-when-title" class="wz-step-title">Date and timing</h2>' +
    '<fieldset class="wz-group wz-when"><legend>When</legend>' +
      '<div class="wz-seg" role="radiogroup" aria-label="Exact time or leave window">' +
        '<label><input type="radio" name="wz-timing" value="exact"><span>Exact time</span></label>' +
        '<label><input type="radio" name="wz-timing" value="window"><span>Leave anytime</span></label></div>' +
      '<p class="wz-timing-help"></p>' +
      '<div class="wz-exact">' +
        '<div class="wz-seg" role="radiogroup" aria-label="What the time means">' +
          '<label><input type="radio" name="wz-kind" value="depart"><span>Depart at</span></label>' +
          '<label><input type="radio" name="wz-kind" value="arrive"><span>Arrive by</span></label></div>' +
        '<label class="wz-field"><span class="wz-time-label"></span><input type="datetime-local" name="wz-time" step="60" aria-describedby="wz-time-help wz-time-error"></label>' +
      "</div>" +
      '<div class="wz-window" hidden>' +
        '<label class="wz-field"><span>Earliest leave</span><input type="datetime-local" name="wz-earliest" step="60" aria-describedby="wz-time-help wz-time-error"></label>' +
        '<label class="wz-field"><span>Latest leave</span><input type="datetime-local" name="wz-latest" step="60" aria-describedby="wz-time-help wz-time-error"></label>' +
        '<p class="wz-hint2">At most ' + DEPARTURE_WINDOW_MAX_DAYS + " days. Weather routing compares sampled leave times in this window (not every minute).</p>" +
      "</div>" +
      '<label class="wz-field"><span>Time zone</span><select name="wz-zone">' + zones.map(z => '<option value="' + z + '">' + z + "</option>").join("") + "</select></label>" +
      '<p class="wz-utc" id="wz-time-help"></p>' +
      '<p class="wz-error" id="wz-time-error" role="alert" hidden></p>' +
      '<p class="wz-default-note"></p><div class="wz-time-chips"></div>' +
    "</fieldset>";

  root.innerHTML =
    '<h2 id="wz-s2-title" class="wz-step-title" tabindex="-1">Weather and Safety</h2>' +
    '<p class="wz-recap"></p>' +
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
    '<fieldset class="wz-group wz-safety"><legend>Hard safety limits</legend>' +
      '<p class="wz-hint2">Applied when weather routing is on. Routes over these limits are rejected or shown for review.</p>' +
      '<label class="wz-field"><span>Maximum wind (kn)</span>' +
        '<input type="number" name="wz-maxwind" inputmode="decimal" min="' + MAX_WIND_BOUNDS.min + '" max="' + MAX_WIND_BOUNDS.max + '" step="1" aria-describedby="wz-safety-help wz-safety-error"></label>' +
      '<label class="wz-field"><span>Maximum waves (m)</span>' +
        '<input type="number" name="wz-maxwave" inputmode="decimal" min="' + MAX_WAVE_BOUNDS.min + '" max="' + MAX_WAVE_BOUNDS.max + '" step="0.1" aria-describedby="wz-safety-help wz-safety-error"></label>' +
      '<label class="wz-field"><span>Minimum wave period (s)</span>' +
        '<input type="number" name="wz-minperiod" inputmode="decimal" min="' + MIN_WAVE_PERIOD_BOUNDS.min + '" max="' + MIN_WAVE_PERIOD_BOUNDS.max + '" step="0.5" aria-describedby="wz-safety-help wz-safety-error"></label>' +
      '<label class="wz-check"><input type="checkbox" name="wz-nonightsail"><span>No night sailing</span></label>' +
      '<label class="wz-check"><input type="checkbox" name="wz-nonightarrive"><span>No night arrival</span></label>' +
      '<p class="wz-hint2" id="wz-safety-help">Defaults: wind ' + MAX_WIND_BOUNDS.default + " kn, waves " + MAX_WAVE_BOUNDS.default +
        " m, period " + MIN_WAVE_PERIOD_BOUNDS.default + " s. Period is checked at maximum wave height. Night rules use a daylight model (advisory only).</p>" +
      '<p class="wz-error" id="wz-safety-error" role="alert" hidden></p>' +
    "</fieldset>" +
    '<p class="wz-saved" role="status"></p>' +
    '<details class="wz-support"><summary>What the engine supports today</summary><table><thead><tr><th>Option</th><th>Engine</th><th>Name in the engine</th></tr></thead><tbody>' +
      (Object.values(engineSupport)).map(r => "<tr><td>" + r.option + '</td><td class="wz-st-' + r.status + '">' + { supported: "Supported", partial: "Partly", missing: "Missing, requested" }[r.status] + "</td><td>" + r.engine + "</td></tr>").join("") +
    "</tbody></table></details>";

  const $ = <T extends HTMLElement>(s: string) => (root.querySelector<T>(s) ?? timing.querySelector<T>(s))!;
  const time = timing.querySelector<HTMLInputElement>('[name="wz-time"]')!;
  const earliest = timing.querySelector<HTMLInputElement>('[name="wz-earliest"]')!;
  const latest = timing.querySelector<HTMLInputElement>('[name="wz-latest"]')!;
  const zone = timing.querySelector<HTMLSelectElement>('[name="wz-zone"]')!;
  const weather = $<HTMLInputElement>('[name="wz-weather"]'), ensemble = $<HTMLInputElement>('[name="wz-ensemble"]');
  const currents = $<HTMLInputElement>('[name="wz-currents"]'), turns = $<HTMLInputElement>('[name="wz-turns"]');
  const speed = $<HTMLInputElement>('[name="wz-minspeed"]');
  const maxWind = $<HTMLInputElement>('[name="wz-maxwind"]'), maxWave = $<HTMLInputElement>('[name="wz-maxwave"]');
  const minPeriod = $<HTMLInputElement>('[name="wz-minperiod"]');
  const noNightSail = $<HTMLInputElement>('[name="wz-nonightsail"]');
  const noNightArrive = $<HTMLInputElement>('[name="wz-nonightarrive"]');
  const timings = Array.from(timing.querySelectorAll<HTMLInputElement>('[name="wz-timing"]'));
  const kinds = Array.from(timing.querySelectorAll<HTMLInputElement>('[name="wz-kind"]'));
  const modes = Array.from(root.querySelectorAll<HTMLInputElement>('[name="wz-mode"]'));
  const timeError = timing.querySelector<HTMLElement>("#wz-time-error")!;
  const speedError = $("#wz-speed-error"), safetyError = $("#wz-safety-error");

  const show = (el: HTMLElement, text: string | undefined) => { el.hidden = !text; el.textContent = text ?? ""; };
  function errors(): Errors { return validateSettings(settings, deps.now()); }

  function paint() {
    const windowed = settings.timingMode === "window";
    timings.forEach(t => { t.checked = t.value === settings.timingMode; });
    kinds.forEach(k => { k.checked = k.value === settings.timeKind; });
    modes.forEach(m => { m.checked = m.value === settings.mode; });
    timing.querySelector<HTMLElement>(".wz-exact")!.hidden = windowed;
    timing.querySelector<HTMLElement>(".wz-window")!.hidden = !windowed;
    timing.querySelector<HTMLElement>(".wz-timing-help")!.textContent = windowed
      ? "Optional leave window: the planner samples departures between these times and ranks the best options. Max " + DEPARTURE_WINDOW_MAX_DAYS + " days. Leave anytime turns weather routing on."
      : "Exact clock time: one departure minute, or plan backwards from an arrive-by deadline.";
    timing.querySelector<HTMLElement>(".wz-time-label")!.textContent = settings.timeKind === "depart" ? "Departure date and time" : "Arrival date and time";
    if (time.value !== settings.local) time.value = settings.local;
    if (earliest.value !== settings.local) earliest.value = settings.local;
    if (latest.value !== settings.localEnd) latest.value = settings.localEnd;
    if (zone.value !== settings.zone) pick(zone, settings.zone);
    weather.checked = settings.weather; ensemble.checked = settings.ensemble; currents.checked = settings.currents; turns.checked = settings.turns;
    if (speed.value !== settings.minSailingKn) speed.value = settings.minSailingKn;
    if (maxWind.value !== settings.maxWindKn) maxWind.value = settings.maxWindKn;
    if (maxWave.value !== settings.maxWaveM) maxWave.value = settings.maxWaveM;
    if (minPeriod.value !== settings.minWavePeriodS) minPeriod.value = settings.minWavePeriodS;
    noNightSail.checked = settings.noNightSailing;
    noNightArrive.checked = settings.noNightArrival;
    $(".wz-weather-opts").hidden = !settings.weather;
    $(".wz-minspeed").hidden = settings.mode !== "fallback";
    const at = instantOf(settings);
    const end = instantEndOf(settings);
    const utc = timing.querySelector<HTMLElement>(".wz-utc")!;
    if (windowed) {
      utc.textContent = at === undefined || end === undefined
        ? "Time zone: " + settings.zone + "."
        : "Entered in " + zoneLabel(settings.zone, at) + " · " + utcText(at) + " → " + utcText(end) + ". Sampled leave times, UTC minutes.";
    } else {
      utc.textContent = at === undefined ? "Time zone: " + settings.zone + "." : "Entered in " + zoneLabel(settings.zone, at) + " · that is " + utcText(at) + (settings.zone === "UTC" ? "" : ". The engine plans in UTC minutes.");
    }
    timing.querySelector<HTMLElement>(".wz-default-note")!.textContent = timeEdited || endEdited ? "" :
      windowed ? "Suggested: leave anytime in the next 24 hours. Widen or narrow within " + DEPARTURE_WINDOW_MAX_DAYS + " days." :
      settings.timeKind === "depart" ? "Suggested: departing at the next full hour. Change it, switch to Arrive by, or choose Leave anytime." :
      "Placeholder: the next full hour. Set the time you want to arrive by, or switch mode.";
    timing.querySelector<HTMLElement>(".wz-time-chips")!.innerHTML = windowed ? chip("window") : chip(settings.timeKind === "depart" ? "depart" : "arrive");
    $(".wz-mode-chips").innerHTML = settings.mode === "motor" ? "" : chip(settings.mode);
    $(".wz-mode-why").textContent = settings.mode === "fallback" ? "The minimum sailing speed is passed to the engine. Motoring speed is set in a later step." :
      settings.mode === "sail" ? "Sailing only never uses the engine, so there is no speed to switch at." :
      "Motoring only never sails. Motoring speed is set in a later step.";
    const e = errors();
    show(timeError, touched.time || timeEdited || endEdited ? e.time : undefined);
    time.setAttribute("aria-invalid", String(!!e.time && (touched.time || timeEdited)));
    earliest.setAttribute("aria-invalid", String(!!e.time && (touched.time || timeEdited || endEdited)));
    latest.setAttribute("aria-invalid", String(!!e.time && (touched.time || timeEdited || endEdited)));
    show(speedError, touched.speed ? e.minSailingKn : undefined);
    speed.setAttribute("aria-invalid", String(!!e.minSailingKn && touched.speed));
    const safetyMsg = [e.maxWindKn, e.maxWaveM, e.minWavePeriodS].filter(Boolean).join(" ");
    show(safetyError, touched.safety ? safetyMsg || undefined : undefined);
    maxWind.setAttribute("aria-invalid", String(!!e.maxWindKn && touched.safety));
    maxWave.setAttribute("aria-invalid", String(!!e.maxWaveM && touched.safety));
    minPeriod.setAttribute("aria-invalid", String(!!e.minWavePeriodS && touched.safety));
    const bad = e.time || e.minSailingKn || e.maxWindKn || e.maxWaveM || e.minWavePeriodS;
    $(".wz-saved").textContent = bad
      ? "Settings are not complete yet: " + [e.time, e.minSailingKn, e.maxWindKn, e.maxWaveM, e.minWavePeriodS].filter(Boolean).join(" ")
      : "Saved in the wizard · " + describeSettings(settings);
    $(".wz-saved").classList.toggle("wz-bad", !!bad);
  }

  function change(patch: Partial<Settings>) {
    settings = { ...settings, ...patch };
    paint();
    listeners.forEach(l => l());
  }

  timings.forEach(t => t.addEventListener("change", () => {
    if (!t.checked) return;
    const timingMode = t.value as TimingMode;
    if (timingMode === "window") {
      // Leave-anytime comparison needs a forecast; turn weather on and keep the choice visible.
      const start = instantOf(settings) ?? nextFullHour(deps.now());
      change({
        timingMode, weather: true, timeKind: "depart",
        local: instantToLocal(start, settings.zone),
        localEnd: settings.localEnd && instantEndOf(settings) !== undefined && (instantEndOf(settings)! > start)
          ? settings.localEnd
          : instantToLocal(start + 24 * HOUR, settings.zone),
      });
    } else change({ timingMode });
  }));
  kinds.forEach(k => k.addEventListener("change", () => { if (k.checked) change({ timeKind: k.value as TimeKind }); }));
  modes.forEach(m => m.addEventListener("change", () => { if (m.checked) change({ mode: m.value as Mode }); }));
  const onTime = () => { timeEdited = true; touched.time = true; change({ local: time.value }); };
  time.addEventListener("input", onTime); time.addEventListener("change", onTime);
  const onEarliest = () => { timeEdited = true; touched.time = true; change({ local: earliest.value }); };
  earliest.addEventListener("input", onEarliest); earliest.addEventListener("change", onEarliest);
  const onLatest = () => { endEdited = true; touched.time = true; change({ localEnd: latest.value }); };
  latest.addEventListener("input", onLatest); latest.addEventListener("change", onLatest);
  zone.addEventListener("change", () => {
    const at = instantOf(settings);
    const end = instantEndOf(settings);
    change({
      zone: zone.value,
      local: at === undefined ? settings.local : instantToLocal(at, zone.value),
      localEnd: end === undefined ? settings.localEnd : instantToLocal(end, zone.value),
    });
  });
  weather.addEventListener("change", () => {
    if (!weather.checked && settings.timingMode === "window") {
      // Window search requires forecast; drop back to exact rather than a broken state.
      change({ weather: false, timingMode: "exact" });
      return;
    }
    change({ weather: weather.checked });
  });
  ensemble.addEventListener("change", () => change({ ensemble: ensemble.checked }));
  currents.addEventListener("change", () => change({ currents: currents.checked }));
  turns.addEventListener("change", () => change({ turns: turns.checked }));
  const onSpeed = () => { touched.speed = true; change({ minSailingKn: speed.value }); };
  speed.addEventListener("input", onSpeed); speed.addEventListener("change", onSpeed);
  speed.addEventListener("blur", () => { touched.speed = true; paint(); });
  const onSafety = () => {
    touched.safety = true;
    change({
      maxWindKn: maxWind.value, maxWaveM: maxWave.value, minWavePeriodS: minPeriod.value,
      noNightSailing: noNightSail.checked, noNightArrival: noNightArrive.checked,
    });
  };
  for (const el of [maxWind, maxWave, minPeriod]) {
    el.addEventListener("input", onSafety);
    el.addEventListener("change", onSafety);
    el.addEventListener("blur", () => { touched.safety = true; paint(); });
  }
  noNightSail.addEventListener("change", onSafety);
  noNightArrive.addEventListener("change", onSafety);

  paint();
  return Object.defineProperties(Object.assign(root, {
    /** Date & timing panel for step 1 (after the map). */
    timing,
    /** Called when the wizard shows step 1 or 2. An untouched suggested time moves forward so it is never already past. */
    enter() {
      if (!timeEdited) {
        const start = nextFullHour(deps.now());
        settings = {
          ...settings,
          local: instantToLocal(start, settings.zone),
          localEnd: endEdited ? settings.localEnd : instantToLocal(start + 24 * HOUR, settings.zone),
        };
      }
      paint();
    },
    /** Shows the whole problem list, as when the skipper tries to continue. */
    revealErrors() { touched = { time: true, speed: true, safety: true }; paint(); },
    revealTimeErrors() { touched = { ...touched, time: true }; paint(); },
    setRecap(text: string) { $(".wz-recap").textContent = text; },
    onChange(listener: () => void) { listeners.push(listener); },
    change,
  }), {
    settings: { get: () => settings },
    errors: { get: errors },
  }) as HTMLElement & {
    timing: HTMLElement; settings: Settings; errors: Errors;
    enter(): void; revealErrors(): void; revealTimeErrors(): void;
    setRecap(text: string): void; onChange(l: () => void): void; change(p: Partial<Settings>): void;
  };
}
