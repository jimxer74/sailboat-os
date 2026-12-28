import type { Debrief, Execution } from "./voyage-active-passage";
import type { Point } from "./ionian-forecast";
import { distanceToTrack, milesBetween, rules } from "./voyage-passage-progress";

type Bucket = { t: number; last: unknown; lastQuality: string | null; max: number | null };
type Fetch = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Time the passage was actually active. Suspended time is left out. */
export function activeSpans(e: Execution) {
  const spans: { from: number; to: number }[] = [];
  let from: number | undefined = e.started;
  for (const v of e.events) {
    if (v.type === "started") continue;
    if (v.to !== "active" && from !== undefined) { spans.push({ from, to: Math.max(from, v.at) }); from = undefined; }
    else if (v.type === "resumed") from = v.at;
  }
  return spans;
}

export function measure(e: Execution, positions: Bucket[], winds: Bucket[], stepMs: number, now: number): Debrief {
  const spans = activeSpans(e);
  const span = (t: number) => spans.findIndex(s => t >= s.from && t <= s.to);
  let previous: { point: Point; at: number; span: number } | undefined;
  let miles = 0, coveredMs = 0, offRouteMs = 0, farthest: number | null = null;
  for (const b of positions) {
    const at = Math.min(b.t + stepMs, e.ended ?? now), inside = span(at), p = b.last as Partial<Point> | null;
    if (b.lastQuality !== "valid" || inside < 0 || !p || !Number.isFinite(p.latitude) || !Number.isFinite(p.longitude)) { previous = undefined; continue; }
    const point = { latitude: p.latitude!, longitude: p.longitude! };
    const plan = [...e.revisions].reverse().find(r => r.from <= at) ?? e.revisions[0];
    const off = distanceToTrack(plan.passage, point);
    farthest = Math.max(farthest ?? 0, off);
    // Only neighbouring readings are joined. A gap adds neither distance nor time.
    if (previous && previous.span === inside && at - previous.at <= 2 * stepMs) {
      miles += milesBetween(previous.point, point);
      coveredMs += at - previous.at;
      if (off > rules.offRouteNm) offRouteMs += at - previous.at;
    }
    previous = { point, at, span: inside };
  }
  const gusts = winds.filter(b => b.max !== null && Number.isFinite(b.max) && b.max >= 0 && span(b.t) >= 0).map(b => b.max! * 3600 / 1852);
  return { at: now, simulated: true, coveredMs, activeMs: spans.reduce((sum, s) => sum + s.to - s.from, 0),
    miles: coveredMs ? miles : null, offRouteMs: coveredMs ? offRouteMs : null, maxOffRouteNm: farthest, maxWindKn: gusts.length ? Math.max(...gusts) : null };
}

/** Reads the recorder. It changes nothing there. */
export async function debrief(e: Execution, now: number, request: Fetch = url => fetch(url)): Promise<Debrief> {
  const to = Math.max(e.ended ?? now, e.started + 1000), stepMs = 1000 * Math.max(10, Math.ceil((to - e.started) / 1000 / 4000));
  const load = async (path: string) => {
    let body: { buckets?: unknown };
    try {
      const response = await request("/api/history?path=" + path + "&from=" + e.started + "&to=" + to + "&resolution=" + stepMs / 1000);
      if (!response.ok) throw Error();
      body = await response.json() as typeof body;
    } catch { throw Error("The recorder did not answer, so actual figures are unknown. Try again later."); }
    if (!Array.isArray(body.buckets) || body.buckets.length > 5000) throw Error("The recorder answer was not understood. Actual figures are unknown.");
    return body.buckets as Bucket[];
  };
  const [positions, winds] = await Promise.all([load("navigation.position"), load("environment.wind.speedTrue")]);
  return measure(e, positions, winds, stepMs, now);
}
