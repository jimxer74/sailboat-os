/**
 * Turns evidence into what the skipper reads. Plain rules, no scenario knowledge.
 *
 * It must never sound more certain than the evidence: a missing value is unknown, an old forecast is
 * not used, and a concern that can no longer be checked is reported as unchecked, not as gone.
 */
import { classify, isUsable, REASON_TEXT, type Envelope } from "@sailboat/data-quality";
import { viewAnchor } from "./anchor.js";
import type { Evidence } from "./evidence.js";
import { clock, compass, duration, strength, wind } from "./format.js";
import type { Forecast, ForecastPoint, PhysicalContext, Sector } from "./scenario.js";
import { turnDeg } from "./angle.js";
import { viewResources, type ResourceRules } from "./resources.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Provisional prototype values, shown to the skipper in the app. Not limits for any real yacht. */
export const RULES = {
  /** Worth a look unless the wind comes from a sheltered side. */
  freshSpeedKn: 12,
  freshGustKn: 18,
  /** Worth a look from any side. */
  strongSpeedKn: 20,
  strongGustKn: 25,
  /** Today, tomorrow and the day after, to local midnight. */
  lookAheadDays: 3,
  /** Less forecast than this ahead is not enough to call the outlook quiet. */
  minimumOutlookMs: 24 * HOUR,
  forecastStaleMs: 12 * HOUR,
  forecastGapMs: 6 * HOUR,
  readingStaleMs: 20 * 60_000,
  mismatchSpeedKn: 6,
  mismatchDirectionDeg: 45,
  mismatchDirectionFromKn: 8,
  thunderPct: 30,
  modelTimeDifferenceMs: 3 * HOUR,
  modelGustDifferenceKn: 8,
  /** Water that may reach the reserve sooner than this is raised. */
  waterSoonMs: 21 * DAY,
} as const;

export type Exposure = "sheltered" | "exposed" | "unknown";
export type Verdict = "minor" | "review" | "unknown";
export type OutlookPoint = ForecastPoint & { exposure: Exposure; verdict: Verdict };

export type Observed = {
  /** Null unless speed, gust and direction are all usable. */
  wind: { directionDeg: number; speedKn: number; gustKn: number } | null;
  observedAt: number | null;
  problem: string | null;
};

export type Assessment = {
  tone: "quiet" | "review" | "unknown";
  /**
   * How it is shown. An alert is happening now: strong measured wind, or lying outside the anchor circle.
   * A warning is a concern ahead, or no usable forecast. Everything else is a notice.
   */
  level: "notice" | "warning" | "alert";
  headline: string;
  /** Why, when and what it means for the stated intention. */
  details: string[];
  /** How the forecast changed and how the models compare. For the detail view. */
  forecastNotes: string[];
  /** Always visible. Each entry says what is not known now and what that means. */
  limits: string[];
  /** What is never assessed here. Shown on request. */
  remarks: string[];
  observed: Observed;
  /** Null when there is no forecast fresh enough to use. */
  outlook: { model: string; issuedAt: number; points: OutlookPoint[]; knownUntil: number | null } | null;
  /** Every model, whether or not the advice uses it. */
  models: ModelView[];
};

export type ModelView = {
  name: string;
  latest: Forecast | null;
  previous: Forecast | null;
  fresh: boolean;
  /** Used for the advice. */
  used: boolean;
  points: OutlookPoint[];
};

type Wind = { directionDeg: number | null; speedKn: number | null; gustKn: number | null };

export function exposureOf(directionDeg: number | null, shelter: Sector[] | null): Exposure {
  if (directionDeg === null || shelter === null) return "unknown";
  const clockwise = (from: number, to: number) => (((to - from) % 360) + 360) % 360;
  return shelter.some(({ fromDeg, toDeg }) => clockwise(fromDeg, directionDeg) <= clockwise(fromDeg, toDeg)) ? "sheltered" : "exposed";
}

