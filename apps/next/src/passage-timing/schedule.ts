export type Constraints = {
  earliestDeparture: number | null;
  latestDeparture: number | null;
  latestArrival: number | null;
};
export const flexible: Readonly<Constraints> = Object.freeze({
  earliestDeparture:null, latestDeparture:null, latestArrival:null,
});
export type Interval = { from:number; until:number }; // half-open UTC milliseconds
export type Forecast = {
  revision:string;
  issuedAt:number;
  receivedAt:number;
  expiresAt:number;
  intervals: readonly Interval[];
};

const minute = 60_000;
const maxTime = 8.64e15 - 14*24*60*minute; // leave room for the engine horizon
const instant = (t:number) => Number.isSafeInteger(t) && t >= 0 && t <= 8.64e15;
const onGrid = (t:number) => instant(t) && t % minute === 0;
export const sampleLimit = 48;

function coverage(intervals: readonly Interval[]) {
  if (intervals.length > 256) throw RangeError("Too many forecast intervals");
  const merged: Interval[] = [];
  for (const { from,until } of [...intervals].sort((a,b) => a.from-b.from)) {
    if (!onGrid(from) || !onGrid(until) || from >= until) throw RangeError("Invalid forecast interval");
    const previous = merged.at(-1);
    if (previous && from <= previous.until) previous.until = Math.max(previous.until,until);
    else merged.push({ from,until });
  }
  return merged;
}

// Hourly from each clipped start, including the final valid minute. If the
// budget binds, redistribute across the ordered grid without scanning minutes.
function grid(ranges: Interval[]) {
  const hour = 60*minute;
  const blocks = ranges.map(({ from,until }) => {
    const last = until-minute;
    return { from,last,count:1+Math.ceil((last-from)/hour) };
  });
  const count = blocks.reduce((sum,b) => sum+b.count,0);
  const departures: number[] = [];
  let offset = 0, index = 0;
  for (let i=0; i<Math.min(count,sampleLimit); i++) {
    const rank = count <= sampleLimit ? i : Math.round(i*(count-1)/(sampleLimit-1));
    while (rank >= offset+blocks[index]!.count) offset += blocks[index++]!.count;
    const block = blocks[index]!;
    departures.push(Math.min(block.last,block.from+(rank-offset)*hour));
  }
  return { departures,omitted:count-departures.length,truncated:count>sampleLimit };
}

/** Expiry gates the assessment, validity gates encounters. No wall clock. */
export function schedule(now:number, forecast:Forecast|null|"unsupported-ordered", input:Constraints = flexible) {
  if (forecast && forecast !== "unsupported-ordered" && !instant(forecast.issuedAt)) throw RangeError("Invalid forecast vintage");
  return scheduleBasis(now,forecast,input);
}

/** Ordinary cached forecasts have no issue timestamp. Only the separate
 * experimental assessment accepts that case, never the entered/SIM path. */
export function estimateSchedule(now:number, forecast:Omit<Forecast,"issuedAt">, input:Constraints) {
  return scheduleBasis(now,{ ...forecast, issuedAt:null },input);
}
function scheduleBasis(now:number, forecast:(Omit<Forecast,"issuedAt"> & {issuedAt:number|null})|null|"unsupported-ordered", input:Constraints) {
  if (!instant(now) || now > maxTime) throw RangeError("Invalid assessment clock");
  const { earliestDeparture:earliest,latestDeparture:latest,latestArrival:deadline } = input;
  for (const t of [earliest,latest,deadline])
    if (t !== null && (!onGrid(t) || t > maxTime)) throw RangeError("Expected whole UTC minutes");
  if (earliest !== null && latest !== null && earliest > latest)
    throw RangeError("Earliest departure exceeds latest departure");
  if (earliest !== null && deadline !== null && earliest > deadline)
    throw RangeError("Earliest departure exceeds latest arrival");

  const from = Math.max(Math.ceil(now/minute)*minute,earliest ?? 0);
  const last = Math.min(latest ?? maxTime,deadline ?? maxTime);
  const expired = from > last;
  const base = { now,constraints:{ ...input },from,last:latest === null && deadline === null ? null : last,
    earliestPast:earliest !== null && earliest < now,gridMinutes:60,sampleLimit };
  const unsupported = forecast === "unsupported-ordered";
  if (forecast && !unsupported && (![forecast.receivedAt,forecast.expiresAt].every(instant) ||
      (forecast.issuedAt !== null && (!instant(forecast.issuedAt) || forecast.issuedAt > forecast.receivedAt)) || forecast.receivedAt >= forecast.expiresAt))
    throw RangeError("Invalid forecast vintage");
  const received = forecast && !unsupported && forecast.receivedAt <= now ? forecast : null;
  const valid = received ? coverage(received.intervals) : [];
  const vintage = received && { revision:received.revision,issuedAt:received.issuedAt,
    receivedAt:received.receivedAt,expiresAt:received.expiresAt,valid };
  const unavailable = unsupported ? "unsupported-ordered" : !received ? "missing" : now >= received.expiresAt ? "expired" :
    !valid.length ? "no-intervals" : null;
  const ranges = unavailable ? [] : valid.map(r => ({
    from:Math.max(from,r.from),until:Math.min(last+minute,r.until),
  })).filter(r => r.from < r.until);
  const samples = grid(ranges);
  const { departures } = samples;
  const status = expired ? "no-eligible-times" as const : unsupported ? "unsupported" as const :
    unavailable ? "no-data" as const :
    !departures.length ? "outside-coverage" as const : "sampled" as const;
  const gaps: Interval[] = [];
  let cursor = from;
  for (const r of ranges) {
    if (cursor < r.from) gaps.push({ from:cursor,until:r.from });
    cursor = r.until;
  }
  if (base.last !== null && cursor <= last) gaps.push({ from:cursor,until:last+minute });
  return { ...base,...samples,status,vintage,unavailable,ranges,gaps,
    openEnded:base.last === null, searched:departures.length ?
      { first:departures[0]!,last:departures.at(-1)! } : null };
}
