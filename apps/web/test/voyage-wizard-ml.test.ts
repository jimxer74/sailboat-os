import assert from "node:assert/strict";
import { test } from "node:test";
import {
  launcherItems, pageFromHash, VOYAGE_WIZARD_ML_PAGE, VOYAGE_WIZARD_PAGE,
} from "../src/home.ts";
import { manageButtonVisible } from "../src/manage-panel.ts";

test("MapLibre is the only Voyage launcher and accepts legacy bookmarks", () => {
  assert.equal(VOYAGE_WIZARD_ML_PAGE, "voyage/maplibre");
  assert.equal(pageFromHash("#voyage/maplibre", ["now"]), "voyage/maplibre");
  assert.equal(pageFromHash("#voyage/new", ["now"]), "voyage/maplibre");
  assert.deepEqual(launcherItems([]).filter(item => item.icon === "voyage").map(item => item.id), [VOYAGE_WIZARD_ML_PAGE]);
  assert.equal(manageButtonVisible(VOYAGE_WIZARD_ML_PAGE), false);
  assert.equal(manageButtonVisible(VOYAGE_WIZARD_PAGE), false);
});

test("MapLibre shell is a full three-step planner (source contract)", async () => {
  const source = await import("node:fs").then(fs =>
    fs.readFileSync(new URL("../src/voyage-wizard-ml-view.ts", import.meta.url), "utf8"));
  assert.match(source, /export function renderVoyageWizardMapLibre/);
  assert.doesNotMatch(source, /#voyage\/(new|demo)/);
  assert.match(source, /wizardSteps/);
  assert.match(source, /renderSettingsStep/);
  assert.match(source, /renderResultsStep/);
  assert.match(source, /attachWizardMlMap/);
  assert.doesNotMatch(source, /wizardMlOptionsMap/);
  assert.match(source, /Create route/);
  assert.match(source, /PointConflict/);
  assert.match(source, /goTo\(3\)|goTo\(2\)/);
  assert.doesNotMatch(source, /setEngineCoast/);
});

test("results step accepts createOptionsMap injection (source contract)", async () => {
  const source = await import("node:fs").then(fs =>
    fs.readFileSync(new URL("../src/voyage-wizard-results-view.ts", import.meta.url), "utf8"));
  assert.match(source, /createOptionsMap\?/);
  assert.match(source, /deps\.createOptionsMap \?\? wizardOptionsMap/);
});