export function judge(value: Wind, exposure: Exposure): Verdict {
  const { speedKn, gustKn } = value;
  const reaches = (speed: number, gust: number) => (speedKn !== null && speedKn >= speed) || (gustKn !== null && gustKn >= gust);
  if (reaches(RULES.strongSpeedKn, RULES.strongGustKn)) return "review";
  if (reaches(RULES.freshSpeedKn, RULES.freshGustKn) && exposure !== "sheltered") return "review";
  return speedKn === null || gustKn === null ? "unknown" : "minor";
}

function observe(evidence: Evidence): Observed {
  const reading = evidence.latestWind;
  const check = (field: "speedKn" | "gustKn" | "directionDeg", max: number): Envelope =>
    classify(`simulated.wind.${field}`, reading && { value: reading[field], observedAt: reading.observedAt, source: "simulator" }, evidence.now, {
      rule: { kind: "number", min: 0, max, staleAfterMs: RULES.readingStaleMs },
      ageFrom: "observed",
      requireTime: true,
    });
  const checks = [check("speedKn", 150), check("gustKn", 200), check("directionDeg", 360)];
  const bad = checks.find((entry) => !isUsable(entry.quality));
  const observedAt = reading?.observedAt ?? null;
  if (!reading || bad) return { wind: null, observedAt, problem: REASON_TEXT[bad?.reason ?? "no-reading"] };
  return { wind: { directionDeg: reading.directionDeg, speedKn: reading.speedKn, gustKn: reading.gustKn }, observedAt, problem: null };
}

/** Local midnight at the end of the last day shown. */
export function lookAheadEnd(now: number, utcOffsetMinutes: number): number {
  const offset = utcOffsetMinutes * 60_000;
  return (Math.floor((now + offset) / DAY) + RULES.lookAheadDays) * DAY - offset;
}

/** The reserves look as far ahead as the weather cards. */
export const resourceRules = ({ now, utcOffsetMinutes }: Evidence): ResourceRules => ({ endsAt: lookAheadEnd(now, utcOffsetMinutes), staleAfterMs: RULES.readingStaleMs, waterSoonMs: RULES.waterSoonMs });

/** The forecast from the point covering `now` to the end of the look-ahead. */
function lookAhead(forecast: Forecast, now: number, end: number, shelter: Sector[] | null): OutlookPoint[] {
  const covering = forecast.points.filter((point) => point.at <= now).at(-1);
  return forecast.points
    .filter((point) => point === covering || (point.at > now && point.at < end))
    .map((point) => {
      const exposure = exposureOf(point.directionDeg, shelter);
      return { ...point, exposure, verdict: judge(point, exposure) };
    });
}

export const isComplete = (point: ForecastPoint) => point.speedKn !== null && point.gustKn !== null && point.directionDeg !== null;

/** How far ahead the forecast is complete: up to the first gap, missing value, or the end. */
function completeUntil(points: OutlookPoint[], now: number): number | null {
  let until: number | null = null;
  let previous = now;
  for (const point of points) {
    if (!isComplete(point) || point.at - previous > RULES.forecastGapMs) break;
    if (point.at < now && now - point.at > RULES.forecastGapMs) break;
    until = point.at;
    previous = point.at;
  }
  return until !== null && until > now ? until : null;
}

export function strongest(points: OutlookPoint[]): OutlookPoint {
  const force = (point: OutlookPoint) => Math.max(point.gustKn ?? 0, point.speedKn ?? 0);
  return points.reduce((best, point) => (force(point) > force(best) ? point : best));
}

export const mayThunder = (point: ForecastPoint) => point.thunderPct !== null && point.thunderPct >= RULES.thunderPct;

type Episode = { first: OutlookPoint; before: OutlookPoint | null; peak: OutlookPoint; easedBy: OutlookPoint | null; laterAt: number | null };

function firstEpisode(points: OutlookPoint[]): Episode | null {
  const start = points.findIndex((point) => point.verdict === "review");
  if (start === -1) return null;
  let end = start;
  while (points[end + 1]?.verdict === "review") end += 1;
  const peak = strongest(points.slice(start, end + 1));
  const next = points[end + 1];
  return {
    first: points[start]!,
    before: points[start - 1] ?? null,
    peak,
    easedBy: next?.verdict === "minor" ? next : null,
    laterAt: points.slice(end + 1).find((point) => point.verdict === "review")?.at ?? null,
  };
}

