/**
 * A place to try out the departures while there is no weather for routes: a scenario of its own, with the made up
 * weather of passage-draft and a route that is already drawn. Nowhere else in the app is that weather used.
 */
import type { Scenario } from "./scenario.js";

export const TRIAL = "departure-trial";
export const trialOf = (scenario: Scenario): Scenario => ({
  ...scenario,
  passage: null,
  id: TRIAL,
  title: "Choose when to leave",
  description: "Open Plan. A route is drawn, and the weather for it is made up. The strip under the map shows every departure, and the cards the few that really differ.",
});
