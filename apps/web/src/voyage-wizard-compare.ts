import { avoidanceEvidence } from "./voyage-avoidance";
import { capabilityMargins, marginText, metrics, vesselLimits } from "./voyage-capability-margins";
import { formatDurationHours, type ResultCard } from "./voyage-wizard-results";

export type CompareColumn = {
  id: string;
  label: string;
  selected: boolean;
};

export type CompareCell = {
  /** Display text (value or —). */
  text: string;
  /** Numeric magnitude used for bar scaling; omit for text-only rows. */
  value?: number;
  /** 0–1 fill width after cross-option normalisation. */
  fraction?: number;
  /** Mix colour class, e.g. wz-mix-red. */
  cls?: string;
  /** Known breach of a capability limit. The text says so too. */
  breach?: boolean;
};

export type CompareRow =
  | { kind: "section"; id: string; label: string }
  | { kind: "metric"; id: string; label: string; cells: CompareCell[] };

export type CompareTable = {
  columns: CompareColumn[];
  rows: CompareRow[];
};

const SAIL = [
  { key: "closeH" as const, label: "Close", cls: "wz-mix-red" },
  { key: "beamH" as const, label: "Beam", cls: "wz-mix-green" },
  { key: "downwindH" as const, label: "Downwind", cls: "wz-mix-blue" },
  { key: "motorH" as const, label: "Motor", cls: "wz-mix-gray" },
];

const WAVES = [
  { key: "headH" as const, label: "Head seas", cls: "wz-mix-red" },
  { key: "beamH" as const, label: "Beam seas", cls: "wz-mix-yellow" },
  { key: "quarterH" as const, label: "Quartering seas", cls: "wz-mix-blue" },
  { key: "followH" as const, label: "Following seas", cls: "wz-mix-green" },
];

const WAVE_HEIGHTS = [
  { key: "calmH" as const, label: "0–0.5 m", cls: "wz-mix-green" },
  { key: "slightH" as const, label: "0.5–1 m", cls: "wz-mix-yellow" },
  { key: "moderateH" as const, label: "1–1.5 m", cls: "wz-mix-orange" },
  { key: "roughH" as const, label: "1.5–2 m", cls: "wz-mix-red" },
  { key: "highH" as const, label: "2+ m", cls: "wz-mix-violet" },
];

const WINDS = [
  { key: "lightH" as const, label: "Light 0–10 kn", cls: "wz-mix-green" },
  { key: "moderateH" as const, label: "Moderate 10–20 kn", cls: "wz-mix-yellow" },
  { key: "strongH" as const, label: "Strong 20–30 kn", cls: "wz-mix-orange" },
  { key: "galeH" as const, label: "Gale 30+ kn", cls: "wz-mix-red" },
];

const CURRENTS = [
  { key: "headH" as const, label: "Head current", cls: "wz-mix-red" },
  { key: "tailH" as const, label: "Tail current", cls: "wz-mix-green" },
  { key: "crossH" as const, label: "Cross current", cls: "wz-mix-blue" },
];

const MARGINS = { sustained: "Sustained wind margin", gust: "Gust margin", hs: "Significant wave margin" };

const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ") + " UTC";

function mixBasis(hours: number[], totalH?: number) {
  const parts = hours.reduce((s, h) => s + h, 0);
  return totalH && totalH > parts ? totalH : parts;
}

function pct(hours: number, basis: number) {
  if (!(basis > 0) || !(hours >= 0) || !Number.isFinite(hours)) return "—";
  return Math.round((100 * hours) / basis) + "%";
}

function scale(values: (number | undefined)[]): (number | undefined)[] {
  const nums = values.filter((v): v is number => v !== undefined && Number.isFinite(v) && v > 0);
  const max = nums.length ? Math.max(...nums) : 0;
  return values.map(v => (v !== undefined && Number.isFinite(v) && max > 0 ? v / max : undefined));
}

function textRow(id: string, label: string, texts: string[]): CompareRow {
  return { kind: "metric", id, label, cells: texts.map(text => ({ text })) };
}

function valueRow(
  id: string,
  label: string,
  cells: { text: string; value?: number; cls?: string }[],
): CompareRow {
  const fractions = scale(cells.map(c => c.value));
  return {
    kind: "metric", id, label,
    cells: cells.map((c, i) => ({
      text: c.text,
      value: c.value,
      fraction: fractions[i],
      cls: c.cls,
    })),
  };
}

/** Mix/share rows: bar length matches the displayed percentage of that option. */
function shareRow(
  id: string,
  label: string,
  cells: { text: string; share?: number; cls?: string }[],
): CompareRow {
  return {
    kind: "metric", id, label,
    cells: cells.map(c => ({
      text: c.text,
      value: c.share,
      fraction: c.share !== undefined && Number.isFinite(c.share) && c.share > 0
        ? Math.min(1, Math.max(0, c.share))
        : undefined,
      cls: c.cls,
    })),
  };
}