function describe(value: Wind): string {
  return value.directionDeg === null ? `Wind ${strength(value)} kn, direction not given` : `${compass(value.directionDeg)} wind ${strength(value)} kn`;
}

const SHELTER_TEXT: Record<Exposure, string> = {
  exposed: "That side has no reported shelter.",
  sheltered: "That side is reported as sheltered, but the wind is strong.",
  unknown: "The shelter from that side is not known.",
};

export const hasLeft = (context: PhysicalContext): boolean => context === "underway" || context === "approach";

/** Lying still, so battery and water can be looked at ahead. */
export const isStationary = (context: PhysicalContext): boolean => context === "at-anchor" || context === "moored";

/** Charging from shore may be happening without anything here to show it. */
export const shoreUnknown = ({ physicalContext, resources }: Evidence): boolean => physicalContext.value === "moored" && resources.energy !== null && !resources.energy.sources?.some(({ kind }) => kind === "shore");

export function assess(evidence: Evidence): Assessment {
  const { now, intention } = evidence;
  const at = (time: number) => clock(time, evidence.utcOffsetMinutes);
  const context = evidence.physicalContext.value;
  const atAnchor = context === "at-anchor";
  const moored = context === "moored";
  // Shelter describes the anchorage, so it means nothing unless the yacht is reported to be there.
  const shelter = atAnchor ? evidence.shelter : null;

  const when = (found: Episode) => (found.first.at <= now ? "forecast for now" : `from about ${at(found.first.at)}`);

  const observed = observe(evidence);
  const end = lookAheadEnd(now, evidence.utcOffsetMinutes);
  const models = evidence.models.map((name): ModelView => {
    const issued = evidence.forecasts.filter((forecast) => forecast.model === name).sort((a, b) => a.issuedAt - b.issuedAt);
    const latest = issued.at(-1) ?? null;
    return {
      name,
      latest,
      previous: issued.at(-2) ?? null,
      fresh: latest !== null && now - latest.issuedAt <= RULES.forecastStaleMs,
      used: false,
      points: latest ? lookAhead(latest, now, end, shelter) : [],
    };
  });
  const newest = [...models].sort((a, b) => (b.latest?.issuedAt ?? 0) - (a.latest?.issuedAt ?? 0))[0]!;
  const used = models.find((model) => model.fresh) ?? newest;
  used.used = used.fresh;
  const { latest, previous, points } = used;
  const fresh = latest !== null && used.fresh;
  const others = models.filter((model) => model !== used && model.fresh).map(({ name, points: ahead }) => ({ name, ahead, episode: firstEpisode(ahead) }));
  const episode = firstEpisode(points);
  const knownUntil = fresh ? completeUntil(points, now) : null;

  const details: string[] = [];
  const forecastNotes: string[] = [];
  const limits: string[] = [];
  // Storms from any current model count, because one model missing them is no reassurance.
  const storms = models.filter((model) => model.fresh).flatMap((model) => model.points.filter(mayThunder).slice(0, 1).map((point) => ({ name: model.name, at: point.at })));
  const storm = storms.sort((a, b) => a.at - b.at)[0] ?? null;
  const stormWhen = storm && (storm.at <= now ? "now" : `from about ${at(storm.at)}`);
  let tone: Assessment["tone"];
  let headline: string;

  const observedExposure = exposureOf(observed.wind?.directionDeg ?? null, shelter);
  const windyNow = observed.wind !== null && judge(observed.wind, observedExposure) === "review";
  const mismatch = fresh && observed.wind ? findMismatch(observed.wind, latest, now) : null;

  if (windyNow) {
    tone = "review";
    headline = `Now: ${describe(observed.wind!)}`;
    details.push(SHELTER_TEXT[observedExposure]);
  } else if (fresh && episode) {
    tone = "review";
    headline = `${describe(episode.peak)}, ${when(episode)}`;
    details.push(SHELTER_TEXT[episode.peak.exposure]);
  } else if (others.some((other) => other.episode)) {
    tone = "review";
    headline = "The forecast models do not agree";
  } else if (storm) {
    tone = "review";
    headline = `Thunderstorms possible ${stormWhen}`;
  } else if (mismatch) {
    tone = "review";
    headline = "The wind here does not match the forecast";
  } else if (!fresh) {
    tone = "unknown";
    headline = "The weather ahead cannot be assessed";
  } else if (evidence.physicalContext.value === "unknown") {
    tone = "unknown";
    headline = "The yacht's location has not been reported";
  } else if (hasLeft(evidence.physicalContext.value)) {
    // The forecast is for one place, so it cannot call a passage quiet.
    tone = "unknown";
    headline = "The weather along the way is not assessed";
  } else if (knownUntil === null || knownUntil - now < RULES.minimumOutlookMs) {
    tone = "unknown";
    headline = knownUntil === null ? "The forecast has gaps, so the weather ahead is not known" : `The weather is only known until ${at(knownUntil)}`;
  } else if (!observed.wind) {
    tone = "unknown";
    headline = "The forecast is light, but there is no wind reading from the yacht";
  } else {
    tone = "quiet";
    headline = `No wind change to review until ${at(knownUntil)}`;
  }

  if (fresh && episode) {
    if (windyNow) details.push(`The forecast shows ${lowerFirst(describe(episode.peak))} at its strongest, around ${at(episode.peak.at)}.`);
    if (episode.first.at > now) {
      const from = episode.before ? Math.max(now, episode.before.at) : now;
      const range = episode.first.at - from > HOUR ? `Between ${at(from)} and ${at(episode.first.at)}, in` : "In";
      details.push(`${range} about ${duration(episode.first.at - now)}.`);
    }
    details.push(episode.easedBy ? `Forecast to ease by ${at(episode.easedBy.at)}.` : "The forecast does not show when it eases.");
    if (episode.laterAt !== null) details.push(`More follows from about ${at(episode.laterAt)}.`);
  }
  if (fresh && previous) {
    const change = forecastChange(episode, previous, now, end, shelter, at);
    if (change) forecastNotes.push(change);
  }
  if (storm) {
    if (!headline.startsWith("Thunderstorms")) details.push(`Thunderstorms possible ${stormWhen}, according to ${storm.name}.`);
    else details.push(`According to ${storm.name}. Storms can bring sudden strong wind from any direction.`);
  }
  for (const other of others) {
    const name = other.name;
    if (other.episode && !episode) {
      details.push(`${name} shows ${lowerFirst(describe(other.episode.peak))}, ${when(other.episode)}. ${used.name} does not.`);
      if (!windyNow) details.push(SHELTER_TEXT[other.episode.peak.exposure]);
    } else if (episode && !other.episode) {
      const covered = completeUntil(other.ahead, now);
      if (covered !== null && covered >= episode.first.at) forecastNotes.push(`${name} does not show this wind.`);
    } else if (episode && other.episode) {
      const stronger = (other.episode.peak.gustKn ?? 0) - (episode.peak.gustKn ?? 0) >= RULES.modelGustDifferenceKn;
      const laterBy = other.episode.first.at - episode.first.at;
      // Only a worse or earlier alternative is worth the front page.
      const place = stronger || laterBy <= -RULES.modelTimeDifferenceMs ? details : forecastNotes;
      if (stronger || Math.abs(laterBy) >= RULES.modelTimeDifferenceMs) place.push(`${name} shows ${lowerFirst(describe(other.episode.peak))}, ${when(other.episode)}.`);
    }
  }
  if (mismatch) details.push(`${mismatch} Treat the forecast times with care.`);

  if (!latest) limits.push("No forecast has been received. Get a current forecast from another source.");
  else if (!fresh) {
    limits.push(`The last forecast was issued ${duration(now - latest.issuedAt)} ago, so it is not used. Get a current forecast from another source.`);
    if (episode) limits.push(`That old forecast showed ${lowerFirst(describe(episode.peak))}, ${episode.first.at <= now ? "already by now" : when(episode)}. This has not been ruled out.`);
    const oldStorm = points.find(mayThunder);
    if (oldStorm) limits.push(`That old forecast showed possible thunderstorms, ${oldStorm.at <= now ? "already by now" : `from about ${at(oldStorm.at)}`}. This has not been ruled out.`);
  } else if (points.some((point) => !isComplete(point))) limits.push("Some forecast values are missing. The wind could be stronger than shown then.");
  if (fresh && (knownUntil === null || knownUntil < end - RULES.forecastGapMs)) {
    limits.push(knownUntil === null ? "The forecast does not cover the next hours." : `The forecast is complete only until ${at(knownUntil)}. After that, the weather is not known.`);
  }
  if (fresh && used !== models[0]) limits.push(`${models[0]!.name} has no current forecast, so ${used.name} is used instead.`);
  if (fresh && points.some((point) => point.thunderPct === null)) limits.push("Some hours have no thunderstorm forecast.");
  if (!observed.wind) {
    const last = observed.observedAt === null ? "" : ` Last one: ${at(observed.observedAt)}.`;
    limits.push(`No usable wind reading from the yacht: ${observed.problem}.${last}`);
  }
  const remarks = [`Not assessed: ${moored ? "waves at the berth" : "waves in the bay, holding"}, whether the depth is enough, the risk of touching other boats, and storms that no forecast shows.`];
  if (moored) {
    limits.push("The berth, lines, fenders and shelter here are not assessed.");
    if (shoreUnknown(evidence)) limits.push("Whether shore power is connected is not known. The battery outlook assumes it is not.");
  } else if (!atAnchor) remarks.push("Shelter is not considered until the yacht is reported at anchor.");
  else if (!evidence.shelter) limits.push("Nobody has described the shelter here, so any fresh wind is raised for review.");

  const strongNow = observed.wind !== null && (observed.wind.speedKn >= RULES.strongSpeedKn || observed.wind.gustKn >= RULES.strongGustKn);
  let level: Assessment["level"] = strongNow ? "alert" : tone === "review" || !fresh ? "warning" : "notice";
  // Choosing a context only changes the view. The alarm counts in all of them until the crew stops it.
  if (evidence.anchor) {
    const anchor = viewAnchor(evidence, RULES.readingStaleMs);
    if (anchor.state === "outside") {
      // Nothing about the weather matters more than this, but it stays readable below.
      details.unshift(`${Math.round(anchor.distanceM!)} m from the anchor, circle ${Math.round(anchor.radiusM!)} m.`, ...(atAnchor ? [] : [`The anchor alarm is still on.${moored || context === "departure" ? " Its controls are under At anchor." : ""}`]), `${headline}.`);
      headline = "The yacht is outside the anchor circle";
      tone = "review";
      level = "alert";
    } else if (anchor.state === "no-position") limits.push("No current position, so whether the yacht is inside the anchor circle is not known.");
  }

  const reserves = viewResources(evidence, resourceRules(evidence));
  // What is already below its reserve comes before what may get there.
  const raised = [reserves.energy, reserves.water, reserves.fuel].filter((outlook) => outlook?.concern).sort((a, b) => Number(b!.belowNow) - Number(a!.belowNow));
  const concerns = raised.map((outlook) => outlook!.concern!);
  // Something to plan for. It leads only when nothing about safety or weather is a warning.
  if (concerns.length && level === "notice") {
    details.unshift(...concerns.slice(1).map((concern) => `${concern}.`), `${headline}.`);
    headline = concerns[0]!;
    tone = "review";
    level = "warning";
  } else details.push(...concerns.map((concern) => `${concern}.`));
  if (reserves.fuel?.unknown) limits.push(reserves.fuel.unknown);
  if ((reserves.energy?.concern || reserves.water?.concern) && !isStationary(context)) limits.push("Battery and water are worked out as if the yacht stays in one place.");

  details.push(...intentionNotes(evidence, fresh ? episode : null, fresh ? points : [], at));
  return {
    tone,
    level,
    headline,
    details,
    forecastNotes,
    limits,
    remarks,
    observed,
    outlook: fresh ? { model: used.name, issuedAt: latest.issuedAt, points, knownUntil } : null,
    models,
  };
}

