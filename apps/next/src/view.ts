import { assess, hasLeft, isStationary, resourceRules, shoreUnknown, RULES, type Assessment } from "./assess.js";
import { mountArrange } from "./arrange.js";
import { distanceM, placeOf, type Place } from "./angle.js";
import { changeRadius, currentPosition, startWatch, viewAnchor, type AnchorView } from "./anchor.js";
import { CARD, dayStarts, skyOfHour, summariseDays, type DayEvent, type DaySummary, type Sky } from "./day.js";
import { INSTRUMENTS, type Evidence, type InstrumentId, type Watch } from "./evidence.js";
import { clock, dated, day, compass, duration, exactly, position, readLocal, strength, writeLocal, zone } from "./format.js";
import { movePoint, parsePoints, POINTS, readPoint, togglePoint } from "./header.js";
import { waveColour, WAVE_STOPS, windColour, WIND_STOPS } from "./ramp.js";
import { drawAnchor, drawScene } from "./scene.js";
import { loadEnergy, loadHeader, parseEnergy, saveEnergy, saveHeader, type EnergyDisplay, loadGoals, loadRoute, saveGoals, saveRoute } from "./preferences.js";
import type { Performance } from "./energy-inputs/charging-performance.js";
import { viewPower, type PowerView, solarProblem, viewSolar } from "./power.js";
import { MAX_ENGINE_HOURS, type FuelOutlook, type Remaining } from "./fuel.js";
import { changeGoals, goalAt, GoalError, goalLine, isLocked, lastChange, readGoals, sessionOf, withoutGoals, writeGoals, type Change, type Current } from "./goals.js";
import { helpers } from "./dom.js";
import type { CardStyle, Command, Link, Report, State } from "./link.js";
import { sameDay, span, splitHours, viewPassage, writeHours, writeOver, type Judged, type PassageHour, type PassagePart, type PassageView } from "./passage.js";
import { writeArrival, type Arrival } from "./passage-reserves.js";
import { chooseDeparture, viewDeparture, type DepartureView } from "./departure.js";
import { inOrder, lookAt, stepFrom, suggestPair, type Pair } from "./comparison.js";
import { drawYacht } from "./boat.js";
import { drawBoat } from "./sailing.js";
import { choiceOf, lookAtRoute, rememberRoutes, routeName, stepRoute, writeRoutesState, type RouteChoice, type RouteOption, type Routes } from "./routes.js";
import { readRoute, writeRoute, type Camera } from "./kept-route.js";
import { MAX_POINTS, NO_WEATHER, isCovered, practiceNotes, practiceRoute, practiceStart, practiceUntil, readDraft, textsOf, timesOfOrdered, writePlace, type Place as Point, type Read } from "./explore.js";
import { FLEXIBLE, TIMES, criteriaOf, labelTimes, marksOf, onePerDeparture, readTimes, rememberTiming, writeMark, writeSearch, writeStatus, type DepartureMark, type TimeField, type TimeLabel, type TimeTexts, type Timed } from "./timing.js";
import { watchHold } from "./hold.js";
import { openPlanMap, type InView, type PlanMap } from "./map/embed.js";
import { area, boxOf, chartOf, geographic, openWays, project, readLand, rememberStudy, type ChartRoute, type Land, type StudyRoutes } from "./study.js";
import { drawArea, drawChart, type AreaChart } from "./chart.js";
import { boundaryFrom, follow, lookAlong, momentAt, runs, ticks, writeOverAt, type Moment } from "./inspect.js";
import { exposure, illustrate, illustration, premise, caveat } from "./wave-exposure.js";
import { alternativesOf, type Alternatives } from "./alternatives.js";
import { distribute, spreadOf, writeShares, type Distribution, type Extreme, type Spread, type Unit } from "./distribution.js";
import { suggestPassage, type Seen } from "./suggestion.js";
import { drawReserve } from "./reserve-picture.js";
import { NO_CHANGE, solarForecast, viewResources, writeEnergy, type Outlook, type WhatIf } from "./resources.js";
import { atEnd, evidenceOf, report, rewind, startRun, step, type Run } from "./run.js";
import { parseScenario, type Intention, type PhysicalContext, type Scenario } from "./scenario.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SVG = "http://www.w3.org/2000/svg";
const PLAY_EVERY_MS = 900;
const LEVELS: Record<Assessment["level"], string> = { notice: "Notification", warning: "Warning", alert: "Alert" };
/** The status colours every component shares: green, red, amber and grey. */
type Status = "active" | "alarm" | "warning" | "notice" | "idle";
/** Active only with a current position inside the circle, so green never stands for something unknown. */
const ALARM: Record<AnchorView["state"], { text: string; status: Status }> = {
  inside: { text: "Active", status: "active" },
  outside: { text: "Alarm", status: "alarm" },
  paused: { text: "Paused", status: "idle" },
  "no-position": { text: "No position", status: "warning" },
  "not-set": { text: "Off", status: "idle" },
};
/** What the crew looks at. It says nothing about the yacht: only a report does. */
type Page = "stay" | "plan" | "sail";
type PlanKind = "idea" | "routes" | "explore";
type RoutePair = [RouteChoice | null, RouteChoice | null];
/** The names the layouts have been saved under. */
const LAYOUT_OF: Record<Page, PhysicalContext> = { stay: "at-anchor", plan: "departure", sail: "underway" };
const SAIL_NOTE = "Route, traffic, progress and arrival are not covered yet. The simulated yacht does not move, so the weather is for this position only.";
/** Contexts in which the yacht is still at the scenario's place. */
const AT_PLACE: readonly PhysicalContext[] = ["at-anchor", "moored", "departure"];
const SKIES: Record<Sky, string> = { sun: "sunny", "part-cloud": "part cloudy", cloud: "cloudy", showers: "sun and showers", rain: "rain", thunder: "thunderstorm possible", unknown: "sky not given" };

