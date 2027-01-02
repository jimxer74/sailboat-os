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
import { loadValidity, saveValidity, WEATHER_KEY, loadEnergy, loadHeader, parseEnergy, saveEnergy, saveHeader, type EnergyDisplay, loadGoals, loadRoute, saveGoals, saveRoute } from "./preferences.js";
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
import { breaches, choiceOf, lookAtRoute, rememberRoutes, routeName, stepRoute, writeRoutesState, type RouteChoice, type RouteOption, type Routes } from "./routes.js";
import { readRoute, writeRoute, type Camera } from "./kept-route.js";
import { mountSimulation, type Simulation } from "./simulate.js";
import { legAt, lightOf, type Leg } from "./sail-plan.js";
import { paintSpot } from "./weather-spot.js";
import { timeStrip } from "./time-strip.js";
import { ARCHIVE_NOTES, ArchiveError, cellsOf, firstOf, spotsOf, type ArchiveEntry, type ArchiveHour, type ArchiveReader, type Layer } from "./weather-archive.js";
import { areas, latitudes, demandFor, type Area, type AreaQuote } from "./weather-archive.js";
import { SECTORS, lightAt, lookAround, seaAround, placeAt as placeTowards, ringOf, sectorOf, shapesOf, spanOf, type Daylight, type Length, type Sea, type Sector, type Span } from "./opportunity.js";
import { MAX_POINTS, NO_WEATHER, sailsNote, SAILING_NOTES, practiceMargin, practiceQuestion, isCovered, practiceNotes, practiceRoute, practiceStart, practiceUntil, readDraft, textsOf, timesOfOrdered, writePlace, type Place as Point, type Read } from "./explore.js";
import { FLEXIBLE, TIMES, criteriaOf, labelTimes, marksOf, onePerDeparture, readTimes, rememberTiming, stateOf, writeSearch, writeStatus, type DepartureMark, type TimeField, type TimeLabel, type TimeTexts, type Timed } from "./timing.js";
import { watchHold } from "./hold.js";
import { openPlanMap, type InView, type PlanMap } from "./map/embed.js";
import { boxOf, chartOf, frameAround, ionian, landRevision, openWays, readLand, rememberStudy, showLand, showNames, type ChartRoute, type Frame, type Land } from "./study.js";
import { describeSea, SEA, seaExposure, writeSea, type SeaFilter, type SeaSide } from "./sea-exposure.js";
import { sailActivities, type SailActivities } from "./sail-activities.js";
import { daylightAt, passageLight } from "./daylight.js";
import { drawArea, type AreaChart, type OptionsMark } from "./chart.js";
import { feltAt, inkOn, NOWHERE, slotsOf, waveFromAt, windFromAt, writeFrom, type Cell, type From, type Slot } from "./details.js";
import { follow, lookAlong, momentAt, ticks, writeOverAt, type Moment } from "./inspect.js";
import { placesOnWays } from "./option-marks.js";
import { exposure, illustrate, illustration, premise, caveat } from "./wave-exposure.js";
import { forecastPanel, assumptions, source } from "./passage-weather/panel.js";
import { prepareRoute } from "./passage-weather/presentation.js";
import { forecastChoices, forecastFigures, figuresOf, type Alternative } from "./alternatives.js";
import { closestOf, windowsOf, type DepartureWindow } from "./windows.js";
import { distribute, pointOfSail, sailingShare, spreadOf, writeShares, type Distribution, type Extreme, type Share, type Spread, type Unit } from "./distribution.js";
import { arrangement, engineMs, sailWord, storyOf, writeSails, type SailStory } from "./sail-configurations.js";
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

