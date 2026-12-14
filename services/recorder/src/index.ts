import { join } from "node:path";
import { loadBoatConfig } from "@sailboat/boat-config";
import { Recorder } from "./recorder.js";
import { createRecorderApp } from "./server.js";
import { RecorderSignalK } from "./signalk.js";

const port = Number(process.env.PORT ?? 8790);
const root = process.cwd();
const boat = loadBoatConfig(process.env.BOAT_CONFIG ?? join(root, "packages", "boat-config", "boats", "hr38.json"));
const httpBase = process.env.SIGNALK_HTTP ?? "http://127.0.0.1:3000";
const wsUrl = process.env.SIGNALK_WS ?? httpBase.replace(/^http/, "ws") + "/signalk/v1/stream?subscribe=none";
const dbFile = process.env.RECORDER_DB ?? join(root, "data", "history", "recorder.sqlite");
const configFile = process.env.RECORDER_CONFIG_FILE ?? join(root, "data", "recorder.json");

const recorder = new Recorder({
  boat,
  dbFile,
  configFile,
  simulated: process.env.SIMULATED === "1",
  client: new RecorderSignalK({ wsUrl }),
});
recorder.start();
const report = recorder.recovery;
console.log("Sailboat OS recorder for " + boat.boat.id + ": " + recorder.state + ", database " + dbFile);
if (report) {
  console.log("Recovery: " + report.integrity + ", " + report.uncleanSessions + " unclean session(s), " + report.closedGaps + " open gap(s) closed"
    + (report.corruptCopy ? ", corrupt file kept at " + report.corruptCopy : ""));
}
if (recorder.configWarning) console.log(recorder.configWarning);

const server = createRecorderApp(recorder);
server.listen(port, "127.0.0.1", () => console.log("Recorder API on " + port));

let closing = false;
function shutdown(): void {
  if (closing) return;
  closing = true;
  try {
    recorder.close();
  } finally {
    server.close();
    setTimeout(() => process.exit(0), 200).unref();
  }
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