export function mount(doc: Document, supplied: Scenario[], link: Link<Report, Command>, openControls: () => void, { practiceWeather = false, trial = "" } = {}): void {
  const { get, make, list } = helpers(doc);

  const showArrangement = mountArrange(doc);
  const [pageButtons, holdButtons] = ["pages", "hold"].map((id) => [...get(id).querySelectorAll<HTMLElement>("button")]) as [HTMLElement[], HTMLElement[]];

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
  /** The made up weather for routes: in the scenario that is there to try it out, and in tests. */
  const practising = () => practiceWeather || (current < supplied.length && run.scenario.id === trial);
  let run: Run = startRun(scenarios[0]!.scenario);
  let session = sessionOf(run.scenario);
  let goals = readGoals(loadGoals(), session);
  /** The goal the open editor was filled with, and what that was. */
  let editing: { seen: Current | null; key: string } | null = null;
  let deleteAsked = false;
  let points = parsePoints(loadHeader());
  let energyDisplay = parseEnergy(loadEnergy());
  let cardStyle: CardStyle = "map";
  let notice: State["notice"] = null;
  /** Tried out in the open pane only. It is never reported, so the run and the advice do not know it. */
  let whatIf: WhatIf = NO_CHANGE;
  let dayShown = 0;
  let modelShown: string | null = null;
  let page: Page = "stay";
  /** The two start times beside each other on Plan, and the one put there last. */
  let pair: Pair | null = null;
  let pairLatest: number | null = null;
  /** The rows of the comparison that are open, and how their hours are written. Only what is shown, never what is known. */
  const openRows = new Set<string>();
  let spreadUnit: Unit = "hours";
  /** The calculated routes beside each other. Each stays until the crew chooses another, also when it is not there any more. */
  const noRoutes = (): { routes: RoutePair; explore: RoutePair } => ({ routes: [null, null], explore: [null, null] });
  let routePairs = noRoutes();
  let routePair = routePairs.routes;
  const routesOf = rememberRoutes();
  /** The routes on the page now, or null when it shows the passage idea. */
  let routes: Routes | null = null;
  /** Routes on a real coastline take a moment, and the page is drawn again when they come. */
  const study = rememberStudy(() => render());
  let planKind: PlanKind = "explore";
  /** What is tried out on Plan. It is only on this page: never reported, and gone with the scenario. */
  /** The departure that was tapped, on a route of three points or more. Between two points it is the first one compared. */
  let pickedTime: { way: string; departure: number } | null = null;
  const timed = rememberTiming(() => {
    // A departure stays chosen only while the same one is still worked out.
    const found = applied && timed.read(timedInput(evidenceOf(run)));
    if (found && found.state === "ready") {
      if (stops.length === 2 && found.view) routePairs.explore.forEach((choice, side) => { if (choice && !found.view!.candidates.some(({ id }) => id === choice.id)) routePairs.explore[side] = null; });
      if (pickedTime && (found.way !== pickedTime.way || !found.view?.candidates.some(({ departure }) => departure === pickedTime!.departure))) pickedTime = null;
    }
    render();
  });
  const timedInput = (evidence: Evidence) => ({ evidence, rules: resourceRules(evidence), points: stops, draft: applied!, // Without weather only the way is worked out.
    constraints: practising() ? readTimes(timeTexts, evidence.utcOffsetMinutes).constraints : null });
  let applied: Read["draft"] = null;
  /** Why nothing can be calculated from what is drawn. */
  let drawnProblem = "";
  /** The route as it is drawn, in order, and how it was before each change. Only on this page, and never where the yacht is. */
  let stops: readonly Point[] = [];
  let before: { stops: readonly Point[]; /** Only when they went with the route. */ times: TimeTexts | null }[] = [];
  /** The point that was tapped and is open. The next hold moves it. */
  let selected: number | null = null;
  /** Null until the crew moves them, so they follow the time. */
  /** As they stand in the fields. All empty is a passage at any time. */
  let timeTexts: TimeTexts = FLEXIBLE;
  let land: Land | null | "asked" | "not asked" = "not asked";
  /** The moving map, or the still coastline when this browser cannot show it. */
  let planMap: PlanMap | null = null;
  /** The route on the map is the one that is kept, and not one of another scenario or a replay. */
  let keeping = false;
  let keptText: string | null = null;
  let keptCamera: Camera | null = null;
  /** Only when it could not be read or kept. */
  let keptTrouble = "";
  let mapState: "not asked" | "asked" | "moving" | "still" = "not asked";
  let inView: InView | null = null;
  let mapFull = false;
  let fullFrom = 0;
  let areaChart: AreaChart | null = null;
  /** Which of the two is looked along, from when, and how far along it. Only what is looked at, like the comparison. */
  let inspected: 0 | 1 | null = null;
  let inspectedStart = 0;
  let inspectedKind: PlanKind | "none" = "none";
  let inspectedMs = 0;
  let moveInspection: (time: number) => void = () => {};
  let inspectedFrom = 0;
  /** The boat sails along by herself only while this is set. */
  let sailing: number | null = null;
  /** What the crew last saw of the passage idea, on Plan. */
  let suggestionSeen: Seen | null = null;
  /** A moment in the period of the timeline that is explained. The best window until the crew chooses another. */
  let passageAt: number | null = null;
  let openedFrom: number | null = null;
  let settingsFrom: "front" | "weather" = "front";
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
    bringRoute();
    const evidence = evidenceOf(run);
    const result = assess(evidence);
    renderReadings(evidence);
    renderReports(evidence);
    renderGoal();
    get("outlook").dataset.tone = result.tone;
    get("outlook").dataset.level = result.level;
    get("tone").replaceChildren(picture(`level-${result.level}`, "level"), make("span", LEVELS[result.level]));
    // Only touch the live region when it changes, so a screen reader is not told the same thing again.
    if (get("headline").textContent !== result.headline) get("headline").textContent = result.headline;
    // The hourly page and the settings have the same message in short, so no page is without it.
    const short = `${LEVELS[result.level]}: ${result.headline}`;
    for (const id of ["weather-message", "settings-message"]) {
      get(id).dataset.level = result.level;
      get(id).hidden = result.level === "notice";
      if (get(id).textContent !== short) get(id).textContent = short;
    }
    // Plan leaves the alarm's panel out, so an alert says where it is.
    const elsewhere = page === "plan" && evidence.anchor && viewAnchor(evidence, RULES.readingStaleMs).state === "outside";
    list("details", "p", elsewhere ? [...result.details, "The controls of the anchor alarm are under Stay."] : result.details);
    list("limits", "li", result.limits);
    get("unknowns").hidden = result.limits.length === 0;
    list("standing", "li", page === "sail" ? [...result.remarks, SAIL_NOTE] : result.remarks);
    renderAhead(evidence, result);
    renderAnchor(evidence);
    renderPassage(evidence);
    renderResources(evidence);
    renderWeather(evidence, result);
    showArrangement(LAYOUT_OF[page]);
    placeFull();
    renderAttention();
    publish();
  }

  function renderReports(evidence: Evidence): void {
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    const context = evidence.physicalContext.value;
    get("place").textContent = AT_PLACE.includes(context) ? run.scenario.placeName : "Place not reported";
    const fix = currentPosition(evidence, RULES.readingStaleMs);
    get("position").textContent = fix ? position(fix.latDeg, fix.lonDeg) : "Position not known";
    for (const button of pageButtons) button.setAttribute("aria-pressed", String(button.dataset.page === page));
    // How she is held is a fact about the yacht, and is reported here. Neither is pressed when it is not known, or not so.
    for (const button of holdButtons) button.setAttribute("aria-pressed", String(button.dataset.context === context));
    get("hold").hidden = page !== "stay";
    get("stay-icon").setAttribute("href", context === "moored" ? "#context-moored" : "#context-at-anchor");
    const shown = get(`page-${page}`);
    get("page-icon").setAttribute("href", shown.querySelector("use")!.getAttribute("href")!);
    get("open-pages").setAttribute("aria-label", `${shown.textContent!.trim()}. Change page`);
    get("open-pages").title = "Change page";
    get("sail-state").hidden = page !== "sail";
    get("sail-state").textContent = context === "underway" ? "The yacht is reported under way." : context === "approach" ? "The yacht is reported on her approach." : "No passage is active.";
  }

  /** Settings that still need the skipper are counted on the gear in the header, and marked in their own row. */
  function markUnfinished(row: string, unfinished: boolean): void {
    get(row).dataset.unfinished = String(unfinished);
    const count = get("settings").querySelectorAll('[data-unfinished="true"]').length;
    get("settings-count").hidden = count === 0;
    get("settings-count").textContent = String(count);
    get("open-settings").setAttribute("aria-label", count === 0 ? "Settings" : `Settings, ${count} to finish`);
  }

  const goalInput = (name: string) => get<HTMLInputElement>(`goal-${name}`);
  /** The strategic goal. It knows only the time, so no page, plan or warning can change it, and it changes none of them. */
  function renderGoal(): void {
    const line = goalLine(goals.list, run.now);
    get("goal-line").textContent = line ?? "Not set";
    // A goal set later in the run is not missing, only not known yet.
    markUnfinished("goal-toggle", goals.problem !== null || (line === null && !isLocked(goals.list, run.now)));
    if (!editing) return;
    const seen = goalAt(goals.list, run.now);
    const locked = goals.problem !== null || isLocked(goals.list, run.now);
    const key = JSON.stringify([seen, locked]);
    // Filled again only when the goal itself is another one, so typing is never lost to a step in time.
    if (key !== editing.key) {
      editing = { seen, key };
      const goal = seen?.revision.goal;
      for (const [name, value] of [["objective", goal?.objective], ["period", goal?.preferredPeriod], ["preferences", goal?.preferences], ["constraints", goal?.constraints]] as const) {
        goalInput(name).value = value ?? "";
        goalInput(name).disabled = locked;
      }
      get("goal-error").textContent = "";
      deleteAsked = false;
    }
    get("goal-state").hidden = !locked;
    get("goal-state").textContent = !locked
      ? ""
      : goals.problem
        ? `${goals.problem === "all" ? "The saved goals" : "This scenario's saved goals"} cannot be read, so none are shown. Delete them to set a new one.`
        : `Changed later in this run, last at ${clock(lastChange(goals.list)!, run.scenario.utcOffsetMinutes)}. Step there to edit.`;
    get("goal-fields").hidden = locked && !seen;
    get("goal-save").hidden = locked;
    get("goal-cancel").textContent = locked ? "Close" : "Cancel";
    get("goal-pause").hidden = get("goal-archive").hidden = locked || !seen;
    get("goal-pause").textContent = seen?.revision.status === "paused" ? "Resume" : "Pause";
    get("goal-delete").hidden = !locked;
    get("goal-delete").textContent = `${deleteAsked ? "Press again to delete" : "Delete"} ${goals.problem === "all" ? "all saved goals" : "all of this scenario's goals"}`;
  }
  function openGoal(open: boolean): void {
    // Another tab may have changed them.
    goals = readGoals(loadGoals(), session);
    editing = open ? { seen: null, key: "" } : null;
    get("goal-panel").hidden = !open;
    get("goal-toggle").setAttribute("aria-expanded", String(open));
    render();
    if (!open) get("goal-toggle").focus();
    else if (!goalInput("objective").disabled) goalInput("objective").focus();
    else get("goal-cancel").focus();
  }
  /** Nothing changes on the page unless the browser has kept it. */
  function changeGoal(change: Change): boolean {
    try {
      const raw = loadGoals();
      const kept = readGoals(raw, session);
      if (kept.problem || JSON.stringify(kept.list) !== JSON.stringify(goals.list)) throw new GoalError("The goal was changed in another tab. Close this and open it again.");
      const list = changeGoals(goals.list, editing?.seen ?? null, change, run.now);
      if (!saveGoals(writeGoals(raw, session, list))) throw new GoalError("This browser would not keep it.");
      goals = { list, problem: null };
      return true;
    } catch (error) {
      if (!(error instanceof GoalError)) throw error;
      get("goal-error").textContent = `Not saved. ${error.message}`;
      return false;
    }
  }

  function renderAnchor(evidence: Evidence): void {
    // Plan is only about the passage, so the weather here and the panel are left out. Their warnings still show at the top.
    doc.querySelector<HTMLElement>('[data-component="weather"]')!.hidden = page === "plan";
    // An alarm that is on or paused is in sight on the other pages. One that is off is too, unless no anchor is down.
    const context = evidence.physicalContext.value;
    const unneeded = page === "sail" || context === "moored" || hasLeft(context);
    get("anchor").hidden = page === "plan" || (unneeded && (!evidence.anchor || evidence.anchor.state === "off"));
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

  const litres = (value: number) => `${Math.round(value)} L`;

  /** Status, summary and picture, the same for every resource. */
  function renderOutlook(id: "energy" | "water" | "fuel", outlook: Outlook | null, hours: number, trying: boolean, write: (level: number) => string, marks: { hour: number; name: string }[]): void {
    const [text, status]: [string, Status] = !outlook
      ? ["Not set up", "idle"]
      : trying
        ? ["What if", "idle"]
        : outlook.concern
          ? [outlook.belowNow ? "Below reserve" : "Low ahead", "warning"]
          : outlook.complete
            ? ["Above reserve", "active"]
            : ["Incomplete", "warning"];
    get(`${id}-status`).textContent = text;
    get(`${id}-status`).dataset.status = status;
    get(`${id}-summary`).textContent = outlook ? outlook.summary : "Not known";
    get(`${id}-summary`).dataset.concern = String(!!outlook?.concern);
    get(`${id}-trend`).replaceChildren();
    if (!outlook) return;
    const box = make("div", "", "lane-picture");
    box.append(drawReserve(doc, outlook, hours, marks.slice(1).map(({ hour }) => hour)));
    if (outlook.reserve !== null && outlook.capacity !== null) {
      const mark = make("span", `Reserve ${write(outlook.reserve)}`, "reserve-mark");
      mark.style.setProperty("bottom", `${((outlook.reserve / outlook.capacity) * 100).toFixed(1)}%`);
      box.append(mark);
    }
    const axis = make("div", "", "axis");
    axis.append(
      ...marks.map(({ hour, name }, index) => {
        const day = make("span", name);
        day.style.setProperty("left", `${((hour / hours) * 100).toFixed(1)}%`);
        // Late in the day there is no room for today's name.
        day.hidden = index === 0 && marks[1]!.hour / hours < 0.2;
        return day;
      }),
    );
    get(`${id}-trend`).append(box, axis);
  }

  const dayMarks = (evidence: Evidence) =>
    dayStarts(evidence.now, evidence.utcOffsetMinutes).map((start, index) => ({ hour: Math.max(0, (start - evidence.now) / HOUR), name: index === 0 ? "Today" : clock(start, evidence.utcOffsetMinutes).split(" ")[0]! }));

  function renderResources(evidence: Evidence): void {
    const lyingStill = isStationary(evidence.physicalContext.value);
    get("energy").hidden = get("water-tank").hidden = get("fuel").hidden = page !== "stay" || !lyingStill;
    if (!lyingStill) return;
    const rules = resourceRules(evidence);
    const { mode, unit } = energyDisplay;
    // A choice being tried belongs to the trend. The other view shows what is expected.
    const tried = mode === "now" ? { ...whatIf, activities: 0 } : whatIf;
    const view = viewResources(evidence, rules, tried, unit);
    renderEnergy(evidence, view.energy, view.hours, tried.activities > 0);
    renderWater(evidence, view.water, view.hours);
    renderFuel(evidence, view.fuel);
  }

  function renderEnergy(evidence: Evidence, outlook: Outlook | null, hours: number, trying: boolean): void {
    const { mode, unit } = energyDisplay;
    const { energy } = evidence.resources;
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    const write = (wh: number) => writeEnergy(wh, energy?.usableWh ?? 1, unit);
    renderOutlook("energy", outlook, hours, trying, write, dayMarks(evidence));
    // The percentage is the battery's own reading, so it does not need the capacity.
    const level = unit === "%" ? readPoint(evidence, "houseSoc", RULES.readingStaleMs) : outlook?.now == null ? null : write(outlook.now);
    get("energy-charge").textContent = level ?? "--";
    get("energy-charge").setAttribute("aria-label", `Battery ${level ?? "level not known"}. Show in ${unit === "%" ? "kWh" : "percent"}`);
    choices("energy-mode", [{ value: "trend", label: "Trend" }, { value: "now", label: "Now" }], mode);
    get("energy-trend").hidden = mode === "now";
    get("energy-now").hidden = mode !== "now";
    get("energy-toggle").hidden = mode === "now";
    get("energy-panel").hidden = mode === "now" || get("energy-toggle").getAttribute("aria-expanded") !== "true";
    const power = viewPower(withShore(evidence), RULES.readingStaleMs);
    const performance = viewSolar(evidence, RULES.readingStaleMs);
    if (mode === "now") get("energy-now").replaceChildren(...(performance ? [solarPicture(performance)] : []), ...flowPicture(power, at, !!performance && !!power?.sources.every(({ kind }) => kind === "solar")));

    const activity = energy?.activity ?? null;
    get("activity-label").textContent = activity ? `${activity.name}, ${(activity.wh / 1000).toFixed(1)} kWh` : "Nothing to try";
    get("activity").hidden = activity === null;
    choices("activity", [0, 1, 2].map((count) => ({ value: String(count), label: String(count) })), String(whatIf.activities));

    const solar = energy && solarForecast(energy);
    const charge = evidence.instruments.houseSoc;
    const last = solar && solar.startsAt + solar.generationWh.length * solar.stepHours * HOUR;
    const notes = !energy
      ? ["Battery capacity, reserve, use and solar forecast have not been given."]
      : mode === "now"
        ? [
            "Simulated readings, in watts into or out of the house system.",
            "Use is not measured. It is worked out as charging less what the battery takes, and includes losses.",
            ...(power ? [] : ["Nobody has said which charging sources are fitted."]),
            ...(performance ? solarNotes(performance, at) : ["Whether the sources charge as well as they should is not assessed. That needs sunlight, battery and charger data."]),
          ]
        : [
            `The line is the expected level if you stay here${evidence.physicalContext.value === "moored" ? " without shore power" : ""}. Shading is less sun. Amber is below your reserve.`,
            `Battery: ${charge ? `simulated reading at ${at(charge.observedAt)}` : "no reading"}, as a share of ${energy.usableWh === null ? "an unknown capacity" : `${(energy.usableWh / 1000).toFixed(1)} kWh usable`}.`,
            ...(outlook?.model ? modelNotes(outlook, evidence) : [solar ? `Solar forecast: received ${at(solar.receivedAt)}, valid until ${at(solar.expiresAt)}, reaches ${at(last!)}. ${solar.lowGenerationWh ? "Less sun is the scenario's lower estimate, not a worst case." : "No estimate for less sun."}` : "Solar forecast: none received."]),
            `Everyday use: ${energy.essentialW === null ? "not entered" : `${energy.essentialW} W all the time, entered ${at(energy.enteredAt)}`}.${activity ? ` ${activity.name} is not included. It is tried at ${String(activity.localHour).padStart(2, "0")}:00.` : ""}`,
          ];
    list("energy-notes", "li", notes);
  }

  /** At a berth, shore power that nothing measures is shown as unknown, and then so is what is used. */
  function withShore(evidence: Evidence): Evidence {
    const { energy } = evidence.resources;
    if (!energy?.sources || !shoreUnknown(evidence)) return evidence;
    return { ...evidence, resources: { ...evidence.resources, energy: { ...energy, sources: [...energy.sources, { name: "Shore power", kind: "shore", measured: false, reading: null }] } } };
  }

  /** Sources feed a common line, and use and the battery hang on its other side. Each arrow points the way the power goes. */
  const wattRange = ({ lowW, highW }: { lowW: number; highW: number }) => (Math.round(lowW) === Math.round(highW) ? `${Math.round(lowW)} W` : `${Math.round(lowW)}–${Math.round(highW)} W`);

  /** The solar output against what this sunlight should give. A dashed band is what the sun could give, not judged. */
  function solarPicture(performance: Performance): HTMLElement {
    const { status, actualW, expected, potential, basis } = performance;
    const [words, look]: [string, Status] = status === "within-expected" ? ["As expected", "active"] : status === "below-expected" ? ["Below expected", "notice"] : status === "above-expected" ? ["Above expected", "notice"] : ["Not assessed", "idle"];
    const box = make("div", "", "solar-check");
    const line = make("div", "", "solar-line");
    const chip = make("span", words, "status");
    chip.dataset.status = look;
    const detail = expected ? `Expected ${wattRange(expected)}` : `${solarProblem(performance)}${potential ? `. The sun could give ${wattRange(potential)}` : ""}`;
    line.append(make("strong", `Solar ${actualW === null ? "--" : `${Math.round(actualW)} W`}`), chip, make("span", detail, "branch-note"));
    box.append(line);
    const band = expected ?? potential;
    if (band) {
      const full = Math.max(basis.config!.capW, band.highW, actualW ?? 0);
      const share = (watts: number) => `${((watts / full) * 100).toFixed(1)}%`;
      const bar = make("div", "", "solar-bar");
      bar.setAttribute("aria-hidden", "true");
      const range = make("span", "", "solar-band");
      range.dataset.judged = String(expected !== null);
      range.style.setProperty("left", share(band.lowW));
      range.style.setProperty("width", share(band.highW - band.lowW));
      bar.append(range);
      if (actualW !== null) {
        const mark = make("span", "", "solar-mark");
        mark.style.setProperty("left", share(actualW));
        bar.append(mark);
      }
      box.append(bar);
    }
    return box;
  }

  function solarNotes({ basis }: Performance, at: (time: number) => string): string[] {
    const { config, irradiance, harvest } = basis;
    const watts = (value: number | null) => (value === null ? "not known" : `${Math.round(value)} W`);
    return [
      config ? `Expected solar is ${Math.round(config.retainedLow * 100)}–${Math.round(config.retainedHigh * 100)}% of the panels' ${config.ratedWp} Wp at the measured sunlight, at most ${config.capW} W. The meters may be ${config.toleranceW} W off.` : "The panels have not been described.",
      irradiance ? `Sunlight on the panels: ${irradiance.value === null ? "no value" : `${Math.round(irradiance.value)} W/m²`} from ${irradiance.source}, measured ${at(irradiance.observedAt)}.` : "Sunlight on the panels: not measured.",
      harvest ? `Battery and use, measured ${at(harvest.observedAt)}: charging stage ${harvest.stage === "unknown" ? "not known" : harvest.stage}. The battery could take ${watts(harvest.availableChargeW)} and other use ${watts(harvest.remainingLoadW)}.` : "What the battery and other use could take: not measured.",
      "One reading outside the range is worth a look. It does not show a fault.",
    ];
  }

  /** What the calculated solar forecast rests on, and what stops it. */
  function modelNotes(outlook: Outlook, evidence: Evidence): string[] {
    const model = outlook.model!;
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    const NAMES: Record<string, string> = { array: "panel details", rated: "panel size", retained: "panel losses", limit: "charge limit", irradiance: "sunlight forecast", base: "everyday use" };
    const plain = (reason: string): string => {
      const [, name = "", why = ""] = /^\d+: (\w+): (.+)$/.exec(reason) ?? [];
      if (!NAMES[name]) return reason === "incomplete schedule" ? "the sunlight forecast ends there" : "an input is not usable";
      return why === "missing" ? `no ${NAMES[name]}` : /expired|stale/.test(why) ? `${NAMES[name]} expired` : `${NAMES[name]} not usable`;
    };
    const stop = (name: string, points: { hours: number }[], reasons: readonly string[]): string[] =>
      reasons.length ? [`${name} ${points.length ? `is worked out until ${at(evidence.now + points.at(-1)!.hours * HOUR)}` : "is not worked out"}: ${plain(reasons[0]!)}.`] : [];
    return [
      `Solar is worked out from a forecast of average sunlight on the panels, issued ${at(model.issuedAt)}, received ${at(model.receivedAt)}. ${model.expiresAt <= evidence.now ? "Expired" : "Usable until"} ${at(model.expiresAt)}. Less sun is its lower estimate, not a worst case.`,
      "It is held to the charge limit. What the battery accepts, temperature and extra shade are not included.",
      ...stop("The outlook", outlook.usual, model.reasons),
      ...(model.lowerSunReasons.join() === model.reasons.join() ? [] : stop("Less sun", outlook.worse, model.lowerSunReasons)),
    ];
  }

  function flowPicture(power: PowerView | null, at: (time: number) => string, totalShown: boolean): HTMLElement[] {
    if (!power) return [make("p", "No source readings", "note")];
    const watts = (value: number) => (Math.abs(value) >= 1000 ? `${(value / 1000).toFixed(1)} kW` : `${value} W`);
    const branch = (symbol: string, name: string, value: string | null, note: string, flow: "in" | "out" | "none" | "unknown", size: number): HTMLElement => {
      const row = make("div", "", "branch");
      row.dataset.flow = flow;
      const label = make("div", "", "branch-label");
      label.append(make("span", name), make("strong", value ?? "--"), ...(note ? [make("span", note, "branch-note")] : []));
      const wire = make("span", "", "wire");
      wire.append(make("i"));
      wire.style.setProperty("--thick", `${Math.round(2 + Math.min(4, Math.abs(size) / 60))}px`);
      row.append(picture(symbol, "action"), label, wire);
      return row;
    };
    const sources = make("div", "", "sources");
    sources.append(...power.sources.map(({ name, kind, watts: value, problem }) => branch(`source-${kind}`, name, value === null ? null : watts(value), problem ?? "", value === null ? "unknown" : value > 0 ? "in" : "none", value ?? 0)));
    const { battery } = power;
    const loads = make("div", "", "loads");
    loads.append(
      branch("use", "Use", power.useW === null ? null : watts(power.useW), power.useProblem ?? "worked out", power.useW === null ? "unknown" : power.useW > 0 ? "out" : "none", power.useW ?? 0),
      battery
        ? branch("battery", `Battery ${battery.flow}`, `${battery.watts > 0 ? "+" : ""}${watts(battery.watts)}`.replace("-", "−"), `${Math.abs(battery.amps).toFixed(1)} A, ${battery.volts.toFixed(1)} V`, battery.flow === "charging" ? "out" : battery.flow === "discharging" ? "in" : "none", battery.watts)
        : branch("battery", "Battery", null, "No current reading", "unknown", 0),
    );
    const flow = make("div", "", "flow");
    flow.append(sources, make("div", "", "bus"), loads);
    const total = power.chargingW === null ? "No source readings" : `${power.allSources ? "Sources" : "Known sources"} ${watts(power.chargingW)}`;
    const read = power.readAt === null ? "" : `read ${at(power.readAt)}`;
    return [flow, make("p", totalShown ? read.replace("read", "Read") : [total, read].filter(Boolean).join(", "), "read-at")];
  }

  function renderWater(evidence: Evidence, outlook: Outlook | null, hours: number): void {
    const { water } = evidence.resources;
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    renderOutlook("water", outlook, hours, whatIf.litresPerDay !== null, litres, dayMarks(evidence));
    get("water-level").textContent = outlook?.now == null ? "--" : litres(outlook.now);
    const rate = whatIf.litresPerDay ?? water?.usualLPerDay ?? null;
    get("water-rate").textContent = rate === null ? "--" : litres(rate);
    for (const id of ["water-less", "water-more"]) get<HTMLButtonElement>(id).disabled = rate === null;
    list("water-notes", "li", water
      ? [
          "The line is the expected level if you stay here. Shading is higher use. Amber is below your reserve.",
          `${water.level ? `Simulated gauge at ${at(water.level.observedAt)}` : "No reading"}${water.tankL === null ? "" : `, tank ${litres(water.tankL)}`}. Use: ${water.usualLPerDay === null ? "not entered" : `${litres(water.usualLPerDay)} a day`}${water.higherLPerDay === null ? "" : `, higher ${litres(water.higherLPerDay)}`}. No refill is assumed.`,
          `Water is raised when the reserve may be reached within ${RULES.waterSoonMs / (7 * DAY)} weeks.`,
        ]
      : ["Tank, reserve and water use have not been given."]);
  }

  const stock = (symbol: string, name: string, arrival: Arrival) => {
    const { amount, note, concern } = writeArrival(arrival);
    const part = make("span", "", "stock");
    part.dataset.concern = String(concern);
    part.append(picture(symbol, "action"), make("span", `${name} `, "hidden-text"), make("strong", amount), make("span", note));
    return part;
  };
  /** The two add up to the passage, also after rounding. Null when there is none of it. */
  const sailAndMotor = ({ departure, arrival, motoringMs }: Judged) => {
    const whole = arrival - departure;
    const sailing = motoringMs >= HOUR && whole - motoringMs >= HOUR ? `${Math.round(whole / HOUR) - Math.round(motoringMs / HOUR)} h` : duration(whole - motoringMs);
    return { sailing: motoringMs < whole ? sailing : null, motoring: motoringMs ? duration(motoringMs) : null };
  };
  /** Wind, waves, sailing and motoring, and what is left on arrival, for one start time. */
  const factsOf = (best: PassageHour): HTMLElement => {
    const facts = make("div", "", "stocks");
    const { knownMax } = best.sample;
    const [wind, waves] = [make("span", "", "stock"), make("span", "", "stock")];
    wind.append(make("span", "Up to"), make("strong", `${strength({ speedKn: knownMax.windKn, gustKn: knownMax.gustKn })} kn`));
    if (knownMax.waveM !== null) waves.append(waveMark(knownMax.waveM));
    waves.append(make("span", "Waves ", "hidden-text"), make("strong", `${knownMax.waveM ?? "?"} m`));
    const { sailing, motoring } = sailAndMotor(best);
    const way = make("span", "", "stock");
    if (sailing) way.append(make("span", "Sail"), make("strong", sailing));
    if (motoring) way.append(make("span", "Motor"), make("strong", motoring));
    facts.append(wind, waves, way);
    if (best.reserves) facts.append(stock("water", "Water", best.reserves.water), stock("fuel-icon", "Fuel", best.reserves.fuel));
    return facts;
  };

  function prepareFor(evidence: Evidence, view: PassageView, hour: PassageHour | null): void {
    run = report(run, { kind: "departure-choice", value: hour && chooseDeparture(evidence, view, hour) });
    render();
  }

  /** The start time the crew chose, and what is left to settle. It is there only once a time is chosen, and changes nothing else. */
  function renderDeparture({ choice, hour, status, reasons, canKeep, earlier, later, toSettle }: DepartureView, when: (time: number) => string): void {
    get("departure").hidden = !choice;
    get("departure-status").textContent = { none: "", tentative: "Tentative", review: "Needs review", unknown: "Needs review" }[status];
    get("departure-status").dataset.status = status === "review" ? "warning" : "idle";
    if (!choice) for (const [panel, toggle] of [["departure-panel", "departure-toggle"], ["departure-info", "departure-info-toggle"]] as const) { get(panel).hidden = true; get(toggle).setAttribute("aria-expanded", "false"); }
    const item = make("div", "", "departure-time");
    item.dataset.level = hour?.level ?? "unknown";
    if (choice) {
      const title = make("p", "", "leave");
      title.append(make("strong", `Leave ${when(choice.departure)}`));
      if (hour && hour.level !== "none") title.append(make("span", `arrive ${when(hour.arrival)}`));
      item.append(title);
      const why = hour?.catches.flatMap(({ detail }) => detail ?? []) ?? [];
      if (why.length) item.append(make("p", why.join(". "), "catch"));
      if (hour && hour.level !== "none" && !hour.sample.unknown.length) item.append(factsOf(hour));
    }
    get("departure-time").replaceChildren(item);
    list("departure-reasons", "li", reasons);
    get("departure-keep").hidden = !canKeep;
    if (choice) get("departure-keep").textContent = `Keep ${when(choice.departure)}`;
    get("departure-open").hidden = !hour || hour.level === "none";
    const items = hour ? [...toSettle, `Daylight on arrival ${when(hour.arrival)}`, "Route, land and depth", "Traffic", "Crew and equipment", "Battery use on the passage"] : [];
    list("departure-items", "li", items);
    get("departure-open-title").textContent = `Still to settle: ${items.length}`;
    get("departure-chosen").textContent = choice ? when(choice.departure) : "";
    get<HTMLButtonElement>("departure-earlier").disabled = !earlier;
    get<HTMLButtonElement>("departure-later").disabled = !later;
    list("departure-notes", "li", choice
      ? [
          "A time to prepare for, not a decision to go. It starts no passage, and the anchor alarm and all warnings go on as they are.",
          `Chosen on the forecast issued ${when(choice.forecastIssuedAt)}, route version ${choice.routeRevision}, assumptions ${choice.assumptionsRevision} and limits ${choice.criteriaRevision}. It needs a review when any of these change, and it is never moved to another time by itself.`,
          "Arrival and what is left then hold only if the passage goes as assumed. Only full hours are checked, not the times between them, and being within your limits does not mean safe.",
        ]
      : []);
  }

  /** What two start times come to, row by row. Every figure comes from the passage idea, and what is not known has none. */
  function renderComparison(evidence: Evidence, view: PassageView, choice: DepartureView["choice"], when: (time: number) => string): void {
    if (!pair) pair = suggestPair(view);
    get("compare").hidden = !pair;
    if (!pair) return;
    const options = pair.map((time) => (time === null ? null : lookAt(view, time, evidence.now)));
    renderTable(evidence, options, view.plan.criteria, options.map((option) => (option?.hour ? distribute(option.hour, view.plan) : null)), when);
    options.forEach((option, side) => {
      const [earlier, later, button] = ["earlier", "later", "choose"].map((name) => get<HTMLButtonElement>(`compare-${name}-${side}`)) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
      const time = option ? when(option.departure) : "";
      get(`compare-when-${side}`).textContent = time;
      const other = pair![1 - side as 0 | 1] ?? null;
      earlier.hidden = later.hidden = button.hidden = get(`compare-inspect-${side}`).hidden = !option;
      if (!option) return;
      earlier.disabled = stepFrom(view, option.departure, -1, other) === null;
      later.disabled = stepFrom(view, option.departure, 1, other) === null;
      earlier.setAttribute("aria-label", `Earlier than ${time}`);
      later.setAttribute("aria-label", `Later than ${time}`);
      get<HTMLButtonElement>(`compare-inspect-${side}`).disabled = !option.hour;
      get(`compare-inspect-${side}`).setAttribute("aria-label", `Inspect leaving ${time}`);
      const picked = choice?.departure === option.departure;
      const possible = option.hour?.level === "good" || option.hour?.level === "catch";
      button.disabled = !picked && !possible;
      button.textContent = picked ? "Chosen" : "Choose";
      button.setAttribute("aria-pressed", String(picked));
      button.setAttribute("aria-label", picked ? `Chosen, leaving ${time}. Press to clear` : `Choose to prepare for leaving ${time}`);
    });
  }

  /** Both beside each other. `route` is there for a calculated one, which is known to the minute. */
  type Compared = { departure: number; hour: Judged | null; problem: string | null; route?: string; over?: string[]; distanceNm?: number | null; low?: RouteOption["low"] };
  function renderTable(evidence: Evidence, options: (Compared | null)[], criteria: PassageView["plan"]["criteria"], spreads: (Distribution | null)[], when: (time: number) => string, waveExample = false): void {
    const calculated = options.some((option) => option?.route !== undefined);
    const lasting = calculated ? exactly : duration;
    const both = options.every((option) => option !== null);
    type Option = Compared;
    type Cell = { text: string; note?: string; concern?: boolean; level?: string };
    const known = (option: Option | null, of: (hour: Judged) => Cell | string | null): Cell => {
      const value = option?.hour && of(option.hour);
      return typeof value === "string" ? { text: value } : value ?? { text: option ? "--" : "" };
    };
    /** Weather only when all of it is known. A limit that is known to be broken is said in the first row all the same. */
    const weather = (option: Option | null, of: (hour: Judged) => string | null) => known(option, (hour) => (hour.sample.unknown.length ? null : of(hour)));
    const left = (name: "water" | "fuel") => (option: Option | null): Cell => {
      // What is short now is said whatever is known about the arrival.
      if (!option?.hour?.reserves) return option?.low?.[name] ? { text: "--", note: "at or below reserve now", concern: true } : { text: option ? "--" : "" };
      const { amount, note, concern } = writeArrival(option.hour.reserves[name]);
      return { text: amount, note, concern };
    };
    /** A tank that may be short is said in its own row. */
    const limits = (option: Option | null): Cell => {
      if (!option) return { text: "" };
      if (!option.hour) return { text: option.over?.length ? "Over" : "Not known", note: [...(option.over ?? []), option.problem!].join(". "), level: option.over?.length ? "none" : "unknown" };
      const { level, catches, missing, over } = option.hour;
      const gaps = over.length && option.hour.sample.unknown.length ? ["Part of the forecast is missing"] : [];
      return { text: { good: "Within", catch: "Close", none: "Over", unknown: "Not known" }[level], note: [...over.map(({ text }) => text), ...catches.flatMap(({ detail }) => detail ?? []), ...missing, ...gaps].join(". "), level };
    };
    const rows: [string, (option: Option | null) => Cell][] = [
      ["Limits", limits],
      ["Wait", (option) => ({ text: !option ? "" : option.departure < evidence.now ? "--" : lasting(option.departure - evidence.now) })],
      ["Arrive", (option) => known(option, ({ arrival }) => when(arrival))],
      ["Passage", (option) => known(option, ({ departure, arrival }) => lasting(arrival - departure))],
      ...(calculated ? [["Distance", (option) => ({ text: !option ? "" : option.distanceNm == null ? "--" : `${Number(option.distanceNm.toFixed(1))} NM` })] as [string, (option: Option | null) => Cell]] : []),
      ["Sail / Motor", (option) => calculated ? known(option, ({ departure, arrival, motoringMs }) => `${exactly(arrival - departure - motoringMs)} / ${exactly(motoringMs)}`) : weather(option, (hour) => { const { sailing, motoring } = sailAndMotor(hour); return `${sailing ?? "0 h"} / ${motoring ?? "0 h"}`; })],
      ["Wind", (option) => weather(option, ({ sample: { knownMax } }) => `${strength({ speedKn: knownMax.windKn, gustKn: knownMax.gustKn })} kn`)],
      ["Waves", (option) => weather(option, ({ sample: { knownMax } }) => `${knownMax.waveM ?? "?"} m`)],
      ["Water left", left("water")],
      ["Fuel left", left("fuel")],
      ...(options.some((option) => option?.hour?.change) ? [["Forecast", (option) => known(option, ({ change }) => (change === "closed" ? "No longer possible" : change === "opened" ? "Now possible" : "No change"))] as [string, (option: Option | null) => Cell]] : []),
    ];
    choices("compare-unit", [{ value: "hours", label: "Hours" }, { value: "percent", label: "%" }], spreadUnit);
    get("compare-unit").hidden = openRows.size === 0;
    /** One category of both, beside each other. A bar is as long as its part of the whole passage. */
    const share = (of: (from: Distribution) => Spread, index: number): HTMLElement[] => {
      const both = spreads.map((from) => from && of(from));
      const category = both.find((spread) => spread)?.shares[index];
      // A category that neither has says nothing.
      if (!category || both.every((spread) => !spread?.shares[index]!.ms)) return [];
      const line = make("tr", "", "share");
      const title = make("th");
      title.setAttribute("scope", "row");
      if (category.colour) title.append(swatch(category.colour));
      title.append(category.name);
      const texts = both.map((spread, side) => (spread ? writeShares(spread.shares, spreads[side]!.totalMs, spreadUnit)[index]! : options[side] ? "--" : ""));
      line.dataset.same = String(both && texts[0] === texts[1]);
      line.append(title, ...texts.map((text, side) => {
        const cell = make("td", text);
        const spread = both[side];
        if (spread) {
          const [track, bar] = [make("span", "", "track"), make("span")];
          track.setAttribute("aria-hidden", "true");
          bar.dataset.kind = category.kind;
          bar.style.setProperty("width", `${((spread.shares[index]!.ms / spreads[side]!.totalMs) * 100).toFixed(2)}%`);
          if (category.colour) bar.style.setProperty("background-color", category.colour);
          if (spread.shares[index]!.ms) track.append(bar);
          cell.append(track);
        }
        return cell;
      }));
      return [line];
    };
    const spreadRows = (of: (from: Distribution) => Spread): HTMLElement[] => {
      const known = spreads.find((from) => from);
      if (!known) return [];
      const { title, shares } = of(known);
      const lines = shares.flatMap((_, index) => share(of, index));
      if (!title) return lines;
      const head = make("tr", "", "share");
      const name = make("th", title);
      name.setAttribute("scope", "rowgroup");
      name.setAttribute("colspan", "3");
      head.append(name);
      return [head, ...lines];
    };
    /** The strongest gust and the shortest period are single values, not hours, so they have no bar. */
    const extreme = (name: string, unit: string, limit: string, of: (from: Distribution) => Extreme, colour: ((value: number) => string) | null): HTMLElement => {
      const line = make("tr", "", "share");
      const title = make("th", name);
      title.setAttribute("scope", "row");
      line.append(title, ...spreads.map((from, side) => {
        const found = from && of(from);
        const cell = make("td");
        if (!found || found.value === null) cell.append(options[side] ? "--" : "");
        else {
          if (colour) cell.append(swatch(colour(found.value)));
          cell.append(`${found.value} ${unit}`);
          const notes = [...(found.pastMs ? [`${writeShares([{ name: "", kind: "unknown", colour: null, ms: found.pastMs }], found.pastMs, "hours")[0]} ${limit}`] : []), ...(found.partly ? ["not known for all of it"] : [])];
          if (notes.length) cell.append(make("small", notes.join(", ")));
        }
        return cell;
      }));
      line.dataset.same = String(both && line.children[1]!.textContent === line.children[2]!.textContent);
      return line;
    };
    /** Only for the routes that a scenario brings. No other comparison may look as if its waves had been assessed. */
    const waveRows = (): HTMLElement[] => {
      if (!waveExample) return [];
      const reports = options.map((option) => (option?.hour ? exposure({ ...option.hour, encounters: option.hour.sample.encounters }) : null));
      const row = (name: string, value: (report: NonNullable<(typeof reports)[number]>) => string | null) => {
        const line = make("tr", "", "share");
        const label = make("th", name);
        label.setAttribute("scope", "row");
        line.append(label, ...reports.map((report, side) => make("td", report ? value(report) ?? "--" : options[side] ? "--" : "")));
        return line;
      };
      const head = make("tr", "", "share");
      const cell = make("th");
      cell.setAttribute("colspan", "3");
      cell.append("Steepest waves", make("small", premise));
      head.append(cell);
      return [
        head,
        row("Sea", ({ peak }) => peak && `${peak.stretch.waveM} m · ${peak.stretch.periodS} s`),
        row("From the bow", ({ peak }) => peak && `${Math.round(peak.stretch.waveAngleDeg!)}°`),
        row("Lasts", ({ peak }) => peak && exactly(peak.durationMs)),
        row("Crest spacing", ({ peak }) => peak && `${Math.round(peak.lengthM)} m`),
        row("Steepness", ({ peak }) => peak && `${(100 * peak.steepness).toFixed(1)}%`),
        ...(reports.some((report) => report?.unknownMs) ? [row("Not known for", ({ unknownMs }) => (unknownMs ? exactly(unknownMs) : "0 h"))] : []),
      ];
    };
    const details: Record<string, { id: string; rows: () => HTMLElement[] }> = {
      "Sail / Motor": { id: "sail", rows: () => spreadRows(({ sail }) => sail) },
      Wind: { id: "wind", rows: () => [...spreadRows(({ wind }) => wind), extreme("Gusts up to", "kn", `over your limit, ${criteria.maxGustKn} kn`, ({ gust }) => gust, windColour)] },
      Waves: { id: "waves", rows: () => [...spreadRows(({ height }) => height), ...spreadRows(({ direction }) => direction), extreme("Shortest period", "s", `under your limit, ${criteria.minPeriodS} s`, ({ period }) => period, null), ...waveRows()] },
    };
    const focused = doc.activeElement?.id ?? "";
    get("compare-rows").replaceChildren(
      ...rows.flatMap(([name, of]) => {
        const cells = options.map(of);
        const line = make("tr");
        const detail = details[name];
        const open = detail !== undefined && openRows.has(detail.id);
        const title = make("th", detail ? "" : name);
        title.setAttribute("scope", "row");
        if (detail) {
          const button = make("button", name, "unfold");
          button.id = `compare-open-${detail.id}`;
          button.setAttribute("type", "button");
          button.setAttribute("aria-expanded", String(open));
          button.append(picture("open-row", "action"));
          button.addEventListener("click", () => {
            if (!openRows.delete(detail.id)) openRows.add(detail.id);
            render();
          });
          title.append(button);
        }
        line.dataset.same = String(both && name !== "Limits" && cells[0]!.text === cells[1]!.text && cells[0]!.note === cells[1]!.note);
        line.append(title, ...cells.map(({ text, note, concern, level }) => {
          const cell = make("td");
          const inner = level ? make("span", text, "within") : null;
          if (inner) inner.dataset.level = level!;
          const words = note ? make("small", note) : null;
          if (words) words.dataset.concern = String(concern ?? false);
          if (inner) { if (words) inner.append(words); cell.append(inner); } else { cell.append(text); if (words) cell.append(words); }
          return cell;
        }));
        // Without any known hours the row itself has said so.
        return [line, ...(open && spreads.some((from) => from) ? detail.rows() : [])];
      }),
    );
    if (focused.startsWith("compare-open-")) get(focused).focus();
  }

  function stopSailing(): void {
    if (sailing !== null) doc.defaultView?.cancelAnimationFrame?.(sailing);
    sailing = null;
    get("inspect-play").setAttribute("aria-pressed", "false");
    get("inspect-play").setAttribute("aria-label", "Play");
    get("inspect-play").querySelector("use")!.setAttribute("href", "#start");
  }
  /** The whole passage in ten seconds, from where the line is. From the start again when it is at the end. */
  function startSailing(): void {
    const view = doc.defaultView;
    const total = Number(get("inspect-lanes").getAttribute("aria-valuemax")) * 60_000;
    if (!view?.requestAnimationFrame || inspected === null) return;
    if (inspectedMs >= total) moveInspection(inspectedStart);
    get("inspect-play").setAttribute("aria-pressed", "true");
    get("inspect-play").setAttribute("aria-label", "Pause");
    get("inspect-play").querySelector("use")!.setAttribute("href", "#pause");
    let last: number | null = null;
    let along = inspectedMs;
    const sail = (time: number) => {
      if (inspected === null || get("inspect-body").hidden || page !== "plan") return stopSailing();
      along += last === null ? 0 : ((time - last) / 10_000) * total;
      last = time;
      moveInspection(inspectedStart + Math.min(total, along));
      if (along >= total) return stopSailing();
      sailing = view.requestAnimationFrame(sail);
    };
    sailing = view.requestAnimationFrame(sail);
  }

  /** One of the compared passages along its time. Each lane says what it comes to at the line. */
  type Along = { waveExample?: boolean; title: string; labels: (string | null)[]; side: 0 | 1; departure: number; problem: string | null; moments: Moment[]; criteria: PassageView["plan"]["criteria"]; basis: string; /** False when it ends where the calculation did, and not at the destination. */ arrives: boolean; chart?: ChartRoute | null };
  function renderInspection(evidence: Evidence, { title, labels, side, departure, problem, moments, criteria, basis, arrives, chart = null, waveExample = false }: Along, when: (time: number) => string): void {
    get("inspect-title").textContent = title;
    choices("inspect-which", labels.flatMap((label, value) => (label === null ? [] : [{ value: String(value), label }])), String(side));
    get("inspect-problem").textContent = problem ?? "";
    get("inspect-problem").hidden = !problem;
    get("inspect-body").hidden = !moments.length;
    get("inspect-body").removeAttribute("aria-busy");
    const drawnChart = chart && moments.length ? drawChart(doc, chart, `${title} on the coastline, north up`) : null;
    get("inspect-chart").hidden = !drawnChart;
    get("inspect-chart").replaceChildren(...(drawnChart ? [drawnChart.element] : []));
    moveInspection = () => {};
    inspectedStart = departure;
    if (!moments.length) return stopSailing();
    const arrival = moments.at(-1)!.until;
    const boat = drawBoat(doc, "yacht");
    const part = (time: number) => `${(((time - departure) / (arrival - departure)) * 100).toFixed(3)}%`;
    const block = (from: number, until: number, kind: string, text = "") => {
      const element = make("span", "", "stretch");
      element.dataset.kind = kind;
      element.style.setProperty("left", part(from));
      element.style.setProperty("width", `${(((until - from) / (arrival - departure)) * 100).toFixed(3)}%`);
      if (text) element.append(make("b", text));
      return element;
    };
    const short = (name: string) => (name.startsWith("Motor") ? "Motor" : name.split(",")[0]!);
    const named = (nameOf: (moment: Moment) => string | null, kindOf: (name: string) => string) => runs(moments, nameOf).map(({ from, until, name }) => block(from, until, name === null ? "unknown" : kindOf(name), name === null ? "" : short(name)));
    /** A small boat for each part that is sailed the same way, in the order they come. */
    const legs = runs(moments, ({ sail, windFromBowDeg }) => (sail === null ? null : `${sail}|${windFromBowDeg !== null && windFromBowDeg < 0 ? -1 : 1}`)).map(({ from, until, name }) => {
      if (name === null) return block(from, until, "unknown");
      const [sail, side] = name.split("|") as [string, string];
      const leg = block(from, until, "leg", short(sail));
      const small = drawBoat(doc, "yacht small");
      small.set(sail, { deg: Number(side), kn: null });
      leg.prepend(small.element);
      return leg;
    });
    /** As high as the value, on one scale for the whole passage, with a dashed line at the crew's limit. */
    const levels = (valueOf: (moment: Moment) => number | null, peakOf: (moment: Moment) => number | null, limit: number, colour: (value: number) => string) => {
      const top = Math.max(limit, ...moments.flatMap((moment) => [valueOf(moment) ?? 0, peakOf(moment) ?? 0])) * 1.08 || 1;
      const height = (value: number) => `${((value / top) * 100).toFixed(2)}%`;
      const line = make("span", "", "limit");
      line.style.setProperty("bottom", height(limit));
      return [...moments.flatMap((moment) => {
        const [value, peak] = [valueOf(moment), peakOf(moment)];
        const bar = block(moment.from, moment.until, value === null ? "unknown" : "magnitude");
        if (value !== null) {
          bar.style.setProperty("height", height(value));
          bar.style.setProperty("background-color", colour(value));
        }
        if (peak === null) return [bar];
        const cap = block(moment.from, moment.until, "peak");
        cap.style.setProperty("bottom", height(peak));
        cap.style.setProperty("background-color", colour(peak));
        return [bar, cap];
      }), line];
    };
    const angle = (name: string | null, deg: number | null) => (name === null ? "--" : name.startsWith("Motor") || deg === null ? name : `${short(name)}, ${Math.round(deg)}°`);
    const some = (value: number | null, unit: string) => (value === null ? "--" : `${value} ${unit}`);
    const lanes: { name: string; tall?: boolean; blocks: HTMLElement[]; at: (moment: Moment) => string }[] = [
      { name: "Sail / Motor", blocks: legs, at: ({ sail, windAngleDeg }) => angle(sail, windAngleDeg) },
      { name: `Wind (gusts), limit ${criteria.maxGustKn}`, tall: true, blocks: levels(({ windKn }) => windKn, ({ gustKn }) => gustKn, criteria.maxGustKn, windColour), at: ({ windKn, gustKn }) => (windKn === null && gustKn === null ? "--" : `${strength({ speedKn: windKn, gustKn })} kn`) },
      { name: `Waves, limit ${criteria.maxWaveM}`, tall: true, blocks: levels(({ waveM }) => waveM, () => null, criteria.maxWaveM, waveColour), at: ({ waveM }) => some(waveM, "m") },
      { name: "Waves from", blocks: named(({ waveSide }) => waveSide, () => "direction"), at: ({ waveSide, waveAngleDeg }) => angle(waveSide, waveAngleDeg) },
      { name: "Wave period", blocks: named(({ periodS }) => (periodS === null ? null : `${periodS} s`), () => "direction"), at: ({ periodS }) => some(periodS, "s") },
      ...(moments.some(({ over }) => over.length) ? [{ name: "Over your limits", blocks: moments.filter((moment) => writeOverAt(moment) !== "No").map((moment) => block(moment.from, moment.until, moment.over.length ? "over" : "unknown")), at: (moment: Moment) => writeOverAt(moment) ?? "--" }] : []),
    ];
    const scale = make("div", "", "scale");
    scale.append(...ticks(departure, arrival, evidence.utcOffsetMinutes).map(({ at, day }) => {
      const mark = make("span", (at - departure) / (arrival - departure) > 0.86 ? "" : day ? when(at).slice(0, -6) : when(at).slice(-5));
      mark.style.setProperty("left", part(at));
      return mark;
    }));
    const water = make("div", "", "water");
    water.append(boat.element);
    const drawn = lanes.map(({ name, tall, blocks }) => {
      const [lane, value, strip, cursor] = [make("div", "", "along"), make("span", "", "value"), make("div", "", tall ? "ribbon tall" : "ribbon"), make("span", "", "cursor")];
      strip.append(...blocks, cursor);
      const head = make("div", "", "along-head");
      head.append(make("span", name), value);
      lane.append(head, ...(blocks === legs ? [water] : []), strip);
      return { lane, value, cursor };
    });
    get("inspect-lanes").replaceChildren(...drawn.map(({ lane }) => lane), scale);
    get("inspect-lanes").setAttribute("aria-valuemax", String((arrival - departure) / 60_000));
    get("inspect-basis").textContent = basis;
    const waveFigures = make("strong");
    get("inspect-waves").hidden = !waveExample;
    get("inspect-waves").replaceChildren(waveFigures, ` ${premise} ${caveat}`);
    moveInspection = (time) => {
      const now = Math.min(arrival, Math.max(departure, time));
      inspectedMs = now - departure;
      const moment = momentAt(moments, now);
      const example = illustrate(moment);
      waveFigures.textContent = example ? `Crest spacing ${Math.round(example.lengthM)} m, steepness ${(100 * example.steepness).toFixed(1)}%, for ${exactly(moment.until - moment.from)}.` : "Wave shape not known here.";
      const minutes = Math.round(inspectedMs / 60_000);
      const passed = exactly(inspectedMs);
      const said = now === departure ? "leave" : now === arrival && arrives ? `arrive after ${passed}` : `after ${passed}`;
      get("inspect-at").replaceChildren(make("strong", when(now)), ` ${said}`);
      drawn.forEach(({ value, cursor }, index) => {
        value.textContent = lanes[index]!.at(moment);
        cursor.style.setProperty("left", part(now));
      });
      boat.set(moment.sail, moment.windFromBowDeg === null ? null : { deg: moment.windFromBowDeg, kn: moment.windKn });
      drawnChart?.set(now, moment);
      // Her stern is at the left end when she leaves and her bow at the right end when she arrives.
      boat.element.style.setProperty("left", part(now));
      boat.element.style.setProperty("transform", `translateX(-${part(now)})`);
      get("inspect-gaps").textContent = moment.gaps.join(". ");
      get("inspect-gaps").hidden = !moment.gaps.length;
      get("inspect-lanes").setAttribute("aria-valuenow", String(minutes));
      get("inspect-lanes").setAttribute("aria-valuetext", [`${when(now)}, ${said}`, ...lanes.map(({ name, at }) => `${name}: ${at(moment).replace("--", "not known")}`), ...moment.gaps].join(". "));
      for (const [name, by] of [["earlier", -1], ["later", 1]] as const) {
        const next = boundaryFrom(moments, now, by);
        get<HTMLButtonElement>(`inspect-${name}`).disabled = next === null;
        get(`inspect-${name}`).onclick = () => {
          stopSailing();
          if (next !== null) moveInspection(next);
        };
      }
    };
    moveInspection(departure + inspectedMs);
  }

  /** Calculated routes in the same table and along the same time line as a passage idea. */
  function renderRoutes(evidence: Evidence, found: Routes, working: boolean): void {
    const { samples, vintage, criteria, model, routeRevision, search, unassessed } = found;
    const times = [...new Set(samples.map(({ departure }) => departure))].sort((a, b) => a - b);
    const when = (time: number) => (times.length && times.at(-1)! - times[0]! >= 6 * DAY ? dated : clock)(time, evidence.utcOffsetMinutes);
    const options = routePair.map((choice): RouteOption | null => {
      const option = choice && lookAtRoute(found, choice, when);
      // The earlier figures are not for this time, so only the names stay until the new ones come.
      return option && working ? { ...option, hour: null, problem: "Working it out", over: [], distanceNm: null, trace: null } : option;
    });
    const waveExample = !found.practice && !found.notes;
    const basis = working ? "" : found.practice ? (vintage ? `Practice weather until ${when(vintage.expiresAt)}` : "") : vintage ? `${vintage.model} ${vintage.revision}, issued ${when(vintage.issuedAt)}, used until ${when(vintage.expiresAt)}` : found.receivedRevision ? `Last forecast ${found.receivedRevision}` : "";
    // On the map there is nothing to compare before one is chosen.
    get("compare").hidden = inspected !== null || (!!found.practice && !routePair[0] && !routePair[1]);
    get("inspect").hidden = inspected === null;
    get("compare-title").textContent = "Compare routes";
    // A compared route says itself what is wrong with the forecast.
    const state = working ? (options.some((option) => option) ? [] : ["Working out the routes"]) : writeRoutesState(found, options.every((option) => !option));
    get("routes-state").textContent = state.join(". ");
    get("routes-state").hidden = !state.length;
    // Explore says it above.
    get("routes-basis").textContent = found.practice ? "" : basis;
    get("routes-basis").hidden = !!found.practice || !basis;
    get("compare-table").hidden = !samples.length && options.every((option) => !option);
    list("routes-info", "li", [
      ...(found.notes ?? ["Every way through a simulated stretch of water that is open to the yacht, with the time each one takes at her simulated speeds in the forecast wind. None is recommended."]),
      ...(found.practice ? [] : [`Route version ${routeRevision}, boat ${model.revision}, limits ${criteria.revision}. A new forecast changes the figures and never the routes you compare.`]),
      "Motor is where she could not sail straight along the route. Only that is counted as engine time in the fuel left.",
      ...(search.excluded.length && !found.notes ? [`Left out: ${search.excluded.map(({ id, eligibility }) => `${id} (${eligibility === "blocked" ? "closed" : "not known to be open"})`).join(", ")}.`] : []),
      ...(waveExample ? [`Steepness is the height of a wave divided by the distance between crests, so smaller waves can be steeper when they are closer. ${illustration} ${caveat}`] : []),
      `Not looked at: ${unassessed.map((text) => text.toLowerCase()).join(", ")}.`,
      "A route cannot be prepared for yet.",
    ]);
    options.forEach((option, side) => {
      const select = get<HTMLSelectElement>(`compare-route-${side}`);
      const [mine, other] = [routePair[side]!, routePair[1 - side]?.id ?? null];
      const gone = option && !samples.some(({ id }) => id === option.id) ? option : null;
      const written = JSON.stringify([samples.map(({ id }) => id), gone?.id, other, times.map(when)]);
      // Filled again only when the routes differ, so an open list is not closed under the finger.
      if (select.dataset.written !== written) {
        select.dataset.written = written;
        const entry = (id: string, text: string, disabled = false) => {
          const element = make("option", text);
          element.setAttribute("value", id);
          if (disabled) element.setAttribute("disabled", "");
          return element;
        };
        select.replaceChildren(
          entry("", "Choose"),
          ...(gone ? [entry(gone.id, `${gone.route}, gone`, true)] : []),
          ...times.map((time) => {
            const group = make("optgroup");
            group.setAttribute("label", when(time));
            group.append(...samples.filter(({ departure }) => departure === time).map(({ id, pathId }) => entry(id, routeName(found, pathId), id === other)));
            return group;
          }),
        );
      }
      const entries = [...select.querySelectorAll("option")];
      for (const entry of entries) entry.selected = false;
      entries.find((entry) => entry.getAttribute("value") === (mine?.id ?? ""))!.selected = true;
      get(`compare-when-${side}`).textContent = option ? when(option.departure) : "";
      const inspect = get<HTMLButtonElement>(`compare-inspect-${side}`);
      inspect.hidden = !option;
      get(`compare-choose-${side}`).hidden = true;
      for (const [name, by, word] of [["earlier", -1, "Earlier"], ["later", 1, "Later"]] as const) {
        const button = get<HTMLButtonElement>(`compare-${name}-${side}`);
        button.hidden = !option;
        if (!option) continue;
        button.disabled = stepRoute(found, option, by, other) === null;
        button.setAttribute("aria-label", `${word} than ${when(option.departure)}, ${option.route}`);
      }
      if (!option) return;
      inspect.disabled = !option.trace;
      inspect.setAttribute("aria-label", `Inspect ${option.route}, leaving ${when(option.departure)}`);
    });
    if (options.some((option) => option)) renderTable(evidence, options, criteria, options.map((option) => (option?.hour && option.trace ? spreadOf(option.trace) : null)), when, waveExample);
    else {
      get("compare-rows").replaceChildren();
      get("compare-unit").hidden = true;
    }
    if (inspected === null) return;
    const option = options[inspected]!;
    if (working) {
      // Kept in its place but not to be seen, so the page does not jump and the focus stays.
      stopSailing();
      moveInspection = () => {};
      get("inspect-chart").replaceChildren();
      return get("inspect-body").setAttribute("aria-busy", "true");
    }
    renderInspection(evidence, {
      waveExample,
      title: option.route, labels: options.map((each) => each && `${each.route} ${when(each.departure)}`), side: inspected, departure: option.departure, problem: option.problem, criteria,
      moments: option.trace ? follow(option.trace, criteria) : [], arrives: option.hour !== null,
      chart: "study" in found ? chartOf(found as StudyRoutes, option.id, routePair[1 - inspected]?.id ?? null) : null,
      basis: found.practice ? basis : `${basis}. Route version ${routeRevision}, boat ${model.revision}, limits ${criteria.revision}. Calculated for leaving ${when(option.departure)}, at the yacht's simulated speeds.`,
    }, when);
  }

  /** What was calculated is no longer about what is written, so it goes at once. */
  function changeDraft(): void {
    applied = null;
    drawnProblem = "";
  }
  /** As the app opens, and not looking back. */
  const isOwnRun = () => current === 0 && run.now >= run.furthest;
  /** The kept route comes when the app opens, and again after another scenario or a replay. The way is worked out anew. */
  function bringRoute(): void {
    if (keeping || !isOwnRun()) return;
    resetDraft();
    keeping = true;
    keptText = loadRoute();
    const { route, damaged } = readRoute(keptText, run.scenario.utcOffsetMinutes);
    // It is left alone until another one is drawn.
    if (damaged) keptTrouble = "Your saved route cannot be read";
    if (!route) return;
    stops = route.points;
    setTimes(route.times);
    keptCamera = route.camera;
    if (keptCamera) planMap?.look(keptCamera);
    calculate();
  }
  /** After every change that was finished, and never while something is being held or dragged. */
  function keepRoute(): void {
    if (!keeping) return;
    if (planMap) keptCamera = planMap.camera();
    const text = writeRoute({ points: stops, times: timeTexts, camera: keptCamera }, run.scenario.utcOffsetMinutes);
    if (text === keptText && !keptTrouble) return;
    const done = saveRoute(text);
    if (done) keptText = text;
    keptTrouble = done ? "" : text === null ? "Your saved route could not be removed" : "not saved in this browser";
  }
  /** Where a scenario begins: with nothing, or with the route that is there to be tried out. */
  function startDraft(): void {
    resetDraft();
    if (run.scenario.id !== trial || !practising()) return;
    stops = practiceRoute(practiceStart(run.scenario.start));
    calculate();
  }
  function resetDraft(): void {
    keeping = false;
    keptText = keptCamera = null;
    keptTrouble = "";
    changeDraft();
    routePairs.explore = [null, null];
    timed.forget();
    setTimes(FLEXIBLE);
    pickedTime = null;
    stops = before = [];
    selected = null;
  }
  function setTimes(texts: TimeTexts): void {
    timeTexts = texts;
    for (const field of Object.keys(TIMES) as TimeField[]) get<HTMLInputElement>(`time-${field}`).value = texts[field] === "?" ? "" : texts[field];
  }
  /** One for each number, kept, so that a point keeps the focus when it moves. */
  const pointMarks: HTMLElement[] = [];
  const pointMark = (index: number) => {
    const made = pointMarks[index];
    if (made) return made;
    const element = make("button", "", "map-end");
    element.setAttribute("type", "button");
    element.append(make("span", `${index + 1}`), make("small", "", "map-time"));
    element.addEventListener("click", (event) => {
      // Not a tap on the map as well.
      event.stopPropagation();
      // Letting go after a hold is a click on the point that was just put there.
      if (!hold.spent()) tapPoint(index);
    });
    return (pointMarks[index] = element);
  };
  function selectPoint(index: number | null): void {
    if (selected === index) return;
    selected = index;
    render();
    showOpen();
  }
  const tapPoint = (index: number) => selectPoint(selected === index ? null : index);
  /** The open point is not left behind its own panel. */
  function showOpen(): void {
    const panel = get("explore-point");
    if (selected === null || !planMap || panel.hidden) return;
    planMap.reveal(stops[selected]!, get("explore-map").getBoundingClientRect().bottom - panel.getBoundingClientRect().top + 28);
  }
  /** Every change of the route comes here. What was worked out goes at once, and the new route is worked out by itself. */
  function draw(next: readonly Point[], times: TimeTexts | null = null): void {
    before = [...before.slice(-30), { stops, times }];
    stops = next;
    selected = null;
    calculate();
    keepRoute();
    render();
  }
  function placePoint(place: readonly [number, number]): void {
    const point: Point = [place[0], place[1]];
    if (selected !== null) draw(stops.map((old, index) => (index === selected ? point : old)));
    else if (stops.length < MAX_POINTS) draw([...stops, point]);
  }
  function calculate(): void {
    changeDraft();
    if (stops.length < 2) return;
    const start = practiceStart(run.scenario.start);
    // The limits are not on the page yet, so they are those the draft starts with.
    const { draft, problem } = readDraft(start, stops, textsOf(start));
    applied = draft;
    if (problem) drawnProblem = problem.text;
  }
  /** The route on the map and one line about it. Nothing is drawn that was not worked out. */
  function renderDrawn(evidence: Evidence, found: Timed | null): void {
    const drawn = found?.drawn ?? null;
    get("explore").setAttribute("aria-busy", String(found?.state === "working"));
    const ways = drawn?.ways ?? [];
    const wayOf = (side: 0 | 1) => { const id = stops.length === 2 ? routePairs.explore[side]?.id : null; const sample = found?.routes?.samples.find((each) => each.id === id); return ways.find((way) => way.id === sample?.pathId) ?? null; };
    // The two that are compared, or else the shortest one.
    const [first, second] = [wayOf(0), wayOf(1)];
    const shown = first ?? second ?? ways[0] ?? null;
    const other = first && second && first !== second ? second : null;
    planMap?.setRoute(shown?.places ?? null, other?.places ?? null);
    const states = drawn?.states ?? [];
    const { first: leave, last: arrive } = labelTimes(timeTexts, evidence.now, evidence.utcOffsetMinutes);
    // An open point has its times in its panel.
    const labelOf = (index: number): TimeLabel | null => (index === selected ? null : index === 0 ? leave : index === stops.length - 1 ? arrive : null);
    stops.forEach((point, index) => {
      const mark = pointMark(index);
      const label = labelOf(index);
      const time = mark.querySelector<HTMLElement>(".map-time")!;
      // A clock says that times can be set here. It does not open by itself, because the next hold may be where the panel is.
      const could = !label && index !== selected && (index === 0 || index === stops.length - 1);
      time.hidden = !label && !could;
      time.dataset.set = String(!!label);
      time.dataset.wrong = String(!!label?.wrong);
      if (label) time.textContent = `${label.wrong ? "! " : ""}${label.lines.join("\n")}`;
      else if (!time.querySelector("svg")) {
        const icon = doc.createElementNS(SVG, "svg");
        const use = doc.createElementNS(SVG, "use");
        use.setAttribute("href", "#clock");
        icon.setAttribute("aria-hidden", "true");
        icon.append(use);
        time.replaceChildren(icon);
      }
      mark.dataset.chosen = String(selected === index);
      mark.dataset.state = !isCovered(point) ? "unknown" : (states[index] ?? "");
      mark.setAttribute("aria-label", `Point ${index + 1} of the route${label ? `, ${label.lines.join(" ")}${label.wrong ? ", check this time" : ""}` : could ? ", no time set" : ""}`);
      mark.setAttribute("aria-pressed", String(selected === index));
    });
    const fix = currentPosition(evidence, RULES.readingStaleMs);
    planMap?.set([
      ...(fix ? [{ id: "yacht", element: yachtMark, place: [fix.lonDeg, fix.latDeg] as const }] : []),
      ...stops.map((place, index) => ({ id: `${index}`, element: pointMark(index), place })),
    ]);
    areaChart?.set(stops.map((place, index) => ({ name: [`${index + 1}`, ...(labelOf(index) ? [`${labelOf(index)!.wrong ? "! " : ""}${labelOf(index)!.lines.join(" ")}`] : [])].join(" · "), place: isCovered(place) ? project(place) : null, chosen: selected === index })), shown?.places.map(project), other?.places.map(project));
    const view = found?.state === "ready" ? found.view : null;
    const all = view && shown ? marksOf(view, found?.routes) : [];
    const marks = onePerDeparture(all, pickedId());
    const criteria = view && criteriaOf(view);
    const different = criteria ? alternativesOf(all, criteria) : null;
    // The cards say how long it takes.
    const spans = different?.list.length ? [] : all.filter(({ candidate }) => candidate.pathId === shown?.id).flatMap(({ departure, arrival }) => (arrival === null ? [] : [arrival - departure]));
    const [least, most] = [Math.min(...spans), Math.max(...spans)].map(exactly);
    const status = view && writeStatus(view);
    const time = !found || found.state !== "ready" ? [] : status ? [status] : different?.list.length ? [] : stops.length > 2 ? (practising() && found.ordered ? timesOfOrdered(found.ordered) : []) : spans.length ? [least === most ? least! : `${least} to ${most}`] : [];
    const said = stops.length < 2 ? ""
      : drawnProblem ? drawnProblem
      : !applied ? "The route is not worked out"
      : found?.state === "failed" ? "The route could not be worked out"
      : !drawn ? "Working out the route"
      : drawn.trouble ? drawn.trouble
      : !shown ? "No way clear of land was found"
      : [`${Number(shown.nm.toFixed(1))} NM`, ...time, ...(first || second || ways.length < 2 ? [] : [`shortest of ${ways.length} ways`]), ...(readTimes(timeTexts, evidence.utcOffsetMinutes).problem ? ["times cannot all be kept"] : [])].join(" · ");
    get("explore-state").textContent = [said, keptTrouble].filter(Boolean).join(" · ");
    renderTimeline(evidence, view, marks, found?.state === "working", different);
    get("explore-no-weather").hidden = practising() || !shown;
    get("explore-point").hidden = selected === null;
    if (selected !== null) {
      get("explore-point-name").textContent = `${selected + 1}`;
      get("explore-point-at").textContent = writePlace(stops[selected]!);
    }
    get("explore-undo").hidden = before.length === 0;
    get("explore-clear").hidden = stops.length === 0;
    get("explore-from-yacht").hidden = stops.length > 0 || !fix;
    get<HTMLButtonElement>("explore-add").disabled = selected === null && stops.length >= MAX_POINTS;
  }
  /** What the strip shows, for the finger and the keys. */
  let strip: { marks: DepartureMark[]; from: number; until: number } | null = null;
  const pickedId = () => (stops.length === 2 ? (routePairs.explore[0]?.id ?? null) : (strip?.marks.find(({ departure }) => departure === pickedTime?.departure)?.id ?? null));
  function renderTimeline(evidence: Evidence, view: Timed["view"], marks: DepartureMark[], working: boolean, different: Alternatives | null): void {
    const criteria = view && criteriaOf(view);
    strip = null;
    // While it is worked out the strip goes, and its place stays, so nothing jumps under a finger.
    get("timeline").hidden = !marks.length && (!working || get("timeline").hidden);
    if (!view || !marks.length || !criteria) {
      get("timeline-strip").replaceChildren();
      get("timeline-picked").textContent = get("timeline-search").textContent = "";
      get("alternatives").dataset.old = "true";
      return;
    }
    const when = (time: number) => clock(time, evidence.utcOffsetMinutes);
    const from = marks[0]!.departure;
    const end = Math.max(...marks.map(({ departure, arrival }) => arrival ?? departure), from + HOUR);
    const deadline = view.search.constraints.latestArrival;
    const until = deadline === null ? end : Math.max(end, Math.min(deadline, end + (end - from) / 2));
    strip = { marks, from, until };
    const share = (time: number) => `${(((time - from) / (until - from)) * 100).toFixed(2)}%`;
    const parts: HTMLElement[] = [];
    const part = (name: string, left: number, data: Record<string, string> = {}, right: number | null = null, text = "") => {
      const element = make("i", text, name);
      element.style.setProperty("left", share(left));
      if (right !== null) element.style.setProperty("width", `${(((right - left) / (until - from)) * 100).toFixed(2)}%`);
      Object.assign(element.dataset, data);
      parts.push(element);
    };
    const known = view.search.vintage?.valid.at(-1)?.until ?? from;
    if (known < until) part("beyond", Math.max(from, known));
    const midnight = (time: number) => Math.ceil((time + evidence.utcOffsetMinutes * 60_000) / DAY) * DAY - evidence.utcOffsetMinutes * 60_000;
    const days = Array.from({ length: 15 }, (_, n) => midnight(from) + n * DAY).filter((time) => time < until);
    for (const time of days.filter((_, n) => days.length <= 5 || n % Math.ceil(days.length / 5) === 0)) part("day", time, {}, null, when(time).split(" ")[0]);
    if (deadline !== null && deadline >= from && deadline <= until) part("deadline", deadline);
    const chosen = [pickedId(), stops.length === 2 ? (routePairs.explore[1]?.id ?? null) : null];
    for (const { id, departure, kind, judged } of marks) part("mark", departure, { kind, level: judged.level, chosen: String(id === chosen[0]), card: String(!!different?.list.some(({ mark }) => mark.departure === departure)) });
    chosen.forEach((id, side) => {
      const each = view.candidates.find((candidate) => candidate.id === id);
      if (each && each.arrival !== null) part("span", each.departure, { side: String(side) }, each.arrival);
    });
    get("timeline-strip").replaceChildren(...parts);
    const index = marks.findIndex(({ id }) => id === chosen[0]);
    const line = index < 0 ? "" : writeMark(marks[index]!, criteria, when);
    get("timeline-picked").textContent = line;
    // A card says it already.
    get("timeline-picked").hidden = !line || !!different?.list.some(({ mark }) => mark.id === chosen[0]);
    get("timeline-search").textContent = [writeSearch(view, marks), zone(evidence.utcOffsetMinutes)].join(" · ");
    renderAlternatives(different, chosen, when);
    const slider = get("timeline-strip");
    slider.setAttribute("aria-valuemax", String(marks.length - 1));
    slider.setAttribute("aria-valuenow", String(Math.max(0, index)));
    slider.setAttribute("aria-valuetext", line || "None chosen");
  }
  /** The few that differ. Each is a departure of the strip, and tapping it is the same as tapping that. */
  function renderAlternatives(different: Alternatives | null, chosen: readonly (string | null)[], when: (time: number) => string): void {
    const list = get("alternatives");
    const cards = different?.list ?? [];
    const texts = cards.map(({ mark, arrival, ms, nm, sailMs, motorMs, waves: [least, most], over, best }) => {
      const spare = mark.candidate.marginMinutes;
      const [sail, motor] = writeShares([{ name: "", kind: "sail", colour: null, ms: sailMs }, { name: "", kind: "motor", colour: null, ms: motorMs }], ms, "percent");
      return [
        best.join(" · "), when(mark.departure), [exactly(ms), ...(nm === null ? [] : [`${Number(nm.toFixed(1))} NM`])].join(" · "), motorMs === 0 ? "All sailing" : sailMs === 0 ? "All motor" : `${sail} sail · ${motor} motor`,
        `Waves ${least === most ? most : `${least}–${most}`} m`, [...over, ...mark.judged.notes, ...(spare === null ? [] : spare < 0 ? [`${exactly(-spare * 60_000)} late`] : spare === 0 ? ["just in time"] : [`${exactly(spare * 60_000)} to spare`])].join(" · "), `arrives ${when(arrival)}`,
      ];
    });
    list.dataset.old = "false";
    const two = stops.length === 2;
    const written = JSON.stringify([texts, cards.map(({ mark }) => [mark.id, mark.kind, mark.judged.level]), two]);
    // Written again only when they differ, so that none goes from under a finger or loses the focus.
    if (list.dataset.written !== written) {
      const focused = list.contains(doc.activeElement) ? doc.activeElement!.id : "";
      list.dataset.written = written;
      list.replaceChildren(...cards.map(({ mark }, index) => {
        const [best, leave, far, sailing, waves, limits, arrive] = texts[index]!;
        const item = make("li");
        item.dataset.level = mark.kind === "within" ? mark.judged.level : "none";
        const card = make("button", "", "alternative");
        card.id = `alternative-${index}`;
        card.setAttribute("type", "button");
        card.setAttribute("aria-label", [`Leave ${leave}`, arrive, best, far, sailing, waves, limits].filter(Boolean).join(", "));
        card.append(make("small", best), make("strong", leave), ...[far, sailing, waves, ...(limits ? [limits] : [])].map((text) => make("span", text)));
        card.addEventListener("click", () => pickTime(strip?.marks.find(({ id }) => id === mark.id) ?? mark));
        const act = make("button", "", "choose");
        act.id = `alternative-act-${index}`;
        act.setAttribute("type", "button");
        act.addEventListener("click", () => (routePairs.explore[0]?.id === mark.id ? openInspection(0) : setBeside(mark)));
        item.append(card, act);
        return item;
      }));
      if (focused) doc.getElementById(focused)?.focus();
    }
    // Look along the one that is chosen, and put another one beside it.
    cards.forEach(({ mark }, index) => {
      get(`alternative-${index}`).setAttribute("aria-pressed", String(mark.id === chosen[0]));
      const act = get(`alternative-act-${index}`);
      const first = mark.id === chosen[0];
      act.hidden = !two || !chosen[0];
      act.textContent = first ? "Inspect" : "Compare";
      act.setAttribute("aria-label", `${first ? "Inspect" : "Compare"} leaving ${texts[index]![1]}`);
      if (first) act.removeAttribute("aria-pressed");
      else act.setAttribute("aria-pressed", String(mark.id === chosen[1]));
    });
  }
  function openInspection(side: 0 | 1): void {
    inspected = side;
    inspectedMs = 0;
    inspectedFrom = doc.defaultView?.scrollY ?? 0;
    render();
    get("inspect-title").focus();
    doc.defaultView?.scrollTo?.(0, 0);
  }
  /** The second one in Compare, or no second one when it was that already. */
  function setBeside(mark: DepartureMark): void {
    const found = applied && timed.read(timedInput(evidenceOf(run))).routes;
    const sample = found?.samples.find(({ id }) => id === mark.id);
    if (!found || !sample) return;
    routePairs.explore[1] = routePairs.explore[1]?.id === mark.id ? null : choiceOf(found, sample);
    render();
  }
  /** The same departure as in Compare and Inspect. */
  function pickTime(mark: DepartureMark | undefined): void {
    if (!mark || !applied) return;
    const { way, routes } = timed.read(timedInput(evidenceOf(run)));
    if (stops.length > 2) pickedTime = { way, departure: mark.departure };
    else {
      const sample = routes?.samples.find(({ id }) => id === mark.id);
      if (!routes || !sample) return;
      const pair = routePairs.explore;
      // One route is never beside itself.
      if (pair[1]?.id === mark.id) pair[1] = pair[0];
      pair[0] = choiceOf(routes, sample);
    }
    render();
  }
  const yachtMark = make("div", "", "map-yacht");
  yachtMark.setAttribute("role", "img");
  yachtMark.setAttribute("aria-label", "The yacht");
  /** What the map is drawn from where one looks, and that it is not for navigation. Always on the map. */
  function writeCredit(): void {
    const middle = land === "asked" || !inView ? "coast" : inView.middle;
    const parts = mapState !== "moving" ? [] : [
      ...(land === null ? ["The detailed coastline could not be checked"] : []),
      ...(middle === "outline" ? ["Rough world outline, 1:110m"] : middle === "unknown" ? ["Coastline not known here"] : []),
      ...(inView?.coast ? ["© OpenStreetMap contributors"] : []),
    ];
    get("explore-credit").textContent = [...parts, "Not for navigation"].join(" · ");
    get<HTMLButtonElement>("map-in").disabled = inView?.nearest ?? false;
    get<HTMLButtonElement>("map-out").disabled = inView?.farthest ?? false;
  }
  /** Without the detailed coastline the map starts from farther away, where the world outline still means something. */
  function showCoast(): void {
    if (land === null) planMap?.fit([[area[0], area[1]], [area[2], area[3]]]);
    else if (typeof land !== "string") planMap?.setCoast(land.map((ring) => ring.map(geographic)));
  }
  const placeFull = () => {
    if (mapFull) get("explore").style.setProperty("--above", `${doc.querySelector(".top")!.getBoundingClientRect().height}px`);
  };
  /** The same map in the same element, so its place, zoom and marks stay as they are. The browser's Back also ends it. */
  function setFull(next: boolean, back = true): void {
    if (mapFull === next) return;
    hold.cancel();
    const win = doc.defaultView;
    if (next) {
      fullFrom = win?.scrollY ?? 0;
      // The page puts its own place back, because another page may have been opened from the full map.
      if (win?.history) win.history.scrollRestoration = "manual";
      win?.history?.pushState?.("map", "");
    }
    mapFull = next;
    get("explore").dataset.full = String(next);
    placeFull();
    const button = get("explore-full");
    button.setAttribute("aria-pressed", String(next));
    button.title = next ? "Back to the page" : "Fill the screen";
    button.setAttribute("aria-label", next ? "Back to the page from the full map" : "Fill the screen with the map");
    get("explore-full-icon").setAttribute("href", next ? "#restore" : "#expand");
    renderAttention();
    if (next) return;
    win?.scrollTo?.(0, fullFrom);
    if (back) win?.history?.back?.();
  }
  /** The message of the page stays in sight on the full map, when it is a warning or an alert. */
  function renderAttention(): void {
    const { level = "" } = get("outlook").dataset;
    const button = get("explore-attention");
    button.hidden = !mapFull || !(level === "warning" || level === "alert");
    button.dataset.level = level;
    if (!button.hidden) button.replaceChildren(picture(`level-${level}`, "level"), make("span", get("headline").textContent!));
  }
  function renderExplore(evidence: Evidence): void {
    const start = practiceStart(run.scenario.start);
    const when = (time: number) => clock(time, evidence.utcOffsetMinutes);
    if (land === "not asked") {
      land = "asked";
      void readLand().then((found) => {
        land = found;
        showCoast();
        render();
      });
    }
    if (mapState === "not asked") {
      mapState = "asked";
      const still = () => {
        planMap = null;
        mapState = "still";
        setFull(false);
        render();
      };
      const viewed = (view: InView) => {
        inView = view;
        writeCredit();
        // Moving the map is kept with a route, and is nothing by itself.
        if (planMap && stops.length && !keptTrouble) keepRoute();
      };
      void openPlanMap(get("explore-map"), area, { tapped, moved: () => hold.cancel(), viewed, failed: still }).then((map) => {
        if (!map) return still();
        planMap = map;
        mapState = "moving";
        if (keptCamera) map.look(keptCamera);
        showCoast();
        render();
      });
    }
    get("explore-frame").dataset.still = String(mapState === "still");
    get("explore-tools").hidden = get("explore-full").hidden = mapState !== "moving";
    if (mapState === "still" && !areaChart && land !== "asked") {
      if (land) {
        areaChart = drawArea(doc, land, boxOf(area), "The known coastline, north up");
        get("explore-map").replaceChildren(areaChart.element);
      } else get("explore-map").textContent = "This browser cannot show the map.";
    }
    writeCredit();
    // The full map has no heading, so there it is said on the map.
    get("explore-weather").textContent = get("explore-practice").textContent = practising() ? `Practice weather until ${when(practiceUntil(start))}` : "";
    list("explore-info", "li", practising() ? practiceNotes(start, when) : NO_WEATHER);
    const fix = currentPosition(evidence, RULES.readingStaleMs);
    get("map-yacht").hidden = !fix;
    const heading = measuredHeading(evidence);
    const drawing = doc.createElementNS(SVG, "svg");
    drawing.setAttribute("viewBox", "-14 -14 28 28");
    if (heading === null) {
      const dot = doc.createElementNS(SVG, "circle");
      dot.setAttribute("class", "boat");
      dot.setAttribute("r", "5");
      drawing.append(dot);
    } else {
      const { element } = drawYacht(doc);
      element.setAttribute("transform", `rotate(${Math.round(heading)})`);
      drawing.append(element);
    }
    yachtMark.replaceChildren(drawing);
    const { problem } = readTimes(timeTexts, evidence.utcOffsetMinutes);
    const timeAt = (field: TimeField) => (timeTexts[field] === "" ? NaN : readLocal(timeTexts[field], evidence.utcOffsetMinutes));
    for (const field of Object.keys(TIMES) as TimeField[]) {
      // The times belong to where she leaves from and where she goes.
      get(`time-${field}-row`).hidden = selected !== (field === "arrival" ? Math.max(1, stops.length - 1) : 0);
      const input = get(`time-${field}`);
      input.setAttribute("aria-invalid", String(problem?.field === field));
      // The picker opens at the yacht's own time and not at the computer's.
      const least = writeLocal(field === "earliest" ? evidence.now : Math.max(evidence.now, timeAt("earliest") || 0), evidence.utcOffsetMinutes);
      if (input.getAttribute("min") !== least) input.setAttribute("min", least);
      get(`time-${field}-note`).textContent = problem?.field === field ? problem.text : timeAt(field) < evidence.now ? `Before the simulated time, ${day(evidence.now, evidence.utcOffsetMinutes)} ${clock(evidence.now, evidence.utcOffsetMinutes).split(" ")[1]}` : "";
      doc.querySelector(`label[for="time-${field}"]`)!.textContent = `${TIMES[field]}, ${zone(evidence.utcOffsetMinutes)}`;
      get<HTMLButtonElement>(`time-${field}-clear`).disabled = timeTexts[field] === "";
    }
  }

  function renderPassage(evidence: Evidence): void {
    const goal = goalAt(goals.list, evidence.now);
    const view = viewPassage(evidence, goal, resourceRules(evidence).staleAfterMs);
    const departure = viewDeparture(evidence, view);
    const planning = page === "plan";
    get("planning").hidden = !planning;
    if (inspected === null) get("inspect-chart").replaceChildren();
    get("no-passage").hidden = view !== null;
    get("passage").hidden = !view;
    if (!view) {
      const context = evidence.physicalContext.value;
      get("explore").hidden = true;
      get("suggestion").hidden = get("compare").hidden = get("departure").hidden = get("inspect").hidden = true;
      get("no-passage").textContent = context === "unknown" ? "It is not known how the yacht lies. Report it on Stay to plan a passage." : "The yacht is reported under way. A passage is planned only from where she lies.";
    }
    // The only thing to manage is the link to an active goal.
    get("passage-toggle").hidden = goal?.revision.status !== "active";
    if (!view || get("passage-toggle").hidden) {
      get("passage-panel").hidden = true;
      get("passage-toggle").setAttribute("aria-expanded", "false");
    }
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    // The same weekday can come twice on a longer timeline.
    const when = view && view.days.length > 7 ? (time: number) => dated(time, evidence.utcOffsetMinutes) : at;
    const looking = planning && isStationary(evidence.physicalContext.value);
    const studied = looking ? study.read(evidence, resourceRules(evidence)) : null;
    if (!studied) study.pause();
    const calculated = studied ? studied.routes : looking ? routesOf(evidence, resourceRules(evidence)) : null;
    const kinds: { value: PlanKind; label: string }[] = [
      ...(looking ? [{ value: "explore" as const, label: "Map" }] : []),
      ...(view ? [{ value: "idea" as const, label: "Passage idea" }] : []),
      ...(calculated || studied ? [{ value: "routes" as const, label: "Routes" }] : []),
    ];
    const kind = (kinds.find(({ value }) => value === planKind) ?? kinds[0])?.value ?? "none";
    get("plan-kind").hidden = kinds.length < 2 || inspected !== null;
    choices("plan-kind", kinds, kind);
    get("explore").hidden = kind !== "explore" || inspected !== null;
    if (!planning || get("explore").hidden) setFull(false);
    if (kind === "explore") renderExplore(evidence);
    const tried = kind === "explore" && applied && stops.length > 1 ? timed.read(timedInput(evidence)) : null;
    if (!tried) timed.pause();
    if (kind === "explore") renderDrawn(evidence, tried);
    const worked = kind === "explore" ? tried : kind === "routes" ? studied : null;
    routes = kind === "routes" ? calculated : tried?.routes ? { ...tried.routes, practice: true } : null;
    routePair = kind === "explore" ? routePairs.explore : routePairs.routes;
    if (planning && kind !== inspectedKind) {
      // What was looked along is of the other kind, or not there any more.
      if (inspected !== null) stopSailing();
      inspected = null;
      inspectedKind = kind;
    }
    for (const id of ["compare-route-0", "compare-route-1", "routes-info-toggle", "routes-basis", "routes-state"]) get(id).hidden = !routes;
    // On the map its own line says what is going on, so there is nothing to compare until there are routes.
    if (kind === "explore" && (!routes || routes.trouble)) {
      if (inspected !== null) stopSailing();
      inspected = null;
      get("explore").hidden = false;
      get("compare").hidden = get("inspect").hidden = get("passage").hidden = get("departure").hidden = get("no-passage").hidden = true;
      return;
    }
    if (!routes && worked) {
      // Nothing to choose from yet.
      if (inspected !== null) stopSailing();
      inspected = null;
      get("compare").hidden = get("routes-state").hidden = false;
      get("compare-title").textContent = "Compare routes";
      get("routes-state").textContent = worked.state === "failed" ? "The routes could not be worked out" : "Working out the routes";
      get("compare-table").hidden = get("inspect").hidden = get("compare-unit").hidden = true;
      get("passage").hidden = get("departure").hidden = get("no-passage").hidden = true;
      return;
    }
    if (!routes) {
      get("routes-info").hidden = true;
      get("routes-info-toggle").setAttribute("aria-expanded", "false");
      get("compare-title").textContent = "Compare";
      get("compare-table").hidden = false;
    }
    if (routes) {
      get("passage").hidden = get("departure").hidden = get("no-passage").hidden = true;
      return renderRoutes(evidence, routes, worked?.state === "working");
    }
    if (!view) return;
    renderDeparture(departure, when);
    if (planning) renderComparison(evidence, view, departure.choice, when);
    get("inspect").hidden = inspected === null;
    if (inspected !== null) {
      get("passage").hidden = get("compare").hidden = get("departure").hidden = true;
      const [side, departure] = [inspected, pair?.[inspected] ?? 0];
      const { hour, problem } = lookAt(view, departure, evidence.now);
      const { vintage, plan } = view;
      const rows = evidence.passage?.forecasts.find(({ issuedAt, receivedAt, model }) => vintage && issuedAt === vintage.issuedAt && receivedAt === vintage.receivedAt && model === vintage.model)?.intervals;
      if (planning)
        renderInspection(evidence, {
          title: view.name, labels: (pair ?? []).map((time) => (time === null ? null : when(time))), side, departure, problem, criteria: plan.criteria, arrives: true,
          moments: hour ? lookAlong(hour, plan, rows) : [],
          basis: vintage ? `${vintage.model}, issued ${when(vintage.issuedAt)}, used until ${when(vintage.expiresAt)}. Route ${plan.routeRevision}, assumptions ${plan.assumptionsRevision}. Estimated for leaving ${when(departure)} and keeping to the planned times.` : "",
        }, when);
    }
    get("passage-title").textContent = view.name;
    get("passage-goal").textContent = goal?.revision.goal.objective ?? "";
    get("passage-link").setAttribute("aria-pressed", String(view.goal !== null));
    get("passage-name").textContent = view.goal ?? "";
    get("passage-name").hidden = view.goal === null;
    get("passage-basis").textContent = view.vintage ? `${view.vintage.model}, issued ${at(view.vintage.issuedAt)}` : view.mismatch ? "The last forecast is for another route" : "";
    const suggestion = suggestPassage(view, when, suggestionSeen, planning, departure.choice ? { departure: departure.choice.departure, review: departure.status !== "tentative" } : null);
    if (planning && suggestion) suggestionSeen = suggestion.seen;
    get("suggestion").hidden = page !== "stay" || !suggestion;
    get("suggestion-text").textContent = suggestion?.text ?? "";
    get("suggestion-mark").textContent = suggestion?.mark ?? "";
    get("suggestion-mark").hidden = !suggestion?.mark;
    const [begin, end] = [view.days[0]!, view.days.at(-1)!];
    const place = (part: HTMLElement, from: number, until: number, [left, right] = [begin, end]) => {
      part.style.setProperty("left", `${(((from - left) / (right - left)) * 100).toFixed(2)}%`);
      part.style.setProperty("width", `${(((Math.min(until, right) - from) / (right - left)) * 100).toFixed(2)}%`);
      return part;
    };
    // As many names as there is room for on a phone.
    const [count, every] = [view.days.length - 1, view.days.length <= 7 ? 1 : view.days.length <= 11 ? 2 : 3];
    get("passage-scale").replaceChildren(
      ...view.days.slice(0, -1).map((start, index) => place(make("span", index % every ? "" : index === 0 ? "Today" : when(start).slice(0, -6)), start, start + (end - begin) / count)),
    );
    // Each hour stands for leaving at that full hour.
    // The time between windows is no opportunity, so it stays empty. Without any window it is said why.
    const offered = view.periods.filter(({ kind }) => kind !== "none");
    const chosen = offered.find(({ from, until }) => passageAt !== null && passageAt >= from && passageAt <= until) ?? view.best ?? offered[0] ?? view.periods[0];
    const focused = [...get("passage-periods").children].findIndex((part) => part === doc.activeElement);
    get("passage-periods").replaceChildren(
      ...offered.map((period) => {
        const { kind, from, until, hours } = period;
        const part = place(make("button", "", "period"), from, until + HOUR);
        part.setAttribute("type", "button");
        part.setAttribute("aria-pressed", String(period === chosen));
        part.dataset.kind = kind;
        const block = make("span", "", "block");
        block.setAttribute("aria-hidden", "true");
        if (kind === "window")
          for (const { from: first, until: last, best } of splitHours(hours)) {
            const piece = place(make("span"), first, last + HOUR, [from, until + HOUR]);
            piece.dataset.level = best.level;
            block.append(piece);
          }
        part.append(block, make("span", `${kind === "window" ? "Possible" : "Not known"} ${span(from, until, when)}`, "hidden-text"));
        part.addEventListener("click", () => {
          passageAt = period.kind === "window" ? period.best.departure : from;
          render();
        });
        return part;
      }),
    );
    if (focused >= 0) (get("passage-periods").children[focused] as HTMLElement | undefined)?.focus();

    const window = chosen?.kind === "window" ? chosen : null;
    get("passage-way").hidden = !window;
    if (window) place(get("passage-way"), window.best.departure, window.best.arrival).dataset.beyond = String(window.best.arrival > end);
    const describe = (kind: "window" | "none" | "unknown", from: number, until: number, why: string[], best: PassagePart["best"] | null) => {
      const item = make("li");
      item.dataset.level = kind === "window" && best ? best.level : kind;
      const short = (moment: number) => (sameDay(from, until, when) && sameDay(from, moment, when) ? when(moment).slice(-5) : when(moment));
      const title = make("p", "", "leave");
      title.append(make("strong", `${{ window: "Leave", none: "Not possible", unknown: "Not known" }[kind]} ${span(from, until, when)}`));
      if (kind === "window" && best) title.append(make("span", `${from === until ? "" : `Best ${short(best.departure)}, `}arrive ${short(best.arrival)}`));
      item.append(title);
      if (why.length) item.append(make("p", why.join(". "), "catch"));
      // The weather that is known is shown, also when a tank is not.
      if (kind !== "none" && best && !best.sample.unknown.length) item.append(factsOf(best));
      return item;
    };
    // Each part of a window is described, in the order it has on the line, and its best start can be compared.
    const choosers = () => [...get("passage-chosen").querySelectorAll<HTMLElement>("button")];
    const chooser = choosers().findIndex((button) => button === doc.activeElement);
    const comparable = (item: HTMLElement, { best }: PassagePart) => {
      const button = make("button", `Compare ${when(best.departure).slice(-5)}`, "choose");
      button.setAttribute("type", "button");
      button.setAttribute("aria-pressed", String(pair?.includes(best.departure) ?? false));
      button.setAttribute("aria-label", `Compare leaving ${when(best.departure)}`);
      button.addEventListener("click", () => {
        if (!pair || pair.includes(best.departure)) return;
        // The one put there last stays, and the other one makes room.
        pair = inOrder(best.departure, pairLatest !== null && pair.includes(pairLatest) ? pairLatest : pair[0]);
        pairLatest = best.departure;
        render();
      });
      item.append(button);
      return item;
    };
    get("passage-chosen").replaceChildren(
      ...(!chosen ? []
        : chosen.kind === "none" ? [describe("none", chosen.from, chosen.until, writeOver(chosen.hours), null)]
        : chosen.kind === "window" ? splitHours(chosen.hours).map((part) => comparable(describe("window", part.from, part.until, part.best.catches.flatMap(({ detail }) => detail ?? []), part.best), part))
        : splitHours(chosen.hours).map(({ from, until, best }) => describe("unknown", from, until, view.vintage ? [...best.catches.flatMap(({ detail }) => detail ?? []), ...best.missing] : [view.problem!], best))),
    );
    if (chooser >= 0) choosers()[chooser]?.focus();
    // A window that a new forecast has taken away does not disappear without a word.
    const everyHour = view.periods.flatMap((period) => period.hours);
    const [closed, opened] = (["closed", "opened"] as const).map((change) => writeHours(everyHour.filter((hour) => hour.change === change), (from, until) => span(from, until, when)));
    get("passage-changes").textContent = [closed && `No longer possible ${closed}`, opened && `Now possible ${opened}`].filter(Boolean).join(". ");
    get("passage-changes").hidden = !closed && !opened;

    const { criteria, segments, routeRevision, assumptionsRevision, supplies } = view.plan;
    const { water, fuel } = evidence.resources;
    const [per, hours] = [(value: number | null | undefined) => (value == null ? "not given" : `${value} L a day`), (value: number | null | undefined) => (value == null ? "not given" : `${value} h`)];
    const shown = view.periods[0]?.hours[0]?.reserves ?? null;
    const have = (arrival: Arrival) => `${arrival.now === null ? "Level not known" : `${litres(arrival.now)} now`}, reserve ${arrival.reserve === null ? "not given" : litres(arrival.reserve)}`;
    list("passage-notes", "li", [
      "An idea to explore, not a plan to go. It compares the forecast with your criteria only. Route, depth, hazards, traffic, the place of arrival, battery use and daylight are not checked, so green does not mean safe.",
      "Each block is a time when you could leave, checked at every full hour as far as the forecast reaches. Green is within your limits. Amber is within a tenth of one, or water or fuel may fall to your reserve. The colour says nothing about how good the sailing would be. Where nothing is shown, a limit is broken. Grey stripes are not known. The line below shows the passage from the best start to arrival.",
      "Compare puts two start times beside each other, with the wait before each. It chooses nothing. Choose says which one you prepare for.",
      `Sail / Motor, Wind and Waves open to show how the hours of the passage are spread, without the wait. Percentages are of the whole passage, with what is not known as its own part. Close, beam and downwind are the angle of the true wind to the heading of each leg. Motor, planned is a leg under engine. Motor, estimated is the rough estimate below. Where waves come from is against the same heading. A colour stands for a range of wind or wave height, never for a limit.`,
      "Best is a start time in the green, with as little motoring as possible, that stays furthest from your limits.",
      `Motoring is a rough estimate: legs planned under engine, and wherever the wind is below ${criteria.preferredWindMinKn} kn or closer than ${criteria.preferredAngleMinDeg}° to the bow. Fuel counts the engine hours you gave, or this estimate when it is more.`,
      `Your limits (${criteria.revision}): gusts up to ${criteria.maxGustKn} kn, waves up to ${criteria.maxWaveM} m and at least ${criteria.minPeriodS} s apart.`,
      `Assumed (route ${routeRevision}, ${assumptionsRevision}): ${segments.map((leg) => `${leg.id} ${leg.durationMinutes} min ${leg.propulsion === "sail" ? "sailing" : "motoring"} ${leg.headingDeg === null ? "on an unknown heading" : `on ${leg.headingDeg}°`} at ${leg.assumedSpeedKn ?? "unknown"} kn`).join(", ")}.`,
      view.vintage
        ? `Forecast: ${view.vintage.model}, ${view.vintage.source}, issued ${at(view.vintage.issuedAt)}, received ${at(view.vintage.receivedAt)}, valid until ${at(view.vintage.expiresAt)}.`
        : "There is no forecast that can be used now, so nothing is shown as possible.",
      ...(shown && supplies
        ? [
            `Water: ${have(shown.water)}. Use at anchor ${per(water?.usualLPerDay)}, higher ${per(water?.higherLPerDay)}. On passage ${per(supplies.water?.usualLPerDay)}, higher ${per(supplies.water?.higherLPerDay)}.`,
            `Fuel: ${have(shown.fuel)}. Engine on passage ${hours(supplies.fuel?.engineHoursUsual)}, higher ${hours(supplies.fuel?.engineHoursHigher)}, at ${fuel?.engine?.usualLPerH ?? "?"} L an hour, higher ${fuel?.engine?.higherLPerH ?? "?"}. Other diesel while it runs: ${fuel?.otherLPerH == null ? "not given" : `${fuel.otherLPerH} L an hour`}. With the engine off: ${per(supplies.fuel?.engineOffLPerDay)}.`,
            `What is left on arrival is worked out from the level now, the wait and the passage. These assumptions were entered ${at(view.plan.enteredAt)} and hold until ${at(supplies.expiresAt)}. No refill is counted. Where you could refill has to be looked into.`,
          ]
        : ["Water and fuel for the passage are not worked out, because no use was given."]),
      ...(view.compared === null ? [] : ["problem" in view.compared ? `Not compared with the forecast before. ${view.compared.problem}.` : `What is no longer or now possible is since the forecast issued ${at(view.compared.issuedAt)}.`]),
    ]);
    get("passage-supplies").hidden = !shown || !view.windows.length;
    const amount = (left: { left: number; margin: number } | null) => (left ? `${litres(left.left)} (${Math.round(left.margin) > 0 ? "+" : left.margin < 0 ? "−" : ""}${Math.abs(Math.round(left.margin))})` : "?");
    get("passage-stocks").replaceChildren(
      ...view.windows.flatMap(({ best }) => {
        const left = best.reserves;
        if (!left) return [];
        const line = make("tr");
        line.dataset.first = "true";
        line.append(make("td", when(best.departure)), ...[left.water.usual, left.water.higher, left.fuel.usual, left.fuel.higher].map((entry) => {
          const cell = make("td", amount(entry));
          cell.dataset.outside = String(entry !== null && entry.margin <= 0);
          return cell;
        }));
        return [line];
      }),
    );
    get("passage-conditions").hidden = !view.windows.length;
    get("passage-legs").replaceChildren(
      ...view.windows.flatMap(({ best }) =>
        best.sample.encounters.map((met, index) => {
          const line = make("tr");
          line.dataset.first = String(index === 0);
          const angle = (deg: number | null) => (deg === null ? "?" : `${Math.round(deg)}°`);
          const wind = make("td", `${strength({ speedKn: met.windKn, gustKn: met.gustKn })} at ${angle(met.windAngleDeg)}`);
          wind.dataset.outside = String(met.limits.includes("Gust above limit"));
          const waves = make("td", `${met.waveM ?? "?"} m, ${met.periodS ?? "?"} s at ${angle(met.waveAngleDeg)}`);
          waves.dataset.outside = String(met.limits.some((limit) => /wave/i.test(limit)));
          line.append(make("td", span(met.from, met.until, when)), make("td", met.segmentId), wind, waves);
          return line;
        }),
      ),
    );
  }
  function renderFuel(evidence: Evidence, outlook: FuelOutlook | null): void {
    const fuel = evidence.resources.fuel ?? null;
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    const tried = outlook?.tried ?? null;
    // Without a tank size the picture is as high as what is left.
    const drawn = outlook && { ...outlook, capacity: outlook.capacity ?? (outlook.now === null ? null : Math.max(outlook.now, outlook.reserve ?? 0) * 1.1 || null) };
    renderOutlook("fuel", drawn, outlook?.span ?? 1, tried !== null, litres, outlook ? [0, 1, 2, 3].map((part) => ({ hour: (part * outlook.span) / 4, name: part === 0 ? "0 h" : `${(part * outlook.span) / 4} h` })) : []);
    get("fuel-trend").hidden = !outlook?.hours;
    get("fuel-level").textContent = outlook?.now == null ? "--" : litres(outlook.now);
    get("fuel-basis").textContent = outlook?.hours && fuel?.engine ? `Engine hours, ${fuel.engine.operatingPoint}` : "";
    if (tried) {
      const line = make("span", "", "tried-hours");
      line.style.setProperty("left", `${((tried.hours / outlook!.span) * 100).toFixed(1)}%`);
      get("fuel-trend").querySelector(".lane-picture")!.append(line);
      get("fuel-summary").textContent = `After ${tried.hours} engine hours`;
      get("fuel-summary").dataset.concern = "false";
    }
    get("fuel-hours").textContent = outlook?.hours ? `${whatIf.engineHours} h` : "--";
    get<HTMLButtonElement>("fuel-less").disabled = !outlook?.hours || whatIf.engineHours === 0;
    get<HTMLButtonElement>("fuel-more").disabled = !outlook?.hours || whatIf.engineHours === MAX_ENGINE_HOURS;
    const result = (name: string, { left, margin }: Remaining) => `${name}: ${litres(left)}, ${Math.round(Math.abs(margin)) === 0 ? "at reserve" : `${litres(Math.abs(margin))} ${margin < 0 ? "below" : "above"} reserve`}`;
    list("fuel-after", "p", tried ? [result("Usual burn", tried.usual), tried.higher ? result("Higher burn", tried.higher) : "Higher burn: not known"] : []);

    const lasting = (from: number, to: number) => (to - from >= 2 * DAY ? `${Math.floor((to - from) / DAY)} days` : `${Math.floor((to - from) / HOUR)} h`);
    const burn = (value: number | null | undefined) => (value == null ? "not entered" : `${value} L an hour`);
    list("fuel-notes", "li", fuel
      ? [
          "The line is the fuel left as the engine runs. Lying here with the engine off uses none of it. Shading is higher burn. Amber is below your reserve.",
          fuel.report ? `${litres(fuel.report.litres)} usable${fuel.capacityL === null ? "" : ` of ${litres(fuel.capacityL)} (${Math.round((fuel.report.litres / fuel.capacityL) * 100)}%)`}, reported by the crew at ${at(fuel.report.at)}, valid for ${lasting(fuel.report.at, fuel.report.expiresAt)}.` : "Nobody has reported how much fuel is left.",
          `Engine${fuel.engine ? `, ${fuel.engine.operatingPoint}` : ""}: ${burn(fuel.engine?.usualLPerH)}, higher ${burn(fuel.engine?.higherLPerH)}. Other diesel use while it runs: ${fuel.otherLPerH === 0 ? "none" : burn(fuel.otherLPerH)}. Entered ${at(fuel.enteredAt)}, valid for ${lasting(fuel.enteredAt, fuel.expiresAt)}.`,
          "A refill counts only once it is reported. Distance and arrival are not worked out.",
        ]
      : ["Fuel left, reserve and engine burn have not been given."]);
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
    get("readings-chosen").textContent = points.map((id) => POINTS[id].label).join(", ") || "None";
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

  const swatch = (colour: string): HTMLElement => {
    const mark = make("i", "", "swatch");
    mark.style.setProperty("background-color", colour);
    return mark;
  };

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
        const entry = make("span");
        entry.append(swatch(colour(at)), `${at}${index === stops.length - 1 ? "+" : ""}`);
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
  /** General settings are a page of their own. It goes back to where it was opened. */
  function showSettings(open: boolean): void {
    if (open) settingsFrom = get("weather").hidden ? "front" : "weather";
    get(settingsFrom).hidden = open;
    get("settings").hidden = !open;
    get("open-settings").setAttribute("aria-expanded", String(open));
    get(open ? "settings-title" : "open-settings").focus();
    if (open) get("settings-title").scrollIntoView?.({ block: "center" });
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
    session = sessionOf(run.scenario);
    goals = readGoals(loadGoals(), session);
    editing = null;
    get("goal-panel").hidden = true;
    get("goal-toggle").setAttribute("aria-expanded", "false");
    notice = null;
    whatIf = NO_CHANGE;
    pair = pairLatest = inspected = null;
    routePairs = noRoutes();
    study.forget();
    startDraft();
    planKind = "explore";
    suggestionSeen = null;
    passageAt = null;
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
  /** The only way that what is known about the yacht changes. Pages never call it. */
  function reportYacht(value: PhysicalContext): void {
    if (evidenceOf(run).physicalContext.value !== value) run = report(run, { kind: "physical-context", value });
  }
  /** Looking at another page. It reports nothing and changes nothing in the run. */
  function showPage(next: Page): void {
    if (page === next) return;
    page = next;
    render();
    fullFrom = 0;
    doc.defaultView?.scrollTo?.(0, 0);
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
      // What was looked at later is not known yet at the start.
      suggestionSeen = passageAt = pair = pairLatest = inspected = null;
      routePairs = noRoutes();
      study.forget();
      run = rewind(run);
      startDraft();
      play(() => run.now >= stopAt);
    } else if (command.kind === "scenario") load(command.index);
    else if (command.kind === "intention") {
      const { value } = command;
      const intention: Intention = value.startsWith("leave:") ? { kind: "leave", at: Number(value.slice(6)) } : { kind: value === "stay" ? "stay" : "unknown" };
      run = report(run, { kind: "intention", value: intention });
    } else if (command.kind === "context") reportYacht(command.value);
    else if (command.kind === "style") cardStyle = command.value;
    else if (command.kind === "import") importScenario(command.text);
    render();
  }
  link.listen(obey);
  get("open-controls").addEventListener("click", openControls);

  for (const button of holdButtons) {
    button.addEventListener("click", () => {
      reportYacht(button.dataset.context as PhysicalContext);
      render();
    });
  }
  const menuOpen = () => get("menu").dataset.open === "true";
  /** On a narrow screen only. On a wide one the pages are always there, and this shows nothing. */
  function openMenu(open: boolean): void {
    get("menu").dataset.open = String(open);
    get("open-pages").setAttribute("aria-expanded", String(open));
  }
  get("open-pages").addEventListener("click", () => openMenu(!menuOpen()));
  get("menu").addEventListener("click", (event) => {
    if (event.target === get("menu")) openMenu(false);
  });
  // Going on with the header or the keys folds it as well.
  for (const type of ["pointerdown", "focusin"])
    doc.addEventListener(type, (event) => {
      if (menuOpen() && !get("menu").contains(event.target as Node) && !get("open-pages").contains(event.target as Node)) openMenu(false);
    }, true);
  doc.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !menuOpen()) return;
    // The menu only, and not the full map behind it as well.
    event.stopImmediatePropagation();
    openMenu(false);
    get("open-pages").focus();
  }, true);
  for (const button of pageButtons) {
    button.addEventListener("click", () => {
      const folded = menuOpen();
      openMenu(false);
      // The menu is also there on the hourly page and in the settings, where it leads back to the front page.
      if (!get("settings").hidden) {
        showSettings(false);
        button.focus();
      }
      if (!get("weather").hidden) {
        closeWeather();
        button.focus();
      }
      showPage(button.dataset.page as Page);
      if (folded) get("open-pages").focus();
    });
  }
  get("open-settings").addEventListener("click", () => showSettings(get("settings").hidden));
  get("close-settings").addEventListener("click", () => showSettings(false));
  get("goal-toggle").addEventListener("click", () => openGoal(!editing));
  get("goal-cancel").addEventListener("click", () => openGoal(false));
  get("goal-panel").addEventListener("submit", (event) => {
    event.preventDefault();
    const optional = (name: string) => goalInput(name).value.trim() || null;
    if (changeGoal({ kind: "save", goal: { objective: goalInput("objective").value, preferredPeriod: optional("period"), preferences: optional("preferences"), constraints: optional("constraints") } })) openGoal(false);
  });
  get("goal-pause").addEventListener("click", () => {
    if (!changeGoal({ kind: editing?.seen?.revision.status === "paused" ? "resume" : "pause" })) return;
    // Text that is not saved yet stays in the fields.
    const seen = goalAt(goals.list, run.now);
    editing = { seen, key: JSON.stringify([seen, false]) };
    get("goal-error").textContent = "";
    render();
  });
  get("goal-archive").addEventListener("click", () => {
    if (changeGoal({ kind: "archive" })) openGoal(false);
  });
  get("goal-delete").addEventListener("click", () => {
    if (!deleteAsked) {
      deleteAsked = true;
      render();
      return;
    }
    // Only what the button named is deleted, even when another tab has changed or damaged it since.
    const kept = readGoals(loadGoals(), session);
    if (kept.problem !== goals.problem || JSON.stringify(kept.list) !== JSON.stringify(goals.list)) {
      get("goal-error").textContent = "Not deleted. The goals were changed in another tab. Close this and open it again.";
      return;
    }
    if (!saveGoals(goals.problem === "all" ? null : withoutGoals(loadGoals(), session))) {
      get("goal-error").textContent = "Not deleted. This browser would not allow it.";
      return;
    }
    openGoal(true);
  });
  // Information and manage: an icon that opens and closes its panel.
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
  opens("energy-info-toggle", "energy-info");
  opens("water-info-toggle", "water-info");
  // Every what-if starts from what is expected, and closing its pane ends it, so the page always shows what is expected.
  opens("energy-toggle", "energy-panel");
  opens("water-toggle", "water-panel");
  get("suggestion-toggle").addEventListener("click", () => {
    planKind = "idea";
    showPage("plan");
    get("passage-title").focus({ preventScroll: true });
  });
  opens("departure-info-toggle", "departure-info");
  opens("departure-toggle", "departure-panel");
  const viewNow = () => {
    const evidence = evidenceOf(run);
    return { evidence, view: viewPassage(evidence, goalAt(goals.list, evidence.now), resourceRules(evidence).staleAfterMs) };
  };
  for (const side of [0, 1] as const) {
    for (const [name, by] of [["earlier", -1], ["later", 1]] as const)
      get(`compare-${name}-${side}`).addEventListener("click", () => {
        if (routes) {
          const choice = routePair[side];
          const next = choice && stepRoute(routes, choice, by, routePair[1 - side]?.id ?? null);
          if (next) routePair[side] = next;
          return render();
        }
        const { view } = viewNow();
        const [time, other] = [pair?.[side] ?? null, pair?.[1 - side as 0 | 1] ?? null];
        const next = view && time !== null ? stepFrom(view, time, by, other) : null;
        if (next === null) return;
        // The columns stay where they are while a time is moved, so the button under the finger does too.
        pair = side === 0 ? [next, other] : [other!, next];
        pairLatest = next;
        render();
      });
    get(`compare-route-${side}`).addEventListener("change", (event) => {
      const chosen = routes?.samples.find(({ id }) => id === (event.target as HTMLSelectElement).value);
      routePair[side] = routes && chosen ? choiceOf(routes, chosen) : null;
      render();
    });
    get(`compare-inspect-${side}`).addEventListener("click", () => openInspection(side));
    get(`compare-choose-${side}`).addEventListener("click", () => {
      const { evidence, view } = viewNow();
      const time = pair?.[side] ?? null;
      if (!view || time === null) return;
      prepareFor(evidence, view, evidence.passage?.chosen?.departure === time ? null : lookAt(view, time, evidence.now).hour);
    });
  }
  const decide = (pick: (view: DepartureView) => PassageHour | null) => () => {
    const { evidence, view } = viewNow();
    if (view) prepareFor(evidence, view, pick(viewDeparture(evidence, view)));
  };
  get("departure-earlier").addEventListener("click", decide(({ earlier }) => earlier));
  get("departure-later").addEventListener("click", decide(({ later }) => later));
  get("departure-keep").addEventListener("click", decide(({ hour }) => hour));
  get("departure-clear").addEventListener("click", decide(() => null));
  opens("passage-info-toggle", "passage-info");
  opens("routes-info-toggle", "routes-info");
  onChoice("plan-kind", (value) => (planKind = value as PlanKind));
  opens("explore-info-toggle", "explore-info");
  const tapped = () => {
    if (!hold.spent()) selectPoint(null);
  };
  /** The place under a point of the window, on whichever map is there. */
  const placeUnder = (x: number, y: number): Point | null => {
    const { left, top, width, height } = get("explore-map").getBoundingClientRect();
    if (planMap) {
      const [lon, lat] = planMap.placeAt(x - left, y - top);
      return [lon, lat];
    }
    if (!areaChart || !width || !height) return null;
    const [lon, lat] = geographic(areaChart.placeOf((x - left) / width, (y - top) / height));
    return [lon, lat];
  };
  const hold = watchHold(get("explore-frame"), get("explore-ring"), (x, y) => {
    const place = placeUnder(x, y);
    if (place) placePoint(place);
  }, (target) => (planMap !== null || areaChart !== null) && get("explore-map").contains(target) && !target.closest(".map-end"));
  const placeMiddle = () => {
    const { left, top, width, height } = get("explore-map").getBoundingClientRect();
    const place = placeUnder(left + width / 2, top + height / 2);
    if (place) placePoint(place);
  };
  get("explore-add").addEventListener("click", placeMiddle);
  get("explore-map").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !(event.target as Element).closest(".map-end")) placeMiddle();
  });
  // The still map has no buttons on it, so a tap goes to the point that is under it.
  get("explore-map").addEventListener("click", (event) => {
    if (mapState !== "still" || !areaChart || hold.spent()) return;
    const { width } = get("explore-map").getBoundingClientRect();
    const place = placeUnder(event.clientX, event.clientY);
    const metres = (width ? (boxOf(area)[2]![0] - boxOf(area)[0]![0]) / width : 0) * 22;
    const away = stops.map((point) => { const [a, b] = [project(point), project(place ?? point)]; return place ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Infinity; });
    const near = away.indexOf(Math.min(...away));
    if (near < 0 || away[near]! > metres) selectPoint(null);
    else tapPoint(near);
  });
  get("explore-undo").addEventListener("click", () => {
    const last = before.at(-1);
    if (!last) return;
    before = before.slice(0, -1);
    stops = last.stops;
    if (last.times) setTimes(last.times);
    selected = null;
    calculate();
    keepRoute();
    render();
    if (get("explore-undo").hidden) get("explore-add").focus();
  });
  get("explore-clear").addEventListener("click", () => {
    // The times belong to the points, so they go with them and come back with them.
    const times = timeTexts;
    setTimes(FLEXIBLE);
    draw([], times);
    get("explore-undo").focus();
  });
  get("explore-from-yacht").addEventListener("click", () => {
    const fix = currentPosition(evidenceOf(run), RULES.readingStaleMs);
    if (!fix || stops.length) return;
    draw([[fix.lonDeg, fix.latDeg]]);
    get("explore-add").focus();
  });
  get("explore-point-remove").addEventListener("click", () => {
    if (selected !== null) draw(stops.filter((_, index) => index !== selected));
    get("explore-add").focus();
  });
  get("map-in").addEventListener("click", () => planMap?.zoom(1));
  get("map-out").addEventListener("click", () => planMap?.zoom(-1));
  get("map-fit").addEventListener("click", () => {
    planMap?.fit(stops.length ? stops : [[area[0], area[1]], [area[2], area[3]]]);
  });
  get("map-yacht").addEventListener("click", () => {
    const fix = currentPosition(evidenceOf(run), RULES.readingStaleMs);
    if (fix) planMap?.fit([[fix.lonDeg, fix.latDeg]]);
  });
  get("explore-full").addEventListener("click", () => setFull(!mapFull));
  get("explore-attention").addEventListener("click", () => {
    setFull(false);
    fullFrom = 0;
    doc.defaultView?.scrollTo?.(0, 0);
    get("headline").focus({ preventScroll: true });
  });
  doc.addEventListener("keydown", (event) => {
    if (!mapFull || event.key !== "Escape") return;
    setFull(false);
    get("explore-full").focus({ preventScroll: true });
  });
  doc.defaultView?.addEventListener?.("popstate", () => {
    if (mapFull) {
      setFull(false, false);
      get("explore-full").focus({ preventScroll: true });
    } else doc.defaultView?.scrollTo?.(0, fullFrom);
    doc.defaultView!.history.scrollRestoration = "auto";
  });
  doc.defaultView?.addEventListener?.("resize", placeFull);
  for (const field of Object.keys(TIMES) as TimeField[]) {
    const input = get<HTMLInputElement>(`time-${field}`);
    const set = (text: string) => {
      timeTexts = { ...timeTexts, [field]: text };
      keepRoute();
      render();
    };
    // Half a date is empty to the browser, and is not the same as no date.
    input.addEventListener("change", () => set(input.validity?.badInput ? "?" : input.value.slice(0, 16)));
    get(`time-${field}-clear`).addEventListener("click", () => {
      input.value = "";
      set("");
      input.focus();
    });
  }
  const pickAt = (x: number) => {
    const { left, width } = get("timeline-strip").getBoundingClientRect();
    if (!strip || !width) return;
    const time = strip.from + ((x - left) / width) * (strip.until - strip.from);
    pickTime(strip.marks.reduce((best, mark) => (Math.abs(mark.departure - time) < Math.abs(best.departure - time) ? mark : best)));
  };
  get("timeline-strip").addEventListener("click", (event) => pickAt(event.clientX));
  get("timeline-strip").addEventListener("keydown", (event) => {
    if (!strip) return;
    const now = strip.marks.findIndex(({ id }) => id === pickedId());
    const last = strip.marks.length - 1;
    const next = event.key === "ArrowRight" || event.key === "ArrowUp" ? Math.min(last, now + 1) : event.key === "ArrowLeft" || event.key === "ArrowDown" ? Math.max(0, now - 1) : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    if (next === null) return;
    event.preventDefault();
    pickTime(strip.marks[next]);
  });
  opens("passage-toggle", "passage-panel");
  get("passage-link").addEventListener("click", () => {
    const goal = goalAt(goals.list, run.now);
    if (goal?.revision.status !== "active") return;
    run = report(run, { kind: "passage-goal", value: evidenceOf(run).passage?.goalId === goal.id ? null : goal.id });
    render();
  });
  opens("fuel-info-toggle", "fuel-info");
  opens("fuel-toggle", "fuel-panel");
  get("fuel-toggle").addEventListener("click", () => {
    whatIf = { ...whatIf, engineHours: 0 };
    render();
  });
  for (const [id, by] of [["fuel-less", -1], ["fuel-more", 1]] as const) {
    get(id).addEventListener("click", () => {
      whatIf = { ...whatIf, engineHours: Math.min(MAX_ENGINE_HOURS, Math.max(0, whatIf.engineHours + by)) };
      render();
    });
  }
  get("energy-toggle").addEventListener("click", () => {
    whatIf = { ...whatIf, activities: 0 };
    render();
  });
  get("water-toggle").addEventListener("click", () => {
    whatIf = { ...whatIf, litresPerDay: null };
    render();
  });
  const showEnergy = (change: Partial<EnergyDisplay>) => {
    energyDisplay = { ...energyDisplay, ...change };
    saveEnergy(energyDisplay);
  };
  get("inspect-play").addEventListener("click", () => (sailing === null ? startSailing() : stopSailing()));
  onChoice("inspect-which", (value) => {
    stopSailing();
    // As far along the other one, so that the same part of both can be looked at.
    inspected = value === "1" ? 1 : 0;
    render();
  });
  get("inspect-close").addEventListener("click", () => {
    stopSailing();
    const side = inspected ?? 0;
    inspected = null;
    render();
    get(`compare-inspect-${side}`).focus();
    doc.defaultView?.scrollTo?.(0, inspectedFrom);
  });
  {
    const lanes = get("inspect-lanes");
    const point = (event: PointerEvent) => {
      const { left, width } = lanes.getBoundingClientRect();
      const total = Number(lanes.getAttribute("aria-valuemax")) * 60_000;
      if (inspected === null || !width) return;
      // To five minutes. The buttons go to the exact changes.
      moveInspection(inspectedStart + Math.round(((event.clientX - left) / width) * total / 300_000) * 300_000);
    };
    lanes.addEventListener("pointerdown", (event) => {
      stopSailing();
      lanes.setPointerCapture(event.pointerId);
      point(event);
    });
    lanes.addEventListener("pointermove", (event) => {
      if (lanes.hasPointerCapture(event.pointerId)) point(event);
    });
    lanes.addEventListener("keydown", (event) => {
      const by = ({ ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -6, PageUp: 6, Home: -Infinity, End: Infinity } as Record<string, number>)[event.key];
      if (by === undefined || inspected === null) return;
      event.preventDefault();
      stopSailing();
      moveInspection(inspectedStart + inspectedMs + by * 3_600_000);
    });
  }
  onChoice("compare-unit", (value) => {
    spreadUnit = value === "percent" ? "percent" : "hours";
    render();
  });
  onChoice("energy-mode", (value) => showEnergy({ mode: value === "now" ? "now" : "trend" }));
  get("energy-charge").addEventListener("click", () => {
    showEnergy({ unit: energyDisplay.unit === "%" ? "kWh" : "%" });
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
  get("anchor-power").addEventListener("click", () => {
    setWatch((evidence) => (evidence.anchor && evidence.anchor.state !== "off" ? { ...evidence.anchor, state: "off" } : startWatch(evidence.anchor, currentPosition(evidence, RULES.readingStaleMs))));
    // Away from the anchorage the panel goes with the alarm, and the focus must not be lost with it.
    if (get("anchor").hidden) get("headline").focus({ preventScroll: true });
  });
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
  resetDraft();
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
