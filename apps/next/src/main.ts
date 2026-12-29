import changing from "../scenarios/changing-anchorage.json?raw";
import interrupted from "../scenarios/interrupted-evidence.json?raw";
import settled from "../scenarios/settled-anchorage.json?raw";
import "./styles.css";
import { parseScenario } from "./scenario.js";
import { mount } from "./view.js";

// Supplied scenarios go through the same checks as an imported file.
mount(
  document,
  [settled, changing, interrupted].map((text) => {
    const result = parseScenario(text);
    if (!result.ok) throw new Error(`A supplied scenario is invalid. ${result.errors.join(" ")}`);
    return result.scenario;
  }),
);
