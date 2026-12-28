import type { Forecast, Point } from "./ionian-forecast";
import { activeOf, current, plannedBreaches, sailStates, type Action, type Evidence, type Execution, type Executions } from "./voyage-active-passage";
import { checkForecast, compareRevisions, outdated } from "./voyage-passage-check";
import { debrief } from "./voyage-passage-debrief";
import { distanceToTrack, practices, rules, type Practice } from "./voyage-passage-progress";
import { lasting, type PassageRuntime } from "./voyage-passage-runtime";
import { validity, type Passage, type Plan } from "./voyage-saved-passages";

export type PassageDeps = {
  runtime: PassageRuntime;
  /** Saved weather costs nothing. A download needs the units that were shown. */
  weather(p: Passage, units?: number): Promise<{ forecasts: Forecast[]; diagnostic?: string }>;
  /** Null when this device may not download. */
  cost(p: Passage): Promise<number | null>;
  planRest(p: Passage, from: Point, passed: number): void;
  request?: Parameters<typeof debrief>[2];
};
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const message = (error: unknown) => error instanceof Error ? error.message : "Not available.";

export function activePassagePanel(doc: Document, deps: PassageDeps) {
  const { runtime } = deps, { store, now } = runtime;
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, content = "", className = "") {
    const node = doc.createElement(tag);
    if (content) node.textContent = content;
    if (className) node.className = className;
    return node;
  }
  function button(label: string, run: () => void | Promise<void>) {
    const b = el("button", label);
    b.type = "button";
    b.addEventListener("click", async () => {
      if (b.disabled) return;
      b.disabled = true;
      say("");
      try { await run(); } catch (error) { say(message(error), true); } finally { b.disabled = false; }
    });
    return b;
  }
  function field(label: string, input: HTMLElement) {
    const wrap = el("label", label);
    wrap.append(input);
    return wrap;
  }
  function select(values: readonly (readonly [string, string])[]) {
    const node = el("select");
    for (const [value, label] of values) {
      const option = el("option", label);
      option.setAttribute("value", value);
      node.append(option);
    }
    return node;
  }
  const chosen = (node: HTMLSelectElement) => {
    const options = [...node.querySelectorAll("option")] as HTMLOptionElement[];
    return (options.find(o => o.selected) ?? options[0]).getAttribute("value")!;
  };

  const panel = el("details", "", "vl-passage"), title = el("summary"), live = el("div"), actions = el("div", "", "vl-actions"),
    form = el("div", "", "vl-form"), status = el("p"), proposals = el("div"), result = el("div"), practice = el("fieldset"), past = el("details");
  status.setAttribute("role", "status");
  panel.append(title, live, actions, status, form, result, proposals, practice, past);
  function say(text: string, bad = false) { status.textContent = text; status.className = bad ? "vl-error" : ""; }
  function closeForm() { form.replaceChildren(); }
  async function change(expected: string | null, action: Action, done: string) {
    await store.change(expected, action);
    closeForm();
    runtime.refresh();
    paint(true);
    say(done);
  }

  /** The facts to confirm. Everything missing is listed, never assumed good. */
  function review(p: Passage, started: number) {
    const fix = runtime.position(), at = now(), usable = fix && at - fix.at < 60000 && fix.at <= at + 5000 ? fix : null;
    const offRouteNm = usable ? distanceToTrack(p, usable) : null, forecast = validity(p, at), issues: string[] = [];
    if (!usable) issues.push("No current position. Distance to the track is unknown.");
    else if (offRouteNm! > rules.offRouteNm) issues.push("The boat is about " + offRouteNm!.toFixed(offRouteNm! < 3 ? 1 : 0) + " NM from this track.");
    if (!/^Forecast expires/.test(forecast)) issues.push(forecast + ".");
    const late = started - p.departure;
    if (Math.abs(late) >= 15 * 60000) issues.push("Start is " + lasting(late) + (late > 0 ? " later" : " earlier") + " than planned. The saved weather times no longer match.");
    for (const b of plannedBreaches(p)) issues.push(b.text + ".");
    issues.push(...p.evidence.filter(l => !/^(Wind|Waves) exceeded/.test(l)).slice(0, 40));
    return { position: usable && { latitude: usable.latitude, longitude: usable.longitude, at: usable.at }, offRouteNm, forecast, issues };
  }
  function facts(p: Passage) {
    const s = p.settings;
    return [["Planned", utc(p.departure) + " → " + utc(p.arrival)], ["Waypoints", String(p.waypoints.length - 1) + " to go, arrival included"],
      ["Trip limits", s.weather ? "Wind " + (s.maxWindKn || "not set") + " kn · waves " + (s.maxWaveM || "not set") + " m" : "Weather was off"],
      ["Vessel limits", "Unknown"]];
  }
  function table(rows: readonly (readonly string[])[], head?: string[]) {
    const t = el("table");
    for (const [i, cells] of [...(head ? [head] : []), ...rows].entries()) {
      const tr = el("tr");
      cells.forEach((c, j) => tr.append(el(!j || (head && !i) ? "th" : "td", c)));
      t.append(tr);
    }
    return t;
  }
  function confirmation(p: Passage, startedAt: () => number, label: string, run: (evidence: Evidence) => Promise<void>, extra: Node[] = []) {
    const sail = select(sailStates.map(s => [s, s] as const)), box = el("input"), list = el("ul"), sent = el("div");
    box.type = "checkbox";
    let shown = "";
    const show = () => {
      const { issues } = review(p, startedAt());
      shown = JSON.stringify(issues);
      list.replaceChildren(...(issues.length ? issues : ["Nothing listed. That is not a clearance."]).map(i => el("li", i)));
    };
    show();
    const accept = el("label", "", "vl-check");
    accept.append(box, " I have reviewed this list");
    sent.append(button(label, async () => {
      const evidence = { ...review(p, startedAt()), sail: chosen(sail) };
      // What is confirmed must be what is on screen.
      if (JSON.stringify(evidence.issues) !== shown) { show(); box.checked = false; throw Error("The facts changed. Review the list again."); }
      if (!box.checked) throw Error("Review the list and tick the box first.");
      await run(evidence);
    }), button("Cancel", closeForm));
    form.append(table(facts(p)), ...extra, field("Sail state ", sail), el("h4", "Review before you confirm"), list, accept, sent);
    return { show };
  }

  function start(plan: Plan, index: number) {
    panel.open = true;
    closeForm();
    say("");
    let raw: string | null, data: Executions;
    try { ({ raw, data } = store.read()); } catch (error) { say(message(error), true); return; }
    const revision = plan.revisions[index], active = activeOf(data);
    const when = el("input");
    when.type = "datetime-local";
    const opened = Math.floor(now() / 60000) * 60000;
    when.value = new Date(opened).toISOString().slice(0, 16);
    const startedAt = () => Date.parse(when.value + "Z");
    form.append(el("h3", "Start " + plan.name + " · revision " + (index + 1)),
      el("p", "This records your intention. It does not steer, download weather or clear the passage as safe."));
    const extra: Node[] = [field("Actual start (UTC) ", when)];
    const fate = select([["suspended", "Suspend it, to resume later"], ["abandoned", "End it. This passage replaces it"]]), reason = el("input");
    reason.maxLength = 500;
    if (active) extra.push(el("p", active.name + " is active now. Starting this one changes both together."), field("What happens to " + active.name + " ", fate), field("Reason ", reason));
    const { show } = confirmation(revision, startedAt, "Start passage", async evidence => {
      if (!Number.isFinite(startedAt())) throw Error("Enter the actual start time.");
      await change(raw, { type: "start", planId: plan.planId, revisionId: revision.revisionId, started: startedAt(), evidence,
        ...(active ? { previous: { executionId: active.executionId, to: chosen(fate) as "suspended" | "abandoned", reason: reason.value } } : {}) }, "Passage started.");
    }, extra);
    when.addEventListener("change", show);
    form.scrollIntoView?.({ block: "nearest" });
  }

  function resume(e: Execution, raw: string | null) {
    closeForm();
    form.append(el("h3", "Resume " + e.name));
    const p = current(e).passage;
    confirmation(p, () => e.started, "Resume passage", evidence =>
      change(raw, { type: "resume", executionId: e.executionId, base: current(e).revisionId, reason: "", evidence }, "Passage resumed."));
  }
  function end(e: Execution, raw: string | null, type: "suspend" | "complete" | "abandon") {
    closeForm();
    const words = { suspend: ["Suspend", "Passage suspended."], complete: ["Finish", "Passage finished."], abandon: ["Abandon", "Passage abandoned."] }[type];
    const reason = el("input");
    reason.maxLength = 500;
    form.append(el("h3", words[0] + " " + e.name), field(type === "complete" ? "Outcome or notes (optional) " : "Reason (optional) ", reason),
      button(words[0] + " passage", async () => {
        await change(raw, { type, executionId: e.executionId, base: current(e).revisionId, reason: reason.value }, words[1]);
        if (type !== "suspend") past.open = true;
      }), button("Cancel", closeForm));
    form.querySelector("input")?.focus?.();
  }

  let shown: { retrieved: number | null; delayMs: number | null; practice: boolean } | undefined;
  function clearResult(note = "") {
    shown = undefined;
    delete result.dataset.status;
    result.replaceChildren(...(note ? [el("p", note)] : []));
  }

  async function check(units?: number) {
    const v = runtime.view(), e = v.execution;
    if (v.state !== "active" || !e) return;
    const { passage: p, revisionId } = current(e);
    clearResult();
    result.replaceChildren(el("p", units === undefined ? "Checking the newest saved forecast…" : "Downloading the forecast…"));
    try {
      const loaded = await deps.weather(p, units), latest = runtime.view(), g = latest.progress;
      if (latest.state !== "active" || latest.execution?.executionId !== e.executionId || current(latest.execution).revisionId !== revisionId || !!latest.practice !== !!v.practice)
        throw Error("The passage changed during the check. Check again.");
      const known = g?.status === "on-route";
      const delay = known ? g.delayMs! : e.revisions.length === 1 ? e.started - p.departure : 0;
      const found = checkForecast(p, loaded.forecasts, delay, latest.at, now(), loaded.diagnostic);
      if (!latest.practice) {
        await store.change(latest.raw, { type: "check", executionId: e.executionId, base: revisionId, check: { ...found.check, delayMs: known ? delay : null }, breaches: found.breaches });
        runtime.refresh();
      }
      shown = { retrieved: found.check.retrieved, delayMs: known ? delay : null, practice: !!latest.practice };
      const label = { review: "Review required", "no-change": "No material change", "not-assessed": "Not fully assessed" }[found.check.status];
      const value = (n: number | null, unit: string) => n === null ? "Unknown" : n.toFixed(1) + " " + unit;
      result.replaceChildren(el("h3", "Forecast check · " + label), el("p", found.check.summary),
        ...found.details.map(d => el("p", d)),
        table([["Forecast retrieved", found.check.retrieved ? utc(found.check.retrieved) : "Unknown"],
          ...(found.check.retrieved ? [["Source", "Open-Meteo / DWD ICON Global wind, GWAM waves, CC BY 4.0"]] : []), ["Highest wind ahead", value(found.check.windKn, "kn")],
          ["Highest waves ahead", value(found.check.waveM, "m")],
          ["Timing used", known ? "Current progress" + (latest.practice ? " (practice)" : "") : "Progress unknown. Uses " + (delay ? "your actual start" : "the planned times")]]),
        el("p", "Same track, sampled points only. Gusts and currents are not compared. Model issue time unknown. Your plan is unchanged." + (latest.practice ? " Practice result, not stored." : "")));
      result.dataset.status = found.check.status;
    } catch (error) { clearResult(); throw error; }
    const cost = await deps.cost(p).catch(() => null);
    // The skipper may have moved on while the cost was read.
    if (cost === null || !shown || current(runtime.view().execution ?? e).revisionId !== revisionId) return;
    result.append(button("Download a newer forecast for this track · " + cost + " units", () => check(cost)));
  }

  function propose(e: Execution, raw: string | null) {
    let plan: Plan | undefined;
    try { plan = runtime.plans().find(p => p.planId === current(e).planId); } catch { /* The library reports its own problem. */ }
    const mine = current(e);
    proposals.replaceChildren();
    if (e.state !== "active" || !plan || plan.archived) return;
    plan.revisions.forEach((r, i) => {
      if (i + 1 <= mine.number || e.declined.includes(r.revisionId)) return;
      const box = el("section");
      box.append(el("h3", "Proposed change · revision " + (i + 1)), table(compareRevisions(mine.passage, r), ["", "Current · revision " + mine.number, "Proposed"]),
        el("p", "Forecast: " + validity(r, now())),
        button("Review and accept revision " + (i + 1), () => {
          closeForm();
          form.append(el("h3", "Accept revision " + (i + 1)), el("p", "This becomes the current plan. Earlier revisions and unresolved concerns stay in the record."));
          confirmation(r, () => Math.max(r.departure, now()), "Accept revision " + (i + 1), evidence =>
            change(raw, { type: "accept", executionId: e.executionId, base: mine.revisionId, revisionId: r.revisionId, evidence, reason: "" }, "Revision " + (i + 1) + " is now the current plan."));
        }),
        button("Keep the current plan", () => change(raw, { type: "decline", executionId: e.executionId, base: mine.revisionId, revisionId: r.revisionId, reason: "" }, "Current plan kept.")));
      proposals.append(box);
    });
  }

  function record(e: Execution, raw: string | null) {
    const node = el("details"), first = e.revisions[0].passage, last = current(e).passage, d = e.debrief;
    const unknown = "Unknown", planned = Math.max(...first.legs.map(l => l.windKn ?? -1));
    node.append(el("summary", e.name + " · " + e.state + " " + utc(e.ended!)));
    node.append(table([
      ["Start", utc(first.departure), utc(e.started)],
      ["End", utc(first.arrival) + (e.revisions.length > 1 ? " · last revision " + utc(last.arrival) : ""), utc(e.ended!)],
      ["Distance", compareRevisions(first, first)[2][1], d?.miles == null ? unknown : d.miles.toFixed(1) + " NM"],
      ["Highest wind", planned < 0 ? unknown : planned.toFixed(1) + " kn", d?.maxWindKn == null ? unknown : d.maxWindKn.toFixed(1) + " kn"],
      ["Time over " + rules.offRouteNm + " NM off the track", "—", d?.offRouteMs == null ? unknown : lasting(d.offRouteMs) + " · farthest " + d.maxOffRouteNm!.toFixed(1) + " NM"],
      ["Positions recorded", "—", d ? lasting(d.coveredMs) + " of " + lasting(d.activeMs) + " active" : unknown],
    ], ["", "Original plan", "Recorded (simulated)"]));
    if (e.outcome) node.append(el("p", "Outcome: " + e.outcome));
    const linked = (id: string | null) => id && (store.read().data.executions.find(x => x.executionId === id)?.name ?? "a deleted passage");
    if (e.replaces) node.append(el("p", "Replaced " + linked(e.replaces) + "."));
    if (e.replacedBy) node.append(el("p", "Replaced by " + linked(e.replacedBy) + "."));
    for (const c of e.concerns) node.append(el("p", (c.cleared ? "Resolved " + utc(c.cleared) : "Unresolved at the end") + " · " + c.text));
    const log = el("ol");
    for (const v of e.events) log.append(el("li", utc(v.at) + " · " + v.type + " · revision " + (e.revisions.find(r => r.revisionId === v.revisionId)?.number ?? "?") + (v.reason ? " · " + v.reason : "")));
    node.append(el("h4", "Events"), log);
    if (!d) node.append(button("Get recorded figures", async () => {
      const figures = await debrief(e, now(), deps.request);
      await change(raw, { type: "debrief", executionId: e.executionId, debrief: figures }, "Recorded figures added.");
      past.open = true;
    }));
    node.append(button("Export", () => {
      const link = el("a"), url = URL.createObjectURL(new Blob([JSON.stringify(e, null, 2)], { type: "application/json" }));
      link.setAttribute("href", url);
      link.setAttribute("download", "passage-" + new Date(e.started).toISOString().slice(0, 10) + ".json");
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }), button("Delete", () => {
      closeForm();
      form.append(el("h3", "Delete the record of " + e.name + "?"), el("p", "This cannot be undone. Export it first to keep a copy. The saved plan stays in the library."),
        button("Delete record", () => change(raw, { type: "remove", executionId: e.executionId }, "Record deleted.")), button("Cancel", closeForm));
    }));
    return node;
  }

  const kind = select([["", "Off"], ...practices.map(p => [p.id, p.label] as const)]), slider = el("input"), amount = el("output");
  slider.type = "range";
  for (const [k, v] of Object.entries({ min: "0", max: "100", step: "1", value: "30", "aria-label": "How far through the planned time" })) slider.setAttribute(k, v);
  const drill = () => {
    const id = chosen(kind) as Practice["kind"] | "";
    amount.textContent = slider.value + "% of the planned time";
    runtime.practise(id ? { kind: id, percent: Number(slider.value) } : null);
  };
  kind.addEventListener("change", drill);
  slider.addEventListener("input", drill);
  practice.append(el("legend", "Practice positions"), el("p", "The simulated boat stays at anchor near Preveza, so real routes read as off the track. Practice moves a pretend boat along your plan. Nothing is stored."),
    field("Boat ", kind), slider, amount);

  let painted: string | undefined;
  function paint(force = false) {
    const v = runtime.view(), e = v.execution, b = runtime.brief(v);
    panel.hidden = v.state === "off";
    title.textContent = v.state === "active" ? "Active passage · " + b.title : v.state === "suspended" ? "Suspended passage · " + b.title : v.state === "unreadable" ? "Passage unknown" : "Active passage · none";
    const rows = table(b.rows);
    live.replaceChildren(...b.attention.map(a => el("p", a, "vl-attention")), ...(b.rows.length ? [rows] : v.state === "none" ? [el("p", "Open Saved passages and choose Start for the revision you are sailing.")] : []), el("small", b.note));
    practice.hidden = v.state !== "active";
    if (!v.practice && chosen(kind)) for (const o of kind.querySelectorAll("option")) (o as HTMLOptionElement).selected = !o.getAttribute("value");
    if (shown) {
      const old = shown.practice !== !!v.practice ? "practice was switched" : outdated(shown, v.progress?.delayMs ?? null, now());
      if (old) clearResult("The forecast check is no longer current, " + old + ". Check again.");
    }
    // Buttons and lists change only with the record, so nothing is replaced under a finger.
    const toConfirm = v.practice ? null : v.progress?.toConfirm ?? null;
    let library = "";
    try { library = runtime.plans().map(p => p.planId + p.revisions.length + p.archived).join(); } catch { /* shown by the library */ }
    const key = JSON.stringify([v.state, v.raw, toConfirm, library]);
    if (!force && key === painted) return;
    if (painted !== undefined && JSON.parse(painted)[1] !== v.raw && !force) clearResult();
    painted = key;
    actions.replaceChildren();
    proposals.replaceChildren();
    past.replaceChildren();
    past.hidden = true;
    if (!v.data) return;
    const { raw, data } = v;
    if (v.state !== "active") clearResult();
    if (data.next) {
      const choice = data.next;
      const plan = (() => { try { return runtime.plans().find(p => p.planId === choice.planId); } catch { return undefined; } })();
      const index = plan?.revisions.findIndex(r => r.revisionId === choice.revisionId) ?? -1;
      const line = el("p", "Next passage · " + (plan && index >= 0 && !plan.archived ? plan.name + " · revision " + (index + 1) + " · planned " + utc(plan.revisions[index].departure) : "no longer available") + " ");
      if (plan && index >= 0 && !plan.archived) line.append(button("Start " + plan.name, () => start(plan, index)));
      line.append(button("Clear next passage", () => change(raw, { type: "next", choice: null }, "Next passage cleared.")));
      actions.append(line);
    }
    if (v.state === "active" && e) {
      if (toConfirm !== null) actions.append(button("Confirm waypoint " + toConfirm + " passed", () => runtime.confirmWaypoint(toConfirm)));
      actions.append(button("Check saved forecast · 0 units", () => check()), button("Plan the rest from here", () => {
        const { progress: g } = runtime.view(), from = g?.fix ?? (runtime.position() && now() - runtime.position()!.at < 60000 ? runtime.position()! : null);
        if (!from) throw Error("No current position to plan from.");
        deps.planRest(current(e).passage, from, g?.toConfirm ?? g?.passed ?? 0);
        say("Route filled in from " + (runtime.view().practice ? "the practice position" : "the boat's position") + ". Create the route, calculate, then save the result as a new revision of " + e.name + ". It appears here for your decision.");
      }), button("Suspend", () => end(e, raw, "suspend")), button("Finish", () => end(e, raw, "complete")), button("Abandon", () => end(e, raw, "abandon")));
      propose(e, raw);
    }
    for (const s of data.executions.filter(x => x.state === "suspended")) {
      const line = el("p", "Suspended · " + s.name + " ");
      if (v.state !== "active") line.append(button("Resume " + s.name, () => resume(s, raw)));
      line.append(button("Abandon " + s.name, () => end(s, raw, "abandon")));
      actions.append(line);
    }
    const finished = data.executions.filter(x => x.ended !== null).sort((x, y) => y.ended! - x.ended!);
    past.hidden = !finished.length;
    past.append(el("summary", "Finished passages (" + finished.length + ")"), ...finished.map(x => record(x, raw)));
  }
  const stop = runtime.onChange(() => paint());
  paint();
  return { element: panel, start, paint,
    async next(plan: Plan, index: number) {
      panel.open = true;
      try { await change(store.read().raw, { type: "next", choice: { planId: plan.planId, revisionId: plan.revisions[index].revisionId } }, "Set as the next passage. It is not started."); }
      catch (error) { say(message(error), true); }
    },
    destroy: stop };
}
