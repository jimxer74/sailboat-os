import { assess, resourceRules, RULES, type Assessment } from "./assess.js";
import { distanceM, placeOf, type Place } from "./angle.js";
import { changeRadius, currentPosition, startWatch, viewAnchor, type AnchorView } from "./anchor.js";
import { CARD, dayStarts, skyOfHour, summariseDays, type DayEvent, type DaySummary, type Sky } from "./day.js";
import { INSTRUMENTS, type Evidence, type InstrumentId, type Watch } from "./evidence.js";
import { clock, compass, duration, position, strength } from "./format.js";
import { movePoint, parsePoints, POINTS, readPoint, togglePoint } from "./header.js";
import { waveColour, WAVE_STOPS, windColour, WIND_STOPS } from "./ramp.js";
import { drawAnchor, drawScene } from "./scene.js";
import { loadHeader, saveHeader } from "./preferences.js";
import { helpers } from "./dom.js";
import type { CardStyle, Command, Link, Report, State } from "./link.js";
import { drawReserve } from "./reserve-picture.js";
import { NO_CHANGE, solarForecast, viewResources, type Outlook, type WhatIf } from "./resources.js";
import { atEnd, evidenceOf, report, rewind, startRun, step, type Run } from "./run.js";
import { parseScenario, type Intention, type PhysicalContext, type Scenario } from "./scenario.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SVG = "http://www.w3.org/2000/svg";
const PLAY_EVERY_MS = 900;
const LEVELS: Record<Assessment["level"], string> = { notice: "Notification", warning: "Warning", alert: "Alert" };
/** The status colours every component shares: green, red, amber and grey. */
type Status = "active" | "alarm" | "warning" | "idle";
/** Active only with a current position inside the circle, so green never stands for something unknown. */
const ALARM: Record<AnchorView["state"], { text: string; status: Status }> = {
  inside: { text: "Active", status: "active" },
  outside: { text: "Alarm", status: "alarm" },
  paused: { text: "Paused", status: "idle" },
  "no-position": { text: "No position", status: "warning" },
  "not-set": { text: "Off", status: "idle" },
};
/** What is not covered yet in each context. */
const NOTES: Record<PhysicalContext, string> = {
  "at-anchor": "",
  moored: "The berth, lines and fenders are not covered yet.",
  departure: "Preparations and the passage are not covered yet.",
  underway: "Route, traffic and progress are not covered yet. The simulated yacht does not move, so the weather is for this position only.",
  approach: "The destination and entrance are not covered yet. The simulated yacht does not move, so the weather is for this position only.",
  unknown: "",
};
/** Contexts in which the yacht is still at the scenario's place. */
const AT_PLACE: readonly PhysicalContext[] = ["at-anchor", "moored", "departure"];
const SKIES: Record<Sky, string> = { sun: "sunny", "part-cloud": "part cloudy", cloud: "cloudy", showers: "sun and showers", rain: "rain", thunder: "thunderstorm possible", unknown: "sky not given" };