export function mount(doc: Document, supplied: Scenario[], link: Link<Report, Command>, openControls: () => void, { practiceWeather = false, trial = "", changingTrial = "", reefTrial = "", assistTrial = "", swellTrial = "", chopTrial = "", wholeTrial = "", sailingTrial = null as { id: string; daylight: Daylight } | null, archive = null as ArchiveReader | null } = {}): void {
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
  const practising = () => practiceWeather || (current < supplied.length && [trial, changingTrial, reefTrial, assistTrial, swellTrial, chopTrial, wholeTrial, sailingTrial?.id].includes(run.scenario.id));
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
  type PlanView = "map" | "compare" | "simulate";
  let planKind: PlanKind = "explore";
  /** What else than the route on the map there is to compare, and whether that one can be. */
  let others: PlanKind[] = [];
  let canCompare = false;
  /** What is tried out on Plan. It is only on this page: never reported, and gone with the scenario. */
  /** A moment in the window that is explained under the map. The first one until the crew chooses another. */
  let windowAt: number | null = null;
  /** The letters of the departures that are told, and what only the map knows about a compared one. */
  let letters = new Map<string, string>();
  let drawnLines: { way: string; ids: string[]; places: Point[] } = { way: "", ids: [], places: [] };
  let wishes = new Map<string, { spareMs: number | null; disliked: boolean }>();
  function clearForecastSelection() {
    routePairs.explore = [null,null];
    mapOffers = [];
    moved.clear();
    simulated = simulatedChoice = focused = null;
    windowAt = null;
    stopSailing();
    simulation.clear();
  }
  const forecast = archive?.passage && forecastPanel<Timed>(get("route-forecast"),archive,() => {
    clearForecastSelection();
    render();
  },render,() => openSaved());
  const validity = get("weather-validity") as HTMLSelectElement;
  function refreshValidity() {
    const hours = loadValidity();
    validity.querySelectorAll("option").forEach(option => { option.selected = option.value === String(hours); });
    forecast?.setValidity(hours);
  }
  refreshValidity();
  validity.onchange = () => {
    const hours = Number(validity.value);
    get("weather-storage").textContent = saveValidity(hours) ? "" : "This change applies only until reload.";
    forecast?.setValidity(hours);
  };
  validity.ownerDocument.defaultView?.addEventListener("storage", event => {
    if (!event.key || event.key === WEATHER_KEY) refreshValidity();
  });
  const timed = rememberTiming(() => {
    // A departure stays chosen only while the same one is still worked out.
    const found = applied && timed.read(timedInput(evidenceOf(run)));
    if (found && found.state === "ready") {
      if (found.view) routePairs.explore.forEach((choice, side) => {
        const there = (wanted: string) => found.view!.candidates.some(({ id }) => id === wanted);
        if (choice && !there(choice.id)) routePairs.explore[side] = null;
        else if (choice?.option && !there(choice.option.id)) delete choice.option;
      });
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
  /** The whole coastline of a frame: of the practice area for the still map, and around a place for its directions. Null could not be read. */
  const lands = new Map<string, Land | null | "asked">();
  let landSeen = 0;
  function landOf(frame: Frame): Land | null | "asked" {
    const key = `${frame.id} ${landRevision()}`;
    const known = lands.get(key);
    if (known !== undefined) return known;
    lands.clear();
    lands.set(key, "asked");
    void readLand(frame, true).then((found) => { if (lands.has(key)) lands.set(key, found); render(); });
    return "asked";
  }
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
  /** Whose map fills the window, or did last. */
  let fullOf: "explore" | "inspect" = "explore";
  let fullFrom = 0;
  let areaChart: AreaChart | null = null;
  /** Map, Compare and Simulate are the same three everywhere on Plan. */
  let planView: PlanView = "map";
  /** The passage in Simulate by its id. It stays when the crew looks at something else. */
  let simulated: string | null = null;
  /** The same as it was chosen on the map, so that it is still named when it is not told there any more. */
  let simulatedChoice: RouteChoice | null = null;
  let entering = false;
  let mapOffers: Offer[] = [];
  /** What the map says of each departure: within the limits, close to one, over one or not known. */
  let levels = new Map<string, Level>();
  /** Where wind and waves come from in the details: against the bow, or against north. */
  let detailsFrom: "relative" | "true" = "relative";
  /** The option whose way stands out on the map. It is only looked at there, and not compared by it. */
  let focused: string | null = null;
  /** Options that leave at another hour than on the map, by their own id. The same in Compare and in Simulate. */
  const moved = new Map<string, RouteChoice>();
  let inspectedStart = 0;
  let inspectedKind: PlanKind | "none" = "none";
  let inspectedMs = 0;
  let moveInspection: (time: number) => void = () => {};
  let simulation: Simulation;
  /** The boat sails along by herself only while this is set. */
  let sailing: ReturnType<typeof setTimeout> | null = null;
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
    renderViews();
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
  const sailAndMotor = ({ departure, arrival, motoringMs }: Pick<Judged, "departure" | "arrival" | "motoringMs">) => {
    const whole = arrival - departure;
    const sailing = motoringMs >= HOUR && whole - motoringMs >= HOUR ? `${Math.round(whole / HOUR) - Math.round(motoringMs / HOUR)} h` : duration(whole - motoringMs);
    return { sailing: motoringMs < whole ? sailing : null, motoring: motoringMs ? duration(motoringMs) : null };
  };
  /** Wind, waves, sailing and motoring, and what is left on arrival, for one start time. */
  type Told = Pick<Judged, "departure" | "arrival" | "motoringMs" | "reserves"> & { worst: Judged["sample"]["knownMax"]; nm?: number | null };
  const factsOf = (best: Told): HTMLElement => {
    const facts = make("div", "", "stocks");
    const knownMax = best.worst;
    const [wind, waves] = [make("span", "", "stock"), make("span", "", "stock")];
    wind.append(make("span", "Up to"), make("strong", `${strength({ speedKn: knownMax.windKn, gustKn: knownMax.gustKn })} kn`));
    if (knownMax.waveM !== null) waves.append(waveMark(knownMax.waveM));
    waves.append(make("span", "Waves ", "hidden-text"), make("strong", `${knownMax.waveM ?? "?"} m`));
    const { sailing, motoring } = sailAndMotor(best);
    const way = make("span", "", "stock");
    if (sailing) way.append(make("span", "Sail"), make("strong", sailing));
    if (motoring) way.append(make("span", "Motor"), make("strong", motoring));
    facts.append(wind, waves, way);
    if (best.nm != null) facts.append(make("span", `${Number(best.nm.toFixed(1))} NM`, "stock"));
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
      if (hour && hour.level !== "none" && !hour.sample.unknown.length) item.append(factsOf({ ...hour, worst: hour.sample.knownMax }));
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

  /** How far it really moves, which is more than an hour when the next one is compared already. */
  function writeStep(button: HTMLButtonElement, sign: "−" | "+", from: number, to: number | null, what: string): void {
    const minutes = to === null ? 60 : Math.round(Math.abs(to - from) / 60_000);
    button.disabled = to === null;
    button.textContent = `${sign}${minutes % 60 ? `${minutes} min` : `${minutes / 60}h`}`;
    button.setAttribute("aria-label", `${button.textContent}, ${sign === "+" ? "later" : "earlier"} than ${what}`);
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
      earlier.hidden = later.hidden = button.hidden = !option;
      if (!option) return;
      writeStep(earlier, "−", option.departure, stepFrom(view, option.departure, -1, other), time);
      writeStep(later, "+", option.departure, stepFrom(view, option.departure, 1, other), time);
      get(`compare-letter-${side}`).hidden = true;
      const picked = choice?.departure === option.departure;
      const possible = option.hour?.level === "good" || option.hour?.level === "catch";
      button.disabled = !picked && !possible;
      button.textContent = picked ? "Chosen" : "Choose";
      button.setAttribute("aria-pressed", String(picked));
      button.setAttribute("aria-label", picked ? `Chosen, leaving ${time}. Press to clear` : `Choose to prepare for leaving ${time}`);
    });
  }

  /** Both beside each other. `route` is there for a calculated one, which is known to the minute. */
  const lightNote = "Calculated sunrise and sunset along the route assume a clear sea horizon. Terrain, clouds and visibility are unknown. Daylight does not mean safe arrival.";
  const calculatedLight = () => !!routes?.actual || current < supplied.length && ((!!trial && run.scenario.id === trial) || (!!wholeTrial && run.scenario.id === wholeTrial));
  /** Where the calculation can change the sails under way. */
  const reefs = () => !!routes?.actual || practiceKind() === "building" || practiceKind() === "whole";
  const lightOn = (chart: ChartRoute | null, departure: number, arrival: number | null) =>
    chart && passageLight(chart.steps.map(({ from, until, start, end }) => ({
      from, until, start: chart.frame.geographic(start), end: chart.frame.geographic(end),
    })), departure, arrival);
  /** What is looked for in the waves of every option. It is a filter and no limit of the crew. */
  let lookedFor: SeaFilter = SEA;
  const seaOf = (option: Pick<RouteOption, "trace" | "hour">) => { const found = option.trace && seaExposure(option.trace, lookedFor, option.hour !== null); return found && { filter: lookedFor, found }; };
  type Compared = { activities?: SailActivities; trace?: RouteOption["trace"]; id?: string; departure: number; hour: Judged | null; problem: string | null; route?: string; over?: string[]; distanceNm?: number | null; low?: RouteOption["low"]; spareMs?: number | null; disliked?: boolean; sails?: SailStory | null };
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
    const weather = (option: Option | null, of: (hour: Judged) => string | null) => known(option, (hour) => (hour.sample.unknown.some(field => !routes?.actual || !["Gust", "Wave period"].includes(field)) ? null : of(hour)));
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
    const arrivalLight = (option: Option | null): Cell => {
      if (!option) return { text: "" };
      const chart = routes && option.id ? chartOf(routes, option.id, null) : null;
      const arrival = option.hour?.arrival ?? null;
      if (!chart || arrival === null || !lightOn(chart, option.departure, arrival)) return { text: "Not known" };
      const position = chart.frame.geographic(chart.steps.at(-1)!.end);
      const sun = daylightAt(arrival, position)!;
      // Before sunrise the relevant sunset was on the preceding evening.
      const sunset = arrival < sun.sunrise ? daylightAt(arrival - 86_400_000, position)?.sunset : sun.sunset;
      const text = sun.daylight ? "Daylight" : "Night";
      if (!sunset) return { text, note: "Sunset not known" };
      const difference = Math.abs(sunset - arrival);
      const relative = difference < 60_000 ? "Near sunset" : `About ${exactly(difference)} ${arrival < sunset ? "before" : "after"} sunset`;
      return { text, note: `${relative} · ${when(Math.round(sunset / 60_000) * 60_000)}` };
    };
    const reefing = reefs() && routes?.interactive;
    const activityRows: [string, (option: Option | null) => Cell][] = [
      ["Sail changes", (option) => {
        if (!option) return { text: "" };
        const report = option.activities;
        if (!report) return { text: "Not known" };
        const { changes, complete } = report;
        const text = changes.length ? String(changes.length) : complete ? "None" : "Not known";
        const times = changes.map(({ at, until, complete }) => `${when(at)}, ${exactly(until - at)}${complete ? "" : " traced"}`);
        times.push(complete ? "Modelled underway" : "Incomplete trace");
        return { text, note: times.join(" · ") };
      }],
      ["Night sail changes", (option) => {
        if (!option) return { text: "" };
        const report = option.activities;
        if (!report) return { text: "Not known" };
        if (!report.night) return { text: "Not known", note: report.complete ? "Daylight unknown" : "Incomplete trace" };
        const { starts, ms } = report.night;
        return { text: `${starts} ${starts === 1 ? "start" : "starts"}`, note: `${ms ? exactly(ms) : "0 min"} in darkness` };
      }],
    ];
    const rows: [string, (option: Option | null) => Cell][] = [
      // Elsewhere the route is chosen right above.
      ...(routes?.interactive ? [["Route", (option) => ({ text: option?.route ?? "" })] as [string, (option: Option | null) => Cell]] : []),
      ["Limits", limits],
      ["Wait", (option) => ({ text: !option ? "" : option.departure < evidence.now ? "--" : lasting(option.departure - evidence.now) })],
      ["Arrive", (option) => known(option, ({ arrival }) => when(arrival))],
      ...(calculatedLight() && routes?.interactive ? [["Arrival light", arrivalLight] as [string, typeof arrivalLight]] : []),
      ...(options.some((option) => option?.spareMs != null) ? [["To spare", (option) => (option?.spareMs == null ? { text: option ? "--" : "" } : option.spareMs < 0 ? { text: `${exactly(-option.spareMs)} late` } : { text: option.spareMs ? exactly(option.spareMs) : "Just in time" })] as [string, (option: Option | null) => Cell]] : []),
      ["Passage", (option) => known(option, ({ departure, arrival }) => lasting(arrival - departure))],
      ...(calculated ? [["Distance", (option) => ({ text: !option ? "" : option.distanceNm == null ? "--" : `${Number(option.distanceNm.toFixed(1))} NM` })] as [string, (option: Option | null) => Cell]] : []),
      // Motoring is in the row when it is open.
      ["Sailing", (option) => (calculated ? known : weather)(option, ({ departure, arrival, motoringMs }) => sailingShare(motoringMs, arrival - departure))],
      ...(options.some((option) => option?.sails) ? [
        ["Sails", (option) => ({ text: !option ? "" : option.sails ? arrangement(option.sails.first) : "--", ...(option?.sails?.changes.length ? { note: option.sails.changes.map(({ to }) => `then ${arrangement(to).toLowerCase()}`).join(", ") } : {}) })] as [string, (option: Option | null) => Cell],
        // Where the question is the engine, there is no change of sails to tell.
        ...(options.some((option) => option?.sails?.engine.length) ? [
          ["Sails up", (option) => ({ text: !option ? "" : !option.sails ? "--" : option.sails.sailsUpMs ? exactly(option.sails.sailsUpMs) : "None" })] as [string, (option: Option | null) => Cell],
          ["Engine running", (option) => ({ text: !option ? "" : !option.sails ? "--" : option.sails.engine.length ? exactly(engineMs(option.sails)) : "None", ...(option?.sails?.engine.length ? { note: option.sails.engine.map(({ from, until }) => `${when(from).split(" ").at(-1)} to ${when(until).split(" ").at(-1)}`).join(", ") } : {}) })] as [string, (option: Option | null) => Cell],
        ] : reefing ? [] : [["Sail changes", (option) => ({ text: !option ? "" : option.sails ? `${option.sails.changes.length || "None"}` : "--", ...(option?.sails?.changes.length ? { note: option.sails.changes.map(({ at, until }) => `${when(at)}, ${exactly(until - at)}`).join(", ") } : {}) })] as [string, (option: Option | null) => Cell]]),
      ] : []),
      ...(reefing ? activityRows : []),
      ["Wind", (option) => ({ ...weather(option, ({ sample: { knownMax } }) => `${strength({ speedKn: knownMax.windKn, gustKn: knownMax.gustKn })} kn`), ...(option?.disliked ? { note: "not as you like it" } : {}) })],
      ["Waves", (option) => weather(option, ({ sample: { knownMax } }) => `${knownMax.waveM ?? "?"} m`)],
      ["Water left", left("water")],
      ["Fuel left", left("fuel")],
      ...(options.some((option) => option?.hour?.change) ? [["Forecast", (option) => known(option, ({ change }) => (change === "closed" ? "No longer possible" : change === "opened" ? "Now possible" : "No change"))] as [string, (option: Option | null) => Cell]] : []),
      // The last, above where it is chosen.
      ...(waveExample ? [[describeSea(lookedFor).title, (option) => { if (!option) return { text: "" }; const look = seaOf({ trace: option.trace ?? null, hour: option.hour }); return look ? writeSea(look.found) : { text: "--" }; }] as [string, (option: Option | null) => Cell]] : []),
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
    /** Only for the routes that a scenario brings and those on the map. No other comparison may look as if its waves had been assessed. */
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
      Sailing: { id: "sail", rows: () => spreadRows(({ sail }) => sail) },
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
        if (waveExample && name === describeSea(lookedFor).title) title.append(make("small", describeSea(lookedFor).note));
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
    if (sailing !== null) clearTimeout(sailing);
    sailing = null;
    get("inspect-play-icon").setAttribute("href", "#play-hours");
    get("inspect-play").setAttribute("aria-label", "Play the passage");
    get("inspect-play").title = "Play";
  }
  /** From one step to the next as the hours of a forecast, and never past the end. From the start again only when it is pressed there. */
  function startSailing(): void {
    const at = () => inspectedStart + inspectedMs;
    const ahead = () => simulation.stops().find((stop) => stop > at());
    if (planView !== "simulate" || simulation.stops().length < 2) return;
    get("inspect-play-icon").setAttribute("href", "#pause");
    get("inspect-play").setAttribute("aria-label", "Pause");
    get("inspect-play").title = "Pause";
    const sail = () => {
      const next = ahead();
      if (next === undefined || planView !== "simulate" || doc.hidden || get("inspect-body").hidden || page !== "plan") return stopSailing();
      moveInspection(next);
      if (ahead() === undefined) return stopSailing();
      sailing = setTimeout(sail, PLAY_MS);
    };
    if (ahead() === undefined) moveInspection(inspectedStart);
    sailing = setTimeout(sail, PLAY_MS);
  }

  /** One of the compared passages along its time. Each lane says what it comes to at the line. */
  type Level = ReturnType<typeof stateOf>;
  const LIMIT_WORDS: Record<Level, string> = { good: "Within your limits", catch: "Close to a limit or reserve", none: "Over your limits or late", unknown: "Not known" };
  type Option = { id: string; letter: string; label: string; level: Level };
  type Along = { activities?: SailActivities; sea?: ReturnType<typeof seaOf>; waveExample?: boolean; title: string; /** Those to choose from, and the one that is shown. */ passages: Option[]; chosen: string; /** When it would leave one step earlier or later, and to do so. */ leave: (by: -1 | 1) => number | null; move: (by: -1 | 1) => void; departure: number; problem: string | null; moments: Moment[]; criteria: PassageView["plan"]["criteria"]; basis: string; /** False when it ends where the calculation did, and not at the destination. */ arrives: boolean; chart?: ChartRoute | null; /** The same for the same candidate. */ id: string; legs?: readonly Leg[] };
  function renderInspection(evidence: Evidence, { activities, sea: looked, title, passages, chosen, leave, move, departure, problem, moments, criteria, basis, arrives, chart = null, waveExample = false, id, legs: steps = [] }: Along, when: (time: number) => string): void {
    get("inspect-title").textContent = title;
    drawOptions("inspect-which", passages, [chosen]);
    get("inspect-leave").hidden = false;
    for (const [name, by] of [["earlier", -1], ["later", 1]] as const) {
      const button = get<HTMLButtonElement>(`inspect-leave-${name}`);
      writeStep(button, by < 0 ? "−" : "+", departure, leave(by), when(departure));
      button.onclick = () => {
        stopSailing();
        move(by);
        render();
      };
    }
    const last = moments.at(-1);
    get("inspect-summary").textContent = last ? `${arrives ? `Arrive ${when(last.until)} · ` : "Arrival not known, calculated for "}${exactly(last.until - departure)}` : "";
    const actual = routes?.actual;
    get("inspect-credit").textContent = (actual ? actual.basis.split(" · ")[0] + " · Open-Meteo/DWD CC BY 4.0" : "Simulated weather") +
      ` · ${get("inspect-credit").dataset.names === "true" ? "Protomaps · " : ""}© OpenStreetMap contributors · Not for navigation`;
    if (actual) get("inspect-summary").append(" · " + actual.basis + " · experimental · assumes zero current");
    get("inspect-model-note").hidden = !!actual;
    get("inspect-problem").textContent = problem ?? "";
    get("inspect-problem").hidden = !problem;
    get("inspect-body").hidden = !moments.length;
    get("inspect-body").removeAttribute("aria-busy");
    moveInspection = () => {};
    inspectedStart = departure;
    if (!moments.length) {
      simulation.clear();
      get("inspect-chart").hidden = true;
      return stopSailing();
    }
    get("inspect-sails-note").textContent = routes?.actual ? assumptions : moments.some(({ sails }) => sails) ? sailsNote(practiceKind()) : "";
    const authored = canSail() || ["building", "light", "swell", "chop"].includes(practiceKind()!);
    const daylight = calculatedLight() ? lightOn(chart, departure, arrives ? last!.until : null) : authored ? sailingTrial?.daylight ?? null : null;
    simulation.show({ activities, sea: looked, id, title, moments, legs: steps, arrives, chart, daylight, utcOffsetMinutes: evidence.utcOffsetMinutes, when });
    const arrival = moments.at(-1)!.until;
    const part = (time: number) => `${(((time - departure) / (arrival - departure)) * 100).toFixed(3)}%`;
    const block = (from: number, until: number, kind: string, text = "") => {
      const element = make("span", "", "stretch");
      element.dataset.kind = kind;
      element.style.setProperty("left", part(from));
      element.style.setProperty("width", `${(((until - from) / (arrival - departure)) * 100).toFixed(3)}%`);
      if (text) element.append(make("b", text));
      return element;
    };
    const slots = slotsOf(moments, steps);
    // Without a course there is no apparent wind and no north to go by.
    const courses = steps.length > 0;
    const relative = !courses || detailsFrom === "relative";
    get("inspect-from").hidden = !courses;
    choices("inspect-from", [{ value: "relative", label: "Relative" }, { value: "true", label: "True" }], detailsFrom);
    const felt = courses && relative;
    const cell = ({ from, until }: Slot, text: string | null, partly: boolean, colour: string | null, fromDeg: number | null = null) => {
      const element = block(from, until, text === null ? "unknown" : colour ? "magnitude" : "direction");
      if (colour && text !== null) {
        element.style.setProperty("background-color", colour);
        element.style.setProperty("color", inkOn(colour));
      }
      if (fromDeg !== null && text !== null) element.append(picture("wind-arrow", "from-arrow", fromDeg));
      element.append(make("b", text === null ? "--" : `${text}${partly ? "?" : ""}`));
      return element;
    };
    const values = (of: (slot: Slot) => Cell, digits: number, colour: ((value: number) => string) | null) => slots.map((slot) => { const { value, partly } = of(slot); return cell(slot, value === null ? null : String(Number(value.toFixed(digits))), partly, value === null || !colour ? null : colour(value)); });
    const sides = (of: (slot: Slot) => From) => slots.map((slot) => { const from = of(slot); return cell(slot, writeFrom(from, relative), false, null, relative ? from.bow : from.north); });
    const some = (value: number | null | undefined, unit: string, digits = 1) => (value == null ? "--" : `${Number(value.toFixed(digits))} ${unit}`);
    const at = (moment: Moment) => legAt(steps, moment.from);
    const lanes: { name: string; blocks: HTMLElement[]; at: (moment: Moment) => string }[] = [
      { name: felt ? "Apparent wind, kn" : "Wind, kn", blocks: values((slot) => (felt ? slot.apparent : slot.wind), 0, windColour), at: (moment) => some(felt ? feltAt(moment, at(moment))?.kn : moment.windKn, "kn", 0) },
      { name: `${felt ? "True gusts" : "Gusts"}, kn, limit ${criteria.maxGustKn}`, blocks: values(({ gust }) => gust, 0, windColour), at: ({ gustKn }) => some(gustKn, "kn", 0) },
      { name: felt ? "Apparent wind angle" : relative ? "Wind angle" : "Wind from, true", blocks: sides((slot) => (felt ? slot.apparentFrom : slot.windFrom)), at: (moment) => writeFrom(felt ? feltAt(moment, at(moment))?.from ?? NOWHERE : windFromAt(moment, at(moment)), relative, true) ?? "--" },
      { name: `Wave height, m, limit ${criteria.maxWaveM}`, blocks: values(({ wave }) => wave, 1, waveColour), at: ({ waveM }) => some(waveM, "m", 2) },
      { name: "Wave period, s", blocks: values(({ period }) => period, 1, null), at: ({ periodS }) => some(periodS, "s") },
      { name: relative ? "Wave angle" : "Waves from, true", blocks: sides(({ waveFrom }) => waveFrom), at: (moment) => writeFrom(waveFromAt(moment, at(moment)), relative, true) ?? "--" },
      ...(moments.some(({ over }) => over.length) ? [{ name: "Over your limits", blocks: moments.filter((moment) => writeOverAt(moment) !== "No").map((moment) => block(moment.from, moment.until, moment.over.length ? "over" : "unknown")), at: (moment: Moment) => writeOverAt(moment) ?? "--" }] : []),
    ];
    const scale = make("div", "", "scale");
    scale.append(...ticks(departure, arrival, evidence.utcOffsetMinutes).map(({ at, day }) => {
      const mark = make("span", (at - departure) / (arrival - departure) > 0.86 ? "" : day ? when(at).slice(0, -6) : when(at).slice(-5));
      mark.style.setProperty("left", part(at));
      return mark;
    }));
    const drawn = lanes.map(({ name, blocks }) => {
      const [lane, value, strip, cursor] = [make("div", "", "along"), make("span", "", "value"), make("div", "", name === "Over your limits" ? "ribbon low" : "ribbon"), make("span", "", "cursor")];
      strip.append(...blocks, cursor);
      const head = make("div", "", "along-head");
      head.append(make("span", name), value);
      lane.append(head, strip);
      return { lane, value, cursor };
    });
    get("inspect-lanes").replaceChildren(...drawn.map(({ lane }) => lane), scale);
    get("inspect-lanes").setAttribute("aria-valuemax", String((arrival - departure) / 60_000));
    get("inspect-basis").textContent = basis + (calculatedLight() ? " · " + (daylight ? lightNote : "Daylight unknown here.") : authored ? " · Daylight supplied by the scenario" : "");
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
      const valid = Math.floor((now === arrival ? now-1 : now)/HOUR_MS)*HOUR_MS;
      get("inspect-at").replaceChildren(make("strong", when(now)), ` ${said}`, routes?.actual ? " · markers " + inUtc(valid) : "");
      drawn.forEach(({ value, cursor }, index) => {
        value.textContent = lanes[index]!.at(moment);
        cursor.style.setProperty("left", part(now));
      });
      simulation.set(now);
      get("inspect-gaps").textContent = moment.gaps.join(". ");
      get("inspect-gaps").hidden = !moment.gaps.length;
      get("inspect-lanes").setAttribute("aria-valuenow", String(minutes));
      get("inspect-lanes").setAttribute("aria-valuetext", [`${when(now)}, ${said}`, ...lanes.map(({ name, at }) => `${name}: ${at(moment).replace("--", "not known")}`), ...moment.gaps].join(". "));
      for (const name of ["earlier", "later"] as const) {
        const stops = simulation.stops();
        const next = name === "later" ? stops.find((stop) => stop > now) : stops.filter((stop) => stop < now).at(-1);
        const button = get<HTMLButtonElement>(`inspect-${name}`);
        button.disabled = next === undefined;
        button.setAttribute("aria-label", next === undefined ? (name === "later" ? "Later" : "Earlier") : `${name === "later" ? "Later" : "Earlier"}, ${when(next)}`);
        button.onclick = () => {
          stopSailing();
          if (next !== undefined) moveInspection(next);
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
    // Share each candidate's assessment across Compare and Simulate in this snapshot only.
    const reports = new Map<string, SailActivities>();
    const activitiesFor = (id: string) => {
      if (working || !found.interactive || !reefs()) return undefined;
      const sample = samples.find((each) => each.id === id);
      if (sample && !reports.has(id)) reports.set(id, sailActivities(sample, calculatedLight() ? lightOn(chartOf(found, id, null), sample.departure, sample.estimate?.arrival ?? null) : sailingTrial?.daylight ?? null));
      return reports.get(id);
    };
    const options = routePair.map((choice): RouteOption | null => {
      const option = choice && lookAtRoute(found, choice, when);
      // The earlier figures are not for this time, so only the names stay until the new ones come.
      return option && working ? { ...option, hour: null, problem: "Working it out", over: [], distanceNm: null, trace: null } : option;
    });
    const waveExample = !found.actual && (!!found.interactive || !found.notes);
    const basis = working ? "" : found.actual ? [found.actual.basis, zone(evidence.utcOffsetMinutes), source, assumptions].join(" · ") : found.interactive ? (vintage ? `Practice weather until ${when(vintage.expiresAt)}` : "") : vintage ? `${vintage.model} ${vintage.revision}, issued ${when(vintage.issuedAt)}, used until ${when(vintage.expiresAt)}` : found.receivedRevision ? `Last forecast ${found.receivedRevision}` : "";
    get("compare").hidden = planView !== "compare";
    get("inspect").hidden = planView !== "simulate";
    get("compare-title").textContent = "Compare routes";
    get("compare-which").hidden = !found.interactive;
    if (found.interactive && !working) drawOptions("compare-which", passagesOf(found).map((each) => ({ id: keyOf(each), letter: letterFor(found, each), label: labelFor(found, each, when), level: levelFor(found, each, when) })), routePair.flatMap((each) => (each ? [keyOf(each)] : [])));
    // A compared route says itself what is wrong with the forecast.
    const state = found.interactive && !working && options.every((option) => !option) ? ["Choose one or two to compare"] : working ? (options.some((option) => option) ? [] : ["Working out the routes"]) : writeRoutesState(found, options.every((option) => !option));
    get("routes-state").textContent = state.join(". ");
    get("routes-state").hidden = !state.length;
    // Explore says it above.
    get("sea-filter").hidden = !waveExample || options.every((option) => !option);
    get("routes-basis").textContent = basis;
    get("routes-basis").hidden = !!found.interactive && !found.actual || !basis;
    get("compare-table").hidden = (!samples.length || !!found.interactive) && options.every((option) => !option);
    list("routes-info", "li", [
      ...(found.notes ?? ["Every way through a simulated stretch of water that is open to the yacht, with the time each one takes at her simulated speeds in the forecast wind. None is recommended."]),
      ...(found.interactive ? [] : [`Route version ${routeRevision}, boat ${model.revision}, limits ${criteria.revision}. A new forecast changes the figures and never the routes you compare.`]),
      ...(samples.some(({ strategy }) => strategy) ? [] : ["Motor is where she could not sail straight along the route. Only that is counted as engine time in the fuel left."]),
      ...(search?.excluded.length && !found.notes ? [`Left out: ${search.excluded.map(({ id, eligibility }) => `${id} (${eligibility === "blocked" ? "closed" : "not known to be open"})`).join(", ")}.`] : []),
      ...(waveExample ? [`Steepness is the height of a wave divided by the distance between crests, so smaller waves can be steeper when they are closer. ${illustration} ${caveat}`] : []),
      ...(waveExample ? ["The sea to look for is what you choose: height, period and direction at the same time. It is a filter, not a limit of yours, and says nothing about comfort or safety. Other sea is not always easier, and time between two stretches is not always rest. Time that is not known is never counted as other sea."] : []),
      ...(calculatedLight() ? [lightNote] : []),
      ...(reefs() ? [`Only modelled sail changes underway are counted. ${calculatedLight() ? "Daylight is calculated only in supported waters" : "The scenario supplies daylight"}. A change crossing dusk counts once, with only its dark minutes counted at night. Preparation, other crew work and rest are not assessed.`] : []),
      `Not looked at: ${unassessed.map((text) => calculatedLight() && text === "Daylight and traffic" ? "traffic" : text.toLowerCase()).join(", ")}.`,
      ...(!found.actual && samples.some(({ strategy }) => strategy) ? [sailsNote(practiceKind())] : []),
      "A route cannot be prepared for yet.",
    ]);
    /** The list of all routes, for those that a scenario brings. */
    const fillRoutes = (side: 0 | 1, option: RouteOption | null, mine: RouteChoice | null, other: string | null): void => {
      const select = get<HTMLSelectElement>(`compare-route-${side}`);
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
    };
    options.forEach((option, side) => {
      const [mine, other] = [routePair[side]!, routePair[1 - side]?.id ?? null];
      // On the map an option is chosen by its letter.
      if (!found.interactive) fillRoutes(side as 0 | 1, option, mine, other);
      const letter = get(`compare-letter-${side}`);
      const told = mine ? letterFor(found, mine) : "";
      letter.hidden = !told;
      letter.textContent = told;
      get(`compare-when-${side}`).textContent = option ? when(option.departure) : "";
      get(`compare-choose-${side}`).hidden = true;
      for (const [name, by] of [["earlier", -1], ["later", 1]] as const) {
        const button = get<HTMLButtonElement>(`compare-${name}-${side}`);
        button.hidden = !option;
        if (!option) continue;
        writeStep(button, by < 0 ? "−" : "+", option.departure, stepRoute(found, option, by, other)?.departure ?? null, `${when(option.departure)}, ${option.route}`);
      }
      if (!option) return;
    });
    if (options.some((option) => option)) renderTable(evidence, found.interactive ? options.map((option) => option && { ...option, ...wishes.get(option.id), activities: activitiesFor(option.id) }) : options, criteria, options.map((option) => (option?.hour && option.trace ? spreadOf(option.trace) : null)), when, waveExample);
    else {
      get("compare-rows").replaceChildren();
      get("compare-unit").hidden = true;
    }
    if (planView !== "simulate") return;
    const listed = passagesOf(found);
    const chosen = pickPassage(listed.map(keyOf));
    const choice = listed.find((each) => keyOf(each) === chosen) ?? null;
    if (!choice) return nothingToSimulate(found.interactive ? "No option could be worked out on the map" : "Choose a route in Compare first");
    simulatedChoice = choice;
    const option = lookAtRoute(found, choice, when);
    if (working) {
      // Kept in its place but not to be seen, so the page does not jump and the focus stays.
      stopSailing();
      moveInspection = () => {};
      simulation.clear();
      return get("inspect-body").setAttribute("aria-busy", "true");
    }
    const taken = routePair.some((each) => each && keyOf(each) === chosen) ? routePair.find((each) => each && keyOf(each) !== chosen)?.id ?? null : null;
    const compared = routePair.some((each) => each?.id === option.id) ? routePair.find((each) => each && each.id !== option.id) : null;
    renderInspection(evidence, {
      waveExample, sea: waveExample ? seaOf(option) : null, activities: activitiesFor(option.id), id: option.id, legs: samples.find(({ id }) => id === option.id)?.steps ?? [],
      title: option.route, passages: listed.map((each) => ({ id: keyOf(each), letter: letterFor(found, each), label: labelFor(found, each, when), level: levelFor(found, each, when) })), chosen: keyOf(choice), departure: option.departure, problem: option.problem, criteria,
      leave: (by) => stepRoute(found, choice, by, taken)?.departure ?? null,
      move: (by) => {
        const next = stepRoute(found, choice, by, taken);
        if (!next) return;
        moveOption(choice, next);
        simulated = keyOf(next);
        simulatedChoice = next;
      },
      moments: option.trace ? follow(option.trace, criteria) : [], arrives: option.hour !== null,
      chart: chartOf(found, option.id, compared?.id ?? null),
      basis: found.interactive ? basis : `${basis}. Route version ${routeRevision}, boat ${model.revision}, limits ${criteria.revision}. Calculated for leaving ${when(option.departure)}, at the yacht's simulated speeds.`,
    }, when);
  }

  /** What was calculated is no longer about what is written, so it goes at once. */
  function changeDraft(): void {
    applied = null;
    mapOffers = [];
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
  /**
   * A saved forecast, opened on purpose and only looked at. It has its own clock in UTC, and nothing else on the page
   * knows that it is there. Every change takes away what was shown before, and an answer that comes too late is dropped.
   */
  type Saved = { current: boolean; entries: ArchiveEntry[] | null; id: string; at: number; layer: Layer; view: ArchiveHour | null; chosen: number | null; trouble: string };
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let saved: Saved | null = null;
  let asking: AbortController | null = null;
  /** When the hour that is being read was asked for, and the reading that waits for it. */
  let askedAt = 0;
  let soon: ReturnType<typeof setTimeout> | undefined;
  let playing: ReturnType<typeof setTimeout> | undefined;
  /** Half a second for an hour of the forecast. */
  const PLAY_MS = 500;
  const savedEntry = () => saved?.entries?.find(({ id }) => id === saved!.id);
  let region: Area | undefined;
  let offer: AreaQuote | undefined;
  let offerTimer: ReturnType<typeof setTimeout> | undefined;
  let areaMessage = "";
  function forgetOffer() {
    clearTimeout(offerTimer);
    offer = undefined;
    get<HTMLInputElement>("area-consent").checked = false;
  }
  function closeSaved(): void {
    forgetOffer();
    region = undefined;
    areaMessage = "";
    asking?.abort();
    clearTimeout(expiry);
    clearTimeout(soon);
    stopPlaying();
    asking = saved = null;
  }
  function stopPlaying(): void {
    clearTimeout(playing);
    playing = undefined;
    get("archive-play-icon").setAttribute("href", "#play-hours");
    get("archive-play").setAttribute("aria-label", "Play through the hours");
    get("archive-play").title = "Play";
  }
  /** One hour after the other, and never past one that is not there yet. It ends with the forecast, or when it is out of sight. */
  function playHours(): void {
    const hours = savedEntry()?.hours;
    if (!saved || !hours) return;
    get("archive-play-icon").setAttribute("href", "#pause");
    get("archive-play").setAttribute("aria-label", "Pause");
    get("archive-play").title = "Pause";
    const next = () => {
      const now = savedEntry()?.hours;
      const at = now?.[now.indexOf(saved!.at) + 1];
      if (!saved || saved.trouble || at === undefined || doc.hidden || get("planning").hidden || get("explore").hidden) return stopPlaying();
      playing = setTimeout(next, PLAY_MS);
      if (saved.view?.validAt === saved.at) showSaved({ at });
    };
    playing = setTimeout(next, PLAY_MS);
    if (saved.at === hours.at(-1)) showSaved({ at: hours[0]! });
  }
  async function askSaved<T>(question: (signal: AbortSignal) => Promise<T>, then: (answer: T, mine: Saved) => void): Promise<void> {
    asking?.abort();
    const { signal } = (asking = new AbortController());
    try {
      const answer = await question(signal);
      if (signal.aborted || !saved) return;
      asking = null;
      then(answer, saved);
    } catch (error) {
      if (signal.aborted || !saved) return;
      asking = null;
      if (region) areaMessage = "";
      if (saved.current) clearTimeout(expiry);
      saved = { ...saved, entries: saved.current ? [] : saved.entries, view: null, chosen: null,
        trouble: error instanceof ArchiveError ? error.message : "Saved forecasts cannot be read" };
    }
    render();
  }
  // Run independently of the hour request, including while a result is in flight.
  function watchCurrent(): void {
    clearTimeout(expiry);
    const entry = savedEntry();
    if (!saved?.current || !entry) return;
    const now = Date.now();
    const hours = entry.hours.filter(hour => hour > now);
    if (now >= entry.expiresAt || !hours.includes(saved.at)) {
      asking?.abort();
      const trouble = now >= entry.expiresAt ? "Forecast expired. Open Archived forecast to inspect it." : "This hour has passed.";
      saved = { ...saved, entries: [], view: null, chosen: null, trouble };
      render();
      return;
    }
    if (hours.length !== entry.hours.length) {
      // What is still shown of an hour that has passed goes as well.
      saved = { ...saved, entries: [{ ...entry, hours }], view: saved.view && saved.view.validAt > now ? saved.view : null };
      render();
    }
    const until = Math.min(hours[0]!, entry.expiresAt);
    expiry = setTimeout(watchCurrent, Math.min(30_000, until - now));
  }
  function showSaved(change: Partial<Pick<Saved, "id" | "at">>): void {
    if (!saved) return;
    clearTimeout(expiry);
    // The hour before stays until the next one is there. Another forecast never does.
    const same = change.id === undefined || change.id === saved.id;
    saved = { ...saved, ...change, view: same ? saved.view : null, trouble: "" };
    watchCurrent();
    if (!savedEntry()) return;
    clearTimeout(soon);
    // A swipe passes many hours. One is read at a time, and then the one where it is by now.
    const wait = same && asking ? askedAt + 80 - Date.now() : 0;
    if (wait > 0) soon = setTimeout(readHour, wait);
    else readHour();
    render();
  }
  function readHour(): void {
    clearTimeout(soon);
    if (!saved || !savedEntry()) return;
    const { id, at, current } = saved;
    askedAt = Date.now();
    void askSaved((signal) => archive!.hour(id, at, signal, current, region), (view, mine) => {
      if (at !== mine.at) {
        // Nothing older stays when this one cannot be shown.
        saved = { ...mine, view: view && !(current && Math.min(at, view.acquisition.expiresAt) <= Date.now()) ? view : null };
        return readHour();
      }
      if (current && view && Math.min(at, view.acquisition.expiresAt) <= Date.now()) {
        clearTimeout(expiry);
        saved = { ...mine, entries: [], view: null, chosen: null, trouble: "This forecast or hour has expired." };
        return;
      }
      const chosen = view && mine.chosen !== null && mine.chosen < spotsOf(view, mine.layer).length ? mine.chosen : null;
      saved = { ...mine, view, chosen, trouble: view ? "" : "Nothing is known for this hour" };
    });
  }
  function selectRegion(choice: Area, check = false, token?: string) {
    if (!saved?.current || !archive?.quote) return;
    closeSaved();
    region = choice;
    saved = { current: true, entries: [], id: "", at: 0, layer: "wind", view: null, chosen: null, trouble: "" };
    if (check) {
      areaMessage = token ? "Requesting one forecast…" : "Checking saved forecasts and allowance…";
      void askSaved(signal => archive.quote!(choice, signal, token), (result, mine) => {
        areaMessage = result.message;
        if (result.entry) {
          saved = { ...mine, entries: [result.entry] };
          if (planMap) keptSight(result.entry);
          pickSaved(result.entry);
        } else if (result.token && result.until > Date.now()) {
          offer = result;
          areaMessage += ` ${result.covered} of ${demandFor(choice).length} requested points cached · ${result.units} units`;
          offerTimer = setTimeout(() => {
            forgetOffer();
            areaMessage = "Quote expired. Check the area again.";
            render();
          }, result.until - Date.now());
        }
      });
    }
    render();
  }
  function openSaved(current = false): void {
    closeSaved();
    saved = { current, entries: null, id: "", at: 0, layer: "wind", view: null, chosen: null, trouble: "" };
    void askSaved((signal) => archive!.list(signal, current), (entries, mine) => {
      const entry = current ? entries[0] : firstOf(entries, (([lon, lat]) => [lon, lat, lon, lat])(planMap?.camera().centre ?? ionian.centre));
      saved = { ...mine, entries, trouble: entry ? "" : current ? "No current forecast saved for these points. No download made." : "No saved forecast on this computer" };
      if (!entry) return;
      if (planMap) keptSight(entry);
      pickSaved(entry);
    });
    render();
  }
  /** The first hour after it was fetched, or the last one that it has. */
  const pickSaved = (entry: ArchiveEntry) => showSaved({ id: entry.id, at: entry.hours.find((at) => at >= entry.retrieved) ?? entry.hours.at(-1)! });
  /** Its points are some 15 to 30 km apart. When it is opened, the map steps back until a few of them are in sight, and goes there when they are elsewhere. */
  const keptSight = ({ bounds: [west, south, east, north] }: ArchiveEntry) => {
    const { centre, zoom } = planMap!.camera();
    const there = centre[0] >= west && centre[0] <= east && centre[1] >= south && centre[1] <= north;
    planMap!.look({ centre: there ? centre : [(west + east) / 2, (south + north) / 2], zoom: Math.min(zoom, NUMBERS_ZOOM) });
  };
  /** From here the arrows are far enough apart to have their numbers. */
  const NUMBERS_ZOOM = 8;
  const spotMarks: HTMLElement[] = [];
  /** The arrows of the saved forecast. They are kept, so that one that has the focus keeps it. */
  function savedMarks(): { id: string; element: HTMLElement; place: Point }[] {
    if (!saved?.view) return [];
    const { layer, chosen } = saved;
    return spotsOf(saved.view, layer).map((spot, index) => {
      const element = spotMarks[index] ?? make("button", "", "weather-spot");
      if (!spotMarks[index]) {
        spotMarks[index] = element;
        element.setAttribute("type", "button");
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          if (!hold.spent()) choose(index);
        });
        element.addEventListener("keydown", (event) => {
          const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
          if (!by || !saved?.view) return;
          event.preventDefault();
          event.stopPropagation();
          const count = spotsOf(saved.view, saved.layer).length;
          choose((index + by + count) % count, true);
          spotMarks[(index + by + count) % count]!.focus();
        });
      }
      paintSpot(doc, element, layer, spot);
      element.setAttribute("aria-label", saySpot(index));
      element.setAttribute("aria-pressed", String(index === chosen));
      // One stop for the Tab key, and the arrow keys go on from there.
      element.tabIndex = index === (chosen ?? 0) ? 0 : -1;
      return { id: `weather-${index}`, element, place: [spot.place[0], spot.place[1]] as Point };
    });
    function choose(index: number, stay = false): void {
      saved = { ...saved!, chosen: !stay && saved!.chosen === index ? null : index };
      render();
    }
  }
  function saySpot(index: number): string {
    const { layer, view } = saved!;
    const spot = spotsOf(view!, layer)[index]!;
    const from = spot.fromDeg === null ? "direction not known" : `from ${compass(spot.fromDeg)} ${Math.round(spot.fromDeg)}°`;
    const what = spot.conflict ? "the forecast has two values here" : layer === "gusts"
      ? `Gust ${spot.value === null ? "not known" : `${Number(spot.value.toFixed(1))} kn`}, wind ${spot.windKn === null ? "not known" : `${Number(spot.windKn.toFixed(1))} kn`} ${from}`
      : layer === "wind"
      ? `Wind ${spot.value === null ? "not known" : `${Number(spot.value.toFixed(1))} kn`} ${from}`
      : `Waves ${spot.value === null ? "not known" : `${Number(spot.value.toFixed(2))} m`} ${from}, period ${spot.periodS === null ? "not known" : `${Number(spot.periodS.toFixed(1))} s`}`;
    const requests = cellsOf(view!, layer)[index]!.requests;
    // With its own hour, because it may still be shown while the next one is read.
    return `${clock(view!.validAt, 0)} UTC · ${what} · ${position(spot.place[1], spot.place[0])}` + (region
      ? ` · ${requests.length} requested position${requests.length === 1 ? "" : "s"}${requests.some(r => r.offset) ? " offset from this point" : ""}` : "");
  }
  const inUtc = (at: number) => `${clock(at, 0).split(" ")[0]} ${day(at, 0)} ${clock(at, 0).split(" ")[1]} UTC`;
  function renderSaved(): void {
    const can = !!archive && !practising();
    if (!can && saved) closeSaved();
    const toggle = get("explore-archive-toggle");
    get("weather-menu").hidden = !can || mapState !== "moving";
    toggle.setAttribute("aria-pressed", String(!!saved));
    get("explore-archive").hidden = !saved;
    get("route-weather-switch").hidden = !saved || !forecast || stops.length < 2;
    get("archive-layer").hidden = !saved || !savedEntry();
    get("explore-map").dataset.old = String(!!saved?.view && saved.view.validAt !== saved.at);
    if (!saved) return;
    for (const option of get("archive-title").children)
      (option as HTMLOptionElement).selected = option.getAttribute("value") === (saved.current ? "current" : "archive");
    const entry = savedEntry();
    const { entries, layer, at, view, chosen, trouble } = saved;
    get("weather-area").hidden = !saved.current || !archive?.quote;
    for (const option of get("area-choice").children)
      (option as HTMLOptionElement).selected = option.getAttribute("value") === (region ?? "");
    get("area-check").hidden = !region;
    get<HTMLButtonElement>("area-check").disabled = !!asking;
    get("area-demand").textContent = region ? `${demandFor(region).length} requested positions · ${latitudes.join(", ")}° N × ${areas[region].join(", ")}° E` : "";
    get("area-result").textContent = areaMessage;
    if (region && view) {
      const cells = cellsOf(view, layer), spots = spotsOf(view, layer);
      const matched = cells.reduce((n, cell) => n + cell.requests.length, 0);
      const missing = cells.filter((cell, index) => cell.limitation || spots[index]!.value === null).length;
      get("area-result").textContent = `Saved · 0 units to read · ${cells.length} ${layer} points · ${matched - cells.length} duplicates · ${demandFor(region).length - matched} missing positions · ${missing} incomplete points`;
    }
    get("area-offer").hidden = !offer;
    if (offer) {
      get("area-terms").textContent = `Open-Meteo · DWD ICON Global 10 m wind speed, direction and bundled gusts, GWAM wave height, direction and period · CC BY 4.0. Hourly ${inUtc(offer.first)} to ${inUtc(offer.last)}. Two free requests, roughly 100 KiB, no hard byte limit. Quote expires within 60 seconds.`;
      get<HTMLButtonElement>("area-obtain").disabled = !get<HTMLInputElement>("area-consent").checked;
      get("area-obtain").textContent = `Get forecast · ${offer.units} units`;
    }
    choices("archive-layer", entry ? [{ value: "wind", label: "Wind, kn" }, { value: "gusts", label: "Gusts, kn" }, { value: "waves", label: "Waves, m" }] : [], layer);
    get("archive-recheck").hidden = !saved.current || !!region || !trouble;
    get("archive-time").hidden = !entry;
    if (entry) {
      // The time above the strip is always that of the arrows, also while the needle is ahead of them.
      const shown = view?.validAt ?? at;
      get("archive-when").textContent = inUtc(shown);
      get("archive-next").textContent = shown === at ? "" : `→ ${clock(at, 0).split(" ")[1]}`;
      strip.draw(entry.hours, at, shown === at ? inUtc(at) : `${inUtc(at)} is being read, ${inUtc(shown)} is shown`);
    }
    if (trouble) stopPlaying();
    // While the next hour is read, the line keeps its place and for a moment what it says.
    const reading = !!entry && view?.validAt !== at && !trouble;
    get("archive-spot").dataset.old = String(reading);
    if (!reading || !view) get("archive-spot").textContent = trouble || (!entries ? "Looking for saved forecasts" : view && chosen !== null ? saySpot(chosen) : view && !spotsOf(view, layer).some(({ value }) => value !== null) ? "Not known for this hour" : "");
    get("archive-source").textContent = saved.current
      ? entry ? `Open-Meteo · Retrieved ${inUtc(entry.retrieved)} · Expires ${inUtc(entry.expiresAt)} · Run unknown · Points only` : ""
      : entry ? `Retrieved ${inUtc(entry.retrieved)}, ${(view?.expired ?? true) ? "out of date since" : "up to date until"} ${inUtc(entry.expiresAt)}` : "";
    const which = get<HTMLSelectElement>("archive-which");
    which.hidden = !entry || entries!.length < 2;
    const names = (entries ?? []).map(({ id, retrieved, bounds: [west, south, east, north] }) => ({ id, name: `${inUtc(retrieved)}, ${Math.round(south)}–${Math.round(north)}°N ${Math.round(west)}–${Math.round(east)}°E` }));
    if (which.dataset.key !== JSON.stringify(names)) {
      which.dataset.key = JSON.stringify(names);
      which.replaceChildren(...names.map(({ id, name }) => { const option = make("option", name); option.setAttribute("value", id); return option; }));
    }
    for (const option of which.children) (option as HTMLOptionElement).selected = option.getAttribute("value") === saved.id;
  }
  /** Which way she could sail, while there is no route. It is only looked at: nothing of it goes into the route or is kept. */
  let sail: { on: boolean; leave: number | null; length: Length; chosen: number | null } = { on: false, leave: null, length: { kind: "before-dark", hours: 1 }, chosen: null };
  let fanKey = "";
  let fan: Sector[] = [];
  let sea: { from: string; around: Sea[] } = { from: "", around: [] };
  const HOUR_MS = 3_600_000;
  const practiceKind = () => (changingTrial && run.scenario.id === changingTrial && practising() ? "changing" as const : reefTrial && run.scenario.id === reefTrial && practising() ? "building" as const : assistTrial && run.scenario.id === assistTrial && practising() ? "light" as const : swellTrial && run.scenario.id === swellTrial && practising() ? "swell" as const : chopTrial && run.scenario.id === chopTrial && practising() ? "chop" as const : wholeTrial && run.scenario.id === wholeTrial && practising() ? "whole" as const : undefined);
  const canSail = () => !!sailingTrial && run.scenario.id === sailingTrial.id && practising();
  /** From the one point that is set, or else from the yacht. */
  function sailFrom(evidence: Evidence): Point | null {
    if (!canSail() || !sail.on || stops.length > 1) return null;
    const fix = currentPosition(evidence, RULES.readingStaleMs);
    return stops[0] ?? (fix ? [fix.lonDeg, fix.latDeg] : null);
  }
  type SailTimes = { first: number; last: number; leave: number; span: Span };
  function sailTimes(evidence: Evidence): SailTimes {
    const start = practiceStart(run.scenario.start);
    const last = practiceUntil(start) - HOUR_MS;
    const first = Math.min(last, start + Math.ceil((evidence.now - start) / HOUR_MS) * HOUR_MS);
    // It begins at the next hour with daylight enough.
    let leave = sail.leave === null ? first : Math.min(last, Math.max(first, sail.leave));
    if (sail.leave === null) {
      for (let at = first; at <= last; at += HOUR_MS) if (lightAt(sailingTrial!.daylight, at).kind === "light" && spanOf(sail.length, at, sailingTrial!.daylight).until !== null) { leave = at; break; }
    }
    return { first, last, leave, span: spanOf(sail.length, leave, sailingTrial!.daylight) };
  }
  const sailHours = (first: number, last: number) => Array.from({ length: (last - first) / HOUR_MS + 1 }, (_, index) => first + index * HOUR_MS);
  const leaveAt = (next: number) => { sail = { ...sail, leave: next }; render(); };
  let looking: ReturnType<typeof setTimeout> | undefined;
  const writeLooking = (on: boolean) => {
    get("sail-play-icon").setAttribute("href", on ? "#pause" : "#play-hours");
    get("sail-play").setAttribute("aria-label", on ? "Pause" : "Play through the hours");
    get("sail-play").title = on ? "Pause" : "Play";
  };
  function stopLooking(): void {
    if (looking === undefined) return;
    clearTimeout(looking);
    looking = undefined;
    writeLooking(false);
  }
  /** One hour after the other to the last, and from the first again only when it is pressed there. */
  function startLooking(): void {
    const times = () => sailTimes(evidenceOf(run));
    const next = () => {
      const { leave, last } = times();
      if (leave >= last || doc.hidden || get("planning").hidden || get("explore").hidden || get("explore-sail").hidden) return stopLooking();
      leaveAt(leave + HOUR_MS);
      if (leave + HOUR_MS >= last) return stopLooking();
      looking = setTimeout(next, PLAY_MS);
    };
    writeLooking(true);
    looking = setTimeout(next, PLAY_MS);
    const { first, last, leave } = times();
    if (leave >= last) leaveAt(first);
  }
  /** How far, how long, the wind against her, and why it ends. */
  function sayDirection({ bearing, nm, end, endsAt, angles, over }: Sector, leave: number, offset: number): string {
    const name = `${compass(bearing)} ${bearing}°`;
    const why = { time: "", against: "too close to the wind to sail straight", land: "land ahead", edge: "coastline not known", weather: "weather not known", speed: "her speed in this wind is not known" }[end];
    if (nm === 0) return `${name} · ${why}`;
    const points = [...new Set(angles!.map((angle) => pointOfSail(angle)!.split(",")[0]))].join(" to ").toLowerCase();
    return [`${name} · ${nm < 10 ? nm.toFixed(1) : Math.round(nm)} NM in ${exactly(endsAt - leave)}`, points, ...over, ...(why ? [`then ${why}${end === "land" || end === "edge" ? "" : ` from ${clock(endsAt, offset)}`}`] : [])].join(" · ");
  }
  /** The directions on the map, the controls under it, and the line about them. Null when they are not looked at. */
  function renderSail(evidence: Evidence): string | null {
    const can = canSail();
    const origin = sailFrom(evidence);
    const toggle = get("explore-sail-toggle");
    toggle.hidden = !can || stops.length > 1;
    toggle.setAttribute("aria-pressed", String(sail.on));
    get("explore-sail").hidden = !can || !sail.on || stops.length > 1;
    if (get("explore-sail").hidden) stopLooking();
    const frame = origin && frameAround(origin);
    const land = get("explore-sail").hidden || !origin ? "asked" : frame ? landOf(frame) : null;
    if (get("explore-sail").hidden || !origin || land === "asked") {
      fan = [];
      fanKey = "";
      planMap?.setFan([]);
      return get("explore-sail").hidden ? null : origin ? "Reading the coastline" : "The yacht's position is not known";
    }
    const offset = evidence.utcOffsetMinutes;
    const { first, last, leave, span } = sailTimes(evidence);
    // The coast stays where it is while only the time changes.
    const from = JSON.stringify([origin, land !== null]);
    if (from !== sea.from) sea = { from, around: seaAround(origin, (frame ?? ionian).project, land ?? [], land ? boxOf(frame!.area, frame!) : [[0, 0]], practiceMargin(practiceStart(run.scenario.start))) };
    const key = JSON.stringify([practiceStart(run.scenario.start), from, leave, span.until]);
    if (key !== fanKey) {
      fan = span.until === null ? [] : lookAround(practiceQuestion(practiceStart(run.scenario.start), origin, leave, span.until, sea.around));
      fanKey = key;
    }
    planMap?.setFan(fanParts(origin));
    const times = clock(leave, offset) + (span.until === null ? "" : `–${clock(span.until, offset).split(" ")[1]}`);
    drawTime(sailHours(first, last), leave, offset, times);
    choices("sail-length", [{ value: "before-dark", label: "Before dark" }, { value: "hours", label: "Hours" }], sail.length.kind);
    get("sail-hours").textContent = `${sail.length.hours} h`;
    get<HTMLButtonElement>("sail-less").disabled = sail.length.hours <= (sail.length.kind === "hours" ? 1 : 0);
    get<HTMLButtonElement>("sail-more").disabled = sail.length.hours >= (sail.length.kind === "hours" ? 12 : 6);
    // The key tells the colours that are there.
    const levels = new Set<string | undefined>(fan.flatMap(({ pieces }) => pieces.map(({ level }) => level)));
    for (const item of get("sail-key").children) (item as HTMLElement).hidden = !levels.has((item as HTMLElement).dataset.level) && (!levels.size || !!(item as HTMLElement).dataset.level);
    const chosen = sail.chosen === null ? undefined : fan[sail.chosen];
    const direction = get<HTMLInputElement>("sail-direction");
    direction.disabled = !fan.length;
    if (chosen) direction.value = String(chosen.bearing);
    direction.setAttribute("aria-valuetext", chosen ? `${compass(chosen.bearing)} ${chosen.bearing}°` : "None");
    if (land === null) return "The coastline could not be read here";
    const lost = fan.filter(({ end }) => end === "weather");
    return [chosen ? sayDirection(chosen, leave, offset) : "", span.note, ...(!chosen && lost.length ? [`Weather not known after ${clock(Math.min(...lost.map(({ endsAt }) => endsAt)), offset)}`] : [])].filter(Boolean).join(" · ");
  }
  const fanParts = (origin: Point) => {
    const chosen = sail.chosen === null ? undefined : fan[sail.chosen];
    return [...shapesOf(origin, fan).map((shape) => ({ ...shape, chosen: false })), ...(chosen?.nm ? [{ level: "", chosen: true, ring: ringOf(origin, chosen.bearing, chosen.nm) }] : [])];
  };
  const fanPartsNow = (evidence: Evidence) => { const origin = sailFrom(evidence); return origin ? fanParts(origin).map((part) => ({ ...part, ring: part.ring.map(ionian.project) })) : []; };
  function tapDirection(place: readonly [number, number]): void {
    const origin = sailFrom(evidenceOf(run));
    if (!origin || !fan.length) return;
    const index = sectorOf(origin, place) % SECTORS;
    sail = { ...sail, chosen: sail.chosen === index ? null : index };
    render();
  }
  /** Where a scenario begins: with nothing, or with the route that is there to be tried out. */
  function startDraft(): void {
    resetDraft();
    closeSaved();
    sail = { on: canSail(), leave: null, length: { kind: "before-dark", hours: 1 }, chosen: null };
    if (![trial, changingTrial, reefTrial, assistTrial, swellTrial, chopTrial, wholeTrial].includes(run.scenario.id) || !practising()) return;
    stops = practiceRoute(practiceStart(run.scenario.start));
    calculate();
  }
  function resetDraft(): void {
    keeping = false;
    keptText = keptCamera = null;
    keptTrouble = "";
    changeDraft();
    routePairs.explore = [null, null];
    focused = null;
    moved.clear();
    timed.forget();
    setTimes(FLEXIBLE);
    windowAt = null;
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
  const optionsMarks = new Map<string, HTMLElement>();
  /** The letters of the options that go the same way. A letter is compared, as in the card under the map. */
  function optionsMark(way: string, options: OptionsMark["options"]): HTMLElement {
    const element = optionsMarks.get(way) ?? make("div", "", "map-options");
    optionsMarks.set(way, element);
    keepingFocus(element, "button", () => element.replaceChildren(...options.map(({ letter, label, chosen, press }) => {
      const button = make("button");
      button.setAttribute("type", "button");
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", String(chosen));
      button.append(make("span", letter, "letter"));
      button.addEventListener("click", (event) => { event.stopPropagation(); press(); });
      return button;
    })));
    return element;
  }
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
    else if (stops.length < MAX_POINTS) {
      // A place that is chosen among the directions is where to go, and she leaves from where they start.
      const from = stops.length ? null : sailFrom(evidenceOf(run));
      draw(from ? [from, point] : [...stops, point]);
    }
  }
  function calculate(): void {
    changeDraft();
    if (stops.length < 2) return;
    const start = practiceStart(run.scenario.start);
    // The limits are not on the page yet, so they are those the draft starts with.
    const { draft, problem } = readDraft(start, stops, textsOf(start, practiceKind()), practiceKind());
    applied = draft;
    if (problem) drawnProblem = problem.text;
  }
  /** The route on the map and one line about it. Nothing is drawn that was not worked out. */
  function renderDrawn(evidence: Evidence, found: Timed | null): void {
    const drawn = found?.drawn ?? null;
    get("explore").setAttribute("aria-busy", String(found?.state === "working"));
    const ways = drawn?.ways ?? [];
    const sample = focused ? found?.routes?.samples.find((each) => each.id === focused) : undefined;
    // The one that is chosen, or else the shortest.
    const first = ways.find((way) => way.id === sample?.pathId) ?? null;
    const shown = first ?? ways[0] ?? null;
    const view = found?.state === "ready" ? found.view : null;
    const all = view && shown ? marksOf(view, found?.routes) : [];
    const times = view && lookAtTimes(evidence, view, all);
    if (times) mapOffers = times.offers;
    if (times) levels = new Map(all.map((mark) => [mark.id, stateOf(mark)]));
    if (times) letters = new Map(times.offers.map(({ mark, letter }) => [mark.id, letter]));
    wishes = new Map(all.map(({ id, candidate: { marginMinutes, limits } }) => [id, { spareMs: marginMinutes === null ? null : marginMinutes * 60_000, disliked: limits.some((limit) => / outside preference$/.test(limit)) }]));
    // Each way of the open window has the letters of its options on it. Once one is chosen, the others step back.
    const offers = (times?.offers ?? []).filter(({ mark, open }) => open || mark.id === focused);
    const [front, offered] = [first ? [first] : [], ways.filter(({ id }) => offers.some(({ mark }) => mark.candidate.pathId === id))];
    // While only the times change, the ways that were there stay.
    const stayed = found?.state === "working" && found.way === drawnLines.way ? ways.filter(({ id }) => drawnLines.ids.includes(id)) : [];
    const lines = front.length ? front : offered.length ? offered : stayed.length ? stayed : shown ? [shown] : [];
    const behind = offered.filter((way) => !lines.includes(way));
    drawnLines = { way: found?.way ?? "", ids: lines.map(({ id }) => id), places: [...lines, ...behind].flatMap((way) => way.places.map(([lon, lat]): Point => [lon, lat])) };
    const places = placesOnWays(offered.map((way) => way.places));
    const marked = offered.map((way, index) => ({
      id: way.id, place: places[index]!,
      options: offers.filter(({ mark }) => mark.candidate.pathId === way.id).map(({ mark, letter, name, leave }) => ({ letter, label: `${letter}, ${name} ${leave}`, chosen: mark.id === focused, press: () => { if (!hold.spent()) focusOption(mark.id); } })),
    }));
    planMap?.setRoutes(lines.map((way) => way.places), behind.map((way) => way.places));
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
      ...marked.map(({ id, place, options }) => ({ id: `way-${id}`, element: optionsMark(id, options), place })),
      ...savedMarks(),
      ...(forecast?.marks() ?? []),
      ...stops.map((place, index) => ({ id: `${index}`, element: pointMark(index), place })),
    ]);
    const sailed = renderSail(evidence);
    if (areaChart)
      keepingFocus(get("explore-map"), ".option-mark", () => areaChart!.set(stops.map((place, index) => ({ name: [`${index + 1}`, ...(labelOf(index) ? [`${labelOf(index)!.wrong ? "! " : ""}${labelOf(index)!.lines.join(" ")}`] : [])].join(" · "), place: inPractice(place) ? ionian.project(place) : null, chosen: selected === index })), lines.map((way) => way.places.map(ionian.project)), behind.map((way) => way.places.map(ionian.project)), marked.map(({ place, options }) => ({ place: ionian.project(place), options })), fanPartsNow(evidence)));
    const criteria = view && criteriaOf(view);
    // Under the window it is said how long it takes.
    const told = !!view?.actualCriteria || !!criteria && all.some((mark) => figuresOf(mark, criteria));
    const spans = told ? [] : all.filter(({ candidate }) => candidate.pathId === shown?.id).flatMap(({ departure, arrival }) => (arrival === null ? [] : [arrival - departure]));
    const [least, most] = [Math.min(...spans), Math.max(...spans)].map(exactly);
    const status = view && writeStatus(view);
    const time = !found || found.state !== "ready" ? [] : status ? [status] : told ? [] : stops.length > 2 ? (practising() && found.ordered ? timesOfOrdered(found.ordered) : []) : spans.length ? [least === most ? least! : `${least} to ${most}`] : [];
    const said = stops.length < 2 ? (sailed ?? "")
      : drawnProblem ? drawnProblem
      : !applied ? "The route is not worked out"
      : found?.state === "failed" ? "The route could not be worked out"
      : !drawn ? "Working out the route"
      : drawn.trouble ? drawn.trouble
      : !shown ? "No way clear of land was found"
      : [[...new Set([Math.min(...lines.map(({ nm }) => nm)), Math.max(...lines.map(({ nm }) => nm))].map((nm) => Number(nm.toFixed(1))))].join(" to ") + " NM", ...time, ...(lines.length > 1 || lines[0] !== ways[0] || first || ways.length < 2 ? [] : [`shortest of ${ways.length} ways`]), ...(readTimes(timeTexts, evidence.utcOffsetMinutes).problem ? ["times cannot all be kept"] : [])].join(" · ");
    get("explore-state").textContent = [said, keptTrouble].filter(Boolean).join(" · ");
    renderTimeline(evidence, view, all, times, found?.state === "working");
    get("explore-no-weather").hidden = practising() || !shown || !!found?.routes?.actual;
    if (forecast) get("explore-no-weather").textContent = saved ? "Point inspector · switch to route weather below" :
      forecast.credit() ? "Forecast points only · see coverage below" : "Plan with weather below the map";
    get("explore-point").hidden = selected === null;
    if (selected !== null) {
      get("explore-point-name").textContent = `${selected + 1}`;
      get("explore-point-at").textContent = writePlace(stops[selected]!);
    }
    get("explore-undo").hidden = before.length === 0;
    get("explore-clear").hidden = stops.length === 0;
    get("explore-from-yacht").hidden = stops.length > 0 || !fix || sailed !== null;
    get<HTMLButtonElement>("explore-add").disabled = selected === null && stops.length >= MAX_POINTS;
  }
  type Offer = { mark: DepartureMark; row: Alternative | null; letter: string; name: string; leave: string; /** In the window that is open. */ open: boolean };
  type Times = { days: number[]; when: (time: number) => string; windows: DepartureWindow[]; chosen: DepartureWindow | undefined; nearest: Alternative | null; offers: Offer[] };
  /** The windows and the departures told in them, each with its letter, in the order that they leave. */
  function lookAtTimes(evidence: Evidence, view: NonNullable<Timed["view"]>, marks: DepartureMark[]): Times | null {
    const criteria = criteriaOf(view);
    if (!marks.length || !criteria) return null;
    const midnight = midnightOf(evidence);
    const { ranges, gaps, openEnded, constraints: { latestArrival: deadline } } = view.search;
    const begin = midnight(marks.reduce((first, { departure }) => Math.min(first, departure), Infinity));
    const known = ranges.at(-1)!.until;
    const count = Math.max(2, Math.ceil((Math.max(known, ...gaps.map(({ until }) => until), view.actualCriteria ? 0 : deadline ?? 0) - begin) / DAY));
    const days = Array.from({ length: count + 1 }, (_, index) => begin + index * DAY);
    const when = count > 7 ? (time: number) => dated(time, evidence.utcOffsetMinutes) : (time: number) => clock(time, evidence.utcOffsetMinutes);
    if (view.actualCriteria) {
      const rows = forecastChoices(marks,criteria);
      for (const mark of marks) {
        if (!isKept(mark) || rows.some(row => row.mark.id === mark.id)) continue;
        const row = forecastFigures(mark,criteria);
        if (row) rows.push(row);
      }
      const offers = rows.map((row,index) => ({
        row,mark:row.mark,open:true,letter:letterOf(index),leave:when(row.mark.departure),
        name:row.motorMs ? "Motor" : row.sails ? arrangement(row.sails.first) : "Sail",
      }));
      return { days,when,offers,windows:[],chosen:undefined,nearest:null };
    }
    const windows = windowsOf(marks, [...gaps, ...(openEnded && known < days.at(-1)! ? [{ from: known, until: days.at(-1)! }] : [])], criteria);
    const holds = (time: number | null) => (time === null ? undefined : windows.find(({ from, end }) => time >= from && time < end));
    const nearest = windows.some(({ parts }) => parts.some(({ rows }) => rows.length)) ? null : closestOf(marks, criteria);
    // Without a window it is said what comes closest to one, unless something else was tapped.
    const chosen = holds(windowAt) ?? windows.find(({ kind }) => kind === "window") ?? (nearest ? undefined : windows.find(({ parts }) => parts.some(({ rows }) => rows.length)) ?? windows[0]);
    const told = windows.flatMap((window) => window.parts.flatMap(({ rows }) => rows.map((row) => ({ mark: row.mark, row, open: window === chosen, name: row.best.length ? row.best.map((name, index) => (index ? name.toLowerCase() : name)).join(", ") : "Earliest" }))));
    const more: Omit<Offer, "letter" | "leave">[] = nearest ? [{ mark: nearest.mark, row: nearest, open: !chosen, name: "Closest" }] : [];
    // One that is compared does not lose its letter without a word when it is no longer told.
    for (const mark of marks) if (isKept(mark) && ![...told, ...more].some((each) => each.mark.id === mark.id)) more.push({ mark, row: figuresOf(mark, criteria), open: true, name: "Leave" });
    const offers = [...told, ...more].sort((a, b) => a.mark.departure - b.mark.departure || (a.mark.arrival ?? Infinity) - (b.mark.arrival ?? Infinity)).map((each, index) => ({ ...each, letter: letterOf(index), leave: when(each.mark.departure) }));
    return { days, when, windows, chosen, nearest, offers };
  }
  const letterOf = (index: number): string => (index < 26 ? "" : letterOf(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));
  const midnightOf = ({ utcOffsetMinutes }: Evidence) => (time: number) => Math.floor((time + utcOffsetMinutes * 60_000) / DAY) * DAY - utcOffsetMinutes * 60_000;
  const sentence = (parts: readonly string[]) => parts.map((part) => part[0]!.toUpperCase() + part.slice(1)).join(". ");
  const sailShares = ({ sailMs, motorMs, assistedMs, steadiedMs }: Alternative): Share[] => [{ name: "Sail", kind: "sail", colour: "var(--under-sail)", ms: sailMs }, { name: "Sail + engine", kind: "assisted", colour: "var(--under-both)", ms: assistedMs }, { name: "Motor + reefed main", kind: "steadied", colour: "var(--under-steadied)", ms: steadiedMs }, { name: "Motor", kind: "motor", colour: "var(--under-motor)", ms: motorMs }];
  /** Without the angles, which are in the information and in Compare. */
  const shortly = (range: string) => range.split(",")[0]!;
  /** Of the whole passage, and with a question mark when the waves of a part of it have no known direction. */
  function followingShare({ from }: Alternative): string {
    const total = from.reduce((sum, { ms }) => sum + ms, 0);
    const unknown = from.find(({ kind }) => kind === "unknown")!.ms;
    if (from.some(({ name, ms }) => name === "No waves" && ms === total)) return "Flat";
    return unknown >= total ? "?" : `${writeShares(from, total, "percent")[0]}${unknown ? "?" : ""}`;
  }
  /** How much of the passage is in each range, from the least at the top and round with the clock. It does not say when. */
  function donut(name: string, shares: readonly Share[], most: string, more: string, over: boolean, title = name): HTMLElement {
    const figure = make("span", "", "donut");
    const total = shares.reduce((sum, { ms }) => sum + ms, 0);
    const ring = doc.createElementNS(SVG, "svg");
    ring.setAttribute("viewBox", "0 0 80 80");
    ring.setAttribute("aria-hidden", "true");
    const there = shares.filter(({ ms }) => ms > 0);
    const gap = there.length > 1 ? 1.2 : 0;
    let start = 0;
    for (const { ms, colour, kind } of there) {
      const part = (100 * ms) / total;
      const arc = doc.createElementNS(SVG, "circle");
      for (const [key, value] of [["cx", 40], ["cy", 40], ["r", 34], ["pathLength", 100], ["data-kind", kind], ...(gap ? [["stroke-dasharray", `${Math.max(part - gap, 0.8).toFixed(2)} 100`], ["stroke-dashoffset", (-start).toFixed(2)]] as const : [])] as const) arc.setAttribute(key, `${value}`);
      if (colour) (arc as SVGElement).style.setProperty("stroke", colour);
      ring.append(arc);
      start += part;
    }
    const inside = make("span", "", "donut-most");
    inside.append(make("strong", most), ...(more ? [make("small", more)] : []));
    const parts = writeShares(shares, total, "percent");
    const told = shares.flatMap(({ name: range, ms }, index) => (ms > 0 ? [`${shortly(range)} ${parts[index]}`] : [])).join(", ");
    figure.title = `${title}: ${told}`;
    const label = make("small", name, "donut-name");
    label.append(make("span", `${title === name ? "" : `. ${title}`}: ${told}`, "hidden-text"));
    figure.append(ring, inside, label, ...(over ? [make("small", "Over limit", "donut-over")] : []));
    return figure;
  }
  /** The ranges that are in the rings on the page, and no others. */
  function drawKey(rows: readonly Alternative[]): void {
    const groups = ([["Wind", ({ wind }) => wind], ["Waves", ({ height }) => height], ["Waves from", ({ from }) => from], ["Sailing", sailShares]] as [string, (row: Alternative) => readonly Share[]][]).flatMap(([name, of]) => {
      const first = rows[0] ? of(rows[0]) : [];
      const there = first.filter((_, index) => rows.some((row) => of(row)[index]!.ms > 0));
      if (!there.length) return [];
      const item = make("li");
      item.append(make("span", name), ...there.map(({ name: range, colour }) => {
        const entry = make("span", shortly(range));
        const swatch = make("i", "", "swatch");
        if (colour) swatch.style.setProperty("background", colour);
        entry.prepend(swatch);
        return entry;
      }));
      return [item];
    });
    get("timeline-key").replaceChildren(...groups);
  }
  /** One option: what matters at a glance. The rest is in Compare, or on the card when there is nothing to compare with. */
  function optionCard({ mark, row, letter, name, leave }: Offer, notes: readonly string[], when: (time: number) => string): HTMLElement {
    const card = make("button", "", "option");
    card.setAttribute("type", "button");
    card.setAttribute("aria-pressed", String(mark.id === focused));
    card.addEventListener("click", () => focusOption(mark.id));
    const head = make("div", "", "option-head");
    head.append(make("b", letter, "letter"), make("p", `${name} ${leave}`, "option-name"), ...(row ? [make("strong", exactly(row.ms), "option-time")] : []));
    card.append(head);
    if (row?.sails) card.append(make("p", writeSails(row.sails, when), "option-sails"));
    const { spareMs: spare, disliked } = wishes.get(mark.id) ?? { spareMs: null, disliked: false };
    const alone = stops.length > 2;
    const said = [...notes, ...(spare !== null && spare < 0 ? [`${exactly(-spare)} late`] : []), ...(alone && row ? [
      `Arrive ${when(row.arrival)}`, ...(spare === null || spare < 0 ? [] : [spare ? `${exactly(spare)} to spare` : "Just in time"]), ...(disliked ? ["Wind not as you like it"] : []),
    ] : [])];
    if (said.length) card.append(make("p", sentence(said), "catch"));
    if (row) {
      const limits = mark.candidate.limits;
      const figures = make("div", "", "figures");
      figures.append(
        donut("Wind", row.wind, row.gustKn === null ? "?" : `${row.gustKn}`, "kn gust", limits.includes("Gust above limit")),
        donut("Waves", row.height, `${row.waves[1]} m`, row.steepness === null ? "steep ?" : `${(100 * row.steepness).toFixed(1)}%`, limits.includes("Wave height above limit")),
        donut("Following", row.from, followingShare(row), "", false, "Waves from"),
        donut("Sailing", sailShares(row), sailingShare(row.ms - row.sailMs, row.ms), "", false),
      );
      card.append(figures);
    }
    return card;
  }
  function renderTimeline(evidence: Evidence, view: Timed["view"], marks: DepartureMark[], times: Times | null, working: boolean): void {
    const criteria = view && criteriaOf(view);
    const section = get("timeline");
    section.hidden = !marks.length && (!working || section.hidden);
    section.dataset.old = String(!marks.length);
    if (!view || !times || !criteria) return;
    if (!view.actualCriteria) get("explore-info").append(make("li", `${writeSearch(view, onePerDeparture(marks))}.`));
    const { days, when, windows, chosen, nearest, offers } = times;
    const begin = days[0]!;
    const deadline = view.search.constraints.latestArrival;
    const offerOf = (mark: DepartureMark) => offers.find((offer) => offer.mark.id === mark.id)!;
    drawTimeline("timeline", days, midnightOf(evidence)(evidence.now), when, windows.map((window) => ({
      kind: window.kind, from: window.from, end: window.end, label: span(window.from, window.until, when), pressed: window === chosen, parts: window.parts,
      dots: window === chosen ? window.parts.flatMap(({ rows }) => rows.map(({ mark }) => ({ at: mark.departure, letter: offerOf(mark).letter }))).sort((a, b) => a.at - b.at).reduce<{ at: number; letter: string }[]>((marks, { at, letter }) => {
        // One mark for those that would cover each other.
        const last = marks.at(-1);
        if (last && at - last.at < (days.at(-1)! - days[0]!) / 20) last.letter += ` ${letter}`;
        else marks.push({ at, letter });
        return marks;
      }, []) : [],
      open: () => { windowAt = window.from; focused = null; },
    })));
    if (deadline !== null && deadline >= begin && deadline <= days.at(-1)!) {
      const line = make("i", "", "deadline");
      line.style.setProperty("left", `${(((deadline - begin) / (days.at(-1)! - begin)) * 100).toFixed(2)}%`);
      get("timeline-scale").append(line);
    }
    const way = marks.find(({ id }) => id === focused);
    drawWay(get("timeline-way"), way && way.arrival !== null ? { departure: way.departure, arrival: way.arrival } : null, days);
    const items: HTMLElement[] = [];
    const tell = (level: string, title: string, why: readonly string[], options: HTMLElement[] = []) => {
      const item = make("li");
      item.dataset.level = level;
      item.append(make("strong", title), ...(why.length ? [make("p", sentence(why), "catch")] : []), ...options);
      items.push(item);
    };
    // One that was chosen here or is compared, and is not told any more, because it is late, past a limit or no better than another.
    for (const offer of offers.filter(({ mark, name }) => name === "Leave" && isKept(mark))) {
      const over = stateOf(offer.mark) === "none";
      tell(stateOf(offer.mark), over ? "Over your limits or late" : "Chosen earlier", [], [optionCard(offer, [...(over ? breaches(offer.mark.candidate.sample, criteria) : []), ...offer.mark.judged.notes], when)]);
    }
    if (view.actualCriteria) {
      for (const offer of offers) {
        const { mark,row } = offer;
        const late = mark.candidate.deadlineState === "missed";
        tell(stateOf(mark), (late ? "Late · " : "") + (mark.candidate.pathId === "fixed" ? "Fixed route" : "Detour"),
          [...(row?.over ?? []), "limits incomplete"],[optionCard(offer,[],when)]);
      }
    }
    if (!chosen && nearest) tell("none", "No window within your limits", [], [optionCard(offerOf(nearest.mark), [...nearest.over, ...nearest.mark.judged.notes], when)]);
    for (const { from, until, level, why, rows, skipped } of chosen?.parts ?? [])
      tell(level, `${level === "unknown" ? "Not known" : "Leave"} ${span(from, until, when)}`, [...why, ...skipped.map((hour) => `${when(hour.from)} is not worked out`)], rows.map((row) => optionCard(offerOf(row.mark), row.mark.judged.notes.filter((note) => !why.includes(note)), when)));
    drawKey(offers.flatMap(({ row, open }) => (row && open ? [row] : [])));
    keepingFocus(get("timeline-chosen"), ".option", () => get("timeline-chosen").replaceChildren(...items));
  }
  /** The same answer as on the map, and elsewhere that of the Limits row. */
  function levelFor(found: Routes, choice: RouteChoice, when: (time: number) => string): Level {
    const told = found.interactive ? levels.get(choice.id) : undefined;
    if (told) return told;
    const { over, hour } = lookAtRoute(found, choice, when);
    return over.length ? "none" : hour?.level ?? "unknown";
  }
  /** Two can leave at the same hour with other sails. */
  function labelFor(found: Routes, choice: RouteChoice, when: (time: number) => string): string {
    if (!found.interactive) return `${choice.route} ${when(choice.departure)}`;
    const story = storyOf(found.samples.find(({ id }) => id === choice.id)?.steps ?? []);
    return `${when(choice.departure)}${story ? `, ${sailWord(story)}` : ""}`;
  }
  /** An option is the same one at whatever hour it leaves. */
  const keyOf = (choice: RouteChoice) => choice.option?.id ?? choice.id;
  /** The letter of an option on the map, and how far it was moved. */
  function letterFor(found: Routes, choice: RouteChoice): string {
    const told = found.interactive ? letters.get(choice.option?.id ?? choice.id) : undefined;
    if (!told) return "";
    const moved = choice.option ? Math.round((choice.departure - choice.option.departure) / 60_000) : 0;
    return `${told}${moved ? ` ${moved < 0 ? "−" : "+"}${Math.abs(moved) % 60 ? `${Math.abs(moved)} min` : `${Math.abs(moved) / 60}h`}` : ""}`;
  }
  /** Every option of the map, each at the hour it was moved to. Elsewhere those in Compare. */
  function passagesOf(found: Routes): RouteChoice[] {
    const compared = routePair.filter((choice) => choice !== null);
    if (!found.interactive) return compared.filter(({ id }, index) => compared.findIndex((each) => each.id === id) === index);
    const all = mapOffers.flatMap(({ mark }) => optionOf(found, mark.id) ?? []);
    const extra = [...compared, ...(simulatedChoice && keyOf(simulatedChoice) === simulated && !entering ? [simulatedChoice] : [])];
    for (const choice of extra) if (!all.some((each) => keyOf(each) === keyOf(choice))) all.push(choice);
    return all;
  }
  /** An option where it was moved to, or where the map has it. */
  function optionOf(found: Routes, id: string, own = false): RouteChoice | null {
    const at = own ? undefined : moved.get(id);
    if (at && found.samples.some((each) => each.id === at.id)) return at;
    const sample = found.samples.find((each) => each.id === id);
    return sample ? { ...choiceOf(found, sample), option: { id, departure: sample.departure } } : null;
  }
  /** To another hour, wherever it is shown. */
  function moveOption(from: RouteChoice, next: RouteChoice): void {
    if (next.option) moved.set(next.option.id, next);
    routePair.forEach((each, side) => { if (each && keyOf(each) === keyOf(from)) routePair[side] = next; });
  }
  function drawOptions(id: string, passages: readonly Option[], chosen: readonly string[]): void {
    choices(id, passages.map(({ id: value, label }) => ({ value, label })), "");
    passages.forEach(({ id: value, letter, label, level }, index) => {
      const button = get(id).children[index] as HTMLElement;
      if (letter) button.dataset.letter = letter;
      else delete button.dataset.letter;
      button.setAttribute("aria-pressed", String(chosen.includes(value)));
      button.dataset.level = level;
      button.title = LIMIT_WORDS[level];
      button.setAttribute("aria-label", `${letter ? `${letter}, leaving ` : ""}${label}, ${LIMIT_WORDS[level].toLowerCase()}`);
    });
  }
  /** The one that was looked at last, or else the first that is compared, or else the first. */
  function pickPassage(ids: readonly string[]): string | null {
    entering = false;
    if (simulated !== null && ids.includes(simulated)) return simulated;
    inspectedMs = 0;
    const first = [...routePair.map((choice) => (routes && choice ? keyOf(choice) : undefined)), ...ids].find((id) => id !== undefined && ids.includes(id));
    return (simulated = first ?? null);
  }
  function nothingToSimulate(why: string): void {
    stopSailing();
    simulation.clear();
    moveInspection = () => {};
    get("inspect-which").replaceChildren();
    get("inspect-leave").hidden = true;
    get("inspect-title").textContent = why;
    get("inspect-summary").textContent = "";
    get("inspect-problem").hidden = get("inspect-body").hidden = true;
  }
  const headerHeight = () => doc.querySelector(".top")?.getBoundingClientRect?.()?.height || 0;
  function openView(next: PlanView): void {
    if (next === planView) return;
    stopSailing();
    const away = () => get("planning").getBoundingClientRect?.()?.top - headerHeight();
    const scrolled = away() < 2;
    // From the map it is about the route there, and about something else only when that one has nothing to show.
    if (planView === "map") planKind = canCompare || !others.length ? "explore" : others.includes(planKind) ? planKind : others[0]!;
    entering = next === "simulate";
    planView = next;
    render();
    // Each view begins at its top, and the three stay where they were pressed.
    if (scrolled) doc.defaultView?.scrollBy?.(0, away());
  }
  function renderViews(): void {
    if (fullOf === "inspect" && ["inspect", "inspect-body", "inspect-frame"].some((id) => get(id).hidden)) setFull(false);
    const any = canCompare || others.length > 0;
    get("plan-views").hidden = get("explore").hidden && get("compare").hidden && get("inspect").hidden;
    const count = canCompare ? routePairs.explore.filter((choice) => choice).length : 0;
    get("view-compare").textContent = count ? `Compare (${count})` : "Compare";
    for (const name of ["map", "compare", "simulate"] as const) {
      const button = get<HTMLButtonElement>(`view-${name}`);
      button.setAttribute("aria-pressed", String(name === planView));
      button.disabled = name !== "map" && name !== planView && planView === "map" && !any;
    }
    get("planning").style.setProperty("--below", `${headerHeight()}px`);
  }
  /** Where an option is in Compare, also when it was moved to another hour. */
  const sideOf = (id: string) => routePairs.explore.findIndex((choice) => choice && keyOf(choice) === id);
  /** One that is compared or chosen does not lose its letter without a word. */
  const isKept = ({ id }: DepartureMark) => sideOf(id) >= 0 || id === focused;
  /** Its way stands out on the map until it is pressed again, and it is the one that Simulate opens with. */
  function focusOption(id: string): void {
    focused = focused === id ? null : id;
    if (focused && focused !== simulated) {
      simulated = focused;
      simulatedChoice = null;
      inspectedMs = 0;
    }
    render();
  }
  /** Into Compare, where the first one stays, or out of it again. */
  function toggleOption(id: string): void {
    const pair = routePairs.explore;
    const side = sideOf(id);
    if (side >= 0) {
      routePairs.explore = [pair[1 - side] ?? null, null];
      return;
    }
    if (!routes) return;
    let choice = optionOf(routes, id);
    if (!choice) return;
    const at = pair[0] ? 1 : 0;
    // Both would be the same departure, so the one that was moved goes back to its own.
    const other = pair[1 - at] ?? null;
    if (other?.id === choice.id && other.option && other.id !== other.option.id) {
      moved.delete(other.option.id);
      pair[1 - at] = optionOf(routes, other.option.id, true);
    }
    if (pair[1 - at]?.id === choice.id) {
      moved.delete(id);
      choice = optionOf(routes, id, true);
    }
    pair[at] = choice;
  }
  /** Written again, with the focus where it was. */
  function keepingFocus(inside: HTMLElement, what: string, write: () => void): void {
    const all = () => [...inside.querySelectorAll<HTMLElement>(what)];
    const index = all().findIndex((each) => each === doc.activeElement);
    write();
    if (index >= 0) all()[index]?.focus();
  }
  type Block = { kind: "window" | "unknown"; from: number; end: number; label: string; pressed: boolean; parts: readonly { from: number; end: number; level: string; skipped?: readonly { from: number; until: number }[] }[]; dots: readonly { at: number; letter: string }[]; open: () => void };
  const placeOn = (part: HTMLElement, from: number, until: number, left: number, right: number) => {
    part.style.setProperty("left", `${(((from - left) / (right - left)) * 100).toFixed(2)}%`);
    part.style.setProperty("width", `${(((Math.min(until, right) - from) / (right - left)) * 100).toFixed(2)}%`);
    return part;
  };
  /** The time that is looked at, its steps, and the strip under them with the light of the days, as in Simulate. */
  function drawTime(hours: readonly number[], at: number, offset: number, text: string): void {
    get("sail-when").textContent = text;
    const index = hours.indexOf(at);
    for (const [side, by] of [["earlier", -1], ["later", 1]] as const) {
      const button = get<HTMLButtonElement>(`sail-${side}`);
      const next = hours[index + by];
      button.disabled = next === undefined;
      button.setAttribute("aria-label", `One hour ${side}${next === undefined ? "" : `, ${clock(next, offset)}`}`);
      button.onclick = () => { stopLooking(); if (next !== undefined) leaveAt(next); };
    }
    sailStrip.draw(hours, at, text, { stepMs: HOUR_MS, utcOffsetMinutes: offset, gaps: false, bands: lightOf(hours[0]!, hours.at(-1)!, sailingTrial!.daylight) });
  }
  /** The one timeline: the days in a line, and a block for each time that can be chosen. */
  function drawTimeline(name: "passage" | "timeline", days: readonly number[], today: number, when: (time: number) => string, blocks: readonly Block[]): void {
    const [begin, end] = [days[0]!, days.at(-1)!];
    // As many names as there is room for on a phone.
    const [count, every] = [days.length - 1, days.length <= 7 ? 1 : days.length <= 11 ? 2 : 3];
    get(`${name}-scale`).replaceChildren(
      ...days.slice(0, -1).map((start, index) => placeOn(make("span", index % every ? "" : start === today ? "Today" : when(start).slice(0, -6)), start, start + (end - begin) / count, begin, end)),
    );
    const periods = get(`${name}-periods`);
    keepingFocus(periods, "button", () => periods.replaceChildren(
      ...blocks.map(({ kind, from, end: last, label, pressed, parts, dots, open }) => {
        const part = placeOn(make("button", "", "period"), from, last, begin, end);
        part.setAttribute("type", "button");
        part.setAttribute("aria-pressed", String(pressed));
        part.dataset.kind = kind;
        const block = make("span", "", "block");
        block.setAttribute("aria-hidden", "true");
        if (kind === "window")
          for (const { from: first, end: until, level, skipped } of parts) {
            const piece = placeOn(make("span"), first, until, from, last);
            piece.dataset.level = level;
            block.append(piece);
            for (const hour of skipped ?? []) block.append(placeOn(make("i", "", "skipped"), hour.from, hour.until, from, last));
          }
        part.append(block, make("span", `${kind === "window" ? "Possible" : "Not known"} ${label}`, "hidden-text"));
        for (const { at: time, letter } of dots) {
          const dot = make("i", "", "dot");
          dot.dataset.letter = letter;
          dot.style.setProperty("left", `max(11px, ${(((time - from) / (last - from)) * 100).toFixed(2)}%)`);
          part.append(dot);
        }
        part.addEventListener("click", () => {
          open();
          render();
        });
        return part;
      }),
    ));
  }
  /** From a departure to its arrival. */
  function drawWay(line: HTMLElement, way: { departure: number; arrival: number } | null, days: readonly number[]): void {
    line.hidden = !way;
    if (way) placeOn(line, way.departure, way.arrival, days[0]!, days.at(-1)!).dataset.beyond = String(way.arrival > days.at(-1)!);
  }
  const yachtMark = make("div", "", "map-yacht");
  yachtMark.setAttribute("role", "img");
  yachtMark.setAttribute("aria-label", "The yacht");
  /** What the map is drawn from where one looks, and that it is not for navigation. Always on the map. */
  function writeCredit(): void {
    const middle = inView?.middle ?? "reading";
    const parts = mapState !== "moving" ? [] : [
      ...({ coast: [], outline: ["Rough world outline, 1:110m"], reading: ["Reading the coastline"], unread: ["The coastline could not be read here"], unknown: ["Coastline not known here"] })[middle],
      ...(inView?.coast ? [`${inView.names ? "Protomaps · " : ""}© OpenStreetMap contributors`] : []),
      // The forecast is never there without where it comes from.
      ...(saved?.view ? [saved.view.attribution] : forecast?.credit() ? [forecast.credit()] : []),
    ];
    get("explore-credit").textContent = [...parts, "Not for navigation"].join(" · ");
    get<HTMLButtonElement>("map-in").disabled = inView?.nearest ?? false;
    get<HTMLButtonElement>("map-out").disabled = inView?.farthest ?? false;
  }
  const inPractice = ([lon, lat]: Point) => lon >= ionian.area[0] && lon <= ionian.area[2] && lat >= ionian.area[1] && lat <= ionian.area[3];
  const placeFull = () => {
    if (mapFull) get(fullOf).style.setProperty("--above", `${doc.querySelector(".top")!.getBoundingClientRect().height}px`);
  };
  /** The same map in the same element, so its place, zoom and marks stay as they are. The browser's Back also ends it. */
  function setFull(next: boolean, back = true, of: typeof fullOf = fullOf): void {
    if (mapFull === next) return;
    fullOf = of;
    hold.cancel();
    const win = doc.defaultView;
    if (next) {
      fullFrom = win?.scrollY ?? 0;
      // The page puts its own place back, because another page may have been opened from the full map.
      if (win?.history) win.history.scrollRestoration = "manual";
      win?.history?.pushState?.("map", "");
    }
    mapFull = next;
    get(of).dataset.full = String(next);
    placeFull();
    const button = get(`${of}-full`);
    button.setAttribute("aria-pressed", String(next));
    button.title = next ? "Back to the page" : "Fill the screen";
    button.setAttribute("aria-label", next ? "Back to the page from the full map" : "Fill the screen with the map");
    get(`${of}-full-icon`).setAttribute("href", next ? "#restore" : "#expand");
    renderAttention();
    if (next) return;
    win?.scrollTo?.(0, fullFrom);
    if (back) win?.history?.back?.();
  }
  /** The message of the page stays in sight on the full map, when it is a warning or an alert. */
  function renderAttention(): void {
    const { level = "" } = get("outlook").dataset;
    for (const of of ["explore", "inspect"] as const) {
      const button = get(`${of}-attention`);
      button.hidden = !mapFull || fullOf !== of || !(level === "warning" || level === "alert");
      button.dataset.level = level;
      if (!button.hidden) button.replaceChildren(picture(`level-${level}`, "level"), make("span", get("headline").textContent!));
    }
  }
  function renderExplore(evidence: Evidence): void {
    const start = practiceStart(run.scenario.start);
    const when = (time: number) => clock(time, evidence.utcOffsetMinutes);
    if (mapState === "not asked") {
      mapState = "asked";
      const still = () => {
        planMap = null;
        mapState = "still";
        if (fullOf === "explore") setFull(false);
        render();
      };
      const viewed = (view: InView) => {
        inView = view;
        if (planMap) get("explore-map").dataset.far = String(planMap.camera().zoom < NUMBERS_ZOOM - 0.5);
        // A route that had to do without a part of the coastline is worked out again when it has come.
        if (landSeen !== landRevision()) { landSeen = landRevision(); render(); }
        writeCredit();
        // Moving the map is kept with a route, and is nothing by itself.
        if (planMap && stops.length && !keptTrouble) keepRoute();
      };
      void openPlanMap(get("explore-map"), ionian.area, showLand, showNames, { tapped, moved: () => hold.cancel(), viewed, failed: still }).then((map) => {
        if (!map) return still();
        planMap = map;
        mapState = "moving";
        if (keptCamera) map.look(keptCamera);
        render();
      });
    }
    get("explore-frame").dataset.still = String(mapState === "still");
    get("explore-tools").dataset.still = String(mapState !== "moving");
    // Only the practice area, because a browser that cannot show the map has no way to move.
    const land = mapState === "still" && !areaChart ? landOf(ionian) : "asked";
    if (land !== "asked") {
      if (land) {
        areaChart = drawArea(doc, land, boxOf(ionian.area), "The known coastline, north up");
        get("explore-map").replaceChildren(areaChart.element);
      } else get("explore-map").textContent = "This browser cannot show the map.";
    }
    renderSaved();
    writeCredit();
    get("explore-practice").textContent = practising() ? `Practice weather until ${when(practiceUntil(start))}` : "";
    list("explore-info", "li", practising() ? [...(canSail() ? SAILING_NOTES : []), ...practiceNotes(start, when, practiceKind())] : saved?.current ? ["Current Open-Meteo forecast from the local cache. Forecast points only, independent of the simulation. No automatic download.", ...ARCHIVE_NOTES.slice(1), ...NO_WEATHER] : saved ? [...ARCHIVE_NOTES, ...NO_WEATHER] : NO_WEATHER);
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
      if (!practising() && forecast) input.removeAttribute("min");
      else if (input.getAttribute("min") !== least) input.setAttribute("min", least);
      get(`time-${field}-note`).textContent = problem?.field === field ? problem.text : (practising() || !forecast) && timeAt(field) < evidence.now ? `Before the simulated time, ${day(evidence.now, evidence.utcOffsetMinutes)} ${clock(evidence.now, evidence.utcOffsetMinutes).split(" ")[1]}` : "";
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
    if (planView !== "simulate") simulation.clear();
    get("no-passage").hidden = view !== null;
    get("compare-which").hidden = true;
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
      ...(looking ? [{ value: "explore" as const, label: "Your route" }] : []),
      ...(view ? [{ value: "idea" as const, label: "Passage idea" }] : []),
      ...(calculated || studied ? [{ value: "routes" as const, label: "Routes" }] : []),
    ];
    // Where nothing can be planned it does not open again by itself, and without a map there is Compare.
    if (planning && !kinds.length && planView === "simulate") planView = "compare";
    others = kinds.map(({ value }) => value).filter((value) => value !== "explore");
    canCompare = false;
    const kind = looking && planView === "map" ? "explore" : (kinds.find(({ value }) => value === planKind) ?? kinds[0])?.value ?? "none";
    if (planning && kinds.length && !looking && planView === "map") planView = "compare";
    get("plan-kind").hidden = kinds.length < 2 || planView === "map";
    choices("plan-kind", kinds, kind);
    get("explore").hidden = planView !== "map" || kind !== "explore";
    if (!planning || (fullOf === "explore" && get("explore").hidden)) setFull(false);
    if (kind === "explore") renderExplore(evidence);
    const normal = kind === "explore" && !practising() && !saved && !!forecast;
    get("route-example").hidden = !normal || !!stops.length;
    const draft = normal && stops.length > 1 ? applied : null;
    const estimate = forecast?.read(draft ? JSON.stringify([current,stops,draft.marginM,draft.criteria,timeTexts,evidence.utcOffsetMinutes,landRevision()]) : "",
      readTimes(timeTexts,evidence.utcOffsetMinutes).constraints,
      draft ? signal => prepareRoute(stops,draft.marginM,draft.criteria,signal) : null,planView);
    if (!estimate && routes?.actual) clearForecastSelection();
    const tried = estimate ?? (kind === "explore" && applied && stops.length > 1 ? timed.read(timedInput(evidence)) : null);
    if (estimate?.routes) evidence = { ...evidence,now:estimate.routes.asOf };
    if (!tried || estimate) timed.pause();
    if (kind === "explore") {
      writeCredit();
      renderDrawn(evidence, tried);
    }
    const worked = kind === "explore" ? tried : kind === "routes" ? studied : null;
    routes = kind === "routes" ? calculated : tried?.routes ? { ...tried.routes, interactive: true } : null;
    routePair = kind === "explore" ? routePairs.explore : routePairs.routes;
    if (planning && kind !== inspectedKind) {
      // What was looked along is of the other kind, or not there any more.
      stopSailing();
      simulated = null;
      inspectedKind = kind;
    }
    for (const id of ["routes-info-toggle", "routes-basis", "routes-state"]) get(id).hidden = !routes;
    for (const id of ["compare-route-0", "compare-route-1"]) get(id).hidden = kind !== "routes" || !routes;
    // On the map its own line says what is going on, so there is nothing to compare until there are routes.
    canCompare = kind === "explore" && !!routes && !routes.trouble;
    if (kind === "explore" && !canCompare) {
      stopSailing();
      simulation.clear();
      planView = "map";
      get("plan-kind").hidden = true;
      get("explore").hidden = false;
      get("compare").hidden = get("inspect").hidden = get("passage").hidden = get("departure").hidden = get("no-passage").hidden = true;
      return;
    }
    if (!routes && worked) {
      // Nothing to choose from yet.
      stopSailing();
      planView = "compare";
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
    if (planning && planView !== "compare") get("compare").hidden = true;
    get("inspect").hidden = planView !== "simulate";
    if (planView === "simulate") {
      get("passage").hidden = get("departure").hidden = true;
      const times = [pair?.[0], pair?.[1]].filter((time): time is number => typeof time === "number");
      const chosen = pickPassage(times.map(String));
      if (planning && chosen === null) nothingToSimulate("No start time to simulate");
      else if (planning) {
        const departure = Number(chosen);
        const side = pair?.[0] === departure ? 0 : 1;
        const other = pair?.[1 - side as 0 | 1] ?? null;
        const leave = (by: -1 | 1) => stepFrom(view, departure, by, other);
        const { hour, problem } = lookAt(view, departure, evidence.now);
        const { vintage, plan } = view;
        const rows = evidence.passage?.forecasts.find(({ issuedAt, receivedAt, model }) => vintage && issuedAt === vintage.issuedAt && receivedAt === vintage.receivedAt && model === vintage.model)?.intervals;
        renderInspection(evidence, {
          id: `${view.name} ${departure}`, title: view.name, passages: times.map((time) => ({ id: String(time), letter: "", label: when(time), level: lookAt(view, time, evidence.now).hour?.level ?? "unknown" })), chosen: chosen!, leave, move: (by) => {
            const next = leave(by);
            if (next === null) return;
            pair = side === 0 ? [next, other] : [other!, next];
            pairLatest = next;
            simulated = String(next);
          }, departure, problem, criteria: plan.criteria, arrives: true,
          moments: hour ? lookAlong(hour, plan, rows) : [],
          basis: vintage ? `${vintage.model}, issued ${when(vintage.issuedAt)}, used until ${when(vintage.expiresAt)}. Route ${plan.routeRevision}, assumptions ${plan.assumptionsRevision}. Estimated for leaving ${when(departure)} and keeping to the planned times.` : "",
        }, when);
      }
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
    // Each hour stands for leaving at that full hour.
    // The time between windows is no opportunity, so it stays empty. Without any window it is said why.
    const offered = view.periods.filter(({ kind }) => kind !== "none");
    const chosen = offered.find(({ from, until }) => passageAt !== null && passageAt >= from && passageAt <= until) ?? view.best ?? offered[0] ?? view.periods[0];
    drawTimeline("passage", view.days, view.days[0]!, when, offered.map((period) => ({
      kind: period.kind === "window" ? "window" : "unknown", from: period.from, end: period.until + HOUR, label: span(period.from, period.until, when), pressed: period === chosen, dots: [],
      parts: period.kind === "window" ? splitHours(period.hours).map(({ from, until, best }) => ({ from, end: until + HOUR, level: best.level })) : [],
      open: () => { passageAt = period.kind === "window" ? period.best.departure : period.from; },
    })));
    const window = chosen?.kind === "window" ? chosen : null;
    drawWay(get("passage-way"), window && window.best, view.days);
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
      if (kind !== "none" && best && !best.sample.unknown.length) item.append(factsOf({ ...best, worst: best.sample.knownMax }));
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
    pair = pairLatest = simulated = null;
    routePairs = noRoutes();
    study.forget();
    startDraft();
    planKind = "explore";
    planView = "map";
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
      suggestionSeen = passageAt = pair = pairLatest = simulated = null;
      routePairs = noRoutes();
      if (planView === "simulate") planView = "compare";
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
    planView = "compare";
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
          if (choice && next) moveOption(choice, next);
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
  onChoice("plan-kind", (value) => {
    planKind = value as PlanKind;
    if (planView === "map") planView = "compare";
  });
  opens("explore-info-toggle", "explore-info");
  opens("inspect-info-toggle", "inspect-info");
  const tapped = (place: readonly [number, number]) => {
    if (hold.spent()) return;
    if (selected === null) tapDirection(place);
    else selectPoint(null);
  };
  simulation = mountSimulation(doc, { go: (time) => moveInspection(time), touched: stopSailing, still: () => { if (fullOf === "inspect") setFull(false); } });
  const strip = timeStrip(get("archive-strip"), get("archive-track"), { pick: (at) => showSaved({ at }), touched: stopPlaying });
  get("archive-play").addEventListener("click", () => (playing === undefined ? playHours() : stopPlaying()));
  get("explore-map").addEventListener("pointerdown", () => { stopPlaying(); stopLooking(); });
  const sailStrip = timeStrip(get("sail-strip"), get("sail-track"), { pick: leaveAt, touched: stopLooking });
  get("sail-play").addEventListener("click", () => (looking === undefined ? startLooking() : stopLooking()));
  get("route-weather-switch").addEventListener("click", () => {
    closeSaved();
    setFull(false);
    render();
    get("route-forecast").querySelector("button")?.focus();
  });
  get("explore-archive-toggle").addEventListener("click", () => {
    if (!saved && forecast && !get("route-forecast").hidden) {
      if (mapFull) setFull(false);
      get("route-forecast").querySelector("button")?.focus();
      get("route-forecast").scrollIntoView?.({block:"center"});
      return;
    }
    if (!saved) return openSaved();
    closeSaved();
    render();
  });
  get("area-choice").addEventListener("change", () => {
    const choice = get<HTMLSelectElement>("area-choice").value;
    if (choice && Object.hasOwn(areas, choice)) selectRegion(choice as Area);
    else if (saved?.current) openSaved(true);
  });
  get("area-check").addEventListener("click", () => { if (region) selectRegion(region, true); });
  get("area-consent").addEventListener("change", render);
  get("area-obtain").addEventListener("click", () => {
    if (region && offer?.area === region && offer.token && offer.until > Date.now() && get<HTMLInputElement>("area-consent").checked)
      selectRegion(region, true, offer.token);
  });
  get("archive-recheck").addEventListener("click", () => {
    if (saved?.current) openSaved(true);
  });
  get("archive-title").addEventListener("change", () => {
    if (saved) openSaved(get<HTMLSelectElement>("archive-title").value === "current");
  });
  get("archive-which").addEventListener("change", (event) => {
    const entry = saved?.entries?.find(({ id }) => id === (event.target as HTMLSelectElement).value);
    if (!entry) return;
    saved = { ...saved!, chosen: null };
    if (planMap) keptSight(entry);
    pickSaved(entry);
  });
  onChoice("archive-layer", (value) => {
    if (saved && value !== saved.layer) saved = { ...saved, layer: value as Layer, chosen: null };
  });
  get("explore-sail-toggle").addEventListener("click", () => {
    sail = { ...sail, on: !sail.on, chosen: null };
    render();
  });
  const turnTo = () => {
    sail = { ...sail, chosen: (Number(get<HTMLInputElement>("sail-direction").value) * SECTORS) / 360 };
    render();
  };
  get("sail-direction").addEventListener("input", turnTo);
  // The first one is read as soon as it is reached with the keyboard.
  get("sail-direction").addEventListener("focus", () => { if (sail.chosen === null) turnTo(); });
  onChoice("sail-length", (value) => {
    if (value !== sail.length.kind) sail = { ...sail, length: value === "hours" ? { kind: "hours", hours: 4 } : { kind: "before-dark", hours: 1 } };
  });
  for (const [id, by] of [["sail-less", -1], ["sail-more", 1]] as const) get(id).addEventListener("click", () => {
    sail = { ...sail, length: { ...sail.length, hours: sail.length.hours + by } };
    render();
  });
  /** The place under a point of the window, on whichever map is there. */
  const placeUnder = (x: number, y: number): Point | null => {
    const { left, top, width, height } = get("explore-map").getBoundingClientRect();
    if (planMap) {
      const [lon, lat] = planMap.placeAt(x - left, y - top);
      return [lon, lat];
    }
    if (!areaChart || !width || !height) return null;
    const [lon, lat] = ionian.geographic(areaChart.placeOf((x - left) / width, (y - top) / height));
    return [lon, lat];
  };
  const hold = watchHold(get("explore-frame"), get("explore-ring"), (x, y) => {
    const place = placeUnder(x, y);
    if (place) placePoint(place);
  }, (target) => (planMap !== null || areaChart !== null) && get("explore-map").contains(target) && !target.closest(".map-end, .map-options, .option-mark"));
  const placeMiddle = () => {
    const { left, top, width, height } = get("explore-map").getBoundingClientRect();
    const place = placeUnder(left + width / 2, top + height / 2);
    if (place) placePoint(place);
  };
  get("explore-add").addEventListener("click", placeMiddle);
  get("explore-map").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !(event.target as Element).closest(".map-end, .map-options, .option-mark")) placeMiddle();
  });
  // The still map has no buttons on it, so a tap goes to the point that is under it.
  get("explore-map").addEventListener("click", (event) => {
    if (mapState !== "still" || !areaChart || hold.spent()) return;
    const { width } = get("explore-map").getBoundingClientRect();
    const place = placeUnder(event.clientX, event.clientY);
    const metres = (width ? (boxOf(ionian.area)[2]![0] - boxOf(ionian.area)[0]![0]) / width : 0) * 22;
    const away = stops.map((point) => { const [a, b] = [ionian.project(point), ionian.project(place ?? point)]; return place ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Infinity; });
    const near = away.indexOf(Math.min(...away));
    if (near < 0 || away[near]! > metres) { if (selected === null && place) tapDirection(place); else selectPoint(null); }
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
  get("route-example").addEventListener("click", () => {
    if (stops.length || practising()) return;
    draw([[25.22,37.22],[25.22,37.28]]);
    planMap?.fit(stops);
  });
  get("map-in").addEventListener("click", () => planMap?.zoom(1));
  get("map-out").addEventListener("click", () => planMap?.zoom(-1));
  get("map-fit").addEventListener("click", () => {
    const from = fan.length ? sailFrom(evidenceOf(run)) : null;
    planMap?.fit(from ? [from, ...fan.map(({ bearing, nm }) => placeTowards(from, bearing, nm))] : stops.length ? [...stops, ...drawnLines.places, ...(forecast?.marks().map(m=>m.place) ?? [])] : inPractice(planMap.camera().centre) ? [[ionian.area[0], ionian.area[1]], [ionian.area[2], ionian.area[3]]] : [planMap.camera().centre]);
  });
  get("map-yacht").addEventListener("click", () => {
    const fix = currentPosition(evidenceOf(run), RULES.readingStaleMs);
    if (fix) planMap?.fit([[fix.lonDeg, fix.latDeg]]);
  });
  get("explore-full").addEventListener("click", () => setFull(!mapFull, true, "explore"));
  get("inspect-full").addEventListener("click", () => setFull(!mapFull, true, "inspect"));
  for (const of of ["explore", "inspect"]) get(`${of}-attention`).addEventListener("click", () => {
    setFull(false);
    fullFrom = 0;
    doc.defaultView?.scrollTo?.(0, 0);
    get("headline").focus({ preventScroll: true });
  });
  doc.addEventListener("keydown", (event) => {
    if (!mapFull || event.key !== "Escape") return;
    setFull(false);
    get(`${fullOf}-full`).focus({ preventScroll: true });
  });
  doc.defaultView?.addEventListener?.("popstate", () => {
    if (mapFull) {
      setFull(false, false);
      get(`${fullOf}-full`).focus({ preventScroll: true });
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
  onChoice("compare-which", toggleOption);
  onChoice("inspect-from", (value) => (detailsFrom = value === "true" ? "true" : "relative"));
  onChoice("inspect-which", (value) => {
    stopSailing();
    // As far along the other one, so that the same part of both can be looked at.
    simulated = value;
    simulatedChoice = null;
  });
  for (const name of ["map", "compare", "simulate"] as const) get(`view-${name}`).addEventListener("click", () => openView(name));
  {
    const lanes = get("inspect-lanes");
    const point = (event: PointerEvent) => {
      const { left, width } = lanes.getBoundingClientRect();
      const total = Number(lanes.getAttribute("aria-valuemax")) * 60_000;
      if (planView !== "simulate" || !width) return;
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
      if (by === undefined || planView !== "simulate") return;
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
  for (const id of ["sea-height", "sea-period", "sea-from"]) get(id).addEventListener("change", () => {
    const [height, period, from] = ["sea-height", "sea-period", "sea-from"].map((each) => [...get(each).querySelectorAll("option")].find(({ selected }) => selected)!.getAttribute("value")!);
    lookedFor = { atLeastM: Number(height), periodBelowS: period ? Number(period) : null, sides: from!.split(",") as SeaSide[] };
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
