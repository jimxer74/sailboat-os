import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compactNotifications, LocalNotifier, NtfyNotifier, QueueingNotifier } from "../src/notifiers.ts";
import type { AlarmId } from "../src/engine.ts";
import type { Notification } from "../src/runner.ts";

function note(message: string, id: AlarmId = "bilge-float", at = new Date().toISOString()): Notification {
  return { kind: "raised", id, severity: "alarm", message, at };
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
  await queued.send(note("one", "bilge-float"));
  await queued.send(note("two", "house-soc"));
  assert.deepEqual(delivered, []);
  assert.deepEqual(
    (await queued.pending()).map((item) => item.message),
    ["one", "two"],
  );
  online = true;
  await queued.send(note("three", "starter-voltage"));
  assert.deepEqual(delivered, ["one", "two", "three"]);
  assert.equal((await queued.pending()).length, 0);
  await rm(directory, { recursive: true, force: true });
});

test("a reconnect drops expired alarms and keeps one copy of each", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sailboat-queue-"));
  const queuePath = join(directory, "queue.jsonl");
  const now = Date.parse("2026-12-10T09:00:00.000Z");
  const delivered: string[] = [];
  let online = false;
  const inner = new NtfyNotifier("http://ntfy.example/sailboat", async (_url, init) => {
    if (!online) return { ok: false, status: 503 };
    delivered.push(init.body);
    return { ok: true, status: 200 };
  });
  const queued = new QueueingNotifier(inner, queuePath, { maxAgeMs: 30_000, now: () => now });
  const stale = new Date(now - 60_000).toISOString();
  const fresh = new Date(now - 5_000).toISOString();
  for (let i = 0; i < 60; i += 1) {
    await queued.send(note(`old-${i}`, i % 2 === 0 ? "bilge-float" : "house-soc", stale));
  }
  await queued.send(note("bilge-old", "bilge-float", fresh));
  await queued.send(note("bilge-new", "bilge-float", new Date(now - 1_000).toISOString()));
  await queued.send(note("soc", "house-soc", fresh));
  assert.equal(delivered.length, 0);
  assert.deepEqual(
    (await queued.pending()).map((item) => item.message),
    ["bilge-new", "soc"],
  );
  online = true;
  await queued.send(note("data", "data-lost", new Date(now).toISOString()));
  assert.deepEqual(delivered, ["bilge-new", "soc", "data"]);
  await rm(directory, { recursive: true, force: true });
});

test("compactNotifications expires and collapses", () => {
  const now = Date.parse("2026-12-10T09:00:00.000Z");
  const kept = compactNotifications(
    [
      note("old", "bilge-float", new Date(now - 120_000).toISOString()),
      note("first", "house-soc", new Date(now - 2_000).toISOString()),
      note("second", "house-soc", new Date(now - 1_000).toISOString()),
    ],
    now,
    30_000,
  );
  assert.deepEqual(kept.map((item) => item.message), ["second"]);
});
