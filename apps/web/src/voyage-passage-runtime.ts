import { activeOf, current, executionStore, openConcerns, type Execution, type Executions, type ExecutionStore } from "./voyage-active-passage";
import { outdated } from "./voyage-passage-check";
import { emptyTracker, practise, step, type Fix, type Practice, type Progress, type Tracker } from "./voyage-passage-progress";
import type { PassageBrief } from "./watchkeeper-passage";
import { VOYAGE_WIZARD_ML_PAGE } from "./home";
import { libraryKey, passageStore, validity, type Plan } from "./voyage-saved-passages";

export const progressKey = "sailboat-os.desktop-playback.passage-progress";
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const nm = (n: number) => n.toFixed(1) + " NM";
export const lasting = (ms: number) => {
  const minutes = Math.round(Math.abs(ms) / 60000);
  return minutes < 60 ? minutes + " min" : Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") + " min";
};

export type View = {
  /** "off" unless the boat data is known to be simulated. */
  state: "off" | "unreadable" | "none" | "active" | "suspended";
  problem: string;
  raw: string | null;
  data: Executions | null;
  execution: Execution | null;
  progress: Progress | null;
  /** Time the progress refers to. Differs from the clock only during practice. */
  at: number;
  practice: Practice | null;
};

type Deps = {
  store: ExecutionStore; plans: () => Plan[]; now: () => number;
  storage: () => Pick<Storage, "getItem" | "setItem">;
};

