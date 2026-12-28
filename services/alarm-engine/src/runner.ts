import type { BoatConfig } from "@sailboat/boat-config";
import { DEFAULT_AIS_ALARM_CONFIG, type AisAlarmConfig } from "./ais-alarm-config.js";
import { DEFAULT_AWA_CONFIG, type AwaConfig } from "./awa-config.js";
import { DEFAULT_AUTOPILOT_OVERLOAD_CONFIG, type AutopilotOverloadConfig } from "./autopilot-overload-config.js";
import {
  IDLE_AUTOPILOT_OVERLOAD_LATCH,
  stepAutopilotOverload,
  type AutopilotOverloadLatch,
  type AutopilotOverloadStatus,
} from "./autopilot-overload.js";
import {
  describeAnchor,
  evaluate,
  evaluateAisCpa,
  IDLE_AIS_CPA_LATCH,
  ownShipFromWorld,
  latestBoatDataAt,
  readingTime,
  stepAwa,
  REARMS_AFTER_EASING,
  severityRank,
  type ActiveAlarm,
  type AisCpaLatch,
  type AisThreat,
  type AlarmId,
  type AnchorStatus,
  type AnchorWatch,
  type AwaLatch,
  type Reading,
  type Severity,
  type World,
} from "./engine.js";
import { asNumber } from "./values.js";
import { DEFAULT_WIND_SPEED_CONFIG, type WindSpeedConfig } from "./wind-speed-config.js";
import {
  IDLE_WIND_LOST_LATCH, IDLE_WIND_SPEED_LATCH, stepWindLost, stepWindSpeed, WIND_KINDS,
  type WindKind, type WindLostLatch, type WindSpeedLatch, type WindSpeedStatus,
} from "./wind-speed.js";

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
  "aws-high": "Apparent wind speed",
  "tws-high": "True wind speed",
  "aws-lost": "Apparent wind data lost",
  "tws-lost": "True wind data lost",
  "ais-cpa": "AIS CPA",
  "autopilot-overload": "Autopilot overload",
};

