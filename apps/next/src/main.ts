import changing from "../scenarios/changing-anchorage.json?raw";
import fuel from "../scenarios/fuel-autonomy.json?raw";
import interrupted from "../scenarios/interrupted-evidence.json?raw";
import passage from "../scenarios/passage-idea.json?raw";
import longer from "../scenarios/passage-long.json?raw";
import reserves from "../scenarios/passage-reserves.json?raw";
import routes from "../scenarios/route-search.json?raw";
import waves from "../scenarios/wave-contrast.json?raw";
import ionian from "../scenarios/ionian-study.json?raw";
import settled from "../scenarios/settled-anchorage.json?raw";
import solar from "../scenarios/solar-check.json?raw";
import "./styles.css";
import { parseScenario } from "./scenario.js";
import { linkOver, type Command, type Report } from "./link.js";
import { ASSISTED, CHANGING, CHOP, REEF, SAILING, SAILING_LIGHT, SWELL, TRIAL, WHOLE, assistTrialOf, changingTrialOf, chopTrialOf, reefTrialOf, sailingTrialOf, swellTrialOf, trialOf, wholeTrialOf } from "./trial.js";
import { mount } from "./view.js";
import { localArchive } from "./weather-archive.js";
import { localLand, localNames } from "./land-source.js";
import { useLand, useNames } from "./passage-geography/land.js";

useLand(localLand);
useNames(localNames);

// The tab's name stays through a reload, so controls that are already open keep working.
// Not randomUUID, which browsers refuse on a phone that opens the app over plain Wi-Fi.
if (!window.name.startsWith("sailboat-app-")) window.name = `sailboat-app-${crypto.getRandomValues(new Uint32Array(4)).join("-")}`;
const link = linkOver<Report, Command>(window.name, "app");
window.addEventListener("pagehide", () => link.send({ state: null }));
const openControls = () => window.open(`controls.html#${window.name}`, `controls-${window.name}`, "popup,width=400,height=760")?.focus();

// Supplied scenarios go through the same checks as an imported file.
mount(
  document,
  [settled, changing, interrupted, fuel, solar, passage, reserves, longer, routes, ionian, waves].map((text) => {
    const result = parseScenario(text);
    if (!result.ok) throw new Error(`A supplied scenario is invalid. ${result.errors.join(" ")}`);
    return result.scenario;
  }).flatMap((scenario, index, all) => {
    const base = all.find(({ id }) => id === "passage-reserves")!;
    return index === all.length - 1 ? [scenario, wholeTrialOf(base), trialOf(base), changingTrialOf(base), reefTrialOf(base), assistTrialOf(base), swellTrialOf(base), chopTrialOf(base), sailingTrialOf(base)] : [scenario];
  }),
  link,
  openControls,
  { trial: TRIAL, changingTrial: CHANGING, reefTrial: REEF, assistTrial: ASSISTED, swellTrial: SWELL, chopTrial: CHOP, wholeTrial: WHOLE, sailingTrial: { id: SAILING, daylight: SAILING_LIGHT }, archive: localArchive },
);
