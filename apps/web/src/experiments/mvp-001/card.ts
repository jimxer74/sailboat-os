import { reasons, type replayRoute } from "../../voyage-robustness";
import type { assessGustExposure } from "./exposure";

type Card = {
  baselineSustainedKn: number;
  fixtureLimitKn: number;
  /** Known constant input to the synthetic replay, including when it stops early. */
  scenarioSustainedKn: number;
  gust: ReturnType<typeof assessGustExposure>;
  replay: ReturnType<typeof replayRoute>;
};

function margin(limit: number, wind: number) {
  const difference = limit - wind;
  return difference < 0 ? `−${-difference}` : difference > 0 ? `+${difference}` : "0";
}

export function renderExposureCard(doc: Document, data: Card) {
  const section = doc.createElement("section");
  const add = (tag: "h2" | "p", text: string) => {
    const element = doc.createElement(tag);
    element.textContent = text;
    section.append(element);
  };
  const { baselineSustainedKn, fixtureLimitKn, scenarioSustainedKn, gust, replay } = data;
  add("h2", "Simulation only — wind exposure");
  add("p", `Baseline sustained wind peak: ${baselineSustainedKn} kn. Synthetic sustained limit: ${fixtureLimitKn} kn. Fixture margin: ${margin(fixtureLimitKn, baselineSustainedKn)} kn.`);
  const gustText = {
    complete: `Synthetic gust interval peak: ${gust.peakKn} kn.`,
    partial: `Partial gust peak from covered intervals: ${gust.peakKn} kn.`,
    unknown: "Gust exposure unknown.",
    invalid: "Gust evidence invalid. Exposure unknown.",
  };
  add("p", gustText[gust.status]);
  add("p", `Gust coverage: ${gust.covered}/${gust.required} distinct mapped cell-intervals. Each value is a preceding-hour UTC maximum.`);
  if (gust.unmapped) add("p", "Route coverage is incomplete because some segments have no cell mapping.");
  add("p", `${replay.label}: ${scenarioSustainedKn} kn sustained input. Input vs. synthetic limit margin: ${margin(fixtureLimitKn, scenarioSustainedKn)} kn. Gusts and waves held fixed.`);
  add("p", replay.status === "met"
    ? "Replay completed within the synthetic constraints."
    : `Replay ${replay.status} at leg ${replay.segment}: ${reasons[replay.reason]}.`);
  if (replay.status === "unknown") add("p", "Assessed passage exposure margin unavailable because the replay is incomplete.");
  add("p", "Independent sensitivity check using synthetic data and limits. It provides no passage clearance.");
  return section;
}
