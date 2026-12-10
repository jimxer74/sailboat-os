import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { backoffMs, createSupervisor, rotateLogFile } from "./supervisor.mjs";

test("restart backoff grows from 1s to 30s", () => {
  assert.equal(backoffMs(1), 1000);
  assert.equal(backoffMs(2), 2000);
  assert.equal(backoffMs(3), 4000);
  assert.equal(backoffMs(6), 30_000);
  assert.equal(backoffMs(12), 30_000);
});

test("a crashed child restarts on its own and the other child stays up", () => {
  const procs = [];
  const delays = [];
  const supervisor = createSupervisor({
    specs: [
      { name: "playback", script: "playback.js", cwd: "/tmp", env: {} },
      { name: "signalk", script: "signalk.js", cwd: "/tmp", env: {} },
    ],
    logDir: mkdtempSync(path.join(tmpdir(), "sailboat-logs-")),
    statusPath: path.join(mkdtempSync(path.join(tmpdir(), "sailboat-status-")), "status.json"),
    spawnImpl: () => {
      const listeners = [];
      const proc = {
        pid: procs.length + 1,
        killed: false,
        exitCode: null,
        stdout: { on() {} },
        stderr: { on() {} },
        on(event, fn) {
          if (event === "exit") listeners.push(fn);
        },
        kill() {
          this.killed = true;
        },
        die(code) {
          this.exitCode = code;
          for (const fn of listeners) fn(code, null);
        },
      };
      procs.push(proc);
      return proc;
    },
    schedule(fn, ms) {
      delays.push(ms);
      return { unref() {}, fn };
    },
  });
  supervisor.startAll();
  assert.equal(procs.length, 2);
  const signalk = procs[1];
  procs[0].die(1);
  assert.equal(signalk.killed, false);
  assert.equal(delays[0], 1000);
  assert.equal(supervisor.status().children.playback.restarts, 1);
  assert.equal(supervisor.status().children.signalk.state, "running");
});

test("a log rotates once it passes the size cap", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sailboat-rotate-"));
  const file = path.join(dir, "alarm.log");
  writeFileSync(file, "abcdef");
  assert.equal(rotateLogFile(file, 100), false);
  writeFileSync(file, "x".repeat(20));
  assert.equal(rotateLogFile(file, 10, 2), true);
  assert.equal(readFileSync(`${file}.1`, "utf8").length, 20);
  writeFileSync(file, "y".repeat(20));
  rotateLogFile(file, 10, 2);
  assert.equal(readFileSync(`${file}.1`, "utf8")[0], "y");
  assert.equal(readFileSync(`${file}.2`, "utf8")[0], "x");
});