export function mount(doc: Document, supplied: Scenario[], link: Link<Report, Command>, openControls: () => void): void {
  const { get, make, list } = helpers(doc);

  /** A row of buttons, one of them chosen. The buttons are kept while their labels stay the same, so focus is not lost. */
  const choices = (id: string, entries: { value: string; label: string }[], selected: string) => {
    const group = get(id);
    if ([...group.children].map((button) => button.textContent).join("|") !== entries.map(({ label }) => label).join("|")) {
      group.replaceChildren(
        ...entries.map(({ label }) => {
          const button = make("button", label);
          button.setAttribute("type", "button");
          return button;
        }),
      );
    }
    entries.forEach(({ value }, index) => {
      const button = group.children[index] as HTMLElement;
      button.dataset.value = value;
      button.setAttribute("aria-pressed", String(value === selected));
    });
  };
  const onChoice = (id: string, choose: (value: string) => void) =>
    get(id).addEventListener("click", (event) => {
      const value = (event.target as HTMLElement).dataset.value;
      if (value === undefined) return;
      choose(value);
      render();
    });

  const scenarios = supplied.map((scenario) => ({ scenario, label: scenario.title }));
  let current = 0;
  let run: Run = startRun(scenarios[0]!.scenario);
  let points = parsePoints(loadHeader());
  let cardStyle: CardStyle = "map";
  let notice: State["notice"] = null;
  /** Tried out in the open pane only. It is never reported, so the run and the advice do not know it. */
  let whatIf: WhatIf = NO_CHANGE;
  let dayShown = 0;
  let modelShown: string | null = null;
  let openedFrom: number | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const publish = () => link.send({ state: { labels: scenarios.map(({ label }) => label), current, run, playing: timer !== null, cardStyle, notice } });
  const pause = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const play = (until: () => boolean) => {
    pause();
    timer = setInterval(() => {
      run = step(run);
      if (until()) pause();
      render();
    }, PLAY_EVERY_MS);
  };

  function render(): void {
    const evidence = evidenceOf(run);
    const result = assess(evidence);
    renderReadings(evidence);
    renderReports(evidence);
    get("outlook").dataset.tone = result.tone;
    get("outlook").dataset.level = result.level;
    get("tone").replaceChildren(picture(`level-${result.level}`, "level"), make("span", LEVELS[result.level]));
    // Only touch the live region when it changes, so a screen reader is not told the same thing again.
    if (get("headline").textContent !== result.headline) get("headline").textContent = result.headline;
    list("details", "p", result.details);
    list("limits", "li", result.limits);
    get("unknowns").hidden = result.limits.length === 0;
    const note = NOTES[evidence.physicalContext.value];
    list("standing", "li", note ? [...result.remarks, note] : result.remarks);
    renderAhead(evidence, result);
    renderAnchor(evidence);
    renderReserves(evidence);
    renderWeather(evidence, result);
    publish();
  }

  function renderReports(evidence: Evidence): void {
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    const context = evidence.physicalContext.value;
    get("place").textContent = AT_PLACE.includes(context) ? run.scenario.placeName : "Place not reported";
    const fix = currentPosition(evidence, RULES.readingStaleMs);
    get("position").textContent = fix ? position(fix.latDeg, fix.lonDeg) : "Position not known";
    for (const button of get("contexts").querySelectorAll<HTMLElement>("button")) button.setAttribute("aria-pressed", String(button.dataset.context === context));
  }

  function renderAnchor(evidence: Evidence): void {
    get("anchor").hidden = evidence.physicalContext.value !== "at-anchor";
    if (get("anchor").hidden) return;
    const view = viewAnchor(evidence, RULES.readingStaleMs);
    // The picture speaks for itself. This is the same for those who cannot see it.
    const spoken = [
      view.state === "not-set" ? "Anchor alarm off" : view.state === "paused" ? "Anchor alarm paused" : view.state === "no-position" ? "Position not known" : `${Math.round(view.distanceM!)} m from the anchor, ${view.state} the circle of ${Math.round(view.radiusM!)} m`,
      ...(view.covered.length > 1 ? [`The boat has covered an area ${Math.round(Math.max(...view.covered.flatMap((a) => view.covered.map((b) => distanceM(a, b)))))} m across`] : []),
      ...view.neighbours.map((other) => `${other.name}, ${Math.round(other.distanceM)} m ${compass(other.bearingDeg)}${other.old ? ", old signal" : ""}`),
      ...(view.neighbours.length ? [] : ["No AIS signals"]),
    ];
    get("anchor-scene").replaceChildren(drawAnchor(doc, view, mapAround(evidence), measuredHeading(evidence), spoken.join(". ")));
    get("anchor-status").dataset.status = ALARM[view.state].status;
    get("anchor-status").textContent = ALARM[view.state].text;
    const { anchor } = evidence;
    const running = anchor !== null && anchor.state !== "off";
    const label = (id: string, symbol: string, text: string) => get(id).replaceChildren(picture(symbol, "action"), make("span", text));
    label("anchor-power", running ? "stop" : "start", running ? "Stop" : "Start");
    get<HTMLButtonElement>("anchor-power").disabled = startWatch(anchor, currentPosition(evidence, RULES.readingStaleMs)) === null;
    label("anchor-pause", anchor?.state === "paused" ? "start" : "pause", anchor?.state === "paused" ? "Resume" : "Pause");
    for (const id of ["anchor-pause", "radius-less", "radius-more", "radius-auto"]) get<HTMLButtonElement>(id).disabled = !running;
    get<HTMLButtonElement>("anchor-here").disabled = !running || view.boat === null;
    get("radius").textContent = view.radiusM === null ? "--" : `${Math.round(view.radiusM)} m`;
    get("radius-auto").hidden = !anchor?.rode;
    get("radius-auto").setAttribute("aria-pressed", String(anchor?.radiusM === null));
  }

  function renderReserves(evidence: Evidence): void {
    get("reserves").hidden = evidence.physicalContext.value !== "at-anchor";
    if (get("reserves").hidden) return;
    const { energy, water } = evidence.resources;
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    const rules = resourceRules(evidence);
    const view = viewResources(evidence, rules, whatIf);
    const lanes = [view.energy, view.water];
    const trying = whatIf.activities > 0 || whatIf.litresPerDay !== null;
    const [text, status]: [string, Status] = trying
      ? ["What if", "idle"]
      : lanes.every((lane) => lane === null)
        ? ["Not set up", "idle"]
        : lanes.some((lane) => lane?.concern)
          ? [lanes.some((lane) => lane?.belowNow) ? "Below reserve" : "Low ahead", "warning"]
          : lanes.some((lane) => !lane?.complete)
            ? ["Incomplete", "warning"]
            : ["Above reserve", "active"];
    get("reserves-status").textContent = text;
    get("reserves-status").dataset.status = status;

    const days = dayStarts(evidence.now, evidence.utcOffsetMinutes).map((start, index) => ({ hour: Math.max(0, (start - evidence.now) / HOUR), name: index === 0 ? "Today" : at(start).split(" ")[0]! }));
    const lane = (name: string, symbol: string, outlook: Outlook | null, write: (level: number) => string) => {
      const row = make("div", "", "lane");
      const line = make("p", "", "lane-line");
      line.append(picture(symbol, "action"), make("span", name, "hidden-text"), make("strong", outlook?.now == null ? "--" : write(outlook.now)));
      const summary = make("span", outlook ? outlook.summary : "Not known", "lane-summary");
      summary.dataset.concern = String(!!outlook?.concern);
      line.append(summary);
      row.append(line);
      if (outlook) {
        const box = make("div", "", "lane-picture");
        box.append(drawReserve(doc, outlook, view.hours, days.slice(1).map(({ hour }) => hour)));
        if (outlook.reserve !== null && outlook.capacity !== null) {
          const mark = make("span", `Reserve ${write(outlook.reserve)}`, "reserve-mark");
          mark.style.setProperty("bottom", `${((outlook.reserve / outlook.capacity) * 100).toFixed(1)}%`);
          box.append(mark);
        }
        row.append(box);
      }
      return row;
    };
    const axis = make("div", "", "axis");
    axis.append(
      ...days.map(({ hour, name }, index) => {
        const day = make("span", name);
        day.style.setProperty("left", `${((hour / view.hours) * 100).toFixed(1)}%`);
        // Late in the day there is no room for today's name.
        day.hidden = index === 0 && days[1]!.hour / view.hours < 0.2;
        return day;
      }),
    );
    const kWh = (wh: number) => `${(wh / 1000).toFixed(1)} kWh`;
    const litres = (value: number) => `${Math.round(value)} L`;
    get("lanes").replaceChildren(lane("Battery", "battery", view.energy, kWh), lane("Fresh water", "water", view.water, litres), ...(view.energy || view.water ? [axis] : []));

    const activity = energy?.activity ?? null;
    get("activity-label").textContent = activity ? `${activity.name}, ${kWh(activity.wh)}` : "";
    get("activity").hidden = get("activity-label").hidden = activity === null;
    choices("activity", [0, 1, 2].map((count) => ({ value: String(count), label: String(count) })), String(whatIf.activities));
    const rate = whatIf.litresPerDay ?? water?.usualLPerDay ?? null;
    get("water-rate").textContent = rate === null ? "--" : litres(rate);
    for (const id of ["water-less", "water-more"]) get<HTMLButtonElement>(id).disabled = rate === null;

    const solar = energy && solarForecast(energy);
    const charge = evidence.instruments.houseSoc;
    const last = solar && solar.startsAt + solar.generationWh.length * solar.stepHours * HOUR;
    list("reserves-notes", "li", [
      "The line is the expected level if you stay here. Shading is less sun or higher water use. Amber is below your reserve.",
      ...(energy
        ? [
            `Battery: ${charge ? `simulated reading at ${at(charge.observedAt)}` : "no reading"}, as a share of ${energy.usableWh === null ? "an unknown capacity" : `${kWh(energy.usableWh)} usable`}.`,
            solar ? `Solar forecast: received ${at(solar.receivedAt)}, valid until ${at(solar.expiresAt)}, reaches ${at(last!)}. ${solar.lowGenerationWh ? "Less sun is the scenario's lower estimate, not a worst case." : "No estimate for less sun."}` : "Solar forecast: none received.",
            `Everyday use: ${energy.essentialW === null ? "not entered" : `${energy.essentialW} W all the time, entered ${at(energy.enteredAt)}`}.${activity ? ` ${activity.name} is not included. It is tried at ${String(activity.localHour).padStart(2, "0")}:00.` : ""}`,
          ]
        : ["Battery capacity, reserve, use and solar forecast have not been given."]),
      ...(water
        ? [
            `Water: ${water.level ? `simulated gauge at ${at(water.level.observedAt)}` : "no reading"}${water.tankL === null ? "" : `, tank ${litres(water.tankL)}`}. Use: ${water.usualLPerDay === null ? "not entered" : `${litres(water.usualLPerDay)} a day`}${water.higherLPerDay === null ? "" : `, higher ${litres(water.higherLPerDay)}`}. No refill is assumed.`,
            `Water is raised when the reserve may be reached within ${duration(RULES.waterSoonMs)}.`,
          ]
        : ["Tank, reserve and water use have not been given."]),
    ]);
  }

  /** The land stays where it is when the skipper moves the anchor's place. */
  const mapAround = (evidence: Evidence) => {
    const map = mapOf(evidence);
    const origin = evidence.anchor ?? currentPosition(evidence, RULES.readingStaleMs);
    if (!map || !origin) return null;
    const [east, north] = placeOf(origin, evidence.mapAt);
    return { ...map, land: map.land.map((outline) => outline.map(([x, y]): Place => [x + east, y + north])) };
  };

  function setWatch(change: (evidence: Evidence) => Watch | null): void {
    const value = change(evidenceOf(run));
    if (!value) return;
    run = report(run, { kind: "anchor-watch", value });
    render();
  }

  /** The map belongs to the place, so it is shown only when the yacht is reported there. */
  const mapOf = (evidence: Evidence) => (AT_PLACE.includes(evidence.physicalContext.value) ? evidence.map : null);

  const measuredHeading = (evidence: Evidence) => (readPoint(evidence, "heading", RULES.readingStaleMs) === null ? null : evidence.instruments.heading!.value);

  /** Only a yacht at anchor turns with the wind. Moored she stays as she lies, and otherwise nobody knows. */
  const headingOn = (evidence: Evidence, day: DaySummary) => {
    const context = evidence.physicalContext.value;
    return context === "at-anchor" ? day.directionDeg : context === "moored" ? measuredHeading(evidence) : null;
  };

  const picture = (symbol: string, className: string, turnedDeg = 0, colour = ""): SVGElement => {
    const svg = doc.createElementNS(SVG, "svg") as SVGElement;
    svg.setAttribute("class", className);
    svg.setAttribute("aria-hidden", "true");
    const use = doc.createElementNS(SVG, "use");
    use.setAttribute("href", `#${symbol}`);
    if (colour) svg.setAttribute("color", colour);
    if (turnedDeg) use.setAttribute("transform", `rotate(${Math.round(turnedDeg)})`);
    // The arrow turns about its centre, so its drawing has the centre at 0, 0.
    if (symbol === "wind-arrow") {
      svg.setAttribute("viewBox", "-12 -12 24 24");
      for (const [name, value] of [["x", "-12"], ["y", "-12"], ["width", "24"], ["height", "24"]] as const) use.setAttribute(name, value);
    }
    svg.append(use);
    return svg;
  };

  function renderReadings(evidence: Evidence): void {
    get("readings").replaceChildren(
      ...points.map((id) => {
        const value = readPoint(evidence, id, RULES.readingStaleMs);
        const item = make("div");
        const label = make("dt", POINTS[id].label);
        label.setAttribute("title", POINTS[id].name);
        const text = make("dd", value ?? "--");
        if (value === null) {
          text.className = "missing-reading";
          text.append(make("span", " no current reading", "hidden-text"));
        }
        item.append(label, text);
        return item;
      }),
    );
    if (!points.length) get("readings").append(make("div", "No readings chosen", "note"));
  }

  function renderChoices(): void {
    const ordered = [...points, ...INSTRUMENTS.filter((id) => !points.includes(id))];
    get("reading-choices").replaceChildren(
      ...ordered.map((id) => {
        const { label, name } = POINTS[id];
        const index = points.indexOf(id);
        const row = make("li");
        const toggle = make("button", `${index === -1 ? "" : "✓ "}${name === label ? name : `${name} (${label})`}`, "choice");
        toggle.id = `choose-${id}`;
        toggle.setAttribute("type", "button");
        toggle.setAttribute("aria-pressed", String(index !== -1));
        toggle.addEventListener("click", () => choose(togglePoint(points, id), toggle.id));
        row.append(toggle);
        if (index !== -1) {
          for (const [by, arrow, word, end] of [[-1, "↑", "earlier", 0], [1, "↓", "later", points.length - 1]] as const) {
            const move = make("button", arrow) as HTMLButtonElement;
            move.id = `move-${id}-${word}`;
            move.setAttribute("type", "button");
            move.setAttribute("aria-label", `Show ${name} ${word}`);
            // Not disabled at the ends, which would drop keyboard focus after the last move.
            move.setAttribute("aria-disabled", String(index === end));
            move.addEventListener("click", () => choose(movePoint(points, id, by), move.id));
            row.append(move);
          }
        }
        return row;
      }),
    );
  }

  function choose(next: InstrumentId[], focusId: string): void {
    points = next;
    saveHeader(points);
    renderReadings(evidenceOf(run));
    renderChoices();
    get(focusId).focus();
  }

  const windArrow = (fromDeg: number, speedKn: number | null) => picture("wind-arrow", "wind-arrow", fromDeg, speedKn === null ? "" : windColour(speedKn));

  /** A crest in the colour of its height. */
  const waveMark = (heightM: number): SVGElement => {
    const svg = doc.createElementNS(SVG, "svg") as SVGElement;
    svg.setAttribute("viewBox", "0 0 24 12");
    svg.setAttribute("class", "wave-mark");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("color", waveColour(heightM));
    for (const className of ["casing", "crest"]) {
      const path = doc.createElementNS(SVG, "path");
      path.setAttribute("class", className);
      path.setAttribute("d", "M2 4q5 7 10 0q5 7 10 0");
      svg.append(path);
    }
    return svg;
  };

  function renderKey(): void {
    const row = (title: string, stops: typeof WIND_STOPS, unit: string, colour: (value: number) => string) => {
      const line = make("div", "", "key-row");
      line.append(make("span", `${title}, ${unit}`));
      stops.forEach(([at], index) => {
        const mark = make("i", "", "swatch");
        mark.style.setProperty("background-color", colour(at));
        const entry = make("span");
        entry.append(mark, `${at}${index === stops.length - 1 ? "+" : ""}`);
        line.append(entry);
      });
      return line;
    };
    get("key").replaceChildren(row("Wind and gusts", WIND_STOPS, "kn", windColour), row("Waves", WAVE_STOPS, "m", waveColour));
  }

  const eventBadge = (event: DayEvent, at: (time: number) => string, model = ""): HTMLElement => {
    const badge = make("span", "", "event");
    badge.dataset.review = String(event.review);
    const what = make("span", "", "what");
    if (event.kind === "wind") {
      if (event.directionDeg !== null) what.append(windArrow(event.directionDeg, event.speedKn));
      what.append(strength(event));
    } else if (event.kind === "waves") what.append(waveMark(event.waveM), `${event.waveM.toFixed(1)} m`);
    else what.append(picture("sky-rain", "sky"), "Rain");
    badge.append(what, make("span", eventTime(event, at), "when"));
    if (model) badge.append(make("span", model, "when"));
    return badge;
  };

  const makeName = (name: string): HTMLElement => {
    const element = make("span", "", "name");
    element.append(make("span", name));
    return element;
  };

  function renderAhead(evidence: Evidence, { outlook, models }: Assessment): void {
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    get("days").replaceChildren();
    if (!outlook) {
      get("days-note").textContent = "";
      return;
    }
    const days = summariseDays(outlook.points, evidence.now, evidence.utcOffsetMinutes);
    const others = models.filter((model) => model.fresh && !model.used).map((model) => ({ name: model.name, days: summariseDays(model.points, evidence.now, evidence.utcOffsetMinutes) }));
    days.forEach((day, index) => {
      const name = index === 0 ? "Today" : at(day.start).split(" ")[0]!;
      const card = make("button", "", "day");
      card.setAttribute("type", "button");
      card.append(makeName(name));
      const spoken = [name];
      // Another model's warning is shown when this model has nothing of the kind that day.
      const extra = others.flatMap((other) => warnings(other.days[index]!).filter((event) => !warnings(day).some((own) => own.kind === event.kind)).map((event) => ({ event, name: other.name })));
      const sky = [...day.events, ...extra.map(({ event }) => event)].some(({ kind }) => kind === "thunder") ? "thunder" : day.sky;
      if (day.coverage === "none") {
        card.classList.add("empty");
        card.append(make("span", "No forecast"));
        spoken.push("no forecast");
      } else {
        const blow = make("span", "", "blow");
        if (day.directionDeg !== null) blow.append(windArrow(day.directionDeg, day.speedKn));
        blow.append(make("span", day.directionDeg === null ? "?" : compass(day.directionDeg)));
        card.querySelector(".name")!.append(make("span", day.highC === null ? "--°" : `${Math.round(day.highC)}°`, "high"));
        if (cardStyle === "map") {
          card.classList.add("mapped");
          card.querySelector(".name")!.prepend(picture(`sky-${sky}`, "sky"));
          const waves = make("span", "", "wave-height");
          if (day.waveM !== null) waves.append(waveMark(day.waveM));
          waves.append(day.waveM === null ? "waves ?" : `${day.waveM.toFixed(1)} m`);
          card.append(
            drawScene(doc, {
              map: mapOf(evidence),
              wind: { fromDeg: day.directionDeg, speedKn: day.speedKn },
              waves: { fromDeg: day.waveFromDeg, heightM: day.waveM },
              headingDeg: headingOn(evidence, day),
            }),
            make("strong", `${day.directionDeg === null ? "?" : compass(day.directionDeg)} ${strength(day)}`, "strength"),
            waves,
          );
        } else card.append(picture(`sky-${sky}`, "sky"), blow, make("strong", strength(day), "strength"));
        spoken.push(describeDay(day, at));
      }
      // Thunder is the picture in the card's header, so it has no badge.
      const badges = [...day.events.filter(({ kind }) => kind !== "thunder").map((event) => eventBadge(event, at)), ...extra.filter(({ event }) => event.kind !== "thunder").map(({ event, name: model }) => eventBadge(event, at, model))];
      if (day.coverage === "partial") badges.push(make("span", "Incomplete", "event"));
      if (badges.length) {
        const overlay = make("span", "", "events");
        overlay.append(...badges);
        card.append(overlay);
      }
      spoken.push(...extra.map(({ event, name: model }) => `${model}: ${describeEvent(event, at)}`));
      if (day.review || extra.length || day.events.some((event) => event.review)) card.dataset.review = "true";
      card.setAttribute("aria-label", `${spoken.join(". ")}. Open details`);
      card.addEventListener("click", () => openWeather(index));
      get("days").append(card);
    });
    get("days").dataset.style = cardStyle;
    get("days-note").textContent = `Typical daytime wind in knots, gusts in brackets. Waves are outside the bay. Temperature is the day's highest, in °C. ${outlook.model}, issued ${duration(evidence.now - outlook.issuedAt)} ago.`;
  }

  function renderWeather(evidence: Evidence, result: Assessment): void {
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    list("forecast-notes", "p", result.forecastNotes);
    const days = dayStarts(evidence.now, evidence.utcOffsetMinutes);
    choices("day", days.map((start, day) => ({ value: String(day), label: day === 0 ? "Today" : at(start).split(" ")[0]! })), String(dayShown));
    const { models } = result;
    const shown = models.find((model) => model.name === modelShown) ?? models.find((model) => model.used) ?? models[0]!;
    choices("model", models.map(({ name }) => ({ value: name, label: name })), shown.name);
    const { latest } = shown;
    get("forecast-source").textContent = !latest ? "No forecast received" : `Issued ${at(latest.issuedAt)}${shown.fresh ? "" : ". Too old, so not used."}`;
    const from = days[dayShown]!;
    const hours = shown.fresh ? shown.points.filter((point) => point.at < from + DAY && (point.at >= from || dayShown === 0)) : [];
    get("hours").hidden = hours.length === 0;
    const cell = (...content: (string | Node)[]) => {
      const element = make("td");
      element.append(...content);
      return element;
    };
    const skyCell = (sky: Sky) => cell(picture(`sky-${sky}`, "sky"), make("span", SKIES[sky], "hidden-text"));
    const windOf = (wind: { directionDeg: number | null; speedKn: number | null; gustKn: number | null }) => {
      const element = make("span", "", "what");
      if (wind.directionDeg !== null) element.append(windArrow(wind.directionDeg, wind.speedKn));
      element.append(`${wind.directionDeg === null ? "?" : compass(wind.directionDeg)} ${strength(wind)}`);
      return element;
    };
    const wavesOf = (waveM: number | null, fromDeg: number | null) => {
      const element = make("span", "", "what");
      if (waveM !== null) element.append(waveMark(waveM));
      element.append(waveM === null ? "?" : `${waveM.toFixed(1)}${fromDeg === null ? "" : ` ${compass(fromDeg)}`}`);
      return element;
    };
    get("forecast-rows").replaceChildren(
      ...hours.map((point) => {
        const row = make("tr");
        row.dataset.review = String(point.verdict === "review");
        const wind = cell(windOf(point));
        if (point.verdict === "review") wind.append(make("span", ", worth a look", "hidden-text"));
        row.append(cell(at(point.at).split(" ")[1]!), skyCell(skyOfHour(point)), cell(point.rainMm === null ? "?" : point.rainMm.toFixed(1)), wind, cell(wavesOf(point.waveM, point.waveFromDeg)));
        return row;
      }),
    );
    get("model-names").replaceChildren(...["", ...models.map((model) => model.name)].map((name) => make("th", name)));
    const columns = models.map((model) => (model.fresh ? summariseDays(model.points, evidence.now, evidence.utcOffsetMinutes) : null));
    get("model-rows").replaceChildren(
      ...days.map((start, index) => {
        const row = make("tr");
        const name = make("th", index === 0 ? "Today" : at(start).split(" ")[0]!);
        name.setAttribute("scope", "row");
        row.append(
          name,
          ...columns.map((column) => {
            const day = column?.[index];
            if (!day || day.coverage === "none") return cell(column ? "No forecast" : "No current forecast");
            const main = make("div", "", "model-day");
            const sky = day.events.some(({ kind }) => kind === "thunder") ? "thunder" : day.sky;
            main.append(picture(`sky-${sky}`, "sky"), make("span", SKIES[sky], "hidden-text"), windOf(day), wavesOf(day.waveM, day.waveFromDeg));
            const element = cell(main);
            element.dataset.review = String(day.review);
            element.append(...day.events.filter(({ kind }) => kind !== "thunder").map((event) => eventBadge(event, at)));
            if (day.coverage === "partial") element.append(make("span", "Incomplete", "note"));
            return element;
          }),
        );
        return row;
      }),
    );
    get("shelter").textContent = evidence.shelter
      ? `Reported by the simulated skipper: sheltered from wind between ${evidence.shelter.map(({ fromDeg, toDeg }) => `${fromDeg}° and ${toDeg}° (clockwise)`).join(", and ")}. The edges are approximate. Not taken from a chart.`
      : "Nobody has described the shelter.";
    list("rules", "li", [
      `Review wind of ${RULES.freshSpeedKn} kn or gusts of ${RULES.freshGustKn} kn, unless the side is reported as sheltered.`,
      `Review wind of ${RULES.strongSpeedKn} kn or gusts of ${RULES.strongGustKn} kn from any side.`,
      `Review a thunderstorm chance of ${RULES.thunderPct}% or more in any current model.`,
      "Review when another current model shows such wind and the one in use does not.",
      `A day card shows typical wind from ${String(CARD.dayFromHour).padStart(2, "0")}:00 to ${CARD.dayToHour}:00. Waves ${CARD.extraWaveM} m higher are marked too. Wind at any hour that is ${CARD.extraSpeedKn} kn stronger, has gusts ${CARD.extraGustKn} kn stronger, or needs review is marked with its time.`,
      "The anchor circle is the reach of the rode at the measured depth, plus a tolerance, as in v0.1.",
      `Do not use a forecast more than ${duration(RULES.forecastStaleMs)} old or a wind reading more than ${duration(RULES.readingStaleMs)} old.`,
      `Do not call the outlook quiet with less than ${duration(RULES.minimumOutlookMs)} of complete forecast ahead.`,
      "These numbers are provisional. They are not limits for your yacht.",
    ]);
  }

  /** The detail view replaces the overview. Back returns to the card it was opened from. */
  function openWeather(day: number): void {
    pause();
    dayShown = day;
    openedFrom = day;
    render();
    get("front").hidden = true;
    get("weather").hidden = false;
    get("weather-title").focus();
    get("weather-title").scrollIntoView?.({ block: "center" });
  }
  function closeWeather(): void {
    get("weather").hidden = true;
    get("front").hidden = false;
    const tiles = get("days").querySelectorAll<HTMLElement>(".day");
    ((openedFrom === null ? null : tiles[openedFrom]) ?? get("headline")).focus();
  }

  const load = (index: number) => {
    pause();
    current = index;
    dayShown = 0;
    modelShown = null;
    run = startRun(scenarios[index]!.scenario);
    notice = null;
    whatIf = NO_CHANGE;
  };
  function importScenario(text: string): void {
    const result = parseScenario(text);
    if (!result.ok) {
      notice = { title: "Not imported. The current run is unchanged.", lines: result.errors };
      return;
    }
    scenarios.push({ scenario: result.scenario, label: `${result.scenario.title} (imported)` });
    load(scenarios.length - 1);
    notice = { title: `Imported "${result.scenario.title}".`, lines: [] };
  }
  /** What the simulation controls ask for. Every command is answered with the new state. */
  function obey(command: Command): void {
    if (command.kind === "step") {
      pause();
      run = step(run);
    } else if (command.kind === "play") {
      if (timer === null && !atEnd(run)) play(() => atEnd(run));
      else pause();
    } else if (command.kind === "pause") pause();
    else if (command.kind === "reset") load(current);
    else if (command.kind === "replay") {
      const stopAt = run.furthest;
      run = rewind(run);
      play(() => run.now >= stopAt);
    } else if (command.kind === "scenario") load(command.index);
    else if (command.kind === "intention") {
      const { value } = command;
      const intention: Intention = value.startsWith("leave:") ? { kind: "leave", at: Number(value.slice(6)) } : { kind: value === "stay" ? "stay" : "unknown" };
      run = report(run, { kind: "intention", value: intention });
    } else if (command.kind === "style") cardStyle = command.value;
    else if (command.kind === "import") importScenario(command.text);
    render();
  }
  link.listen(obey);
  get("open-controls").addEventListener("click", openControls);

  for (const button of get("contexts").querySelectorAll<HTMLElement>("button")) {
    button.addEventListener("click", () => {
      const context = button.dataset.context as PhysicalContext;
      // Pressing the chosen one again takes the report back.
      run = report(run, { kind: "physical-context", value: evidenceOf(run).physicalContext.value === context ? "unknown" : context });
      render();
    });
  }
  // Configure, information and manage: an icon that opens and closes its panel.
  const opens = (toggle: string, panel: string, prepare = () => {}) =>
    get(toggle).addEventListener("click", () => {
      get(panel).hidden = !get(panel).hidden;
      get(toggle).setAttribute("aria-expanded", String(!get(panel).hidden));
      if (!get(panel).hidden) prepare();
    });
  opens("edit-readings", "readings-panel", renderChoices);
  opens("remarks-toggle", "remarks");
  opens("rules-toggle", "rules-panel");
  opens("anchor-toggle", "anchor-panel");
  opens("reserves-info-toggle", "reserves-info");
  opens("reserves-toggle", "reserves-panel");
  // Every what-if starts from what is expected, and closing the pane ends it, so the front page always shows what is expected.
  get("reserves-toggle").addEventListener("click", () => {
    whatIf = NO_CHANGE;
    render();
  });
  onChoice("activity", (value) => (whatIf = { ...whatIf, activities: Number(value) }));
  for (const [id, by] of [["water-less", -5], ["water-more", 5]] as const) {
    get(id).addEventListener("click", () => {
      const usual = evidenceOf(run).resources.water?.usualLPerDay ?? null;
      const rate = whatIf.litresPerDay ?? usual;
      if (rate === null) return;
      const next = Math.min(500, Math.max(5, rate + by));
      whatIf = { ...whatIf, litresPerDay: next === usual ? null : next };
      render();
    });
  }
  get("anchor-power").addEventListener("click", () =>
    setWatch((evidence) => (evidence.anchor && evidence.anchor.state !== "off" ? { ...evidence.anchor, state: "off" } : startWatch(evidence.anchor, currentPosition(evidence, RULES.readingStaleMs)))),
  );
  get("anchor-pause").addEventListener("click", () => setWatch(({ anchor }) => anchor && { ...anchor, state: anchor.state === "paused" ? "on" : "paused" }));
  get("anchor-here").addEventListener("click", () =>
    setWatch((evidence) => {
      const fix = currentPosition(evidence, RULES.readingStaleMs);
      return evidence.anchor && fix && { ...evidence.anchor, latDeg: fix.latDeg, lonDeg: fix.lonDeg };
    }),
  );
  for (const [id, by] of [["radius-less", -1], ["radius-more", 1]] as const) {
    get(id).addEventListener("click", () =>
      setWatch((evidence) => {
        const { radiusM } = viewAnchor(evidence, RULES.readingStaleMs);
        return evidence.anchor && radiusM !== null ? { ...evidence.anchor, radiusM: changeRadius(radiusM, by) } : null;
      }),
    );
  }
  get("area-reset").addEventListener("click", () => {
    run = report(run, { kind: "area-reset" });
    render();
  });
  get("radius-auto").addEventListener("click", () => setWatch(({ anchor }) => anchor && { ...anchor, radiusM: null }));
  get("close-weather").addEventListener("click", closeWeather);
  onChoice("day", (value) => (dayShown = Number(value)));
  onChoice("model", (value) => (modelShown = value));
  renderKey();
  render();
}

