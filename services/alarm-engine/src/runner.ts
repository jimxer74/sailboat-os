import type { BoatConfig } from "@sailboat/boat-config";
import { DEFAULT_AWA_CONFIG, type AwaConfig } from "./awa-config.js";
import {
  describeAnchor,
  evaluate,
  latestBoatDataAt,
  readingTime,
  stepAwa,
  severityRank,
  type ActiveAlarm,
  type AlarmId,
  type AnchorStatus,
  type AnchorWatch,
  type AwaLatch,
  type Reading,
  type Severity,
  type World,
} from "./engine.js";
import { asNumber } from "./values.js";

export type Notification = {
  kind: "raised" | "cleared";
  id: AlarmId;
  severity: Severity;
  message: string;
  at: string;
};

export type AlarmView = ActiveAlarm & { acknowledged: boolean };

type Episode = { startedAt: number; severity: Severity };
type Ack = { episodeStartedAt: number; severity: Severity };

const TITLES: Record<AlarmId, string> = {
  "anchor-drag": "Anchor drag",
  "stale-gps": "Stale GPS",
  "stale-data": "Stale data",
  "data-lost": "Boat data lost",
  "house-soc": "House battery",
  "starter-voltage": "Starter battery",
  "bilge-float": "Bilge float",
  "awa-range": "Apparent wind",
};

/**
 * Turns pure evaluations into episodes.
 * A raise notifies once. An acknowledge holds until the episode ends or the
 * severity steps up. A clear, then a new raise, notifies again.
 */
export class AlarmRunner {
  private active: ActiveAlarm[] = [];
  private episodes = new Map<AlarmId, Episode>();
  private acks = new Map<AlarmId, Ack>();
  private anchor: AnchorWatch | null = null;
  private awa: AwaConfig = DEFAULT_AWA_CONFIG;
  private awaLatch: AwaLatch = { outsideSince: null, alarming: false };
  private world: Omit<World, "anchor"> | null = null;
  private firstStreamAt: number | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly config: BoatConfig,
    private readonly notify: (notification: Notification) => void,
  ) {}

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setAnchor(anchor: AnchorWatch): void {
    this.anchor = anchor;
    this.recompute();
  }

  clearAnchor(): void {
    this.anchor = null;
    this.recompute();
  }

  get anchorWatch(): AnchorWatch | null {
    return this.anchor;
  }

  setAwa(config: AwaConfig): void {
    this.awa = config;
    this.awaLatch = { outsideSince: null, alarming: false };
    this.recompute();
  }

  get awaConfig(): AwaConfig {
    return this.awa;
  }

  /** Latest Signal K values. The logbook reads this and does not feed alarms. */
  readings(): Partial<Record<string, Reading>> {
    return this.world?.readings ?? {};
  }

  feedAgeMs(now: number): number | null {
    const readings = this.world?.readings ?? {};
    const last = latestBoatDataAt(readings);
    if (last == null) return null;
    return Math.max(0, now - last);
  }

  ingest(world: Omit<World, "anchor">): void {
    this.firstStreamAt ??= world.streamReceivedAt;
    this.world = world;
    this.recompute();
  }

  acknowledge(id: AlarmId): boolean {
    const current = this.active.find((alarm) => alarm.id === id);
    const episode = this.episodes.get(id);
    if (!current || !episode) return false;
    this.acks.set(id, { episodeStartedAt: episode.startedAt, severity: current.severity });
    this.emit();
    return true;
  }

  isAcknowledged(id: AlarmId): boolean {
    const ack = this.acks.get(id);
    const episode = this.episodes.get(id);
    const current = this.active.find((alarm) => alarm.id === id);
    if (!ack || !episode || !current) return false;
    if (ack.episodeStartedAt !== episode.startedAt) return false;
    return severityRank(current.severity) <= severityRank(ack.severity);
  }

  alarms(): AlarmView[] {
    return this.active.map((alarm) => ({ ...alarm, acknowledged: this.isAcknowledged(alarm.id) }));
  }

  anchorStatus(): AnchorStatus {
    const now = this.world?.now ?? Date.now();
    return describeAnchor(this.config, {
      now,
      readings: this.world?.readings ?? {},
      streamReceivedAt: this.world?.streamReceivedAt ?? null,
      anchor: this.anchor,
    });
  }

  private recompute(): void {
    if (!this.world) {
      this.emit();
      return;
    }
    const world: World = { ...this.world, firstStreamAt: this.firstStreamAt, anchor: this.anchor };
    const next = evaluate(this.config, world);
    const awa = this.apparentWindAlarm(world);
    if (awa) next.push(awa);
    const nextIds = new Set(next.map((alarm) => alarm.id));
    const at = new Date(world.now).toISOString();

    for (const previous of this.active) {
      if (nextIds.has(previous.id)) continue;
      this.notify({
        kind: "cleared",
        id: previous.id,
        severity: previous.severity,
        message: `${TITLES[previous.id]} cleared.`,
        at,
      });
      this.episodes.delete(previous.id);
      this.acks.delete(previous.id);
    }

    for (const alarm of next) {
      const episode = this.episodes.get(alarm.id);
      if (!episode) {
        this.episodes.set(alarm.id, { startedAt: world.now, severity: alarm.severity });
        this.notify({ kind: "raised", id: alarm.id, severity: alarm.severity, message: alarm.message, at });
        continue;
      }
      if (severityRank(alarm.severity) > severityRank(episode.severity)) {
        episode.severity = alarm.severity;
        this.notify({ kind: "raised", id: alarm.id, severity: alarm.severity, message: alarm.message, at });
      }
    }

    this.active = next;
    this.emit();
  }

  private apparentWindAlarm(world: World): ActiveAlarm | null {
    const maxAge = this.config.alarms.stale.streamMaxAgeS * 1000;
    const streamFresh = world.streamReceivedAt != null && world.now - world.streamReceivedAt <= maxAge;
    const reading = world.readings[this.config.signalk.paths.awa];
    const fresh = Boolean(streamFresh && reading && world.now - readingTime(reading) <= maxAge);
    const stepped = stepAwa({
      config: this.awa,
      awaRad: fresh ? asNumber(reading?.value) : null,
      now: world.now,
      latch: this.awaLatch,
    });
    this.awaLatch = stepped.latch;
    return stepped.alarm;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
