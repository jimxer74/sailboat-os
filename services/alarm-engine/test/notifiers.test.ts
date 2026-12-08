import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LocalNotifier, NtfyNotifier, QueueingNotifier } from "../src/notifiers.ts";
import type { Notification } from "../src/runner.ts";

function note(message: string): Notification {
  return { kind: "raised", id: "bilge-float", severity: "alarm", message, at: "2026-06-21T09:00:00.000Z" };
}

test("local notifier keeps the newest events", async () => {
  const local = new LocalNotifier(2);
  await local.send(note("one"));
  await local.send(note("two"));
  await local.send(note("three"));
  assert.deepEqual(
    local.inbox.map((item) => item.message),
    ["three", "two"],
  );
});

test("ntfy delivery is queued while offline and flushed in order", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sailboat-queue-"));
  const queuePath = join(directory, "queue.jsonl");
  let online = false;
  const delivered: string[] = [];
  const inner = new NtfyNotifier("http://ntfy.example/sailboat", async (_url, init) => {
    if (!online) return { ok: false, status: 503 };
    delivered.push(init.body);
    return { ok: true, status: 200 };
  });
  const queued = new QueueingNotifier(inner, queuePath);
  await queued.send(note("one"));
  await queued.send(note("two"));
  assert.deepEqual(delivered, []);
  assert.deepEqual(
    (await queued.pending()).map((item) => item.message),
    ["one", "two"],
  );
  online = true;
  await queued.send(note("three"));
  assert.deepEqual(delivered, ["one", "two", "three"]);
  assert.equal((await queued.pending()).length, 0);
  await rm(directory, { recursive: true, force: true });
});
