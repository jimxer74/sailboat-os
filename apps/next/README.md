# SailboatOS next version

The first slice of the clean-slate contextual UI (T2 + SIM-1, issue #87). It runs on simulated scenarios only. It is not for navigation, raises no alarms and connects to nothing. v0.1 is separate and unchanged.

## Run it

From the repository folder:

```
npm install
npm run next
```

This builds the app and opens http://127.0.0.1:5180/ on this computer. It can run beside v0.1. Stop it with Ctrl+C. For live reload while developing, use `npm run dev -w @sailboat/next`.

To open it on a phone, run `npm run phone -w @sailboat/next` and open the Network address it prints, such as `http://192.168.1.3:5182/`, on a phone on the same Wi-Fi. Anyone on that network can open it while the command runs. The phone runs a copy of its own, with its own scenario, goal and layout. `npm run next` stays on this computer only.

Checks: `npm run test:next`, `npm run typecheck:next`, `npm run build:next`.

## UI principles

Agreed with the owner on the first screen. Every new screen follows them.

- **Show, do not tell.** Use a picture with its number beside it. Leave out text that the picture already makes obvious, and disclaimers.
- **Glance first.** The front page answers "do I need to do something?". Detail is one tap away. Nothing is shown twice.
- **Grey by default.** Colour is for wind speed and wave height (`src/ramp.ts`, the v0.1 scale), the sky pictures, and how serious a message is. Green on a function means it is running on current data and has nothing to raise.
- **One scale for wind and one for waves.** Everything that shows a strength or height takes its colour from `windColour(kn)` or `waveColour(m)`, gusts from the wind one. A spread uses the ranges in `WIND_BANDS` and `WAVE_BANDS`, each in the colour of its middle, or of its lower end when it has no upper one. These colours never mean good, bad or over a limit. Points of sail, engine and wave direction are grey with words, and what is not known is striped grey.
- **Three message levels.** Notification is blue, warning is amber (ahead of you) and alert is red (happening now). Each has an icon and a word, so colour is never the only sign.
- **One way to write wind and waves.** `S 20 (28)` is direction, wind and gusts in knots. Wave height is in metres.
- **Suggestions stay quiet.** What the crew could do, as opposed to what they have to know, is one closed line under the main message (`src/suggestion.ts`). It gives the point and the catch, never just that something exists. It is grey, never in a message colour, and changes no message. "New" stays until it is opened and "Changed" comes back only when something important changed. With nothing to suggest there is no line. A later kind of suggestion shares this line and does not add another.
- **Buttons and icons, not dropdowns,** for choices the crew makes. The pages, Stay, Plan and Sail, are folded into one button in the header with the picture of the page that is shown, so that they take no room of their own. It opens them over the page, and a choice, a tap elsewhere or Escape folds them again. On a wide screen all three stand in the header.
- **A page is only what the crew looks at. A fact about the yacht is a report.** Opening Stay, Plan or Sail reports nothing, starts nothing and changes no alarm, advice or run. At anchor or At marina is reported beside the place name on Stay. That the yacht is under way or approaching is reported in the simulation controls. What nobody has reported stays not known.
- **Two places for settings.** What belongs to the whole app or cruise, and is seldom changed, is on the Settings page behind the gear in the header: the cruising goal and the header readings now. What belongs to one component or function, such as the anchor radius, is behind that component's own gear. A new setting goes to one of the two, never to both and never onto a main page. What is set there appears on a main page only when it helps with a decision. A small blue number on the header's gear counts the settings that still need the crew, such as a goal that is not set, so they are not forgotten.
- **Two icons open everything else,** at the right of the part they belong to. Information (i) explains. Manage (gear) holds a component's own settings and controls, such as starting or pausing the anchor alarm, and tries out other choices. They share one size and line weight (`.icon-button`), and all open and close a panel in the same way.
- **A page is only a view.** Choosing a page or opening the hourly weather or the settings never hides an alert or warning, and never changes an alarm. Under way, battery and water warnings are worked out as if the yacht stays in one place, and this is said.
- **Time left is in whole days,** rounded down so that it never promises more than there is.
- **Missing is shown as missing** (`--` or `?`), never as zero or calm.
- **What is not known is grey.** Green, amber and red say something about what is known. When something needed for a judgement is missing the whole judgement is grey, whatever the rest looks like. A limit or reserve that is known to be broken is still said.
- **Simulation tools stay out of the app.** They have a window of their own, opened by the SIM tag, which is the only trace of them in the app.

### The baseline component

The anchor alarm is the model for every component with a picture. Build new ones from the same parts in `src/styles.css`, and do not restyle them one by one.

| Part | Class | Rule |
| --- | --- | --- |
| Frame | `.component` | One picture at full width. No header bar, and no text beside or below it. |
| Picture | `.component-picture` | Carries the state in its own colour, such as the ring. Numbers lie next to what they measure. Its top 44 px stay free of anything that matters. |
| Heading | `.component-head` | Over the top left: the name, then the status. |
| Status | `.status` with `data-status` | One or two words. `active` is green, `alarm` red, `warning` amber, `notice` blue and `idle` grey. Missing data is never `active`. |
| Icon | `.icon-button` | Over the top right: manage or information. A second one (`.second`) sits to its left. |
| Views | `.views` | Only when there is more than one view of the same thing, such as Trend and Now. Quiet words along the bottom edge, the current one darker and underlined. They change what is shown, never a setting, and the last choice is remembered. |
| Controls | `.pane` | Opens over the right side, half see-through. The picture moves aside, so the effect of a change is seen at once. |

Each part of the front page that can stand alone has a lasting name in `data-component`: `weather`, `anchor-alarm`, `energy`, `water` and `fuel`. It works wherever it is placed on the page.

### Arranging the page

The panels icon beside the place name starts arranging. Each part gets a strip to drag it by, and buttons that do the same one step at a time. From 64rem wide there can be two columns. Narrower screens show the second column under the first, and up and down run through both.

- **Only the crew moves things.** Time, warnings and alerts never do. Restore default brings back the recommended order.
- **Only the place changes.** The same page element moves, so an open pane, a what-if, the anchor alarm and the run are untouched.
- **The header, the main message and "Not known" cannot be moved.** Parts cannot be hidden.
- **Each page has its own layout.** Stay has one, at anchor and at a marina. They are saved under the names `at-anchor`, `departure` (Plan) and `underway` (Sail), so layouts saved before still work. Plan has no parts to move yet. Damaged or old saved layouts are repaired. A new part, added to `COMPONENTS` in `src/layout.ts`, appears after the one it follows by default.

### The cruising goal

The crew's strategic goal, such as "Cruising towards the Ionian · Flexible timing", is set, changed, paused and archived on the Settings page. It takes no room on the main pages. It needs no date and leads to no route. It is separate from the plan to stay or leave, and it changes no warning, alarm or page.

- **A goal belongs to one simulated scenario.** It is kept in this browser and comes back when exactly the same scenario is run again, also after a reload. Another scenario, or a changed file, has goals of its own.
- **Only what had been reported by then is shown.** Going back in time shows the goal as it was. After a reload the run starts from the beginning, so a goal set later appears when that time is reached.
- **History is never overwritten.** Before the last change the goal can be read but not edited. Step to that time, or delete the scenario's goals, which has to be pressed twice.
- **Damaged or unsupported storage shows no goal** and says so in the editor. It is left alone until it is deleted. Up to 20 scenarios with 10 goals each are kept. When a goal cannot be saved, the editor says why and the page does not change.

### A passage idea

At anchor and at a marina, a scenario may carry an idea for a passage: legs, the crew's criteria and the forecasts for those legs. Stay suggests it in one line under the main message, which names the best window and opens Plan. Plan shows one line of days with a block for each window. The line shows only roughly when. Pressing a block describes each part of it: when, the best start, wind, waves and what catch there is. The time between windows is no opportunity, so it stays empty and cannot be pressed. A window that a new forecast has taken away is said in one line. It reaches as far as the forecast, from three days up to sixteen. With no window it is not suggested, but a crew that had opened it is told once.

- **It is an idea, not a plan.** The `weather-window` engine compares the forecast with the crew's criteria on each leg at the time the yacht would be there, for leaving at every full hour. Route, depth, hazards, traffic, the place of arrival, battery use and daylight are not checked, so green does not mean safe and gives no advice to go.
- **Green, amber, empty and striped.** The colour answers one question: is it within the crew's limits? Green is, with room to spare. Amber is, but within a tenth of a limit, or with a tank that may fall to its reserve. It never says how good the sailing would be or whether to go. That belongs to passage planning, which has to use these same limits, so that nothing green here is over a limit there. A line keeps the parts of a window apart, so colour is not the only sign. Empty is over a limit, so there is no opportunity and it is not listed as one. Grey stripes are not known, and never look like yes or no. A long passage is not known when the forecast does not cover all of it.
- **One unbroken time when the yacht could leave is one window,** with its catches inside it, so two blocks are always apart.
- **Gusts, wave height and wave spacing are limits.** Going over one ends the window, also when something else is missing. The wind strength and angle the crew prefers are not limits and do not change the colour.
- **Sailing and motoring are told apart** for each part of a window. Motoring is a rough estimate: legs planned under engine, and sailing legs with less wind, or wind closer to the bow, than the crew likes to sail in. It knows nothing about how the yacht sails. Fuel counts the engine hours that were given, or the estimate when that is more.
- **Best** is within the limits with room to spare, not mostly motoring, and furthest from the limits. The earliest comes first when equal.
- **Only the latest received forecast counts.** When it expires nothing is possible, and an older one never takes its place. A change is shown only against the forecast before it, with the same route, legs, criteria and model. Otherwise the information says why they were not compared.
- **Water and fuel on arrival can turn a window amber, but never open one.** Each window shows, for its best start time, what would be left after the wait and the passage, at usual and higher use, and says when that is below the crew's reserve. Use at anchor is never taken for use on passage, and sailing legs say nothing about engine hours, so both have to be given. Every assumption has to hold until arrival. What is missing is said and gives no figure, but a tank already below its reserve is still said. No refill is counted.
- **The cruising goal is named only when the crew links it** behind the component's gear, and only while that goal is active. Its words are never interpreted. The link is part of the run, so a reload starts without it.

### Planning a passage

Plan is for exploring the next passage. It opens from the menu or from the line on Stay, also when no time has been chosen, and shows the same passage idea as Stay suggests.

- **Plan shows only the passage.** The weather cards for this place and the anchor alarm panel are left out. Their warnings and alerts still show at the top, and an anchor alert says that the controls are under Stay.
- **Compare puts two start times beside each other** (`src/comparison.ts`): limits, wait, arrival, how much of it is under sail, wind, waves, what is left in the tanks, and what the last forecast changed. It starts with the best time and one from another window. Each can be moved to any hour that was judged, also one over a limit, and the buttons say how far they move it. What is the same in both is grey.
- **Sailing, Wind and Waves open in place** for both times (`src/distribution.ts`), in hours or percent. Each stretch counts for as long as it lasts, in one range: from the lower end up to, but not including, the upper one. Percent is of the whole passage without the wait, and what is not known is its own part, so the parts always make the whole. A range neither time has is left out.
  - Wind is the true wind, and gusts are apart from it. Close, beam and downwind are the angle of the true wind to the heading of the leg, and wave directions are where the waves come from against the same heading.
  - Motor, planned is a leg under engine. Motor, estimated is the rough estimate described above. When the wind that decides it is missing, the hours are not known.
  - Not worked out in Compare: apparent wind, currents, tacks and gybes, comfort, and wave steepness (but see the next point). Which rows are open is not kept after a reload.
- **Wave exposure in Compare and Inspect (#178).** Open SIM, choose **Short head sea or long following swell**, step twice to 05:30 UTC, then open Plan → Routes. Choose north and out → back. Expand Waves, then press Simulate and choose either route. This is shown for the routes that a scenario brings with it and for the options on the Map (owner direction, 1 January 2027), never for a passage idea. Both have different skipper-limit breaches. In this synthetic example the head sea has closer crests (25 m against 225 m) and greater Hs/L (6.0% against 1.3%) despite half the height.
  - The trace supplies height, period and wave-from angle relative to the bow. It does not declare height statistic, period type, depth or wave current. The separate illustration assumes significant height Hs, intrinsic peak period T, 200 m depth and zero current throughout. Hs is not a maximum individual wave. See [NOAA NDBC wave definitions](https://www.ndbc.noaa.gov/waveobs.shtml) and [BSEE Ohmsett wave hydrodynamics, Eq. 3](https://www.bsee.gov/sites/bsee.gov/files/research-reports/1045aa.pdf#page=7). Linear deep-water crest spacing L = 9.81 T² / (2π) requires depth greater than L/2. This example keeps the restricted #26 period range of 0.5–40 s. Hs/L describes shape only. No local wave assessment, yacht motion prediction or risk threshold.
  - Compare uses the first steepest illustrated stretch with known direction and sums time at its exact height, period and angle. Gaps remain unknown, and are said when there are any. The figures stand under one short condition, and all the assumptions are in the information of Compare. Inspect shows the selected stretch, even in a partial trace. No new multi-waypoint support.
- **Simulate shows one of the two as a sail plan (#213)** (`src/simulate.ts`, `src/sail-plan.ts`, [specification](../../docs/features/passage-simulate.md)). Open SIM, choose **Choose when to leave**, open Plan and press **Simulate**. **Map, Compare and Simulate** are always the same three views (owner direction, 1 January 2027), each on its own. On the map an option is only looked at: press its letter or its card, and its way stands out until it is pressed again. What is compared is chosen in Compare, from every option of the map by its letter, two at most. Simulate has the same options, −1h and +1h for the one that is shown, and the controls of the map: zoom, the whole route, the yacht, and a full screen with the time under it. An option that was moved by hours is moved in Compare and in Simulate alike, and never on the map. Simulate opens with the one that was looked at last, at the same time, or else with the first that is compared. Passage idea and Routes are chosen above Compare and Simulate where a scenario has them, and there Simulate has those in Compare.
  - The whole route is on the map in the colours of sail and motor, with its events, the yacht and the made up wind, gusts or waves for that very time. The weather stands in the middle of stretches that are open to her, because it is given for whole stretches. Until the map has opened, and where it cannot, the still chart (`src/chart.ts`) is there. A passage idea has no route on a coastline, so it has the sail plan without a map.
  - A phase is as long as she sails or motors the same way: sail or motor, the point of sail and the tack. Together they are as long as the passage, and time that nobody worked out is a phase that is not known. An event is a change between two stretches: the engine, the course, the wind or the waves. A tack or a gybe is named only when the wind is clearly before or behind the beam on both sides. Otherwise the wind only comes from the other side.
  - Not known, and said so: the sails that are set, reefs, help from the engine under sail, and the work of the crew. Only sail and motor of the four strategies can be told apart. Daylight is known only in **Explore where to sail**, whose scenario gives it.
  - Apparent wind is the forecast wind and the speed over the ground together, against the heading. It is calculated here and only shown.
  - One time moves all of it: the strip of the weather map in steps of 5 minutes to an hour, ‹ and ›, a phase, an event on the map, or a tap on the route. Play takes half a second for a step, stops for a hand and at the end. Nothing of it asks for anything outside the page.
- **Conditions along the way** (`src/inspect.ts`), folded up under the sail plan, has the same passage in lanes: sail or motor, wind and gusts, waves, where they come from and their period, and where a limit is broken. Drag or tap to move the line, or use the arrow keys. Each lane says its value at the line.
  - It is the same stretches, names and colours as the rows of the comparison. A stretch has one value for all of its time, and a boundary belongs to the stretch it starts. Nothing is worked out in between.
  - The yacht from above shows the point of sail (`src/sailing.ts`). She is the same drawing (`src/boat.ts`) as in the anchor alarm, on the weather cards and on every map, and only her sails differ: in close, half out on a beam reach, wing on wing downwind and down under engine, with the true wind as an arrow. The small ones show the order, and the larger one is at the line. It is a picture of the word beside it. The app does not know the sails on board, and where nothing is known there is no yacht.
  - A bar is as high as the value and a dashed line is the crew's limit. What is not known is striped, and a limit known to be broken shows all the same.
  - A new forecast changes the lanes and never the start time. An expired one leaves none.
  - It is not a map and not where the yacht will be. The figures are for the planned legs and times.
- **Comparing chooses nothing** and is not reported. The times stay when the forecast changes, and only their figures do. A replay, another scenario or a reload starts again.
- **Every figure comes from the passage idea.** Nothing is worked out again, and what is not known is --. A limit known to be broken is said even when part of the forecast is missing.
- **Calculated routes** use the same table and the same time line (`src/routes.ts`), when a scenario has `routePlanning`. The crew picks two of the routes and times that `src/passage-planning` worked out. Nothing is picked or recommended for them.
  - Sailing and engine hours are the calculated ones, called Motor, calculated. The wind the crew prefers does not change them. Limits are judged as for a passage idea.
  - A choice stays through a new forecast, and a route that is gone is said to be gone. It is never replaced by another one.
  - A route that could not be followed to the end has no arrival, distance, hours or tanks. Inspect shows it as far as it goes. A limit known to be broken, and a tank that is short now, are said all the same.
  - That the search was cut short, that no route is open and, before anything is picked, that there is no forecast are said above the table.
  - The search runs again only when the time, the routes, the forecast or the tanks change.
  - **Map** (`src/explore.ts`, `src/map/plan-map.ts`) is what Plan opens on, in every scenario while the yacht lies still. Drag, pinch, use the wheel, the arrow keys or the buttons to look around. One button shows the whole route, one goes to the yacht, and one fills the window with the map. Escape, Back and the same button end that, with the map, the page and the focus as they were. A warning or an alert stays in sight above the full map. The full map has no heading: the button that ends it and the information are in its corner, and the information opens over its lower part.
  - **Press and hold to draw a route** (`src/hold.ts`). A ring fills for about a second where the map is held, and then puts one point there: first where to start, next where to go, and each further hold adds one after it, up to eight. Letting go early, moving, a second finger, leaving the page or the full map end a hold without a trace. A tap, a drag and a pinch never add anything. Tap a point to move it with the next hold, to read its latitude and longitude, to set its times, or to remove it. Undo and clear are on the map. Without holding: the button with the plus, or Enter on the map, puts a point in the middle of it. The yacht's own place becomes the start only when its button is pressed. Nothing is moved to a better place.
  - **There is no weather for routes yet** (owner direction, 31 December 2026), so the page shows the way, its distance and the times the crew sets, and nothing that would need weather: no departures, no time under way and no comparison. What does that is kept and tested (`src/timing.ts`, `passage-timing`, `passage-draft`), and is off in the app until a forecast can be used for a route. Only tests and one scenario that is there to try it out (`src/trial.ts`, next point) have made up weather for routes. [The saved forecasts](server/weather/README.md) are not eligible.
  - Every change takes away what was calculated and calculates again by itself. One line on the map, between its buttons, says how far, or why there is no route. The map shows the shortest way round the land that was looked at, through all the points in their order. It never joins them with a line that was not calculated, and if any leg has no way no part is drawn and the line says between which points. The coastline is known between 39°06′–39°21.6′N and 20°01.2′–20°20.4′E. A place on land is said and not moved. It keeps 150 m from land, and the limits are not on the page (owner direction): they come back step by step. Nothing in it is reported, and it changes no warning, alarm, goal or plan.
  - **Times**, and with weather the departures (`src/timing.ts`, worked out by `src/passage-timing`) are three, and none is needed: earliest departure, latest departure and latest arrival, on the yacht's clock with its difference from UTC. They belong to the points: the first one has the departures, the last one the arrival, and a point on the way has none. A clock stands beside both ends until a time is set, and then the time does. The panel does not open by itself, because the next hold may be where it is. When a point is added after the last one, the arrival goes to the new last point. Clear takes the times away with the route, and undo brings both back. Two that cannot both be kept are said in the panel, beside the point and in the line on the map, and the way stays on the map. The fields start at the simulated time and not at the computer's. With weather, the windows are under the map (see Choose when to leave). Wind that is only liked less is said and is not a limit. Time to spare is on paper and no margin for bad weather.
  - **Planning area (#206)** — In Current forecast choose West, East or Whole Ionian study area and press **Check area & cost**. A matching saved forecast opens at no cost. For a miss, review the combinations of latitudes and longitudes and the transfer terms before confirming one noncommercial download. Only the explicit **Get forecast** action can request it through the running owner playback service. The study grid stays fixed while editing or panning. Inspect returned positions and missing points separately for each layer. See [eligibility and limits](server/weather/README.md).
  - **One control for time:** −1h, the time and +1h in one row, over the line of days of the weather windows. A dot is the hour that is looked at, and a press on another day gives the same hour there. Sailing directions use it (`drawTime`). Compare has the same steps, and Inspect has the same row with steps to the next change.
  - **The hours of a forecast** (`src/time-strip.ts`, owner direction, 1 January 2027) are a strip under the map that is swiped, dragged, turned with the wheel or pressed, and moves under a needle that stays in the middle. It rests on a whole hour that the forecast has, and hours it does not have are grey. Arrow keys go an hour, Page Up and Page Down a day. Play goes through two hours a second and waits for an hour that is slow. It stops at the end and when the strip or the map is touched. The arrows go from hour to hour, and nothing is made up between them. Those of the hour before stay until the next ones are there. The time above the strip is always that of the arrows, and every reading begins with its own hour. When the next hour takes more than a quarter of a second they turn pale and it is named beside the time. Nothing of it asks a provider. For the current forecast an hour that has passed is not on the strip.
  - **Archived forecast** (#201): the wind button on the usual map opens a real forecast that v0.1 once saved on this computer. Choose Wind, Gusts or Waves beside that button, swipe the hours, and tap an arrow to read it. With a keyboard, Tab goes to the arrows and the arrow keys from one to the next. Where there is more than one, a list under it has the others.
    - It is an old forecast and no observation, and it is not part of the simulation. It has its own hour, in UTC, and changes no route, time, sailing direction, plan or alarm. It is hidden in the scenarios with made up weather.
    - Arrows stand only where the provider's answer is for, and nothing is drawn between them. Zoomed out, only the arrows are left. Waves are a row of chevrons (`src/wave-mark.ts`): larger for higher waves, further apart and fewer for a longer period, and a single one when the period is not known. Colours are those of wind and waves everywhere. A question mark is a missing value. Gusts (owner direction, 1 January 2027) take the place of the wind on the arrows, which keep the direction of the wind, and a missing gust is never shown as the wind. What time a gust is the maximum of is not verified for the run, and the information on the map says so. Currents, run and issue time are not shown, because they are not verified.
    - The page asks its own server for one hour at a time (`src/weather-archive.ts`, `server/weather/archive-service.ts`). Archived inspection and the original two points stay read-only on this computer.
  - **Choose when to leave** (#189): open SIM, choose the scenario of that name, and open Plan. A route is drawn, and the made up weather is named above the map. Tap a window and one of its options, then open Compare and choose two. Nothing of it is kept, and an imported file cannot turn it on.
  - **Explore where to sail** (#193, a prototype): open SIM, choose the scenario of that name, and open Plan. From the yacht, or from the one point that is set, the map shows which way she could sail from the chosen time until an hour before dark, or for some hours. Drag the time to see it change, tap a direction to read it, and hold on a place to draw a route there as usual. The fan button puts it away.
    - `src/opportunity.ts` follows 180 straight directions through the weather as it changes, 12 hours at most, with the same boat speeds as the routes and no engine. Strong green is within the limits and as the crew likes it, pale green only within them, red past a limit, and grey not known. No colour means too close to the wind.
    - A direction ends 150 m before the first land in all of its width of 2°, or that far inside the edge of the known coastline, also when there is water again behind it. So it is rather too short than too long, and a short one does not mean that there is no way round. The coast is measured once for a place, and not when the time changes. Reading a direction says why it ends: land, coastline, wind, weather, speed or the time. With a keyboard, a direction is turned with the arrow keys after the hours.
    - It is not an area she can reach. Depth, tacking and the way round an island are not looked at, and no colour is a promise of clear water. Weather, limits and speeds are the made up ones of passage-draft.
    - Daylight is given in `src/trial.ts` for the scenario's first two days. It is not calculated, because there is no qualified helper for it yet. After that it is not known.
    - The time that is looked at never becomes a wish of the route. Nothing is kept, and the usual map has none of it.
    - **It is the same timeline as for a passage idea** (owner direction, 31 December 2026), drawn by the same code (`drawTimeline` in `src/view.ts`): whole days in a line, and a block for each time when the yacht could leave. Green is within the limits and the latest arrival, amber is close to a limit or a tank may fall to its reserve, and the details say which. Grey stripes are not known, such as a tank that is not set up or a time without weather. Over a limit or late is no opportunity and stays empty. Green does not mean safe.
    - `src/windows.ts` puts the departures that were worked out together and works out nothing. A departure stands for its full hour. One full hour that was left out does not break a window when the two beside it come to the same, but it is grey on the block and named under it as not worked out. More than that is grey. The information says how many were worked out.
    - Under a window are the departures in it that are first or best in something (`src/alternatives.ts`): arrives first, most sailing, lowest waves or shortest. Each is an option with a letter, in the order that they leave: the same letter on its card, on the timeline, on its way on the map and in Compare. The card says the highest waves and the steepest ones (with the assumptions of #178, which are in the information), how long the passage takes and how much of it is under sail. The rest is in Compare. A further one has to be better by a tenth, which only decides what is worth telling and is no limit. A part of a window where none stands out has its earliest. Nothing is ranked or recommended. Without any window it says so, with the departure that goes past the limits by the least.
    - A departure here, in Compare and in Inspect is the same calculated candidate with the same id. Choosing works out nothing again and does not move the map. Two fit in Compare, and a third takes the place of the second. There each can be moved by an hour, and keeps its letter with how far it was moved. On the map the ways of the options are drawn, and once one is chosen the others step back (`src/option-marks.ts` finds where the letters stand). With three points or more there is no Compare or Inspect yet, and the windows are grey, because water and fuel are not worked out.
  - **The route is kept** (`src/kept-route.ts`, #187) in this browser, with its times as UTC instants and where the map was, and is there again after a reload. It is one route, marked as hypothetical, and not a library. Every finished change keeps it, clear removes it, and undo after that keeps it again. The steps of undo are not kept. Nothing that was worked out is kept: the way is worked out again, so a point that is no longer on the known coastline is said, and a time that has passed is marked, and neither is moved or removed.
    - It belongs to the app as it opens. Another scenario, an imported file or a replay starts with an empty map, and what is drawn there is not kept. The kept route is back after them.
    - Damaged or unsupported data gives no route, says so on the map and is left alone until something is drawn. When the browser does not save it, the line on the map says so. The computer's own address and its Wi-Fi address are different places to a browser, so each keeps its own.
  - What is compared stays when the times change and as time goes on, for as long as it is still worked out, and one that has become late or goes past a limit says so. Watch for opportunities is not on the page: it needs a service on board, and the information says so.
  - **On a real coastline** (`geographicStudy`, `src/study.ts`) each route is named by the side of the straight line that it passes on, such as Northern route, with how far off only where two would have the same name, and Simulate shows it on a chart (`src/chart.ts`). The yacht, her wind and the waves are those of the calculated step at the time on the line. Along a step she moves evenly, because it has one course and one speed. She never goes beyond its end.
  - The result takes a moment. Anything newer cancels it, and earlier figures and the chart are taken away until the new ones come. Without an arrival there is no chart.
  - The chart is drawn from the same checked coastline as the calculation, so what is seen is what was tested. Outside that coastline it is grey. Depth is not in it.
  - The separate **offline map viewer** is not used here. Simulate has the map of Plan, with the still chart where that cannot be shown. It would need a frame that may open connections inside the simulation page (`frame-src`), and messages to it. The page could not tell that the map had failed without messages back, so it would need this chart in any case. A browser that cannot check the coastline, as on a phone over plain Wi-Fi, works out no route and says so.
  - A route cannot be prepared for yet, so there is no Choose. The Stay page does not suggest routes yet.
- **Without an idea** Plan says so, and why. It is worked out only while the yacht is reported at anchor or at a marina.

### Preparing for a start time

Choose under a compared time says that the crew prepares for it. Preparation then shows that time with the arrival, the weather, the sailing and motoring hours, what is left in the tanks, and what is still to settle (`src/departure.ts`).

- **It is a time to prepare for, not a departure.** It starts no passage, stops no alarm and changes no advice or warning. Only the crew chooses, changes or clears it.
- **It is never moved.** When the forecast, the route, the assumptions or the crew's limits have changed, the forecast has expired or the time has passed, it says that it needs a review and why. If the time is still possible the crew can keep it.
- **It is a report in the run,** with the route, assumptions, limits and forecast it was chosen on. A replay shows it from the moment it was made. A reload starts without it.
- **What the app does not know stays on the list:** daylight on arrival, route, land and depth, traffic, crew and equipment, and battery use on the passage. The list cannot be ticked off.

## How it works

| File | Job |
| --- | --- |
| `src/scenario.ts` | Checks a scenario file. Unknown fields and impossible values are rejected. |
| `src/world.ts` | The simulated weather and wind sensor. Turns a scenario and a time into evidence. |
| `src/evidence.ts` | What the yacht and crew could know at that time. The only input to the advice. |
| `src/assess.ts` | The advice rules. They never see the scenario name, the true weather or the future. |
| `src/day.ts` | Sums up each day as one card: typical daytime wind, plus events that stand out, such as a windy night or a possible thunderstorm. |
| `src/resources.ts` | How long battery and water last if the yacht stays. It prepares the inputs for `src/resource-outlook/`, which does the calculation, and words the results. |
| `src/routes.ts` | Calculated routes in the form that Compare and Inspect show. |
| `src/timing.ts` | The times the crew sets, the departures worked out for them, and their words. |
| `src/windows.ts` | The departures on the map as windows, and which of them are told about. |
| `src/hold.ts` | Press and hold on the map, and what ends it. |
| `src/explore.ts` | What the crew tries out on Plan, read from the form and handed to `src/passage-draft`. |
| `src/study.ts`, `src/chart.ts` | Calculated routes on a real coastline, and the chart in Inspect. |
| `src/comparison.ts` | The two start times beside each other on Plan: which to begin with, how to move them, and what each comes to now. |
| `src/distribution.ts` | How the hours of a compared passage are spread over points of sail, wind and waves. |
| `src/simulate.ts`, `src/sail-plan.ts` | Simulate, and the phases, events and apparent wind that it shows of a calculated passage. |
| `src/weather-spot.ts` | One value of a forecast on a map. |
| `src/inspect.ts` | One compared passage along its time: the stretches, the one at a moment, and the marks of the time line. |
| `src/sailing.ts` | The yacht from above with her sails set for a point of sail. |
| `src/departure.ts` | The start time the crew chose to prepare for: what it was chosen on, whether it needs a review and why, and what is left to settle. |
| `src/suggestion.ts` | The line for the passage idea: what it says, when it is there, and whether it is new or changed. A day that gets better or worse, or three hours in a row that change, are news. |
| `src/passage-reserves.ts` | The water and fuel left on arrival for each start time, from the tank calculation in `src/resource-outlook/`. |
| `src/passage.ts` | When the yacht could leave: every full hour as good, with a catch, not possible or not known, the windows these make, the best one, and what changed since the forecast before. The weather is judged in `src/weather-window/`. |
| `src/fuel.ts` | How many engine hours the reported fuel lasts before the reserve, at usual and higher burn, and what is left after a tried number of hours. |
| `src/power.ts` | What charges the batteries and what is used right now. Use is worked out only when every source and the battery were read at the same moment. It also hands the solar readings to `src/energy-inputs/charging-performance.ts`, which decides whether they are what the sunlight should give. |
| `src/reserve-picture.ts` | Draws the expected level, the shaded worse case and the reserve. |
| `src/ramp.ts` | Wind and wave colours, the same as on v0.1's route options, and the ranges used for spreads. Otherwise only notifications, warnings and alerts have colour. |
| `src/anchor.ts` | Where the yacht lies in her anchor circle, and boats heard on AIS. The circle follows v0.1's rule. It makes no sound. |
| `src/scene.ts` | Draws the anchorage from above: land, waves outside the bay, wind with gusts, and the boat. An experiment. |
| `src/header.ts` | The readings that are always visible, and how they are chosen and ordered. |
| `src/layout.ts` | The order of the parts in each context: moving, repairing and the default. The idea follows v0.1's `packages/layout`, but that one places widgets in rows, so none of its code is used. |
| `src/arrange.ts` | The arrange mode on the page: strips, buttons and dragging. |
| `src/preferences.ts` | Remembers the simulated goals, the drawn route, the header choice, the layouts, and whether energy is shown as Trend or Now and in kWh or percent. Nothing else is stored. |
| `src/goals.ts` | The cruising goals of one scenario: reading, changing and keeping them. Every change and check is made by `src/cruising-intent/`. |
| `src/run.ts` | Step, reset and replay. The same scenario and reports always give the same run. |
| `src/view.ts` | The app's page. It owns the run. |
| `src/controls.ts` | The simulation controls' page, `controls.html`. It sends commands and shows the state the app sends back. |
| `src/link.ts` | The channel between the two pages. It stays inside the browser. |

Reading quality uses the shared `@sailboat/data-quality` rules. The review limits at the top of `assess.ts` are provisional prototype values, not limits for a real yacht.

## Write a scenario

Copy a file from `scenarios/`, change it and import it in the app. No source change is needed.

- Times are UTC, such as `2027-06-14T06:00Z`. Wind is in knots, and direction is where it comes from, in degrees true.
- `truth` is what the weather really does. `forecasts` are what the crew receives, and may differ from it.
- `models` lists the forecast models in order of preference. The advice uses the first one with a current forecast and points out when another one shows wind it does not.
- `cloudPct` is cloud cover. `rainMm` is rain in the hour from that time. `thunderPct` is the chance of a thunderstorm in that hour. `tempC` is the air temperature.
- `place.position` is where the anchor lies, in decimal degrees. The yacht lies `fromAnchorM` metres from it, with her bow towards it. The app sees her position only while the `navigation` sensor sends it.
- `anchorWatch` is the rode and tolerance the skipper has set, or `null`.
- `traffic` lists other boats, in metres east and north of the anchor. Each is heard on AIS between its first and last point.
- `passage` is optional. It has an `id`, a `name`, `plans` and `forecasts`. A plan holds from its `enteredAt` until the next one, so a scenario can change the route or the criteria. Headings and wind and wave directions are degrees true, and the directions are where they come from. A forecast belongs to one `routeRevision`, and each of its `intervals` to one leg. Start times are not listed, because every full hour is looked at. Older files with `departures` still import. A plan may have `supplies`, which hold until `expiresAt`: `water` with the use a day on passage, and `fuel` with the engine hours for the whole passage and the diesel used a day while the engine is off. Engine hours cannot be fewer than the motoring legs or longer than the passage. Give 0 when there are none. `null` means not given.
- `resources` is optional, and so are `energy`, `water` and `fuel` in it. What is left out is shown as not known.
  - `energy` holds what the skipper entered: `usableWh`, `reserveWh`, everyday use in `essentialW`, and an optional `activity`. The battery level is the `battery` charge as a share of `usableWh`, so keep the two sizes alike.
  - `energy.forecasts` are solar energy at the battery in Wh for each interval of 1 to 3 hours. `lowGenerationWh` is the same with less sun. Daily totals are refused, because they say nothing about the hours. A forecast is not used after `expiresAt`.
  - `energy.sources` lists every fitted charging source: `name`, `kind` (`solar`, `wind-generator`, `engine` or `shore`) and its true power in `watts` over the run. Use 0 when it is off and `null` for `watts` when nothing measures it. What is used follows from the sources and the battery current. A file in which it would be negative is rejected.
  - `energy.solarCheck` is optional and needs a `solar` entry in `sources`. `array` describes the panels: `controllers` names every solar source, and `retainedLow` and `retainedHigh` are the share of `ratedWp` that is left after losses. `sun` holds readings on the plane of the panels in `poaWm2`, and `harvest` what the battery and other use could take. Each has `source`, `arrayId`, `observedAt`, `receivedAt` and `expiresAt`, and is known only once received. The output judged is the simulated reading of the `solar` sources.
  - `water` holds the entered tank size, reserve and use a day. `startL` and `use` are what is really in the tank and really used. The app sees only the simulated gauge (`water` sensor).
  - `fuel` holds usable fuel only: `capacityL`, `reserveL`, `engine` with an `operatingPoint` and its `usualLPerH` and `higherLPerH`, and `otherLPerH`, the other diesel use while the engine runs. Give 0 when there is none. `null` means not known, and then no engine hours are worked out. `reports` are what the crew found, each with `at`, `expiresAt` and `litres`. The stock changes only with a report, so a refill needs a new one.
- `initial.physicalContext` is `at-anchor`, `moored` (shown as At marina), `departure`, `underway`, `approach` or `unknown`. `departure` is kept so that older files still run: the yacht is about to leave. No page reports it any more. It opens no page.
- `waveM` and `waveFromDeg` are the wave height and direction in open water outside the anchorage. Waves inside it are not known.
- `place.map` is a simple picture of the coast, or `null`. `land` holds outlines in metres east and north of the anchor, and `widthM` is the width shown. A file that puts the anchor on land is rejected.
- `instruments` are the true values behind the header readings. `battery` gives the size and starting charge. The charge then follows from the current, and a file that would go below 0% or above 100% is rejected.
- Use `null` for a forecast value that is not given. It is shown as unknown, never as zero.
- `shelteredFrom` lists sectors clockwise, or is `null` when nobody has described the shelter.
- `sensor.faults` name a sensor (`wind`, `depth`, `battery`, `navigation`, `ais`, `water`, or a kind of charging source) and are `silent` or `implausible`.

## Limits of this slice

- The grey area on the anchor map is the outline around every measured position since the start or the last reset. It can include spots the boat only passed around, and it is not kept when the page is reloaded.
- The simulated boat swings up to 18° to each side and up to 5 m closer to the anchor. The swing is random but the same in every replay.
- The advice covers wind and possible thunderstorms. Sky, rain and the header readings are shown but not judged. AIS boats are drawn, but closest approach is not worked out. Only a yacht at anchor or at a marina is worked out. Sail shows the weather here and an anchor alarm that is on, and says what it does not cover yet. Approach will be part of Sail. The simulated yacht never moves.
- Energy and water are planning estimates for staying in one place, not alarms. Everyday use is one steady figure, and water use is the same every hour. Within an hour the level is not known. Shading is the scenario's lower estimate of sun and higher water use, not a worst case.
- Fuel is counted in engine hours at one stated way of running the engine. Lying still uses none. Distance, arrival, heating at anchor and where to refuel are not covered. Fuel is raised only at or below the reserve, never for a choice being tried. When the last report is too old, or the reserve is not usable, that is said under Not known on every page.
- In the Now view, use includes losses. Energy so far today is not counted.
- Solar output is judged only when the scenario has a `solarCheck` and its sunlight, output, battery and use readings are fresh and from the same moment. Otherwise it is shown as not assessed, with the reason. A result outside the range is one reading to look at: it raises no warning and names no fault. Other sources are not judged.
- A choice tried behind the gear is forgotten when the pane closes. It never changes the readings, the advice or the run. Refilling and other ways of charging are not covered.
- The app raises water when the reserve may be reached within three weeks. That limit is provisional. A tank that lasts less than that when full, as in the supplied scenarios, is always raised.
- At marina shows the weather, energy and water. The berth, lines, fenders and shelter there are not assessed, and the shelter reported for the anchorage is not used. Shore power counts as unknown unless a `shore` source is listed: the outlook leaves it out, and what is used now is then not worked out. A listed one shows in Now but is not in the outlook. The simulated yacht still swings to her anchor.
- The anchor alarm belongs to the yacht, not to a page. At a marina no anchor is down, so its panel is there only until the crew stops the alarm. At anchor it is always there, also when off, so an alarm that was forgotten is seen. Plan leaves it out, because it is only about the passage. The alarm goes on there, and its alert shows at the top. A mooring ball counts as at anchor. On Sail, and when the yacht is reported under way, the panel stays while the alarm is on or paused. No page or report changes the alarm. It is only the prototype's picture of an alarm, and stops when the page is closed.
- The yacht is assumed not to move, so apparent wind is the measured wind.
- At anchor, day cards draw the boat bow to the typical wind. Current, wind shifts and sheering at anchor are ignored.
- Waves are shown but not judged, and shelter from waves is not worked out.
- Parts cannot be resized or hidden yet. A page can be arranged when it shows more than one part.
- A run is not saved. Reloading the page starts again.
- Near a review limit, the message can change between steps, because each step is judged on its own.
