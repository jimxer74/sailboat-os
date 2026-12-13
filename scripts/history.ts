import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, writeFileSync, createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { setInterval } from "node:timers/promises";
import { loadBoatConfig } from "@sailboat/boat-config";
import { History, replay, sampler, type Frame } from "../services/alarm-engine/src/history.js";
import { maxReadingAgeMs } from "../services/alarm-engine/src/sensors.js";
import { SignalKClient } from "../services/alarm-engine/src/signalk.js";

const [action, argument] = process.argv.slice(2);
const dir = resolve("data/history");
const file = resolve(dir, "bench.sqlite");
const config = loadBoatConfig("packages/boat-config/boats/hr38.json");

async function record() {
  const seconds = Number(argument ?? 60);
  if (!Number.isSafeInteger(seconds) || seconds < 1) throw new Error("Provide a positive whole number of seconds");
  const alarm = process.env.ALARM_PORT ?? "8787";
  const response = await fetch(`http://127.0.0.1:${alarm}/api/health`, { signal: AbortSignal.timeout(5000) });
  const health = await response.json();
  if (!response.ok || health.simulated !== true || health.boatId !== config.boat.id) {
    throw new Error("Expected the simulated HR38 alarm service");
  }
  const host = "127.0.0.1:" + (process.env.SIGNALK_PORT ?? "3000");
  const client = new SignalKClient({
    httpBase: "http://" + host,
    wsUrl: "ws://" + host + "/signalk/v1/stream?subscribe=self",
    maxAgeMs: path => maxReadingAgeMs(config, path),
    onUpdate() {},
  });
  mkdirSync(dir, { recursive: true });
  const history = new History(file, Number(process.env.HISTORY_MAX_SAMPLES ?? 86_400));
  const session = randomUUID();
  const sample = sampler(config, session, true);
  console.log(`Recording simulated HR38 session ${session} into ${file}`);
  let count = 0;
  let disconnected = 0;
  try {
    client.start();
    for await (const _ of setInterval(1000)) {
      const frame = sample(client.snapshot(), Date.now());
      history.append(frame);
      if (!frame.connected) disconnected++;
      if (++count >= seconds) break;
    }
    console.log(`${count} samples written, ${disconnected} disconnected`);
    if (client.snapshot().streamReceivedAt == null) throw new Error("No stream updates arrived during this recording");
  } finally {
    client.stop();
    history.close();
  }
}

async function* exportedFrames(path: string) {
  const file = createReadStream(path, "utf8");
  const lines = createInterface({ input: file, crlfDelay: Infinity });
  try {
    for await (const line of lines) yield JSON.parse(line) as Frame;
  } finally {
    file.destroy();
  }
}

async function inspect() {
  if (action === "replay" && argument?.endsWith(".jsonl")) {
    await report(argument, exportedFrames(argument));
    return;
  }
  const history = new History(file, undefined, true);
  try {
    if (action === "list") {
      console.table(history.sessions().map(row => ({
        session: row.session, start: new Date(Number(row.startMs)).toISOString(),
        samples: row.samples, disconnected: row.disconnected,
      })));
      return;
    }
    const session = argument ?? history.latest();
    const frames = history.frames(session);
    if (action === "export") {
      const first = frames.next();
      if (first.done) throw new Error("Empty recording");
      const output = resolve(dir, "export-" + randomUUID() + ".jsonl");
      const fd = openSync(output, "wx");
      try {
        writeFileSync(fd, JSON.stringify(first.value) + "\n");
        for (const frame of frames) writeFileSync(fd, JSON.stringify(frame) + "\n");
      } finally {
        closeSync(fd);
      }
      console.log(output);
      return;
    }
    await report(session, frames);
  } finally {
    history.close();
  }
}

async function report(session: string, frames: Iterable<Frame> | AsyncIterable<Frame>) {
    console.log(`Offline replay of ${session} | sampled rules only | anchor and wind-range rules excluded`);
    let last = "";
    let count = 0;
    for await (const event of replay(config, frames)) {
      const alarms = event.alarms.map(a => a.id + "/" + a.severity).join(", ");
      const state = [event.simulated ? "simulated" : "unmarked", event.connected ? "connected" : "disconnected",
        alarms || "no sampled alarms"].join(" | ");
      if (last !== state || event.gapMs || event.clockReversed) {
        console.log(new Date(event.at).toISOString(), state, event.gapMs ? `gap ${event.gapMs} ms` : "",
          event.clockReversed ? "clock reversed" : "");
      }
      last = state;
      count++;
    }
    if (!count) throw new Error("No samples in recording");
    console.log(`${count} retained samples replayed`);
}

try {
  if (action === "record") await record();
  else if (action === "replay" || action === "export" || action === "list") await inspect();
  else throw new Error("Usage: npm run history -- record [seconds] | list | replay [session or file.jsonl] | export [session]");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
