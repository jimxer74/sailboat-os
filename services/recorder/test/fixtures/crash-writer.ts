// Test helper: writes batches as fast as it can until it is killed. Each batch is one transaction.
import { RecorderStore } from "../../src/store.ts";

const file = process.argv[2];
const { store } = RecorderStore.open(file, { now: 1_000 });
store.startSession({ now: 1_000, boatId: "hr38", simulated: true, configHash: "crash" });
store.write([], [{ op: "open", key: "p.0", path: "p.0", start: 1_000, reason: "stale" }], 1_000);
let batch = 0;
function next(): void {
  const t = 10_000 + batch * 1000;
  const rows = [];
  for (let k = 0; k < 100; k++) rows.push({ path: "p." + k, t, quality: "valid" as const, value: batch, observedAt: t, receivedAt: t, source: "crash" });
  store.write(rows, [], t);
  process.stdout.write("committed " + batch + "\n");
  batch++;
  setImmediate(next);
}
next();
