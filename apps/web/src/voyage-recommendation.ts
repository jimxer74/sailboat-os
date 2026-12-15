import type { routeStage } from "./voyage-rolling";
import type { compareDepartures } from "./voyage-window";
import { reasons } from "./voyage-robustness";

type WindowResult = Awaited<ReturnType<typeof compareDepartures>>;
type Stage = Awaited<ReturnType<typeof routeStage>>;
type Option = Stage["options"][number];
type Priority = "crew" | "robust";
type Choice = Pick<Option, "route" | "positions" | "uncertainty"> & {
  departureUtc: string; arrivalUtc: string; midnightUtc: string; roles: string[];
  marginMinutes?: number; polarSource?: string; coverageGap: boolean;
};
const minutes = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 60000;
const utc = (iso: string) => iso.slice(0, 16).replace("T", " ") + " UTC";
const amount = (n: number) => n === 0 ? "0" : Math.abs(n) < .5 ? "under 1" : String(Math.round(Math.abs(n)));
const evidence = (r: Choice["uncertainty"]["stress"]) =>
  `${r.met} of ${r.total} met limits, ${r.failed} failed and ${r.unknown} were unknown`;

function compare(other: Choice, pick: Choice, comfort: boolean) {
  const a = other.route, b = pick.route;
  const delta = {
    departureMinutes: minutes(other.departureUtc, pick.departureUtc),
    arrivalMinutes: minutes(other.arrivalUtc, pick.arrivalUtc),
    underwayMinutes: (a.arrival - a.departure - (b.arrival - b.departure)) * 60,
    longestOutsideMinutes: comfort ? (a.stretch.longest - b.stretch.longest) * 60 : undefined,
    totalOutsideMinutes: comfort ? (a.stretch.total - b.stretch.total) * 60 : undefined,
    motorMinutes: (a.motorHours - b.motorHours) * 60, miles: a.miles - b.miles, exposure: a.dose - b.dose,
    peakWave: a.peakWave - b.peakWave, peakWind: a.peakWind - b.peakWind,
  };
  const costs: string[] = [];
  function change(n: number | undefined, less: string, more: string) {
    if (n !== undefined && Math.abs(n) > 1e-6) costs.push(amount(n) + " min " + (n < 0 ? less : more));
  }
  change(delta.departureMinutes, "earlier departure", "later departure");
  change(delta.arrivalMinutes, "earlier arrival", "later arrival");
  change(delta.underwayMinutes, "less underway", "more underway");
  change(delta.longestOutsideMinutes, "shorter discomfort stretch", "longer discomfort stretch");
  change(delta.motorMinutes, "less motoring", "more motoring");
  if (Math.abs(delta.exposure) > 1e-8) costs.push(delta.exposure < 0 ? "lower wave exposure" : "higher wave exposure");
  if (other.uncertainty.stress.met !== pick.uncertainty.stress.met)
    costs.push(evidence(other.uncertainty.stress) + " in stress tests");
  return { delta, tradeoff: costs.join(", ") || "Similar timing and exposure. Compare the tracks and weather tests." };
}

