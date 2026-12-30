import type { Balance, Bank, Evidence } from '../resource-outlook/index.js'

/** One aggregate array with a common DC cap and common plane of array.
 * Times are Unix ms on the supplied clock. Validity covers the planned
 * application interval, expiry governs reuse of evidence at calculation time.
 */
export interface Input<U extends string> {
  unit: U
  value: number
  source: string
  quality: Evidence['quality']
  issuedMs: number
  receivedMs: number
  expiresMs: number
  validFromMs: number
  validToMs: number
}
type Reading<U extends string> = Input<U> | null
export interface ArrayConfig {
  rated: Reading<'Wp'>
  retained: Reading<'fraction'>
  chargeLimit: Reading<'DC W'> | 'unknown'
}
export interface Step {
  startH: number
  endH: number
  /** Includes all routine and essential demand, excludes optional activities. */
  base: Reading<'battery W' | 'battery Wh'>
}
export interface Activity {
  power: Reading<'battery W' | 'AC W'>
  duration: Reading<'h'>
  efficiency: Reading<'fraction'> | 'battery-side'
}
export interface Scenario {
  name: string
  steps: readonly {
    irradiance: Reading<'POA W/m2'>
    /** [] explicitly means no activities. */
    activities: readonly Activity[] | null
  }[]
}
export interface Plan {
  nowMs: number
  horizonH: number
  array: ArrayConfig | null
  steps: readonly Step[]
}

const time = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8.64e15
const label = (s: string) => typeof s === 'string' && s.length <= 256 && !!s.trim()
const bounded = (n: number, max: number) => Number.isFinite(n) && n >= 0 && n <= max

function intervalReader(now: number, start: number, end: number, reasons: string[]) {
  let expiry = Infinity
  function read(key: string, input: Reading<string>, units: string[], max: number, positive = false) {
    function fail(reason: string) {
      reasons.push(key + ': ' + reason)
      return null
    }
    if (!input) return fail('missing')
    if (!units.includes(input.unit) || !bounded(input.value, max) || (positive && !input.value))
      return fail('invalid quantity or unit')
    if (!label(input.source) ||
        !['simulated','observed','forecast','estimated','entered'].includes(input.quality) ||
        ![input.issuedMs,input.receivedMs,input.expiresMs,input.validFromMs,input.validToMs].every(time) ||
        input.issuedMs > input.receivedMs || input.receivedMs > now)
      return fail('invalid or future evidence')
    if (input.expiresMs <= now) return fail('expired')
    if (input.validFromMs > start || input.validToMs < end) return fail('incomplete coverage')
    if (input.quality === 'observed' && key === 'irradiance')
      return fail('future irradiance needs forecast or explicit assumption')
    expiry = Math.min(expiry, input.expiresMs)
    return input.value
  }
  function estimate(value: number | null): Evidence | null {
    if (value === null || !bounded(value, 1e9) || !time(expiry)) {
      if (value !== null) reasons.push('invalid derived Wh or missing evidence')
      return null
    }
    return { value, quality: 'estimated', atMs: now, expiresMs: expiry }
  }
  return { read, estimate }
}

type Reader = ReturnType<typeof intervalReader>
function solar(reader: Reader, config: ArrayConfig | null, poa: Reading<'POA W/m2'>, hours: number) {
  const flux = reader.read('irradiance', poa, ['POA W/m2'], 2500)
  const rated = reader.read('array', config?.rated ?? null, ['Wp'], 1e6, true)
  const factor = reader.read('retained', config?.retained ?? null, ['fraction'], 1)
  const cap = config?.chargeLimit === 'unknown' ? Infinity :
    reader.read('limit', config?.chargeLimit ?? null, ['DC W'], 1e6)
  if (flux === null || rated === null || factor === null || cap === null) return null
  return reader.estimate(Math.min(cap, flux / 1000 * rated * factor) * hours)
}

