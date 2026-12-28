import type { Advisory } from "./voyage-advisory";
import { scorePassageComfort } from "./voyage-comfort-score";
import {
  buildRouteMapPaint, exposureLegs, sailplanLegs, passageCurrents, passageMix, passageWaveHeights, passageWaves, passageWinds, passageWeather,
} from "./voyage-wizard-results";

type Estimate = Extract<Advisory, { advisory: "estimate" }>;
type Screened = Extract<Advisory, { advisory: "exceeded" }>["options"][number];

function warnings(result: Advisory, item: Estimate | Screened) {
  const notes: string[] = [];
  if (item.wind !== null && item.wind > result.windLimit)
    notes.push(`Wind exceeds ${result.windLimit} kn. Sampled peak ${Number(item.wind.toFixed(2))} kn.`);
  if (item.wave !== null && item.wave > result.waveLimit)
    notes.push(`Waves exceed ${result.waveLimit} m. Sampled peak ${Number(item.wave.toFixed(2))} m.`);
  if (item.firstGapUtc) {
    const missing = { "wind-gap": "wind", "wave-gap": "waves", "direction-gap": "direction or period", "current-gap": "currents" };
    const fields = Object.entries(missing).filter(([code]) => item.issues.some(i => i === code)).map(([, field]) => field);
    notes.push(`Incomplete forecast for ${item.missingNm.toFixed(1)} NM (${fields.join(", ")}). First affected segment starts ${item.firstGapUtc.slice(0, 16).replace("T", " ")} UTC. Peaks cover available samples only.`);
  }
  const first = item.segments.find(s => s.issues.includes("wind") || s.issues.includes("waves"));
  if (first) notes.push(`First segment over limits starts ${first.fromNm.toFixed(1)} NM from departure at ${first.startUtc.slice(0, 16).replace("T", " ")} UTC.`);
  if (result.advisory === "estimate" && result.lateMinutes)
    notes.push(`Estimated arrival misses the requested deadline by ${Math.ceil(result.lateMinutes)} min.`);
  if (result.advisory === "estimate" && result.violations?.length) {
    const text = {
      period: "Wave period too short at maximum height",
      night: "Part of the route falls after dark",
      "night-arrival": "Arrival falls after dark",
    } as Record<string, string>;
    for (const code of result.violations) notes.push(text[code] ?? code);
  }
  return notes;
}

export function advisorySummary(result: Advisory) {
  const defaultsNote = `Requested limits · wind ${result.windLimit} kn · waves ${result.waveLimit} m`;
  if (result.advisory === "estimate") {
    const missing = result.cause === "missing-forecast";
    return { weatherUsed: false, defaultsNote,
      sourceNote: (missing ? "Forecast unavailable or incomplete. " : "No complete weather route for these settings. ") +
        `Timing uses the checked track at a constant ${result.speed} kn. Sailing performance and currents are excluded from this estimate.`,
      cards: [{ id: "estimate", label: "Route estimate", selected: false, weatherUsed: false,
        leaveUtc: result.departureUtc, arriveUtc: result.arrivalUtc, miles: result.miles, hours: result.miles / result.speed,
        peakWind: result.wind ?? undefined, peakWave: result.wave ?? undefined,
        positions: result.positions,
        mix: passageMix({ motorHours: result.miles / result.speed }, result.miles / result.speed) }] };
  }
  return { weatherUsed: true, defaultsNote, horizonUtc: result.horizonUtc,
    sourceNote: "Forecast routes for comparison only. No option met all limits at the times checked.",
    polarNote: result.polarSource === "example" ? "Sailing speeds use an example polar." : undefined,
    cards: result.options.map((o, i) => {
      const weather = passageWeather(o.route);
      const hours = o.route.arrival - o.route.departure;
      return {
        id: "review-" + i, label: o.label, selected: false, weatherUsed: true, leaveUtc: result.departureUtc,
        arriveUtc: o.arrivalUtc, hours, miles: o.route.miles,
        exposureLegs: exposureLegs(o.route),
        sailplanLegs: sailplanLegs(o.route),
        peakWind: weather.peakWind, peakWave: weather.peakWave,
        peakWindFrom: weather.peakWindFrom, peakWaveFrom: weather.peakWaveFrom,
        motorHours: o.route.motorHours || undefined,
        positions: o.positions,
        mix: passageMix(o.route, hours),
        waves: passageWaves(o.route),
        waveHeights: passageWaveHeights(o.route),
        winds: passageWinds(o.route),
        currents: passageCurrents(o.route),
        mapPaint: buildRouteMapPaint(o.positions, o.route),
        comfort: scorePassageComfort({
          route: o.route,
          positions: o.positions,
        }),
      };
    }) };
}

