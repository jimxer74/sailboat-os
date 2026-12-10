import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchTimeoutSignal, finishProcess } from "./service.mjs";

test("status finishes by exit code so a timeout signal cannot abort the process", () => {
  const previous = process.exitCode;
  finishProcess(0);
  assert.equal(process.exitCode, 0);
  process.exitCode = previous;
});

test("the health probe timer does not hold the process open", () => {
  let unrefd = false;
  const signal = fetchTimeoutSignal(2000, () => ({
    unref() {
      unrefd = true;
    },
  }));
  assert.equal(signal.aborted, false);
  assert.equal(unrefd, true);
});
