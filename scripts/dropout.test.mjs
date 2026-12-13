import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { createSupervisor } from "./supervisor.mjs";

const sleeper = path.join(path.dirname(fileURLToPath(import.meta.url)), "dropout-sleeper.mjs");

test("killing one child restarts it and leaves its sibling running", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "sailboat-dropout-"));
  const supervisor = createSupervisor({
    specs: [
      { name: "stay", script: sleeper, cwd: directory, env: {} },
      { name: "die", script: sleeper, cwd: directory, env: {} },
    ],
    logDir: path.join(directory, "logs"),
    statusPath: path.join(directory, "status.json"),
  });
  t.after(async () => {
    supervisor.stopAll();
    // Windows holds the working directory until both children have exited.
    await waitFor(() => Object.values(supervisor.status().children).every(child => child.pid === null));
    await rm(directory, { recursive: true, force: true, maxRetries: 3 });
  });
  supervisor.startAll();
  const first = await waitFor(() => {
    const status = supervisor.status();
    const stay = status.children.stay?.pid;
    const die = status.children.die?.pid;
    return stay && die ? { stay, die } : null;
  });
  process.kill(first.die, "SIGTERM");
  const again = await waitFor(() => {
    const child = supervisor.status().children.die;
    if (!child?.pid || child.pid === first.die) return null;
    return child;
  });
  assert.equal(supervisor.status().children.stay.pid, first.stay);
  assert.ok(again.restarts >= 1);
});

async function waitFor(read) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const value = read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("timed out waiting for the supervisor");
}
