import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ANCHOR, renderLog } from "./scenario.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const directory = join(root, "deploy/signalk");
mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, "hr38.log"), renderLog());
writeFileSync(
  join(directory, "anchor.json"),
  `${JSON.stringify(
    {
      latitude: ANCHOR.latitude,
      longitude: ANCHOR.longitude,
      rodeOut_m: ANCHOR.rodeOutM,
      note: "Simulated drop point for the home fake-boat log. Not the boat's real position.",
    },
    null,
    2,
  )}\n`,
);
console.log(`Wrote ${join(directory, "hr38.log")}`);
