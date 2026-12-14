import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { RecorderStore } from "../src/store.ts";

const writer = fileURLToPath(new URL("./fixtures/crash-writer.ts", import.meta.url));

test("killed mid-write: the database opens clean, every batch is whole, and recovery marks the stop", async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "recorder-crash-")), "rec.sqlite");
  const child = spawn(process.execPath, ["--import", "tsx", "--disable-warning=ExperimentalWarning", writer, file], { stdio: ["ignore", "pipe", "pipe"] });
  let committed = -1;
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += String(chunk); });
  const exited = new Promise<void>((resolve) => child.on("exit", () => resolve()));
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("writer did not start: " + stderr)), 30_000);
    child.stdout.on("data", (chunk) => {
      for (const line of String(chunk).split("\n")) {
        const match = /^committed (\d+)/.exec(line);
        if (match) committed = Number(match[1]);
      }
      if (committed >= 40) {
        clearTimeout(timer);
        child.kill("SIGKILL");
        resolve();
      }
    });
  });
  await exited;

  const { store, recovery } = RecorderStore.open(file, { now: 999_999_999 });
  try {
    assert.equal(recovery.integrity, "ok");
    assert.equal(recovery.uncleanSessions, 1);
    assert.equal(recovery.closedGaps, 1, "the gap left open by the kill is closed");
    assert.ok(recovery.offlineGap, "the downtime is a gap");
    const perBatch = store.db.prepare("SELECT t_ms, count(*) AS n FROM samples GROUP BY t_ms").all();
    assert.ok(perBatch.length >= 41, "at least every reported commit survived: " + perBatch.length);
    for (const batch of perBatch) assert.equal(Number(batch.n), 100, "batch at " + batch.t_ms + " is whole");
    const heartbeat = store.sessions()[0].heartbeatMs;
    const last = store.lastSampleMs()!;
    assert.equal(heartbeat, last, "heartbeat and samples commit together");
    const gap = store.gaps(0, 1e12).find((g) => g.path === "p.0")!;
    assert.equal(gap.end, heartbeat);
  } finally {
    store.close();
  }
});