function mixRows<T extends Record<string, number>>(
  sectionId: string,
  sectionLabel: string,
  cards: ResultCard[],
  pick: (card: ResultCard) => T | undefined,
  segments: { key: keyof T & string; label: string; cls: string }[],
  totalKey: keyof T & string,
): CompareRow[] {
  if (!cards.some(c => pick(c))) return [];
  const rows: CompareRow[] = [{ kind: "section", id: sectionId, label: sectionLabel }];
  for (const seg of segments) {
    rows.push(shareRow(
      sectionId + "-" + seg.key,
      seg.label,
      cards.map(card => {
        const mix = pick(card);
        if (!mix) return { text: "—" };
        const hours = Number(mix[seg.key]) || 0;
        const basis = mixBasis(segments.map(s => Number(mix[s.key]) || 0), Number(mix[totalKey]) || 0);
        const share = basis > 0 ? hours / basis : undefined;
        return { text: pct(hours, basis), share, cls: seg.cls };
      }),
    ));
  }
  return rows;
}

/**
 * Build a column-per-option comparison table from step 3 result cards.
 * Mix subfactor bars match each option’s own share; totals/peaks scale across options.
 */
export function buildCompareTable(cards: ResultCard[], limits: unknown = vesselLimits): CompareTable {
  const columns: CompareColumn[] = cards.map(c => ({
    id: c.id, label: c.label, selected: c.selected,
  }));
  const rows: CompareRow[] = [];

  rows.push({ kind: "section", id: "passage", label: "Passage" });
  rows.push(textRow("leave", "Leave", cards.map(c => stamp(c.leaveUtc))));
  rows.push(textRow("arrive", "Arrive", cards.map(c => stamp(c.arriveUtc))));
  rows.push(valueRow("underway", "Underway", cards.map(c => ({
    text: formatDurationHours(c.hours), value: c.hours,
  }))));
  rows.push(valueRow("miles", "Distance", cards.map(c => ({
    text: c.miles.toFixed(1) + " NM", value: c.miles,
  }))));
  if (cards.some(c => c.motorHours !== undefined && c.motorHours > 0)) {
    rows.push(valueRow("motor-total", "Motor time", cards.map(c => ({
      text: c.motorHours !== undefined && c.motorHours > 0 ? formatDurationHours(c.motorHours) : "—",
      value: c.motorHours !== undefined && c.motorHours > 0 ? c.motorHours : undefined,
    }))));
  }

  if (cards.some(c => c.comfort)) {
    rows.push({ kind: "section", id: "comfort", label: "Comfort" });
    rows.push(valueRow("comfort-score", "Score", cards.map(c => {
      const result = c.comfort;
      if (!result || result.status !== "scored") return { text: "—" };
      return { text: String(result.score), value: result.score };
    })));
  }

  rows.push(...mixRows("sail", "Point of sail", cards, c => c.mix, SAIL, "totalH"));

  rows.push(...mixRows("waves", "Wave direction", cards, c => c.waves, WAVES, "totalH"));
  if (cards.some(c => c.waves?.minPeriodS !== undefined)) {
    rows.push(valueRow("wave-period", "Period at peak", cards.map(c => {
      const s = c.waves?.minPeriodS;
      return {
        text: s !== undefined && Number.isFinite(s) ? Math.round(s) + " s" : "—",
        value: s !== undefined && Number.isFinite(s) ? s : undefined,
      };
    })));
  }

  rows.push(...mixRows("waveHeight", "Wave height", cards, c => c.waveHeights, WAVE_HEIGHTS, "totalH"));
  if (cards.some(c => c.waveHeights?.peakWaveM !== undefined || c.waves?.peakWaveM !== undefined || c.peakWave !== undefined)) {
    rows.push(valueRow("peak-wave", "Peak wave", cards.map(c => {
      const m = c.waveHeights?.peakWaveM ?? c.waves?.peakWaveM ?? c.peakWave;
      return {
        text: m !== undefined && Number.isFinite(m) ? m.toFixed(1) + " m" : "—",
        value: m !== undefined && Number.isFinite(m) ? m : undefined,
      };
    })));
  }
  if (cards.some(c => c.waveHeights?.maxSteepnessPct !== undefined)) {
    rows.push(valueRow("max-steep", "Max steepness", cards.map(c => {
      const pctVal = c.waveHeights?.maxSteepnessPct;
      return {
        text: pctVal !== undefined && Number.isFinite(pctVal) ? pctVal.toFixed(1) + "%" : "—",
        value: pctVal !== undefined && Number.isFinite(pctVal) ? pctVal : undefined,
      };
    })));
  }

  rows.push(...mixRows("wind", "Wind", cards, c => c.winds, WINDS, "totalH"));
  if (cards.some(c => c.winds?.peakWindKn !== undefined || c.peakWind !== undefined)) {
    rows.push(valueRow("peak-wind", "Peak wind", cards.map(c => {
      const kn = c.winds?.peakWindKn ?? c.peakWind;
      return {
        text: kn !== undefined && Number.isFinite(kn) ? Math.round(kn) + " kn" : "—",
        value: kn !== undefined && Number.isFinite(kn) ? kn : undefined,
      };
    })));
  }
  if (cards.some(c => c.windowGusts)) {
    const label = cards.some(c => c.windowGusts?.days === 5) ? "Sampled peak gust (experimental)" : "Sampled peak gust";
    rows.push(valueRow("peak-gust", label, cards.map(c => {
      const gust = c.windowGusts;
      const peak = gust?.peakKn === undefined ? "Unavailable" : gust.peakKn.toFixed(1) + " kn";
      return { text: peak + (gust ? " · " + gust.coverage : "") };
    })));
  } else if (cards.some(c => c.winds?.peakGustKn !== undefined)) {
    rows.push(valueRow("peak-gust", "Peak gust", cards.map(c => {
      const kn = c.winds?.peakGustKn;
      return {
        text: kn !== undefined && Number.isFinite(kn) ? Math.round(kn) + " kn" : "—",
        value: kn !== undefined && Number.isFinite(kn) ? kn : undefined,
      };
    })));
  }

  rows.push(...mixRows("current", "Current", cards, c => c.currents, CURRENTS, "totalH"));
  if (cards.some(c => c.currents?.maxCurrentKn !== undefined)) {
    rows.push(valueRow("max-current", "Max current", cards.map(c => {
      const kn = c.currents?.maxCurrentKn;
      return {
        text: kn !== undefined && Number.isFinite(kn) && kn > 0 ? kn.toFixed(1) + " kn" : "—",
        value: kn !== undefined && Number.isFinite(kn) && kn > 0 ? kn : undefined,
      };
    })));
  }
  if (cards.some(c => c.currents?.maxOpposingKn !== undefined)) {
    rows.push(valueRow("max-oppose", "Max vs wind", cards.map(c => {
      const kn = c.currents?.maxOpposingKn;
      return {
        text: kn !== undefined && Number.isFinite(kn) && kn > 0 ? kn.toFixed(1) + " kn" : "—",
        value: kn !== undefined && Number.isFinite(kn) && kn > 0 ? kn : undefined,
      };
    })));
  }

  if (cards.some(c => c.uncertainty)) {
    rows.push({ kind: "section", id: "weather-tests", label: "Weather tests" });
    // Fill bar reflects robustness (met / total). Unknown is counted separately and never folded in.
    rows.push(shareRow("stress", "Stress scenarios", cards.map(c => {
      const r = c.uncertainty?.stress;
      if (!r) return { text: "—" };
      return { text: countsText(r), share: r.total > 0 ? r.met / r.total : undefined };
    })));
    if (cards.some(c => c.uncertainty?.ensemble)) {
      rows.push(shareRow("ensemble", "Wind members", cards.map(c => {
        const r = c.uncertainty?.ensemble;
        if (!r) return { text: "—" };
        return { text: countsText(r), share: r.total > 0 ? r.met / r.total : undefined };
      })));
    }
  }

  // Shown for every weather comparison, so an absent limit or sample reads unknown instead of vanishing.
  if (cards.some(c => c.weatherUsed)) {
    const evidence = avoidanceEvidence(cards);
    rows.push({ kind: "section", id: "avoidance", label: "Avoidance · timing from earliest departure" });
    rows.push(textRow("wait", "Wait", evidence.map(e => e.wait)));
    rows.push(textRow("elapsed", "Wait + passage", evidence.map(e => e.elapsed)));
    rows.push(textRow("wind-change", "Peak wind vs first option", evidence.map(e => e.wind)));
    rows.push(textRow("wave-change", "Peak waves vs first option", evidence.map(e => e.wave)));
    rows.push({ kind: "section", id: "capability", label: "Vessel capability" });
    const margins = cards.map(c => capabilityMargins({ legs: c.exposureLegs, gustHours: c.windowGusts?.hours, leaveUtc: c.leaveUtc }, limits));
    metrics.forEach((metric, i) => rows.push({ kind: "metric", id: "margin-" + metric, label: MARGINS[metric],
      cells: margins.map(row => ({ text: marginText(row[i]), ...(row[i].status === "exceeded" ? { breach: true } : {}) })) }));
    rows.push(textRow("susceptibility", "Vessel susceptibility", cards.map(() => "Unassessed")));
  }

  return { columns, rows };
}

/**
 * Format a weather-check result as "N met · M failed · K unknown", omitting the zero segments and
 * showing `total` at the end when the row carries anything, so a coverage gap stays visible.
 * Missing evidence stays `unknown` — it never silently collapses into met.
 */
function countsText(r: { total: number; met: number; failed: number; unknown: number }): string {
  if (r.total === 0) return "—";
  const parts: string[] = [r.met + " met"];
  if (r.failed) parts.push(r.failed + " failed");
  if (r.unknown) parts.push(r.unknown + " unknown");
  return parts.join(" · ") + " of " + r.total;
}

/** True when a comparison table is worth opening (at least two options). */
export function canCompareOptions(cards: ResultCard[] | undefined) {
  return (cards?.length ?? 0) >= 2;
}