const lowerFirst = (text: string) => (text.startsWith("Wind ") ? `w${text.slice(1)}` : text);

/** The forecast points just before and after now. An observation must differ from both to count. */
function findMismatch(observed: { directionDeg: number; speedKn: number }, forecast: Forecast, now: number): string | null {
  const around = [forecast.points.filter((point) => point.at <= now).at(-1), forecast.points.find((point) => point.at > now)].filter(
    (point): point is ForecastPoint => point !== undefined && Math.abs(point.at - now) <= RULES.forecastGapMs,
  );
  if (!around.length) return null;
  const speeds = around.map((point) => point.speedKn).filter((speed): speed is number => speed !== null);
  if (speeds.length === around.length) {
    if (observed.speedKn - Math.max(...speeds) >= RULES.mismatchSpeedKn) return `The measured wind, ${compass(observed.directionDeg)} ${Math.round(observed.speedKn)} kn, is stronger than forecast for this time.`;
    if (Math.min(...speeds) - observed.speedKn >= RULES.mismatchSpeedKn) return `The measured wind, ${compass(observed.directionDeg)} ${Math.round(observed.speedKn)} kn, is lighter than forecast for this time.`;
  }
  const turned = around.every((point) => point.directionDeg !== null && Math.abs(turnDeg(point.directionDeg, observed.directionDeg)) > RULES.mismatchDirectionDeg);
  return turned && observed.speedKn >= RULES.mismatchDirectionFromKn ? `The measured wind is from ${compass(observed.directionDeg)}, not the forecast direction.` : null;
}