/** Hours like 22–04, with "night" when it all falls between 22:00 and 06:00. */
function eventTime(event: DayEvent, at: (time: number) => string): string {
  const hour = (time: number) => at(time).slice(4, 6);
  const to = hour(event.to) === "00" ? "24" : hour(event.to);
  return `${event.night ? "night " : ""}${hour(event.from)}–${to}`;
}

function describeEvent(event: DayEvent, at: (time: number) => string): string {
  const what = event.kind === "wind" ? `${event.directionDeg === null ? "" : `${compass(event.directionDeg)} `}${strength(event)}` : event.kind === "waves" ? `Waves ${event.waveM.toFixed(1)} m outside the bay` : event.kind === "thunder" ? "Thunderstorm possible" : "Rain";
  return `${what}, ${eventTime(event, at)}`;
}

function describeDay(day: DaySummary, at: (time: number) => string): string {
  const from = day.directionDeg === null ? "" : `${compass(day.directionDeg)} `;
  const parts = [`${SKIES[day.sky]}, ${day.highC === null ? "temperature not known" : `up to ${Math.round(day.highC)} degrees`}, wind ${from}${strength(day)} knots, gusts in brackets`, `waves outside the bay ${day.waveM === null ? "not given" : `${day.waveM.toFixed(1)} metres${day.waveFromDeg === null ? "" : ` from ${compass(day.waveFromDeg)}`}`}`, ...day.events.map((event) => describeEvent(event, at))];
  if (day.coverage === "partial") parts.push("Incomplete forecast");
  return parts.join(". ");
}

/** What the day warns of: its events, and the day itself when most of it is worth a look. */
function warnings(day: DaySummary): DayEvent[] {
  const { directionDeg, speedKn, gustKn } = day;
  const whole: DayEvent[] = day.review ? [{ kind: "wind", from: day.start, to: day.start + DAY, night: false, review: true, directionDeg, speedKn, gustKn }] : [];
  return [...whole, ...day.events.filter((event) => event.review)];
}
