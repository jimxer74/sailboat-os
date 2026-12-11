export type BannerAlarm = {
  id: string;
  severity: string;
  message: string;
  acknowledged: boolean;
};

export type AlarmBanner =
  | { hidden: true }
  | { hidden: false; alarm: BannerAlarm; extra: number };

/** Remember when each active alarm was first seen, and drop ones that cleared. */
export function noteAlarmTimes(alarms: readonly { id: string }[], seen: Map<string, number>, now: number): void {
  const ids = new Set(alarms.map((alarm) => alarm.id));
  for (const id of [...seen.keys()]) {
    if (!ids.has(id)) seen.delete(id);
  }
  for (const alarm of alarms) {
    if (!seen.has(alarm.id)) seen.set(alarm.id, now);
  }
}

/** The active alarm seen most recently. None when the list is empty. */
export function alarmBanner(alarms: readonly BannerAlarm[], seen: ReadonlyMap<string, number>): AlarmBanner {
  if (alarms.length === 0) return { hidden: true };
  const ranked = [...alarms].sort((a, b) => (seen.get(b.id) ?? 0) - (seen.get(a.id) ?? 0));
  const alarm = ranked[0];
  if (!alarm) return { hidden: true };
  return { hidden: false, alarm, extra: alarms.length - 1 };
}