function forecastChange(current: Episode | null, previous: Forecast, now: number, end: number, shelter: Sector[] | null, at: (time: number) => string): string | null {
  const before = lookAhead(previous, now, end, shelter);
  const old = firstEpisode(before);
  if (current && !old) {
    const covered = completeUntil(before, now);
    return covered !== null && covered >= current.first.at
      ? `This is new in ${previous.model}. Its forecast issued ${at(previous.issuedAt)} did not show it.`
      : `${previous.model}'s forecast issued ${at(previous.issuedAt)} did not reach far enough to show this.`;
  }
  if (!current && old) return `${previous.model}'s forecast issued ${at(previous.issuedAt)} showed ${lowerFirst(describe(old.peak))}, ${old.first.at <= now ? "already by now" : `from about ${at(old.first.at)}`}. The latest one does not.`;
  if (!current || !old || current.first.at <= now || old.first.at <= now) return null;
  const shift = current.first.at - old.first.at;
  if (shift === 0) return null;
  return `That is ${duration(Math.abs(shift))} ${shift < 0 ? "earlier" : "later"} than ${previous.model}'s forecast issued ${at(previous.issuedAt)} showed.`;
}

function intentionNotes(evidence: Evidence, episode: Episode | null, points: OutlookPoint[], at: (time: number) => string): string[] {
  // Staying or leaving is not a question once the yacht has left.
  if (hasLeft(evidence.physicalContext.value)) return [];
  const { now } = evidence;
  const intention = evidence.intention.value;
  if (intention.kind === "leave") {
    if (intention.at <= now) {
      return evidence.physicalContext.value === "at-anchor"
        ? [`Your planned departure, ${at(intention.at)}, has passed and the yacht is still reported at anchor. Is the plan still right?`]
        : [`Your planned departure, ${at(intention.at)}, has passed.`];
    }
    if (episode) {
      if (episode.first.at <= now) return [`You plan to leave ${at(intention.at)}. Check that this still suits you.`];
      const earliest = episode.before ? Math.max(now, episode.before.at) : now;
      return intention.at <= earliest
        ? [`You plan to leave ${at(intention.at)}, before this is forecast. A delay would change that.`]
        : [`You plan to leave ${at(intention.at)}. This may arrive before then.`];
    }
    const departure = points.filter((point) => point.at <= intention.at).at(-1);
    return departure && points.at(-1)!.at >= intention.at && intention.at - departure.at <= RULES.forecastGapMs
      ? [`Forecast near your planned departure, ${at(intention.at)}: ${wind(departure)}.`]
      : [];
  }
  return [];
}