const labels = {
  wind: "Wind over limit", waves: "Waves over limit", "wind-gap": "Wind unknown", "wave-gap": "Waves unknown",
  "current-gap": "Current unknown", "direction-gap": "Direction or period unknown",
};

export function appendAdvisory(doc: Document, article: HTMLElement, result: Advisory, index: number) {
  const item = result.advisory === "estimate" ? result : result.options[index];
  if (result.advisory === "estimate" && (item.wind !== null || item.wave !== null)) {
    const peaks = doc.createElement("p");
    peaks.className = "wz-pass-weather";
    peaks.textContent = "Available forecast samples along the estimated track · Peak wind " +
      (item.wind === null ? "unknown" : item.wind.toFixed(1) + " kn") + " · Peak waves " +
      (item.wave === null ? "unknown" : item.wave.toFixed(2) + " m") + ". These samples do not determine the timing.";
    article.append(peaks);
    const samples = doc.createElement("details");
    const heading = doc.createElement("summary");
    heading.textContent = "Wind and waves by segment · available forecast peaks";
    samples.append(heading);
    for (const segment of result.segments) {
      const row = doc.createElement("p");
      const partial = segment.issues.some(issue => issue.endsWith("-gap"));
      row.textContent = segment.fromNm.toFixed(1) + "–" + segment.toNm.toFixed(1) + " NM · " +
        segment.startUtc.slice(0, 16).replace("T", " ") + " UTC · Wind " +
        (segment.wind === null ? "unknown" : segment.wind.toFixed(1) + " kn") + " · Waves " +
        (segment.wave === null ? "unknown" : segment.wave.toFixed(2) + " m") +
        (partial ? " · incomplete coverage" : "");
      samples.append(row);
    }
    article.append(samples);
  }
  for (const warning of warnings(result, item)) {
    const note = doc.createElement("p");
    note.className = "wz-bad";
    note.textContent = warning;
    article.append(note);
  }
  const spans: { from: number; to: number; start: string; end: string; label: string }[] = [];
  for (const segment of item.segments) {
    if (!segment.issues.length) continue;
    const label = segment.issues.map(i => labels[i]).join(", ");
    const prev = spans.at(-1);
    if (prev && prev.label === label && Math.abs(prev.to - segment.fromNm) < 1e-8) {
      prev.to = segment.toNm;
      prev.end = segment.endUtc;
    } else {
      spans.push({ from: segment.fromNm, to: segment.toNm, start: segment.startUtc, end: segment.endUtc, label });
    }
  }
  if (!spans.length) return;
  const details = doc.createElement("details");
  const title = doc.createElement("summary");
  title.textContent = "Affected sections along the route";
  details.append(title);
  const stamp = (time: string) => time.slice(0, 16).replace("T", " ");
  for (const span of spans) {
    const line = doc.createElement("p");
    line.textContent = span.from.toFixed(1) + "–" + span.to.toFixed(1) + " NM · " +
      stamp(span.start) + " to " + stamp(span.end) + " UTC · " + span.label;
    details.append(line);
  }
  article.append(details);
}
