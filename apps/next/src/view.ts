import { assess, RULES, type Assessment, type OutlookPoint } from "./assess.js";
import type { Evidence } from "./evidence.js";
import { clock, compass, duration, knots, wind } from "./format.js";
import { atEnd, evidenceOf, report, rewind, startRun, step, type Run } from "./run.js";
import { MAX_TEXT_LENGTH, parseScenario, type Intention, type PhysicalContext, type Scenario } from "./scenario.js";

const HOUR = 3_600_000;
const PLAY_EVERY_MS = 900;
const TONES: Record<Assessment["tone"], string> = { quiet: "Nothing to decide", review: "Worth a look", unknown: "Not enough information" };
const CONTEXTS: Record<PhysicalContext, string> = { "at-anchor": "at anchor", unknown: "not reported" };
const VERDICTS: Record<OutlookPoint["verdict"], string> = { minor: "No review", review: "Review", unknown: "Not known" };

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
    renderEvidence(evidence, result);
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
      ...scenario.forecasts.filter((forecast) => forecast.receivedAt <= run.now).map((forecast) => ({ at: forecast.receivedAt, text: `Forecast received, issued ${at(forecast.issuedAt)}` })),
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

  function renderAhead(evidence: Evidence, { outlook }: Assessment): void {
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    if (!outlook) {
      get("strip").replaceChildren();
      get("strip-note").textContent = "There is no current forecast to show.";
      return;
    }
    let day = "";
    get("strip").replaceChildren(
      ...outlook.points.map((point, index) => {
        const column = make("div", "", "hour");
        column.dataset.verdict = point.verdict;
        const [name, time] = at(point.at).split(" ") as [string, string];
        column.append(make("span", name === day ? "" : name, "day"));
        day = name;
        column.append(make("span", point.gustKn === null ? "?" : String(Math.round(point.gustKn)), "gust"));
        const bar = make("span", "", "bar");
        bar.style.setProperty("height", `${Math.min(100, ((point.gustKn ?? point.speedKn ?? 0) / 45) * 100)}%`);
        const track = make("span", "", "track");
        track.append(bar);
        column.append(track);
        const arrow = make("span", point.directionDeg === null ? "?" : "↓", "arrow");
        if (point.directionDeg !== null) arrow.style.setProperty("transform", `rotate(${Math.round(point.directionDeg)}deg)`);
        column.append(arrow, make("span", index % 2 === 0 ? time.slice(0, 2) : "", "time"));
        return column;
      }),
    );
    get("strip-note").textContent = `Bars and numbers are gusts in knots. Arrows point where the wind blows to. Marked bars are the times to review. Issued ${at(outlook.issuedAt)}, ${duration(evidence.now - outlook.issuedAt)} ago.`;
  }

  function renderEvidence(evidence: Evidence, result: Assessment): void {
    const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
    const { outlook, latestForecast, previousForecast } = result;
    get("forecast-source").textContent = latestForecast
      ? `Simulated forecast, issued ${at(latestForecast.issuedAt)}, received ${at(latestForecast.receivedAt)}. ${outlook ? "In use." : "Too old, so not used."}`
      : "No forecast has been received.";
    get("forecast-rows").replaceChildren(
      ...(outlook?.points ?? []).map((point) => {
        const row = make("tr");
        const from = point.directionDeg === null ? "not given" : `${compass(point.directionDeg)} ${Math.round(point.directionDeg)}°`;
        const shelter = { sheltered: "Reported", exposed: "None reported", unknown: "Not known" }[point.exposure];
        row.append(...[at(point.at), from, knots(point.speedKn), knots(point.gustKn), shelter, VERDICTS[point.verdict]].map((text) => make("td", text)));
        return row;
      }),
    );
    const strongest = previousForecast?.points.filter((point) => point.at > evidence.now - 3 * HOUR && point.at <= evidence.now + RULES.lookAheadMs).reduce<Scenario["forecasts"][number]["points"][number] | null>(
      (best, point) => (point.gustKn !== null && point.gustKn > (best?.gustKn ?? -1) ? point : best),
      null,
    );
    get("previous-source").textContent = previousForecast
      ? `Issued ${at(previousForecast.issuedAt)}. ${strongest ? `Strongest in the same period: ${wind(strongest)}, ${at(strongest.at)}.` : "No gusts given for the same period."}`
      : "None.";
    get("shelter").textContent = evidence.shelter
      ? `Reported by the simulated skipper: sheltered from wind between ${evidence.shelter.map(({ fromDeg, toDeg }) => `${fromDeg}° and ${toDeg}° (clockwise)`).join(", and ")}. The edges are approximate. Not taken from a chart.`
      : "Nobody has described the shelter.";
    list("rules", "li", [
      `Review wind of ${RULES.freshSpeedKn} kn or gusts of ${RULES.freshGustKn} kn, unless the side is reported as sheltered.`,
      `Review wind of ${RULES.strongSpeedKn} kn or gusts of ${RULES.strongGustKn} kn from any side.`,
      `Do not use a forecast more than ${duration(RULES.forecastStaleMs)} old or a wind reading more than ${duration(RULES.readingStaleMs)} old.`,
      `Do not call the outlook quiet with less than ${duration(RULES.minimumOutlookMs)} of complete forecast ahead.`,
      "These numbers are provisional. They are not limits for your yacht.",
    ]);
  }

  const load = (index: number) => {
    pause();
    current = index;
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
  for (const id of ["context", "intention", "scenario"]) get(id).addEventListener("focus", pause);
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

function intentionText(intention: Intention, at: (time: number) => string): string {
  if (intention.kind === "leave") return `leave ${at(intention.at)}`;
  return intention.kind === "stay" ? "stay for now" : "not stated";
}
