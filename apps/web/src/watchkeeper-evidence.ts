import { evaluateAis, type AisLimits, type AisTrack } from "./ais";

export type Origin = "simulated" | "observed";

export type OwnObservation = {
  latitude: number | null;
  longitude: number | null;
  cogRad: number | null;
  sogMps: number | null;
  headingRad: number | null;
  observedAtMs: number | null;
};

export type WindObservation = {
  speedTrueMps: number | null;
  angleTrueWaterRad: number | null;
  observedAtMs: number | null;
};

export type ContactObservation = {
  id: string;
  name: string | null;
  mmsi: string | null;
  latitude: number | null;
  longitude: number | null;
  cogRad: number | null;
  sogMps: number | null;
  observedAtMs: number;
};

export type EvidenceInstant = {
  nowMs: number;
  aisLimits: AisLimits;
  ownFixMaxAgeMs: number;
  own: OwnObservation;
  wind: WindObservation | null;
  contacts: ContactObservation[];
};

export type EvidenceFixture = {
  schema: 1;
  origin: Origin;
  id: string;
  instants: EvidenceInstant[];
};

export type GapCode =
  | "own-fix-missing"
  | "own-fix-stale"
  | "own-motion-missing"
  | "heading-missing"
  | "wind-missing"
  | "contact-dropped"
  | "contact-stale"
  | "contact-position-missing"
  | "contact-motion-missing";

export type Gap = { code: GapCode; subject: string };

export type ReplayInstant = {
  nowMs: number;
  tracks: AisTrack[];
  gaps: Gap[];
};

export type Replay = {
  schema: 1;
  origin: Origin;
  id: string;
  instants: ReplayInstant[];
};

const ORIGINS = new Set<Origin>(["simulated", "observed"]);

export function replay(fixture: EvidenceFixture): Replay {
  if (fixture.schema !== 1 || !ORIGINS.has(fixture.origin)) {
    throw new Error("Watchkeeper fixture needs schema 1 and origin simulated or observed");
  }
  return {
    schema: 1,
    origin: fixture.origin,
    id: fixture.id,
    instants: fixture.instants.map(replayInstant),
  };
}

function replayInstant(instant: EvidenceInstant): ReplayInstant {
  const { nowMs, own, wind, contacts, aisLimits, ownFixMaxAgeMs } = instant;
  const tracks = evaluateAis(
    contacts.map((contact) => ({
      id: contact.id,
      name: contact.name ?? undefined,
      mmsi: contact.mmsi ?? undefined,
      latitude: contact.latitude ?? undefined,
      longitude: contact.longitude ?? undefined,
      cogRad: contact.cogRad ?? undefined,
      sogMps: contact.sogMps ?? undefined,
      updatedAt: contact.observedAtMs,
    })),
    {
      latitude: own.latitude ?? undefined,
      longitude: own.longitude ?? undefined,
      cogRad: own.cogRad ?? undefined,
      sogMps: own.sogMps ?? undefined,
      fixAt: own.observedAtMs ?? undefined,
    },
    aisLimits,
    nowMs,
    ownFixMaxAgeMs,
  );
  return { nowMs, tracks, gaps: gapsFor(instant) };
}

function gapsFor(instant: EvidenceInstant): Gap[] {
  const gaps: Gap[] = [];
  const { own, wind, nowMs, ownFixMaxAgeMs, aisLimits } = instant;
  const fixPresent = own.latitude != null && own.longitude != null && own.observedAtMs != null;
  if (!fixPresent) gaps.push({ code: "own-fix-missing", subject: "own" });
  else if (nowMs - own.observedAtMs! > ownFixMaxAgeMs) gaps.push({ code: "own-fix-stale", subject: "own" });
  else if (own.cogRad == null || own.sogMps == null) gaps.push({ code: "own-motion-missing", subject: "own" });
  if (own.headingRad == null) gaps.push({ code: "heading-missing", subject: "own" });
  if (wind == null || wind.speedTrueMps == null || wind.angleTrueWaterRad == null || wind.observedAtMs == null) {
    gaps.push({ code: "wind-missing", subject: "wind" });
  }
  for (const contact of instant.contacts) {
    const ageS = (nowMs - contact.observedAtMs) / 1000;
    if (ageS >= aisLimits.dropAfterS) {
      gaps.push({ code: "contact-dropped", subject: contact.id });
      continue;
    }
    if (ageS >= aisLimits.staleAfterS) {
      gaps.push({ code: "contact-stale", subject: contact.id });
      continue;
    }
    if (contact.latitude == null || contact.longitude == null) {
      gaps.push({ code: "contact-position-missing", subject: contact.id });
      continue;
    }
    if (contact.cogRad == null || contact.sogMps == null) {
      gaps.push({ code: "contact-motion-missing", subject: contact.id });
    }
  }
  return gaps;
}