function brief(data: WindowResult | Stage, choices: Choice[], priority: Priority, cutoffUtc: string,
    reviewUtc: string, partial: boolean, now: number) {
  const crew = choices.find(o => o.roles.includes("Crew preference"))!;
  const robust = choices.find(o => o.roles.includes("More robust"));
  const pick = priority === "robust" && robust ? robust : crew;
  if (!Number.isFinite(now) || now < Date.parse(data.retrievedUtc) || now >= Date.parse(reviewUtc) ||
      now > Date.parse(pick.departureUtc) + 59999)
    return { status: "refresh" as const, explanation: "Update the departure and forecast before comparing routes again." };
  const { route, uncertainty: { stress, ensemble } } = pick;
  const why: string[] = [];
  if (pick === robust) {
    why.push("This option improves the replay results within the arrival allowance.");
    why.push("Crew preference stress tests — " + evidence(crew.uncertainty.stress) + ".");
    if (crew.uncertainty.ensemble) why.push("Crew preference wind members — " + evidence(crew.uncertainty.ensemble) + ".");
  } else {
    if (priority === "robust") why.push("No alternative showed a clear improvement across the available weather checks.");
    why.push(data.comfort ? "The crew ranking favours shorter stretches outside your preferences, then less total discomfort and wave exposure."
      : "The crew ranking favours lower wave exposure, then earlier arrival.");
  }
  why.push("The forecast shows peak wind of " + route.peakWind.toFixed(1) + " kn and waves up to " +
    route.peakWave.toFixed(1) + " m along this track.");
  if (data.comfort) why.push(route.stretch.longest > 0 ?
    "The longest stretch outside crew preferences lasts " + amount(route.stretch.longest * 60) + " min." :
    "No sampled stretch exceeds the crew comfort preferences.");
  const first = choices.find(o => o.roles.includes("Crew choice at first feasible departure"));
  if (first && first !== pick) {
    const { delta } = compare(pick, first, !!data.comfort);
    const changes: string[] = [];
    if (delta.departureMinutes) changes.push("leaves " + amount(delta.departureMinutes) + " min later");
    if (delta.arrivalMinutes) changes.push("arrives " + amount(delta.arrivalMinutes) +
      (delta.arrivalMinutes > 0 ? " min later" : " min earlier"));
    if (Math.abs(delta.underwayMinutes) > 1e-6) changes.push("spends " + amount(delta.underwayMinutes) +
      (delta.underwayMinutes > 0 ? " min more underway" : " min less underway"));
    if (changes.length) why.push("Compared with the crew choice at the first feasible departure, this route " +
      new Intl.ListFormat("en").format(changes) + ".");
    if (delta.longestOutsideMinutes && Math.abs(delta.longestOutsideMinutes) > 1e-6)
      why.push("The longest stretch outside crew preferences is " + amount(delta.longestOutsideMinutes) +
        (delta.longestOutsideMinutes > 0 ? " min longer." : " min shorter."));
    else if (Math.abs(delta.exposure) > 1e-8)
      why.push(delta.exposure < 0 ? "Wave exposure is lower." : "Wave exposure is higher.");
  }
  if (pick.marginMinutes !== undefined) why.push("Time before the arrival deadline is " + amount(pick.marginMinutes) + " min.");
  const warnings: string[] = [];
  if (partial) warnings.push("Weather was checked only to the stage endpoint. Conditions for the remaining passage are unknown.");
  if (pick.polarSource === "example") warnings.push("Sailing times use an example polar.");
  if (!data.currents) warnings.push("Current effects and wind against current were not evaluated.");
  if (pick.coverageGap) warnings.push("Forecast gaps limited the alternative routes evaluated.");
  if (Date.parse(pick.departureUtc) >= Date.parse(reviewUtc)) warnings.push("Refresh the forecast before departure.");
  if (!ensemble) warnings.push("Wind ensemble evidence is unavailable.");
  const opposing = route.legs.findIndex(l => l.opposition && l.opposition.component > 0);
  if (opposing >= 0) warnings.push("Wind opposes current on leg " + (opposing + 1) + ". Review sea conditions there.");
  const checks = ["Stress tests — " + evidence(stress) + "."];
  if (ensemble) checks.push("Wind members — " + evidence(ensemble) + ".");
  for (const report of [stress, ensemble]) {
    if (!report) continue;
    const issue = [...report.issues].sort((a, b) => a.segment - b.segment)[0];
    if (issue) {
      const reason = issue.reason === "horizon" ? "Forecast ends" : reasons[issue.reason];
      warnings.push(`${reason} on leg ${issue.segment} in ${report === stress ? issue.label : "wind member " + issue.label}. Leg starts at ${utc(issue.segmentStartUtc)}.`);
    }
  }
  const reviewByUtc = new Date(Math.min(Date.parse(reviewUtc), Date.parse(pick.arrivalUtc))).toISOString();
  if (choices.some(o => o.roles.includes("Gentlest") && Date.parse(o.arrivalUtc) > Date.parse(cutoffUtc)))
    why.push("The gentlest option arrives after the crew's allowance.");
  const alternatives = choices.filter(o => o !== pick).map(o => ({ ...o,
    withinAllowance: Date.parse(o.arrivalUtc) <= Date.parse(cutoffUtc), ...compare(o, pick, !!data.comfort) }));
  return { status: "recommended" as const, priority, pick, alternatives, cutoffUtc, reviewByUtc,
    headline: `Depart ${utc(pick.departureUtc)}. Estimated ${partial ? "stage " : ""}arrival ${utc(pick.arrivalUtc)} after ${route.miles.toFixed(1)} NM.`,
    why, checks, warnings, retrievedUtc: data.retrievedUtc, horizonUtc: data.horizonUtc,
    replan: [`Recheck by ${utc(reviewByUtc)} or sooner if the forecast changes.`,
      `Reassess if wind approaches ${data.windLimit} kn or waves approach ${data.waveLimit} m.`,
      "Recalculate from a fresh fix if the track, speed or crew needs change."],
    caveat: "Check charts, depths and local restrictions independently. Scenario counts do not measure the probability of safe passage." };
}

