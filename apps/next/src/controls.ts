import { hasLeft } from "./assess.js";
import { helpers } from "./dom.js";
import { clock, duration } from "./format.js";
import type { Command, Link, Report, State } from "./link.js";
import { atEnd, evidenceOf } from "./run.js";
import { MAX_TEXT_LENGTH, type Intention, type PhysicalContext } from "./scenario.js";

const HOUR = 3_600_000;
const CONTEXTS: Record<PhysicalContext, string> = {
  "at-anchor": "at anchor",
  moored: "at marina",
  departure: "preparing for departure",
  underway: "underway",
  approach: "approaching",
  unknown: "not reported",
};

/** The simulation controls, in their own window. They keep nothing themselves. */
export function mountControls(doc: Document, link: Link<Command, Report>): void {
  const { get, make, list } = helpers(doc);
  const send = link.send;

  /** Rebuilt only when something changed, because that would close an open menu. */
  const options = (id: string, entries: { value: string; label: string }[], selected: string) => {
    const key = JSON.stringify([entries, selected]);
    if (get(id).dataset.key === key) return;
    get(id).dataset.key = key;
    get(id).replaceChildren(
      ...entries.map(({ value, label }) => {
        const option = make("option", label);
        option.setAttribute("value", value);
        if (value === selected) option.setAttribute("selected", "");
        return option;
      }),
    );
  };

  function render({ labels, current, run, playing, cardStyle, notice }: State): void {
    const { scenario } = run;
    const evidence = evidenceOf(run);
    const at = (time: number) => clock(time, scenario.utcOffsetMinutes);
    get("sim-time").textContent = at(run.now);
    get("step").textContent = `Step ${duration(scenario.stepMs)}`;
    get("play").textContent = playing ? "Pause" : "Play";
    get<HTMLButtonElement>("step").disabled = atEnd(run);
    get<HTMLButtonElement>("play").disabled = atEnd(run);
    get<HTMLButtonElement>("replay").disabled = run.furthest === scenario.start;
    options("scenario", labels.map((label, index) => ({ value: String(index), label })), String(current));
    // How things started can be kept, but not said again: nobody can report that they do not know.
    const context = evidence.physicalContext.value;
    options("yacht", (Object.keys(CONTEXTS) as PhysicalContext[]).filter((value) => value === context || !["unknown", "departure"].includes(value)).map((value) => ({ value, label: CONTEXTS[value] })), context);
    get("plan").hidden = hasLeft(evidence.physicalContext.value);
    const intention = evidence.intention.value;
    const first = Math.ceil((run.now + 1) / (3 * HOUR)) * 3 * HOUR;
    const times = Array.from({ length: 16 }, (_, index) => first + index * 3 * HOUR);
    if (intention.kind === "leave" && !times.includes(intention.at)) times.unshift(intention.at);
    options(
      "intention",
      [{ value: "unknown", label: "not stated" }, { value: "stay", label: "stay for now" }, ...times.sort((a, b) => a - b).map((time) => ({ value: `leave:${time}`, label: `leave ${at(time)}` }))],
      intention.kind === "leave" ? `leave:${intention.at}` : intention.kind,
    );
    for (const style of ["map", "simple"]) get(`style-${style}`).setAttribute("aria-pressed", String(style === cardStyle));
    const result = make("ul");
    result.append(...(notice?.lines ?? []).map((line) => make("li", line)));
    get("import-result").replaceChildren(...(notice ? [make("p", notice.title), result] : []));
    get("scenario-text").textContent = scenario.description;
    list("assumptions", "li", [...scenario.assumptions, `Author: ${scenario.author}. Seed: ${scenario.seed}. File: ${scenario.id}.`]);
    const reported = (entry: State["run"]["reports"][number]): string => {
      if (entry.kind === "intention") return `You reported the plan: ${intentionText(entry.value, at)}`;
      if (entry.kind === "area-reset") return "You reset the area covered";
      if (entry.kind === "passage-goal") return entry.value ? "You linked the passage idea to your cruising goal" : "You unlinked the passage idea from your cruising goal";
      if (entry.kind === "departure-choice") return entry.value ? `You chose to prepare for leaving ${at(entry.value.departure)}` : "You cleared the departure time";
      if (entry.kind === "anchor-watch") return `You set the anchor alarm: ${entry.value.state}${entry.value.radiusM === null ? "" : `, ${entry.value.radiusM} m`}`;
      return `You reported the yacht: ${CONTEXTS[entry.value]}`;
    };
    const events = [
      { at: scenario.start, text: "Run started" },
      ...evidence.forecasts.map((forecast) => ({ at: forecast.receivedAt, text: `${forecast.model} forecast received, issued ${at(forecast.issuedAt)}` })),
      ...run.reports.filter((entry) => entry.at <= run.now).map((entry) => ({ at: entry.at, text: reported(entry) })),
      ...(atEnd(run) ? [{ at: run.now, text: "End of the scenario" }] : []),
    ];
    list("events", "li", events.sort((a, b) => b.at - a.at).map((event) => `${at(event.at)} ${event.text}`));
  }

  link.listen(({ state }) => {
    get<HTMLFieldSetElement>("controls").disabled = state === null;
    get("no-app").hidden = state !== null;
    if (state) render(state);
  });

  for (const kind of ["step", "play", "reset", "replay"] as const) get(kind).addEventListener("click", () => send({ kind }));
  for (const value of ["map", "simple"] as const) get(`style-${value}`).addEventListener("click", () => send({ kind: "style", value }));
  const valueOf = (event: Event) => (event.target as HTMLSelectElement).value;
  // Time stops while a menu is open, or its entries would change under the pointer.
  for (const id of ["intention", "scenario", "yacht"]) get(id).addEventListener("focus", () => send({ kind: "pause" }));
  get("intention").addEventListener("change", (event) => send({ kind: "intention", value: valueOf(event) }));
  get("yacht").addEventListener("change", (event) => send({ kind: "context", value: valueOf(event) as PhysicalContext }));
  get("scenario").addEventListener("change", (event) => send({ kind: "scenario", index: Number(valueOf(event)) }));
  get("import").addEventListener("change", async (event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    // A file that is far too long is refused by its length, without reading it.
    const text = file.size > MAX_TEXT_LENGTH * 4 ? " ".repeat(MAX_TEXT_LENGTH + 1) : await file.text().catch(() => "");
    input.value = "";
    send({ kind: "import", text });
  });
  send({ kind: "hello" });
}

function intentionText(intention: Intention, at: (time: number) => string): string {
  if (intention.kind === "leave") return `leave ${at(intention.at)}`;
  return intention.kind === "stay" ? "stay for now" : "not stated";
}
