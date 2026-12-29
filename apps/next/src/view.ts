import { assess, RULES, type Assessment } from "./assess.js";
import type { Evidence } from "./evidence.js";
import { clock, compass, duration, wind } from "./format.js";
import { halfDays, skyOf, type HalfDay, type Sky } from "./halfday.js";
import { atEnd, evidenceOf, report, rewind, startRun, step, type Run } from "./run.js";
import { MAX_TEXT_LENGTH, parseScenario, type Intention, type PhysicalContext, type Scenario } from "./scenario.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SVG = "http://www.w3.org/2000/svg";
const PLAY_EVERY_MS = 900;
const TONES: Record<Assessment["tone"], string> = { quiet: "Nothing to decide", review: "Worth a look", unknown: "Not enough information" };
const CONTEXTS: Record<PhysicalContext, string> = { "at-anchor": "at anchor", unknown: "not reported" };
const SKIES: Record<Sky, string> = { sun: "sunny", "part-cloud": "part cloudy", cloud: "cloudy", showers: "sun and showers", rain: "rain", unknown: "sky not given" };

export function mount(doc: Document, supplied: Scenario[]): void {
  const get = <T extends HTMLElement>(id: string): T => doc.getElementById(id) as T;
  const make = (tag: string, text = "", className = ""): HTMLElement => {
    const element = doc.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const list = (id: string, tag: string, lines: string[]) => get(id).replaceChildren(...lines.map((line) => make(tag, line)));
  const options = (id: string, entries: { value: string; label: string }[], selected: string) => {
    get(id).replaceChildren(
      ...entries.map(({ value, label }) => {
        const option = make("option", label);
        option.setAttribute("value", value);
        if (value === selected) option.setAttribute("selected", "");
        return option;
      }),
    );
  };

  const scenarios = supplied.map((scenario) => ({ scenario, label: scenario.title }));
  let current = 0;
  let run: Run = startRun(scenarios[0]!.scenario);
  let dayShown = 0;
  let modelShown: string | null = null;
  let openedFrom: number | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const pause = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    get("play").textContent = "Play";
  };
  const play = (until: () => boolean) => {
    pause();
    get("play").textContent = "Pause";
    timer = setInterval(() => {
      run = step(run);
      if (until()) pause();
      render();
    }, PLAY_EVERY_MS);
  };

  function render(): void {
    const evidence = evidenceOf(run);
    const result = assess(evidence);
    renderSimulation();
    renderReports(evidence);
    get("outlook").dataset.tone = result.tone;
    get("tone").textContent = TONES[result.tone];
    // Only touch the live region when it changes, so a screen reader is not told the same thing again.
    if (get("headline").textContent !== result.headline) get("headline").textContent = result.headline;
    list("details", "p", result.details);
    list("limits", "li", result.limits);
    renderNow(evidence, result);
    renderAhead(evidence, result);
    renderWeather(evidence, result);
  }

  function renderSimulation(): void {
    const { scenario } = run;
    const at = (time: number) => clock(time, scenario.utcOffsetMinutes);
    get("sim-time").textContent = at(run.now);
    get("step").textContent = `Step ${duration(scenario.stepMs)}`;
    get<HTMLButtonElement>("step").disabled = atEnd(run);
    get<HTMLButtonElement>("play").disabled = atEnd(run);
    get<HTMLButtonElement>("replay").disabled = run.furthest === scenario.start;
    options("scenario", scenarios.map(({ label }, index) => ({ value: String(index), label })), String(current));
    get("scenario-text").textContent = scenario.description;
    list("assumptions", "li", [...scenario.assumptions, `Author: ${scenario.author}. Seed: ${scenario.seed}. File: ${scenario.id}.`]);
    const events = [
      { at: scenario.start, text: "Run started" },
      ...scenario.forecasts.filter((forecast) => forecast.receivedAt <= run.now).map((forecast) => ({ at: forecast.receivedAt, text: `${forecast.model} forecast received, issued ${at(forecast.issuedAt)}` })),
      ...run.reports
        .filter((entry) => entry.at <= run.now)
        .map((entry) => ({ at: entry.at, text: entry.kind === "intention" ? `You reported the plan: ${intentionText(entry.value, at)}` : `You reported the yacht: ${CONTEXTS[entry.value]}` })),
      ...(atEnd(run) ? [{ at: run.now, text: "End of the scenario" }] : []),
    ];
    list("events", "li", events.sort((a, b) => b.at - a.at).map((event) => `${at(event.at)} ${event.text}`));
  }

  function renderReports(evidence: Evidence): void {
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    get("place").textContent = evidence.physicalContext.value === "at-anchor" ? run.scenario.placeName : "Location not reported";
    options("context", Object.entries(CONTEXTS).map(([value, label]) => ({ value, label })), evidence.physicalContext.value);
    const intention = evidence.intention.value;
    const first = Math.ceil((evidence.now + 1) / (3 * HOUR)) * 3 * HOUR;
    const times = Array.from({ length: 16 }, (_, index) => first + index * 3 * HOUR);
    if (intention.kind === "leave" && !times.includes(intention.at)) times.unshift(intention.at);
    options(
      "intention",
      [{ value: "unknown", label: "not stated" }, { value: "stay", label: "stay for now" }, ...times.sort((a, b) => a - b).map((time) => ({ value: `leave:${time}`, label: `leave ${at(time)}` }))],
      intention.kind === "leave" ? `leave:${intention.at}` : intention.kind,
    );
  }

  function renderNow(evidence: Evidence, { observed }: Assessment): void {
    get("now-wind").textContent = observed.wind ? wind(observed.wind) : "No usable reading";
    get("now-note").textContent = observed.wind
      ? `Simulated reading, ${duration(evidence.now - observed.observedAt!)} old.`
      : `Reason: ${observed.problem}.`;
  }

  const picture = (symbol: string, className: string, turnedDeg = 0): SVGElement => {
    const svg = doc.createElementNS(SVG, "svg") as SVGElement;
    svg.setAttribute("class", className);
    svg.setAttribute("aria-hidden", "true");
    const use = doc.createElementNS(SVG, "use");
    use.setAttribute("href", `#${symbol}`);
    if (turnedDeg) use.setAttribute("transform", `rotate(${Math.round(turnedDeg)})`);
    // The arrow turns about its centre, so its drawing has the centre at 0, 0.
    if (symbol === "wind-arrow") {
      svg.setAttribute("viewBox", "-12 -12 24 24");
      for (const [name, value] of [["x", "-12"], ["y", "-12"], ["width", "24"], ["height", "24"]] as const) use.setAttribute(name, value);
    }
    svg.append(use);
    return svg;
  };

  function renderAhead(evidence: Evidence, { outlook, models }: Assessment): void {
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    get("days").replaceChildren();
    if (!outlook) {
      get("days-note").textContent = "There is no current forecast to show.";
      return;
    }
    const halves = halfDays(outlook.points, evidence.now, evidence.utcOffsetMinutes);
    const others = models.filter((model) => model.fresh && !model.used).map((model) => ({ name: model.name, halves: halfDays(model.points, evidence.now, evidence.utcOffsetMinutes) }));
    for (let day = 0; day * 2 < halves.length; day += 1) {
      const column = make("section", "", "day");
      const name = at(halves[day * 2]!.start).split(" ")[0]!;
      column.append(make("h3", day === 0 ? "Today" : name));
      for (const index of [day * 2, day * 2 + 1]) {
        const half = halves[index]!;
        if (half.state === "past" || half.state === "none") {
          const empty = make("div", "", "half empty");
          empty.append(make("span", half.part, "part"), make("span", half.state === "past" ? "Past" : "No forecast"));
          column.append(empty);
          continue;
        }
        const warning = others.find((other) => half.state !== "review" && other.halves[index]!.state === "review");
        const tile = make("button", "", "half");
        tile.setAttribute("type", "button");
        tile.dataset.state = warning ? "differs" : half.state;
        tile.setAttribute("aria-label", `${name} ${describeHalf(half)}${warning ? `. ${warning.name}: ${describeHalf(warning.halves[index]!)}` : ""}. Open details`);
        const blow = make("span", "", "blow");
        if (half.directionDeg !== null) blow.append(picture("wind-arrow", "wind-arrow", half.directionDeg));
        blow.append(make("strong", half.speedKn === null ? "?" : String(Math.round(half.speedKn))));
        tile.append(
          make("span", half.part, "part"),
          picture(`sky-${half.sky}`, "sky"),
          blow,
          make("span", `${directionText(half)}`, "from"),
          make("span", half.gustKn === null ? "gusts ?" : `gusts ${Math.round(half.gustKn)}`, "gust"),
        );
        if (warning) tile.append(make("span", `${warning.name}: ${Math.round(warning.halves[index]!.gustKn ?? warning.halves[index]!.speedKn ?? 0)}`, "other"));
        else if (half.state === "unknown") tile.append(make("span", "Incomplete", "other"));
        tile.addEventListener("click", () => openWeather(day, index));
        column.append(tile);
      }
      get("days").append(column);
    }
    get("days-note").textContent = `Strongest wind in knots for each 12 hours. Afternoon runs to midnight. ${outlook.model}, issued ${duration(evidence.now - outlook.issuedAt)} ago.`;
  }

  function renderWeather(evidence: Evidence, result: Assessment): void {
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    get("weather-headline").textContent = result.headline;
    list("forecast-notes", "p", result.forecastNotes);
    const days = Array.from({ length: RULES.lookAheadDays }, (_, day) => halfDays([], evidence.now, evidence.utcOffsetMinutes)[day * 2]!.start);
    options("day", days.map((start, day) => ({ value: String(day), label: day === 0 ? "Today" : at(start).split(" ")[0]! })), String(dayShown));
    const { models } = result;
    const shown = models.find((model) => model.name === modelShown) ?? models.find((model) => model.used) ?? models[0]!;
    options("model", models.map((model) => ({ value: model.name, label: `${model.name}${model.used ? " (used for advice)" : model.fresh ? "" : " (no current forecast)"}` })), shown.name);
    const { latest, previous } = shown;
    get("forecast-source").textContent = !latest
      ? "No forecast has been received from this model."
      : `Simulated forecast, issued ${at(latest.issuedAt)}, received ${at(latest.receivedAt)}.${shown.fresh ? "" : " Too old, so not used and not shown."}`;
    const from = days[dayShown]!;
    const points = shown.fresh ? shown.points.filter((point) => point.at < from + DAY && (point.at >= from || dayShown === 0)) : [];
    get("forecast-rows").replaceChildren(
      ...points.map((point) => {
        const row = make("tr");
        row.dataset.verdict = point.verdict;
        const cell = (content: string | Node) => {
          const element = make("td");
          element.append(content);
          return element;
        };
        const sky = make("td");
        const kind = skyOf([point]);
        sky.append(picture(`sky-${kind}`, "sky"), make("span", SKIES[kind], "hidden-text"));
        const direction = make("td");
        if (point.directionDeg !== null) direction.append(picture("wind-arrow", "wind-arrow", point.directionDeg));
        direction.append(point.directionDeg === null ? "?" : compass(point.directionDeg));
        const gust = make("td", "", "gust-cell");
        const bar = make("span", "", "bar");
        bar.style.setProperty("width", `${Math.min(100, ((point.gustKn ?? 0) / 45) * 100)}%`);
        gust.append(bar, make("span", `${point.gustKn === null ? "?" : Math.round(point.gustKn)}${point.verdict === "review" ? " !" : ""}`));
        const before = previous?.points.find((old) => old.at === point.at)?.gustKn;
        row.append(cell(at(point.at).split(" ")[1]!), sky, cell(point.rainMm === null ? "?" : point.rainMm.toFixed(1)), direction, cell(point.speedKn === null ? "?" : String(Math.round(point.speedKn))), gust, cell(before == null ? "–" : String(Math.round(before))));
        return row;
      }),
    );
    get("hours-note").textContent = points.length
      ? `Rain is in mm. ! means worth a look. "Before" is the gust in ${previous ? `the forecast issued ${at(previous.issuedAt)}` : "an earlier forecast, and there is none"}. ? means not given.`
      : "There are no hourly values to show.";
    get("model-names").replaceChildren(...["", ...models.map((model) => model.name)].map((name) => make("th", name)));
    const columns = models.map((model) => (model.fresh ? halfDays(model.points, evidence.now, evidence.utcOffsetMinutes) : null));
    get("model-rows").replaceChildren(
      ...halfDays([], evidence.now, evidence.utcOffsetMinutes).flatMap((half, index) => {
        if (half.state === "past") return [];
        const row = make("tr");
        const name = make("th", `${at(half.start).split(" ")[0]} ${half.part.toLowerCase()}`);
        name.setAttribute("scope", "row");
        row.append(
          name,
          ...columns.map((column) => {
            const value = column?.[index];
            const text = !column ? "No current forecast" : !value || value.state === "none" ? "No forecast" : `${directionText(value)} ${value.speedKn === null ? "?" : Math.round(value.speedKn)}, gusts ${value.gustKn === null ? "?" : Math.round(value.gustKn)}${value.state === "review" ? " !" : value.state === "unknown" ? " (incomplete)" : ""}`;
            const element = make("td", text);
            if (value?.state === "review") element.dataset.verdict = "review";
            return element;
          }),
        );
        return [row];
      }),
    );
    get("shelter").textContent = evidence.shelter
      ? `Reported by the simulated skipper: sheltered from wind between ${evidence.shelter.map(({ fromDeg, toDeg }) => `${fromDeg}° and ${toDeg}° (clockwise)`).join(", and ")}. The edges are approximate. Not taken from a chart.`
      : "Nobody has described the shelter.";
    list("rules", "li", [
      `Review wind of ${RULES.freshSpeedKn} kn or gusts of ${RULES.freshGustKn} kn, unless the side is reported as sheltered.`,
      `Review wind of ${RULES.strongSpeedKn} kn or gusts of ${RULES.strongGustKn} kn from any side.`,
      "Review when another current model shows such wind and the one in use does not.",
      `Do not use a forecast more than ${duration(RULES.forecastStaleMs)} old or a wind reading more than ${duration(RULES.readingStaleMs)} old.`,
      `Do not call the outlook quiet with less than ${duration(RULES.minimumOutlookMs)} of complete forecast ahead.`,
      "These numbers are provisional. They are not limits for your yacht.",
    ]);
  }

  /** The detail view replaces the overview. `from` is the tile to return to. */
  function openWeather(day: number, from: number | null): void {
    pause();
    dayShown = day;
    openedFrom = from;
    render();
    get("front").hidden = true;
    get("weather").hidden = false;
    get("weather-title").focus();
    get("weather-title").scrollIntoView?.({ block: "center" });
  }
  function closeWeather(): void {
    get("weather").hidden = true;
    get("front").hidden = false;
    const tiles = get("days").querySelectorAll<HTMLElement>(".half");
    const opener = openedFrom === null ? null : tiles[openedFrom];
    (opener?.tagName === "BUTTON" ? opener : get("open-weather")).focus();
  }

  const load = (index: number) => {
    pause();
    current = index;
    dayShown = 0;
    modelShown = null;
    run = startRun(scenarios[index]!.scenario);
    render();
  };
  const problems = (title: string, lines: string[]) => {
    const items = make("ul");
    items.append(...lines.map((line) => make("li", line)));
    get("import-result").replaceChildren(make("p", title), items);
  };
  const valueOf = (event: Event) => (event.target as HTMLSelectElement).value;

  get("step").addEventListener("click", () => {
    pause();
    run = step(run);
    render();
  });
  get("play").addEventListener("click", () => (timer === null ? play(() => atEnd(run)) : pause()));
  get("reset").addEventListener("click", () => load(current));
  get("replay").addEventListener("click", () => {
    const stopAt = run.furthest;
    run = rewind(run);
    render();
    play(() => run.now >= stopAt);
  });
  // Rebuilding a menu while it is open would close it, so time stops while a report is being made.
  for (const id of ["context", "intention", "scenario", "day", "model"]) get(id).addEventListener("focus", pause);
  get("context").addEventListener("change", (event) => {
    run = report(run, { kind: "physical-context", value: valueOf(event) === "at-anchor" ? "at-anchor" : "unknown" });
    render();
  });
  get("intention").addEventListener("change", (event) => {
    const value = valueOf(event);
    const intention: Intention = value.startsWith("leave:") ? { kind: "leave", at: Number(value.slice(6)) } : { kind: value === "stay" ? "stay" : "unknown" };
    run = report(run, { kind: "intention", value: intention });
    render();
  });
  get("open-weather").addEventListener("click", () => openWeather(0, null));
  get("close-weather").addEventListener("click", closeWeather);
  get("day").addEventListener("change", (event) => {
    dayShown = Number(valueOf(event));
    render();
  });
  get("model").addEventListener("change", (event) => {
    modelShown = valueOf(event);
    render();
  });
  get("scenario").addEventListener("change", (event) => load(Number(valueOf(event))));
  get("import").addEventListener("change", async (event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const result = file.size > MAX_TEXT_LENGTH * 4 ? parseScenario(" ".repeat(MAX_TEXT_LENGTH + 1)) : parseScenario(await file.text().catch(() => ""));
    input.value = "";
    if (!result.ok) {
      problems("Not imported. The current run is unchanged.", result.errors);
      return;
    }
    scenarios.push({ scenario: result.scenario, label: `${result.scenario.title} (imported)` });
    load(scenarios.length - 1);
    problems(`Imported "${result.scenario.title}".`, []);
  });

  render();
}

function directionText(half: HalfDay): string {
  if (half.turn) return `${compass(half.turn.fromDeg)} to ${compass(half.turn.toDeg)}`;
  return half.directionDeg === null ? "?" : compass(half.directionDeg);
}

function describeHalf(half: HalfDay): string {
  const number = (value: number | null) => (value === null ? "not given" : `${Math.round(value)} knots`);
  const state = { review: ", worth a look", unknown: ", incomplete forecast", minor: "", past: "", none: "" }[half.state];
  return `${half.part.toLowerCase()}: ${SKIES[half.sky]}, wind ${directionText(half)} ${number(half.speedKn)}, gusts ${number(half.gustKn)}${state}`;
}

function intentionText(intention: Intention, at: (time: number) => string): string {
  if (intention.kind === "leave") return `leave ${at(intention.at)}`;
  return intention.kind === "stay" ? "stay for now" : "not stated";
}
