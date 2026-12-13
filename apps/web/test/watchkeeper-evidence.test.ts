import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_AIS_LIMITS, evaluateAis } from "../src/ais.ts";
import { replay, type EvidenceFixture, type EvidenceInstant, type Replay } from "../src/watchkeeper-evidence.ts";
import { contactsAt, LOG_EPOCH_MS, sampleAt } from "../../../services/fake-boat/src/scenario.ts";

const LABELS = ["Aegean Star", "Blue Heron", "Olympic", "Katerina", "244123456"];

function anchorageInstant(t: number): EvidenceInstant {
  const sample = sampleAt(t);
  const nowMs = LOG_EPOCH_MS + t * 1000;
  return {
    nowMs,
    aisLimits: { ...DEFAULT_AIS_LIMITS },
    ownFixMaxAgeMs: 15_000,
    own: {
      latitude: sample.latitude,
      longitude: sample.longitude,
      cogRad: sample.cogRad,
      sogMps: sample.sogMps,
      headingRad: sample.headingRad,
      observedAtMs: nowMs,
    },
    wind: {
      speedTrueMps: sample.twsMps,
      angleTrueWaterRad: sample.twaRad,
      observedAtMs: nowMs,
    },
    contacts: contactsAt(t).map((contact) => ({ ...contact, observedAtMs: nowMs })),
  };
}

function anchorage(): EvidenceFixture {
  return { schema: 1, origin: "simulated", id: "anchorage", instants: [anchorageInstant(0), anchorageInstant(10)] };
}

function ownAt(nowMs: number, patch: Partial<EvidenceInstant["own"]> = {}): EvidenceInstant["own"] {
  return {
    latitude: 38.933,
    longitude: 20.74,
    cogRad: 0,
    sogMps: 0.2,
    headingRad: 0.1,
    observedAtMs: nowMs,
    ...patch,
  };
}

function windAt(nowMs: number): NonNullable<EvidenceInstant["wind"]> {
  return { speedTrueMps: 5, angleTrueWaterRad: 0.2, observedAtMs: nowMs };
}

function contact(id: string, nowMs: number, patch: Partial<EvidenceInstant["contacts"][number]> = {}): EvidenceInstant["contacts"][number] {
  return {
    id,
    name: id,
    mmsi: null,
    latitude: 38.94,
    longitude: 20.75,
    cogRad: 1,
    sogMps: 2,
    observedAtMs: nowMs,
    ...patch,
  };
}

function gapFixture(): EvidenceFixture {
  const nowMs = LOG_EPOCH_MS;
  const limits = { ...DEFAULT_AIS_LIMITS };
  const base = { aisLimits: limits, ownFixMaxAgeMs: 15_000 };
  return {
    schema: 1,
    origin: "simulated",
    id: "gaps",
    instants: [
      {
        ...base,
        nowMs,
        own: ownAt(nowMs - 20_000, { headingRad: null }),
        wind: null,
        contacts: [
          contact("contact-a", nowMs - 700_000),
          contact("contact-b", nowMs - 200_000),
          contact("contact-c", nowMs, { latitude: null }),
        ],
      },
      {
        ...base,
        nowMs,
        own: ownAt(nowMs, { sogMps: null }),
        wind: windAt(nowMs),
        contacts: [contact("contact-d", nowMs, { cogRad: null })],
      },
      {
        ...base,
        nowMs,
        own: ownAt(nowMs, { latitude: null }),
        wind: windAt(nowMs),
        contacts: [],
      },
    ],
  };
}

function keysOf(value: unknown, found: string[] = []): string[] {
  if (!value || typeof value !== "object") return found;
  for (const [key, child] of Object.entries(value)) {
    found.push(key);
    keysOf(child, found);
  }
  return found;
}

const forbidden = /command|acknowledge|threshold|cpaWarnNm|cpaAlarmNm|tcpaWarnS|tcpaAlarmS|staleAfterS|dropAfterS/i;

