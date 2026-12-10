import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import { NOT_AVAILABLE, captureSnapshot, createLogbook, formatHelsinki, type EntryInput } from "../src/logbook.ts";
import { LocalNotifier } from "../src/notifiers.ts";
import { AlarmRunner } from "../src/runner.ts";
import { createApp } from "../src/server.ts";

const config = parseBoatConfig(
  JSON.parse(readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8")),
);

const at = new Date("2026-12-10T12:00:00.000Z");

function reading(value: unknown) {
  return { value, receivedAt: at.getTime() };
}

function fullReadings(engine: unknown = "started") {
  const paths = config.signalk.paths;
  return {
    [paths.position]: reading({ latitude: 38.95, longitude: 20.75 }),
    [paths.cog]: reading(Math.PI / 2),
    [paths.sog]: reading(1),
    [paths.heading]: reading(Math.PI),
    [paths.depth]: reading(6.5),
    [paths.awa]: reading(-Math.PI / 4),
    [paths.aws]: reading(5),
    [paths.twaGround]: reading(Math.PI / 6),
    [paths.tws]: reading(4),
    [paths.houseSoc]: reading(0.82),
    "electrical.batteries.house.voltage": reading(13.2),
    "propulsion.main.state": reading(engine),
  };
}

const routine: EntryInput = {
  kind: "routine",
  event: null,
  skipper: { seaState: "moderate", visibility: "good", sails: "1 reef", remarks: "Night watch" },
};

test("Helsinki local time follows winter and summer offsets", () => {
  assert.equal(formatHelsinki(new Date("2026-12-10T12:00:00.000Z")), "2026-12-10 14:00:00 +02:00");
  assert.equal(formatHelsinki(new Date("2026-07-10T12:00:00.000Z")), "2026-07-10 15:00:00 +03:00");
});

test("a snapshot copies Signal K values and stores the rest as not available", () => {
  const snapshot = captureSnapshot(config, fullReadings(), at);
  assert.equal(snapshot.timeUtc, "2026-12-10T12:00:00.000Z");
  assert.equal(snapshot.timeLocal, "2026-12-10 14:00:00 +02:00");
  assert.deepEqual(snapshot.position, { latitude: 38.95, longitude: 20.75 });
  assert.equal(snapshot.cogDeg, 90);
  assert.equal(snapshot.sogKn, 1.94);
  assert.equal(snapshot.headingDeg, 180);
  assert.equal(snapshot.depthM, 6.5);
  assert.equal(snapshot.apparentWindDeg, -45);
  assert.equal(snapshot.apparentWindKn, 9.72);
  assert.equal(snapshot.trueWindDeg, 30);
  assert.equal(snapshot.trueWindKn, 7.78);
  assert.equal(snapshot.batterySocPercent, 82);
  assert.equal(snapshot.batteryVoltageV, 13.2);
  assert.equal(snapshot.engineState, "started");

  const quiet = captureSnapshot(config, {}, at);
  assert.equal(quiet.position, NOT_AVAILABLE);
  assert.equal(quiet.cogDeg, NOT_AVAILABLE);
  assert.equal(quiet.sogKn, NOT_AVAILABLE);
  assert.equal(quiet.headingDeg, NOT_AVAILABLE);
  assert.equal(quiet.depthM, NOT_AVAILABLE);
  assert.equal(quiet.apparentWindDeg, NOT_AVAILABLE);
  assert.equal(quiet.apparentWindKn, NOT_AVAILABLE);
  assert.equal(quiet.trueWindDeg, NOT_AVAILABLE);
  assert.equal(quiet.trueWindKn, NOT_AVAILABLE);
  assert.equal(quiet.batterySocPercent, NOT_AVAILABLE);
  assert.equal(quiet.batteryVoltageV, NOT_AVAILABLE);
  assert.equal(quiet.engineState, NOT_AVAILABLE);
});

test("house current is kept and missing Renogy currents stay not available", () => {
  const snapshot = captureSnapshot(
    config,
    {
      "electrical.batteries.house.current": reading(4.25),
      "electrical.batteries.renogy1.current": reading(-1.5),
    },
    at,
  );
  assert.equal(snapshot.batteryCurrentA, 4.25);
  assert.equal(snapshot.batteryCurrents.find((battery) => battery.id === "renogy1")?.currentA, -1.5);
  for (const id of ["renogy2", "renogy3", "renogy4"]) {
    assert.equal(snapshot.batteryCurrents.find((battery) => battery.id === id)?.currentA, NOT_AVAILABLE);
  }
  assert.equal(captureSnapshot(config, {}, at).batteryCurrentA, NOT_AVAILABLE);
});

test("an older log entry without current fields exports them as not available", () => {
  const dir = mkdtempSync(join(tmpdir(), "sailboat-logbook-"));
  const file = join(dir, "entries.jsonl");
  writeFileSync(
    file,
    `${JSON.stringify({
      v: 1,
      op: "create",
      id: "55555555-5555-4555-8555-555555555555",
      createdAt: "2026-12-10T12:00:00.000Z",
      kind: "routine",
      event: null,
      skipper: { seaState: null, visibility: null, sails: null, remarks: "old" },
      snapshot: {
        timeUtc: "2026-12-10T12:00:00.000Z",
        timeLocal: "2026-12-10 14:00:00 +02:00",
        position: NOT_AVAILABLE,
        cogDeg: 90,
        sogKn: NOT_AVAILABLE,
        headingDeg: NOT_AVAILABLE,
        depthM: NOT_AVAILABLE,
        apparentWindDeg: NOT_AVAILABLE,
        apparentWindKn: NOT_AVAILABLE,
        trueWindDeg: NOT_AVAILABLE,
        trueWindKn: NOT_AVAILABLE,
        batterySocPercent: 78,
        batteryVoltageV: 13.2,
        engineState: NOT_AVAILABLE,
      },
    })}\n`,
  );
  const book = createLogbook(file);
  const entry = book.list()[0];
  assert.equal(entry?.snapshot.batteryCurrentA, NOT_AVAILABLE);
  assert.deepEqual(entry?.snapshot.batteryCurrents, []);
  assert.equal(entry?.snapshot.cogDeg, 90);
  const csv = book.csv([{ id: "renogy1" }, { id: "renogy2" }, { id: "renogy3" }, { id: "renogy4" }]);
  assert.match(csv, /houseCurrentA,renogy1CurrentA,renogy2CurrentA,renogy3CurrentA,renogy4CurrentA/);
  assert.match(csv, /not available,not available,not available,not available,not available\r\n/);
});

test("true wind and engine state are not guessed", () => {
  const paths = config.signalk.paths;
  const snapshot = captureSnapshot(
    config,
    {
      [paths.awa]: reading(-0.2),
      [paths.aws]: reading(3),
      "propulsion.main.revolutions": reading(25),
    },
    at,
  );
  assert.equal(snapshot.apparentWindDeg, -11.5);
  assert.equal(snapshot.trueWindDeg, NOT_AVAILABLE);
  assert.equal(snapshot.trueWindKn, NOT_AVAILABLE);
  assert.equal(snapshot.engineState, NOT_AVAILABLE);
});

test("entries stay append-only across a restart and export to CSV", () => {
  const dir = mkdtempSync(join(tmpdir(), "sailboat-logbook-"));
  const file = join(dir, "entries.jsonl");
  let clock = new Date("2026-12-10T12:00:00.000Z");
  const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
  const book = createLogbook(file, { now: () => clock, id: () => ids.shift() ?? "33333333-3333-4333-8333-333333333333" });

  const first = book.create(routine, captureSnapshot(config, fullReadings(), clock));
  clock = new Date("2026-12-10T13:00:00.000Z");
  const second = book.create(
    { kind: "note", event: null, skipper: { seaState: null, visibility: null, sails: null, remarks: 'Quote, "and" comma' } },
    captureSnapshot(config, {}, clock),
  );
  assert.equal(book.list()[0]?.id, second.id);
  assert.equal(book.list()[1]?.id, first.id);

  clock = new Date("2026-12-10T18:30:00.000Z");
  const edited = book.edit(first.id, {
    kind: "event",
    event: "anchored",
    skipper: { seaState: "calm", visibility: "fog", sails: null, remarks: "Corrected after the watch" },
  });
  assert.ok(edited);
  assert.equal(edited.snapshot.cogDeg, 90);
  assert.equal(edited.snapshot.engineState, "started");
  assert.equal(edited.kind, "event");
  assert.equal(edited.event, "anchored");
  assert.equal(edited.skipper.remarks, "Corrected after the watch");
  assert.equal(edited.original.kind, "routine");
  assert.equal(edited.original.skipper.remarks, "Night watch");
  assert.equal(edited.original.skipper.sails, "1 reef");
  assert.deepEqual(edited.edits, [
    {
      at: "2026-12-10T18:30:00.000Z",
      kind: "event",
      event: "anchored",
      skipper: edited.skipper,
    },
  ]);

  const lines = readFileSync(file, "utf8").trim().split("\n");
  assert.equal(lines.length, 3);
  const originalLine = JSON.parse(lines[0] ?? "{}") as { op: string; skipper: { remarks: string }; snapshot: { cogDeg: number } };
  assert.equal(originalLine.op, "create");
  assert.equal(originalLine.skipper.remarks, "Night watch");
  assert.equal(originalLine.snapshot.cogDeg, 90);
  assert.equal(JSON.parse(lines[2] ?? "{}").op, "edit");

  const reopened = createLogbook(file);
  const restored = reopened.get(first.id);
  assert.equal(restored?.skipper.remarks, "Corrected after the watch");
  assert.equal(restored?.original.skipper.remarks, "Night watch");
  assert.equal(restored?.snapshot.batterySocPercent, 82);
  assert.equal(reopened.list().length, 2);

  const csv = reopened.csv();
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /Night watch/);
  assert.match(csv, /Corrected after the watch/);
  assert.match(csv, /not available/);
  assert.match(csv, /"Quote, ""and"" comma"/);
  assert.match(csv, /2026-12-10T18:30:00.000Z/);
  const dataLines = csv.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(dataLines.length, 3);
  assert.ok(dataLines[1]?.includes(first.id));
  assert.ok(dataLines[2]?.includes(second.id));
});