export type AisAlarmStatus = {
  enabled: boolean;
  /** False until the Signal K hello names our vessel and AIS targets are requested. */
  subscribed: boolean;
  ownShip: "valid" | "missing";
  ownMissing: string[];
  /** Targets heard recently. Zero means no AIS data, not clear water. */
  targetsTracked: number;
  threats: AisThreat[];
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
  private windSpeed: WindSpeedConfig = DEFAULT_WIND_SPEED_CONFIG;
  private windLatch: Record<WindKind, WindSpeedLatch> = { apparent: IDLE_WIND_SPEED_LATCH, true: IDLE_WIND_SPEED_LATCH };
  private windLost: Record<WindKind, WindLostLatch> = { apparent: IDLE_WIND_LOST_LATCH, true: IDLE_WIND_LOST_LATCH };
  private aisAlarm: AisAlarmConfig = DEFAULT_AIS_ALARM_CONFIG;
  private aisLatch: AisCpaLatch = IDLE_AIS_CPA_LATCH;
  private aisStatus: AisAlarmStatus = {
    enabled: false, subscribed: false, ownShip: "missing", ownMissing: [], targetsTracked: 0, threats: [],
  };
  private autopilotOverload: AutopilotOverloadConfig = DEFAULT_AUTOPILOT_OVERLOAD_CONFIG;
  private autopilotLatch: AutopilotOverloadLatch = IDLE_AUTOPILOT_OVERLOAD_LATCH;
  private autopilotStatus: AutopilotOverloadStatus = {
    enabled: false, configured: false, path: null, state: "disabled", meanA: null, latestA: null, ageS: null,
    coverage: null, severity: null, held: false,
  };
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

  /** Editing one rule leaves an active alarm of the other alone. New limits do not bring lost data back, so that alarm stays. */
  setWindSpeed(config: WindSpeedConfig): void {
    for (const kind of WIND_KINDS) {
      if (JSON.stringify(config[kind]) !== JSON.stringify(this.windSpeed[kind])) this.windLatch[kind] = IDLE_WIND_SPEED_LATCH;
    }
    this.windSpeed = config;
    this.recompute();
  }

  get windSpeedConfig(): WindSpeedConfig {
    return this.windSpeed;
  }

  windSpeedStatus(): Record<WindKind, WindSpeedStatus> {
    const status = (kind: WindKind) => ({ ...this.stepWind(kind).status, lost: this.windLost[kind].lost });
    return { apparent: status("apparent"), true: status("true") };
  }

  setAisAlarm(config: AisAlarmConfig): void {
    this.aisAlarm = config;
    this.aisLatch = IDLE_AIS_CPA_LATCH;
    this.recompute();
  }

  get aisAlarmConfig(): AisAlarmConfig {
    return this.aisAlarm;
  }

  aisAlarmStatus(): AisAlarmStatus {
    return this.aisStatus;
  }

  setAutopilotOverload(config: AutopilotOverloadConfig): void {
    this.autopilotOverload = config;
    this.autopilotLatch = IDLE_AUTOPILOT_OVERLOAD_LATCH;
    this.recompute();
  }

  get autopilotOverloadConfig(): AutopilotOverloadConfig {
    return this.autopilotOverload;
  }

  autopilotOverloadStatus(): AutopilotOverloadStatus {
    if (this.world == null) {
      // Nothing ingested yet: report the configuration state without evaluating any reading.
      return stepAutopilotOverload({
        config: this.autopilotOverload,
        path: this.config.signalk.paths.autopilotCurrent,
        reading: undefined,
        now: 0,
        latch: IDLE_AUTOPILOT_OVERLOAD_LATCH,
      }).status;
    }
    return this.autopilotStatus;
  }

  /** Latest Signal K values. The logbook reads this and does not feed alarms. */
  /** AIS targets and whether they were requested, for read-only health reports. */
  aisView(): { targets: NonNullable<World["aisTargets"]>; subscribed: boolean } {
    return { targets: this.world?.aisTargets ?? [], subscribed: this.world?.aisSubscribed ?? false };
  }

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
    for (const kind of WIND_KINDS) {
      const wind = this.stepWind(kind);
      this.windLatch[kind] = wind.latch;
      if (wind.alarm) next.push(wind.alarm);
      const lost = stepWindLost({
        kind, rule: this.windSpeed[kind], status: wind.status, reading: world.readings[wind.status.path], now: world.now,
        maxAgeMs: this.config.alarms.stale.streamMaxAgeS * 1000, latch: this.windLost[kind],
      });
      this.windLost[kind] = lost.latch;
      if (lost.alarm) next.push(lost.alarm);
    }
    const ais = this.aisCpaAlarm(world);
    if (ais) next.push(ais);
    const autopilot = this.autopilotOverloadAlarm(world);
    if (autopilot) next.push(autopilot);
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
      } else if (alarm.severity !== episode.severity && REARMS_AFTER_EASING.has(alarm.id)) {
        // Eased, quietly. An acknowledgement now covers the warning only, so the next rise is announced.
        episode.severity = alarm.severity;
        const ack = this.acks.get(alarm.id);
        if (ack) ack.severity = alarm.severity;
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

  /** Pure read of the latest values. Only recompute keeps the resulting latch. */
  private stepWind(kind: WindKind) {
    const { aws, tws } = this.config.signalk.paths;
    return stepWindSpeed({
      kind, rule: this.windSpeed[kind], config: this.config, latch: this.windLatch[kind],
      reading: this.world?.readings[kind === "apparent" ? aws : tws],
      now: this.world?.now ?? 0,
    });
  }

  private aisCpaAlarm(world: World): ActiveAlarm | null {
    const own = ownShipFromWorld(this.config, world);
    const targets = world.aisTargets ?? [];
    const stepped = evaluateAisCpa({
      config: this.aisAlarm,
      own,
      targets,
      now: world.now,
      targetMaxAgeMs: this.config.alarms.ais.staleAfterS * 1000,
      latch: this.aisLatch,
    });
    this.aisLatch = stepped.latch;
    this.aisStatus = {
      enabled: this.aisAlarm.enabled,
      subscribed: world.aisSubscribed ?? false,
      ownShip: own.fix ? "valid" : "missing",
      ownMissing: own.missing,
      targetsTracked: targets.length,
      threats: stepped.threats.slice(0, 5),
    };
    return stepped.alarm;
  }

  /** Deterministic: reads one Signal K path and its own config, nothing else. */
  private autopilotOverloadAlarm(world: World): ActiveAlarm | null {
    const path = this.config.signalk.paths.autopilotCurrent;
    const stepped = stepAutopilotOverload({
      config: this.autopilotOverload,
      path,
      reading: path ? world.readings[path] : undefined,
      now: world.now,
      latch: this.autopilotLatch,
    });
    this.autopilotLatch = stepped.latch;
    this.autopilotStatus = stepped.status;
    return stepped.alarm;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
