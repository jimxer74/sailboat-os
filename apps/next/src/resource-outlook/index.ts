/** Conditional planning only. Times are Unix ms on the caller's observation
 * or replay clock. Callers qualify freshness and supply only known evidence.
 * import { energy, water } from './resource-outlook/index.js'
 * Compare energy(bank, baseline) with energy(bank, lowerSolar) using the
 * same essential schedule, or water(tank, rate, [6, 32, 56]) at each rate.
 */
export interface Evidence {
  value: number
  atMs: number
  expiresMs: number
  quality: 'observed' | 'entered' | 'simulated' | 'estimated' | 'forecast'
}
type Reading = Evidence | null
interface Clock { nowMs: number }
const bounded = (n: number, max = 1e9) => Number.isFinite(n) && n >= 0 && n <= max
const timestamp = (n: number) => Number.isSafeInteger(n) && bounded(n, 8.64e15)
const hour = (n: number) => bounded(n, 8760)

function reader(now: number, reasons: string[]) {
  return (key: string, e: Reading, stock = false) => {
    const reject = (why: string) => { reasons.push(key + ': ' + why); return null }
    if (!e) return reject('missing')
    if (!timestamp(now) || !timestamp(e.atMs) || !timestamp(e.expiresMs) ||
        e.expiresMs <= e.atMs || !bounded(e.value) ||
        !['observed','entered','simulated','estimated','forecast'].includes(e.quality))
      return reject('invalid')
    if (e.atMs > now) return reject('future')
    if (now >= e.expiresMs) return reject('stale')
    if (stock && (e.quality === 'forecast' || e.quality === 'estimated'))
      return reject('unconfirmed inventory')
    return e.value
  }
}

export interface Bank extends Clock {
  initialWh: Reading
  capacityWh: Reading
  reserveWh: Reading
  horizonH: number
  intervals: readonly { startH: number, endH: number, essentialWh: Reading }[]
}
export interface Balance {
  generationWh: Reading
  discretionaryWh: Reading
}
interface Boundary {
  elapsedH: number
  energyWh: number
  marginWh: number
  spilledWh: number
  unmetWh: number
}

// Each scenario is indexed against the same immutable essential-load schedule.
export function energy(bank: Bank, scenario: readonly Balance[]) {
  const reasons: string[] = []
  const read = reader(bank.nowMs, reasons)
  let currentWh = read('initialWh', bank.initialWh, true)
  const capacity = read('capacityWh', bank.capacityWh)
  const reserve = read('reserveWh', bank.reserveWh)
  if (capacity === 0) reasons.push('zero capacity')
  if (capacity !== null && currentWh !== null && currentWh > capacity) {
    reasons.push('inventory exceeds capacity')
    currentWh = null
  }
  if (capacity !== null && reserve !== null && reserve > capacity) reasons.push('reserve exceeds capacity')
  const { intervals, horizonH } = bank
  const trajectory: Boundary[] = []
  let coveredH = 0
  if (currentWh !== null && reserve !== null && capacity !== null && !reasons.length) {
    let stored = currentWh
    trajectory.push({ elapsedH: 0, energyWh: stored, marginWh: stored - reserve, spilledWh: 0, unmetWh: 0 })
    if (!hour(horizonH) || !horizonH || !Array.isArray(intervals) || !Array.isArray(scenario) ||
        intervals.length > 8760 || scenario.length > intervals.length) {
      reasons.push('invalid horizon or schedule')
    } else {
      for (const [i, step] of intervals.entries()) {
        if (!step || !hour(step.startH) || !hour(step.endH) ||
            step.endH <= step.startH || step.endH > horizonH) {
          reasons.push('invalid interval ' + i)
          break
        }
        if (step.startH !== coveredH) {
          reasons.push(step.startH < coveredH ? 'overlap' : 'gap')
          break
        }
        const essential = read(i + '.essentialWh', step.essentialWh)
        const generation = read(i + '.generationWh', scenario[i]?.generationWh ?? null)
        const extra = read(i + '.discretionaryWh', scenario[i]?.discretionaryWh ?? null)
        if (essential === null || generation === null || extra === null) break
        const net = stored + generation - essential - extra
        stored = Math.max(0, Math.min(capacity, net))
        coveredH = step.endH
        trajectory.push({ elapsedH: coveredH, energyWh: stored, marginWh: stored - reserve,
          spilledWh: Math.max(0, net - capacity), unmetWh: Math.max(0, -net) })
      }
      if (!reasons.length && coveredH < horizonH) reasons.push('incomplete coverage')
    }
  }
  return {
    status: !reasons.length ? 'complete' : currentWh === null ? 'unknown' : 'partial',
    reasons, currentWh, coveredH, horizonH, trajectory,
    endingMarginWh: reasons.length ? null : trajectory.at(-1)!.marginWh,
    minimumCoveredMarginWh: trajectory.length ? Math.min(...trajectory.map(p => p.marginWh)) : null,
    firstKnownBreachH: trajectory.find(p => p.marginWh < 0)?.elapsedH ?? null,
    assumption: 'Battery-side net Wh at boundaries only. Within-interval extremes and crossing times unknown.',
  } as const
}

export interface Tank extends Clock { usableL: Reading, reserveL: Reading }
export function water(tank: Tank, usageLPerDay: Reading, candidatesH: readonly number[]) {
  const reasons: string[] = []
  const read = reader(tank.nowMs, reasons)
  const currentL = read('usableL', tank.usableL, true)
  const reserve = read('reserveL', tank.reserveL)
  const rate = read('usageLPerDay', usageLPerDay)
  const marginL = currentL !== null && reserve !== null ? currentL - reserve : null
  const days = marginL !== null && rate ? Math.max(0, marginL) / rate : null
  if (rate === 0 || (days !== null && !Number.isFinite(days))) reasons.push('invalid usage')
  const daysToReserve = reasons.length ? null : days
  const arrivals: { elapsedH: number, remainingL: number, marginL: number, unmetL: number }[] = []
  if (!Array.isArray(candidatesH) || candidatesH.length > 8760) reasons.push('invalid candidates')
  else if (daysToReserve !== null && currentL !== null && reserve !== null && rate !== null) {
    for (const elapsedH of candidatesH) {
      if (!hour(elapsedH)) { reasons.push('invalid candidate at index ' + arrivals.length); break }
      const net = currentL - rate * elapsedH / 24
      const remainingL = Math.max(0, net)
      arrivals.push({ elapsedH, remainingL, marginL: remainingL - reserve, unmetL: Math.max(0, -net) })
    }
  }
  return {
    status: !reasons.length ? 'complete' : currentL === null ? 'unknown' : 'partial',
    reasons, currentL, marginL, atOrBelowReserve: marginL === null ? null : marginL <= 0,
    daysToReserve, arrivals,
    assumption: 'Constant usage. Candidate arrivals precede any hypothetical refill. Only updated stock counts.',
  } as const
}