export function passageRuntime({ store, plans, now, storage }: Deps) {
  let simulated: boolean | null = null, fix: Fix | null = null, progress: Progress | null = null, practice: Practice | null = null;
  let cache: { raw: string | null; data: Executions } | undefined;
  let tracker: { key: string; value: Tracker } | undefined, saved = 0;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(l => l());

  function read() {
    const raw = store.raw();
    if (!cache || cache.raw !== raw) cache = { raw, data: store.read().data };
    return cache;
  }
  const keyOf = (e: Execution) => e.executionId + "/" + current(e).revisionId;

  function load(key: string): Tracker {
    // Another tab may have tracked further or confirmed a waypoint. Merge, never go back.
    let stored: Tracker | undefined;
    try {
      const found = JSON.parse(storage().getItem(progressKey) ?? "null");
      if (found?.key === key && Number.isInteger(found.value?.passed) && found.value.passed >= 0 && found.value.passed <= 10 && Array.isArray(found.value.samples) &&
          found.value.samples.length <= 60 && [...found.value.samples, ...(found.value.last ? [found.value.last] : [])]
            .every((s: Tracker["samples"][number]) => Number.isFinite(s?.at) && Number.isFinite(s?.alongNm))) stored = found.value;
    } catch { /* Tracking then starts again and asks for confirmation. */ }
    const mine = tracker?.key === key ? tracker.value : undefined;
    if (!mine) return stored ?? emptyTracker();
    if (!stored) return mine;
    return { ...((stored.last?.at ?? 0) > (mine.last?.at ?? 0) ? stored : mine), passed: Math.max(stored.passed, mine.passed) };
  }
  function keep(key: string, value: Tracker) {
    saved = now();
    try { storage().setItem(progressKey, JSON.stringify({ key, value })); } catch { /* Progress is still shown. It is rebuilt after a restart. */ }
  }

  function track() {
    progress = null;
    let active: Execution | undefined;
    try { active = simulated ? activeOf(read().data) : undefined; } catch { return; }
    if (!active) { tracker = undefined; practice = null; return; }
    const key = keyOf(active), before = load(key), at = now();
    // A reading from before the start says nothing about this passage.
    const result = step(current(active).passage, before, fix && fix.at >= active.started ? fix : null, at);
    tracker = { key, value: result.tracker };
    progress = result.progress;
    if (result.tracker.passed !== before.passed || (result.tracker !== before && at - saved >= 30000)) keep(key, result.tracker);
  }

  function view(): View {
    const base: View = { state: "off", problem: "", raw: null, data: null, execution: null, progress: null, at: now(), practice: null };
    if (simulated !== true) return base;
    try {
      const { raw, data } = read();
      const active = activeOf(data);
      const execution = active ?? [...data.executions].reverse().find(e => e.state === "suspended") ?? null;
      if (!active) return { ...base, state: execution ? "suspended" : "none", raw, data, execution };
      const drill = practice ? practise(current(active).passage, active.started, practice) : undefined;
      return { ...base, state: "active", raw, data, execution, progress: drill?.progress ?? progress, at: drill?.now ?? base.at, practice };
    } catch (error) { return { ...base, state: "unreadable", problem: error instanceof Error ? error.message : "The active passage is unknown." }; }
  }

  function brief(v = view()): PassageBrief {
    const link = "#" + VOYAGE_WIZARD_ML_PAGE;
    const note = "Your confirmed intention only. Not a clearance, and nothing is sent to the boat.";
    const e = v.execution;
    if (v.state === "unreadable") return { key: "unreadable", state: v.state, title: "Passage unknown", rows: [], attention: [v.problem], note, link };
    if (!e) return { key: v.state, state: v.state, title: "No active passage", rows: [], attention: [], note, link };
    const { passage: p, number } = current(e), key = keyOf(e) + "/" + e.state, s = p.settings, end = p.waypoints[p.waypoints.length - 1];
    const rows: [string, string][] = [
      ["Destination", end.latitude.toFixed(3) + "°, " + end.longitude.toFixed(3) + "°"],
      ["Plan", "Revision " + number + (e.revisions.length > 1 ? " · original was revision " + e.revisions[0].number : "") + " · started " + utc(e.started)],
      ["Planned arrival", utc(p.arrival)],
      ["Trip limits", [...(s.weather ? [s.maxWindKn ? "wind " + s.maxWindKn + " kn" : "", s.maxWaveM ? "waves " + s.maxWaveM + " m" : ""] : ["weather was off for this plan"]),
        s.noNightSailing ? "no night sailing" : "", s.noNightArrival ? "no night arrival" : ""].filter(Boolean).join(" · ") || "None set"],
      ["Plan forecast", validity(p, now())],
    ];
    const attention: string[] = [];
    if (v.state === "suspended") attention.push("Suspended. Nothing is tracked until you resume it.");
    const g = v.progress;
    const drill = v.practice ? " (practice)" : "";
    if (v.state === "active") {
      if (!g || g.status !== "on-route") {
        rows.push(["Progress" + drill, "Unknown"], ["Updated arrival" + drill, "Unknown"]);
        attention.push(g?.note ?? "Waiting for a position. Progress is unknown.");
      } else {
        const waypoints = p.waypoints.length - 1;
        rows.push(["Progress" + drill, nm(g.alongNm!) + " of " + nm(g.totalNm) + " · " + nm(g.remainingNm!) + " left · " + g.offRouteNm!.toFixed(2) + " NM off the track"],
          ["Next waypoint" + drill, g.passed >= waypoints ? "Arrival reached" : g.passed + 1 === waypoints ? "Arrival" : g.passed + 1 + " of " + waypoints],
          ["Updated arrival" + drill, utc(g.eta!) + " at planned speeds · " + (Math.abs(g.delayMs!) < 60000 ? "on time" : lasting(g.delayMs!) + (g.delayMs! > 0 ? " late" : " early"))],
          ["At recent progress" + drill, g.speedKn === null ? "Unknown until 10 min are tracked" : g.speedKn.toFixed(1) + " kn along the track" + (g.speedEta ? " · " + utc(g.speedEta) : " · arrival unknown")]);
        if (g.toConfirm !== null) attention.push("Waypoint " + g.toConfirm + " was passed while tracking was interrupted. Confirm it in the Voyage planner.");
        if (g.nearArrival) attention.push("Close to the arrival point. Finish the passage in the Voyage planner when you have arrived.");
      }
    }
    const last = e.checks[e.checks.length - 1];
    // An old result must never read as current reassurance. Stored checks are judged against the boat's own progress, not practice.
    const old = last && (last.revisionId !== current(e).revisionId ? "it was for an earlier revision" :
      v.state !== "active" ? "the passage is suspended" : outdated(last, progress?.delayMs ?? null, now()));
    rows.push(["Forecast check", !last ? "Not checked since the start" : utc(last.at) + " · " + (old ? "No longer current, " + old + ". Check again." +
      (last.status === "review" ? " That check required a review." : "") : last.summary)]);
    for (const c of openConcerns(e)) attention.push("Unresolved · " + c.text);
    if (v.practice) attention.unshift("Practice positions. Not the boat's position, and not stored.");
    return { key, state: v.state, title: e.name, rows, attention, note, link };
  }

  return {
    store, plans, view, brief, now,
    onChange(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** Called by the app with the boat's own position. known is false until the server says the data is simulated. */
    observe(position: Fix | null, known: boolean | null) {
      simulated = known;
      fix = position;
      track();
      notify();
    },
    refresh() { track(); notify(); },
    position: () => fix,
    practise(next: Practice | null) { practice = next; notify(); },
    confirmWaypoint(passed: number) {
      const v = view();
      if (v.practice || !v.execution || v.progress?.toConfirm !== passed || !tracker) return;
      tracker.value = { ...tracker.value, passed };
      keep(tracker.key, tracker.value);
      track();
      notify();
    },
  };
}
export type PassageRuntime = ReturnType<typeof passageRuntime>;

let shared: PassageRuntime | undefined;
/** One runtime per page, shared by the Voyage planner and Watchkeeper. */
export function sharedPassageRuntime(win: Window = window): PassageRuntime {
  if (shared) return shared;
  const storage = () => win.localStorage, now = () => Date.now();
  // Read only here. The planner keeps its own library with its own change checks.
  const library = passageStore(storage, async () => { throw Error("Read only"); }, now);
  let known: { raw: string | null; plans: Plan[] } | undefined;
  const plans = () => {
    const raw = storage().getItem(libraryKey);
    if (!known || known.raw !== raw) known = { raw, plans: library.browse() };
    return known.plans;
  };
  const store = executionStore(storage, async work => {
    if (!win.navigator.locks) throw Error("This page cannot save safely. Open the planner on this computer at localhost, or over https.");
    return win.navigator.locks.request(executionStoreLock, work) as never;
  }, plans, now);
  // A page that was asleep must not show old results when it returns.
  win.document.addEventListener("visibilitychange", () => { if (!win.document.hidden) shared?.refresh(); });
  win.addEventListener("pageshow", () => shared?.refresh());
  win.addEventListener("storage", event => { if (event.key === null || event.key.startsWith("sailboat-os.desktop-playback.")) shared?.refresh(); });
  return shared = passageRuntime({ store, plans, now, storage });
}
const executionStoreLock = libraryKey + ".execution";