export function explainWindow(result: WindowResult, priority: Priority = "crew", now = Date.now()) {
  const sampling = { slots: result.slots, stepMinutes: result.stepMinutes,
    sampled: result.slots.length, feasible: result.slots.filter(s => s.status === "available").length };
  if (result.status === "unavailable") {
    const gaps = result.slots.some(s => s.status === "forecast-gap" || s.status === "beyond-forecast");
    const current = now >= Date.parse(result.retrievedUtc) && now < Date.parse(result.expiresUtc) &&
      result.preview && now < Date.parse(result.preview.departureUtc) + 60000;
    return { status: "unavailable" as const, sampling, preview: current ? result.preview : undefined, explanation: gaps ?
      "No sampled departure could be confirmed. Refresh missing weather or compare a shorter stage." :
      "No sampled departure met the limits. Review the constraints and try another window or a finer interval." };
  }
  type Row = typeof result.preferred;
  const roles = new Map<Row, string[]>();
  function label(row: Row | undefined, role: string) {
    if (row) roles.set(row, [...(roles.get(row) ?? []), role]);
  }
  label(result.preferred, "Crew preference");
  label(result.robustAlternative, "More robust");
  label(result.baseline, "Crew choice at first feasible departure");
  label(result.earliest, "Earliest arrival");
  label(result.fastest, "Shortest time underway");
  label(result.gentlest, "Gentlest");
  const choices = [...roles].map(([row, roles]) => ({ ...row, roles }));
  const advice = brief(result, choices, priority, result.cutoffUtc, result.expiresUtc, false, now);
  if (advice.status === "recommended") {
    advice.why.unshift(sampling.feasible + " of " + sampling.sampled + " sampled departures produced routes.");
    if (result.slots.some(s => s.status === "forecast-gap" || s.status === "beyond-forecast"))
      advice.warnings.push("Some departures lacked forecast coverage. Their suitability is unknown.");
  }
  return { ...advice, sampling };
}

export function explainStage(stage: Stage, priority: Priority = "crew", now = Date.now()) {
  const choices = stage.options.map(o => ({ ...o, departureUtc: stage.departureUtc, arrivalUtc: o.stageArrivalUtc,
    midnightUtc: stage.midnightUtc, coverageGap: stage.coverageGap, polarSource: stage.polarSource,
    roles: [o.label, ...(o.preferred ? ["Crew preference"] : []), ...(o.robustAlternative ? ["More robust"] : [])] }));
  return { ...brief(stage, choices, priority, stage.cutoffUtc, stage.reviewByUtc, !!stage.remainder, now),
    remainder: stage.remainder };
}