function optional(reader: Reader, activities: readonly Activity[] | null, hours: number,
                  reasons: string[], base: Reading<string>) {
  if (!Array.isArray(activities) || activities.length > 32) {
    reasons.push('missing or oversized activity list')
    return null
  }
  // An explicit empty list uses the base plan's evidence lifetime.
  if (!activities.length) {
    if (reader.read('empty plan', base, ['battery W','battery Wh'], 1e9) === null) return null
    return reader.estimate(0)
  }
  let total = 0
  for (const activity of activities) {
    const power = reader.read('activity', activity?.power, ['AC W','battery W'], 1e6)
    const duration = reader.read('duration', activity?.duration, ['h'], hours, true)
    if (power === null || duration === null) return null
    const wh = power * duration
    if (activity.power.unit === 'AC W') {
      const efficiency = reader.read('efficiency', activity.efficiency, ['fraction'], 1, true)
      if (efficiency === null) return null
      total += wh / efficiency
    } else {
      if (activity.efficiency !== 'battery-side') {
        reasons.push('unexpected battery-side efficiency')
        return null
      }
      total += wh
    }
  }
  return reader.estimate(total)
}

/** Pass energy({ ...inventory, ...result.schedule }, result.balances).
 * Same Plan for each sensitivity. Keep basis with the estimates. Never
 * rebase the schedule to a later clock without recalculating it.
 */
export function derive(plan: Plan, scenario: Scenario) {
  const { nowMs, horizonH, steps } = plan
  const intervals: StepInterval[] = []
  const balances: Balance[] = []
  const reasons: string[] = []
  let coveredH = 0
  let expiresMs: number | null = null
  if (!time(nowMs) || !bounded(horizonH, 8760) || !horizonH ||
      !time(nowMs + horizonH * 3600000) || !Array.isArray(steps) || steps.length > 8760 ||
      !label(scenario?.name) || !Array.isArray(scenario.steps) || scenario.steps.length > steps.length) {
    reasons.push('invalid clock, horizon or scenario')
  } else {
    let cursor = 0
    for (const [i, step] of steps.entries()) {
      if (!step || step.startH !== cursor || !bounded(step.endH, horizonH) || step.endH <= cursor ||
          !time(nowMs + step.endH * 3600000)) {
        reasons.push('gap, overlap or invalid interval ' + i)
        break
      }
      const { startH, endH, base } = step
      const hours = endH - startH
      const errors: string[] = []
      const reader = () => intervalReader(nowMs, nowMs + startH * 3600000, nowMs + endH * 3600000, errors)
      const demand = reader()
      const amount = demand.read('base', base, ['battery W','battery Wh'], base?.unit === 'battery W' ? 1e6 : 1e9)
      const essentialWh = demand.estimate(amount === null ? null : base?.unit === 'battery W' ? amount * hours : amount)
      const choice = scenario.steps[i]
      const generationWh = solar(reader(), plan.array, choice?.irradiance ?? null, hours)
      const discretionaryWh = optional(reader(), choice?.activities ?? null, hours, errors, base)
      intervals.push({ startH, endH, essentialWh })
      balances.push({ generationWh, discretionaryWh })
      for (const item of [essentialWh, generationWh, discretionaryWh]) {
        if (item) expiresMs = Math.min(expiresMs ?? Infinity, item.expiresMs)
      }
      if (!errors.length && coveredH === startH) coveredH = endH
      reasons.push(...errors.map(reason => i + ': ' + reason))
      cursor = endH
    }
    if (cursor < horizonH) reasons.push('incomplete schedule')
  }
  return {
    schedule: { nowMs, horizonH, intervals }, balances, coveredH, expiresMs, reasons,
    status: !reasons.length ? 'complete' : expiresMs === null ? 'unknown' : 'partial',
    basis: { plan, scenario },
    capKnown: !!plan.array?.chargeLimit && plan.array.chargeLimit !== 'unknown',
    assumption: 'Conditional DC potential at interval-average POA. Unknown cap means uncapped potential. No temperature, orientation, shading, controller dynamics, BMS acceptance or storage clipping model.',
  } as const
}
type StepInterval = Bank['intervals'][number]