test("a torn line does not drop earlier entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "sailboat-logbook-"));
  const file = join(dir, "entries.jsonl");
  const book = createLogbook(file, { id: () => "44444444-4444-4444-8444-444444444444" });
  book.create(routine, captureSnapshot(config, fullReadings(), at));
  appendFileSync(file, "{\"op\":\"create\",\"v\":1,\n");
  const reopened = createLogbook(file);
  assert.equal(reopened.list().length, 1);
  assert.equal(reopened.list()[0]?.original.skipper.remarks, "Night watch");
});

test("the HTTP log keeps the snapshot from the moment of the tap", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sailboat-logbook-"));
  const local = new LocalNotifier();
  const runner = new AlarmRunner(config, (notification) => {
    void local.send(notification);
  });
  const server = createApp({
    config,
    runner,
    local,
    simulated: true,
    signalkConnected: () => true,
    logbook: createLogbook(join(dir, "entries.jsonl")),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    runner.ingest({ now: at.getTime(), streamReceivedAt: at.getTime(), readings: fullReadings() });
    const inboxBeforeCreate = local.inbox.length;
    const created = await fetch(`${base}/api/logbook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "routine", seaState: "calm", remarks: "One tap" }),
    });
    assert.equal(created.status, 201);
    const entry = await created.json();
    assert.equal(entry.snapshot.cogDeg, 90);
    assert.equal(entry.snapshot.batterySocPercent, 82);
    assert.equal(entry.snapshot.engineState, "started");
    assert.equal(entry.skipper.remarks, "One tap");
    assert.equal(entry.skipper.seaState, "calm");
    assert.equal(local.inbox.length, inboxBeforeCreate);

    runner.ingest({ now: at.getTime() + 1000, streamReceivedAt: at.getTime() + 1000, readings: {} });
    const inboxBeforeEdit = local.inbox.length;
    const edited = await fetch(`${base}/api/logbook/${entry.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "event", event: "departure", remarks: "Left the bay" }),
    });
    assert.equal(edited.status, 200);
    const next = await edited.json();
    assert.equal(next.snapshot.cogDeg, 90);
    assert.equal(next.snapshot.engineState, "started");
    assert.equal(next.original.skipper.remarks, "One tap");
    assert.equal(next.skipper.remarks, "Left the bay");
    assert.equal(next.event, "departure");
    assert.equal(local.inbox.length, inboxBeforeEdit);

    const rejected = await fetch(`${base}/api/logbook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "event" }),
    });
    assert.equal(rejected.status, 400);

    const csv = await fetch(`${base}/api/logbook.csv`);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type") ?? "", /text\/csv/);
    const text = await csv.text();
    assert.match(text, /One tap/);
    assert.match(text, /Left the bay/);
    assert.match(text, /started/);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