test("replaying the anchorage fixture twice is identical", () => {
  const fixture = anchorage();
  assert.deepEqual(replay(fixture), replay(fixture));
});

test("the anchorage slice keeps five fresh contacts and reports no coverage gaps", () => {
  const result = replay(anchorage());
  assert.equal(result.instants.length, 2);
  for (const instant of result.instants) {
    assert.equal(instant.tracks.length, 5);
    assert.deepEqual(instant.tracks.map((track) => track.label), LABELS);
    assert.deepEqual(instant.gaps, []);
    assert.ok(instant.tracks.every((track) => track.stale === false));
  }
  const first = anchorageInstant(0);
  assert.deepEqual(result.instants[0].tracks, evaluateAis(
    first.contacts.map((item) => ({
      id: item.id,
      name: item.name ?? undefined,
      mmsi: item.mmsi ?? undefined,
      latitude: item.latitude ?? undefined,
      longitude: item.longitude ?? undefined,
      cogRad: item.cogRad ?? undefined,
      sogMps: item.sogMps ?? undefined,
      updatedAt: item.observedAtMs,
    })),
    {
      latitude: first.own.latitude ?? undefined,
      longitude: first.own.longitude ?? undefined,
      cogRad: first.own.cogRad ?? undefined,
      sogMps: first.own.sogMps ?? undefined,
      fixAt: first.own.observedAtMs ?? undefined,
    },
    first.aisLimits,
    first.nowMs,
    first.ownFixMaxAgeMs,
  ));
});

test("the gap slice lists each missing input once, in fixture order", () => {
  const [stale, motion, missing] = replay(gapFixture()).instants;
  assert.deepEqual(stale.gaps, [
    { code: "own-fix-stale", subject: "own" },
    { code: "heading-missing", subject: "own" },
    { code: "wind-missing", subject: "wind" },
    { code: "contact-dropped", subject: "contact-a" },
    { code: "contact-stale", subject: "contact-b" },
    { code: "contact-position-missing", subject: "contact-c" },
  ]);
  assert.deepEqual(stale.tracks.map((track) => track.id), ["contact-b", "contact-c"]);
  assert.equal(stale.tracks[0].stale, true);
  assert.equal(stale.tracks[0].approach, "none");
  assert.deepEqual(motion.gaps, [
    { code: "own-motion-missing", subject: "own" },
    { code: "contact-motion-missing", subject: "contact-d" },
  ]);
  assert.deepEqual(missing.gaps, [{ code: "own-fix-missing", subject: "own" }]);
});

test("an observed copy stays distinct from the simulated replay", () => {
  const simulated = replay(anchorage());
  const observed = replay({ ...anchorage(), origin: "observed", instants: [anchorageInstant(0)] });
  assert.notDeepEqual(observed, simulated);
  assert.equal(observed.origin, "observed");
  assert.equal(simulated.origin, "simulated");
  assert.deepEqual(observed.instants[0].tracks, simulated.instants[0].tracks);
  assert.deepEqual(observed.instants[0].gaps, simulated.instants[0].gaps);
});

test("a fixture without schema 1 or a known origin is rejected before evaluation", () => {
  const fixture = anchorage();
  assert.throws(() => replay({ ...fixture, schema: 2 as 1 }), /schema 1/);
  assert.throws(() => replay({ ...fixture, origin: "estimated" as "simulated" }), /origin/);
  const { origin: _origin, ...omitted } = fixture;
  assert.throws(() => replay(omitted as EvidenceFixture), /origin/);
});

test("replay output has no command, acknowledgement, or alarm-threshold keys", () => {
  const results: Replay[] = [replay(anchorage()), replay(gapFixture())];
  for (const result of results) {
    const keys = keysOf(result);
    assert.equal(keys.filter((key) => forbidden.test(key)).join(","), "");
  }
});
