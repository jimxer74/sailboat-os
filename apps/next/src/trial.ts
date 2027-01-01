/**
 * A place to try out the departures while there is no weather for routes: a scenario of its own, with the made up
 * weather of passage-draft and a route that is already drawn. Nowhere else in the app is that weather used.
 */
import type { Daylight } from "./opportunity.js";
import type { Scenario } from "./scenario.js";

export const TRIAL = "departure-trial";
export const trialOf = (scenario: Scenario): Scenario => ({
  ...scenario,
  passage: null,
  id: TRIAL,
  title: "Choose when to leave",
  description: "Open Plan. A route is drawn, and the weather for it is made up. The windows are under the map. Tap one for the departures in it that really differ.",
});

export const WHOLE = "whole-trial";
/** The same route on a day with a front behind it. All that was tried out one by one is there together. */
export const wholeTrialOf = (scenario: Scenario): Scenario => ({
  ...trialOf(scenario),
  id: WHOLE,
  title: "Plan one whole passage",
  description: "Open Plan. One route, and one forecast that changes through the day. Leave now under sail or under engine, or wait for lower waves and arrive near sunset. Choose two in Compare, and follow one in Simulate.",
});

export const CHANGING = "changing-trial";
/** The same route in weather that changes a good deal, so that the options differ. */
export const changingTrialOf = (scenario: Scenario): Scenario => ({
  ...trialOf(scenario),
  id: CHANGING,
  title: "Choose in changing weather",
  description: "Open Plan. A route is drawn, and its made up weather goes from calm to more than the limits and back. Compare the rings of the options, and tap another window for more of them.",
});

export const REEF = "reef-trial";
/** The same route with more wind on the way, and two ways of handling the sails for it. */
export const reefTrialOf = (scenario: Scenario): Scenario => ({
  ...trialOf(scenario),
  id: REEF,
  title: "Reef on the way or before",
  description: "Open Plan. The wind gets stronger on the way. Option A leaves under full sail and reefs in time for it, and B leaves at the same hour with the reef already in. Compare them, and see the reef in Simulate.",
});

export const ASSISTED = "assist-trial";
/** The same route in too little wind, with and without the engine beside the sails. */
export const assistTrialOf = (scenario: Scenario): Scenario => ({
  ...trialOf(scenario),
  id: ASSISTED,
  title: "Light wind, with or without engine",
  description: "Open Plan. There is little wind at first. One option stays under sail alone, and another leaves at the same hour and runs the engine beside the sails while they are slow. Compare them, and see the engine start and stop in Simulate.",
});

export const SWELL = "swell-trial";
/** The same route with hardly any wind, under engine with and without the main. */
export const swellTrialOf = (scenario: Scenario): Scenario => ({
  ...trialOf(scenario),
  id: SWELL,
  title: "No wind, with swell or flat",
  description: "Open Plan. There is hardly any wind, and a swell from the side that is gone in the evening. Two options leave at the same hour under engine, one with the sails down and one with the reefed main up. Compare them, and both with one in flat water.",
});

export const CHOP = "chop-trial";
/** The same route in a steady wind, with the same time in a short head sea, at one stretch or not. */
export const chopTrialOf = (scenario: Scenario): Scenario => ({
  ...trialOf(scenario),
  id: CHOP,
  title: "Short head sea, in one stretch or two",
  description: "Open Plan. The wind is steady, and short waves from ahead take turns with a long swell from behind. Two departures have as much of the short ones, one of them without a break. Compare them, change the sea you look for, and find it in Simulate.",
});

export const SAILING = "sailing-trial";
/** At anchor off the north end of an island on the known coastline, with nowhere in particular to go. */
export const sailingTrialOf = (scenario: Scenario): Scenario => ({
  ...trialOf(scenario),
  id: SAILING,
  title: "Explore where to sail",
  placeName: "North Bay (fictional)",
  position: { latDeg: 39.2455, lonDeg: 20.1325 },
  description: "Open Plan. The map shows which way the yacht could sail from here, in weather that is made up. Move the time and see it change, and hold on the map to choose where to go.",
});
/** Given with the scenario for its two days. It is no calculated sunset, and after them daylight is not known. */
export const SAILING_LIGHT: Daylight = {
  from: Date.UTC(2027, 5, 13, 21), until: Date.UTC(2027, 5, 15, 21),
  days: [14, 15].map((date) => ({ from: Date.UTC(2027, 5, date, 3, 15), until: Date.UTC(2027, 5, date, 18, 5) })),
};
