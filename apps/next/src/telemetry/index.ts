import { classify, defaultRules, ruleFor, STREAM_STALE_MS, type Quality } from '@sailboat/data-quality'
import type { InstrumentReading } from '../evidence.js'

const house = 'electrical.batteries.house.'
export const paths = {
  houseSoc: house + 'capacity.stateOfCharge',
  houseVoltage: house + 'voltage',
  houseCurrent: house + 'current',
  renogy1: 'electrical.batteries.renogy1.current',
  renogy2: 'electrical.batteries.renogy2.current',
  renogy3: 'electrical.batteries.renogy3.current',
  renogy4: 'electrical.batteries.renogy4.current',
  panel1: 'electrical.solar.mppt1.panelPower',
  panel2: 'electrical.solar.mppt2.panelPower',
  mppt1V: 'electrical.solar.mppt1.voltage',
  mppt1A: 'electrical.solar.mppt1.current',
  mppt2V: 'electrical.solar.mppt2.voltage',
  mppt2A: 'electrical.solar.mppt2.current',
  // Synthetic bus-side meters only. Neither upstream PV nor alternator is additive.
  wind: 'electrical.fixture.wind.outputPower',
  dcDc: 'electrical.fixture.dcDc.outputPower',
  shore: 'electrical.fixture.shore.outputPower',
} as const
type Key = keyof typeof paths
const keys = Object.keys(paths) as Key[]
const lookup = new Map<string, Key>(keys.map(k => [paths[k], k]))
const rules = defaultRules()
const rule = (key: Key) => ruleFor(paths[key], rules) ?? {
  kind: 'number' as const, min: 0, max: key.endsWith('V') ? 70 : key.endsWith('A') ? 500 : 50000,
  unit: key.endsWith('V') ? 'V' : key.endsWith('A') ? 'A' : 'W', staleAfterMs: STREAM_STALE_MS,
}
type Fields = Record<string, unknown>
const object = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim() : null
const clock = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 8.64e15
function timestamp(v: unknown) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)) return null
  const ms = Date.parse(v)
  return clock(ms) && new Date(ms).toISOString().slice(0,19) === v.slice(0,19) ? ms : null
}
// Same precedence as services/recorder/src/signalk.ts.
function sourceId(v: Fields) {
  return text(v.$source) ?? text(v.source) ?? (object(v.source) ? text(v.source.label) : null)
}
interface Sample {
  value: unknown
  observedAt: number | null
  receivedAt: number
  source: string | null
  conflict: boolean
}
export interface Reading {
  path: string
  unit: string
  value: number | null
  observedAt: number | null
  receivedAt: number | null
  source: string | null
  quality: Quality
  reason: string
}
export interface ReplayFrame {
  mode: 'simulation'
  session: number
  context: string
  receivedAt: number
  kind: 'snapshot' | 'delta'
  data: unknown
}

function aligned(items: Reading[]) {
  if (!items.every(r => r.quality === 'valid' && r.value !== null && r.observedAt !== null)) return false
  const times = items.map(r => r.observedAt!)
  return Math.max(...times) - Math.min(...times) <= 1000
}
function instrument(r: Reading, scale = 1): InstrumentReading | null {
  return r.quality === 'valid' && r.observedAt !== null && r.value !== null
    ? { value: r.value * scale, observedAt: r.observedAt } : null
}

function power(voltage: Reading, current: Reading): InstrumentReading | null {
  if (!aligned([voltage,current]) || voltage.source !== current.source || !voltage.value) return null
  return { value: voltage.value * current.value!, observedAt: Math.min(voltage.observedAt!, current.observedAt!) }
}

/** Offline only. Reconnect or seek by creating a fresh instance with a new session id. */
export function electricalReplay(self: string, session: number,
                                 boundary: 'unverified' | 'five-meter-fixture' = 'unverified') {
  const id = text(self)?.replace(/^vessels\./,'')
  if (!id || id === 'self' || !clock(session)) throw new Error('Explicit replay identity required')
  const own = (v: unknown) => v === 'vessels.self' || v === id || v === 'vessels.' + id
  const samples = new Map<Key, Sample>()
  const publishers = new Map<Key, string>()
  const units = new Map<Key, unknown>()

  function save(key: Key, leaf: Fields, update: Fields, receivedAt: number, snapshot: boolean) {
    const old = samples.get(key)
    // As in the web client's seedReadings, a late snapshot cannot overwrite the stream.
    if (snapshot && old) return
    const observedAt = timestamp(update.timestamp)
    const source = sourceId(update)
    if (old?.observedAt != null && observedAt !== null && observedAt < old.observedAt &&
        old.observedAt <= old.receivedAt && old.source === source) return
    if (source && !publishers.has(key)) publishers.set(key, source)
    const conflict = !!old?.conflict || (!!source && publishers.get(key) !== source) ||
      (object(leaf.values) && Object.keys(leaf.values).some(s => s !== source)) ||
      (observedAt !== null && observedAt === old?.observedAt && old.value !== leaf.value)
    if (object(leaf.meta) && 'units' in leaf.meta) units.set(key, leaf.meta.units)
    samples.set(key, { value: leaf.value, observedAt, receivedAt, source, conflict })
  }

  function apply(frame: ReplayFrame) {
    if (frame.mode !== 'simulation' || frame.session !== session || !own(frame.context) ||
        !clock(frame.receivedAt) || !object(frame.data)) return
    const data = frame.data
    if (('context' in data && !own(data.context)) || ('self' in data && !own(data.self))) return
    if (frame.kind === 'snapshot') {
      for (const key of keys) {
        let leaf: unknown = data
        for (const part of paths[key].split('.')) leaf = object(leaf) ? leaf[part] : undefined
        if (object(leaf) && 'value' in leaf) save(key, leaf, leaf, frame.receivedAt, true)
      }
    } else if (frame.kind === 'delta' && Array.isArray(data.updates)) {
      for (const update of data.updates) {
        if (!object(update)) continue
        if (Array.isArray(update.meta)) for (const entry of update.meta) {
          if (!object(entry) || !object(entry.value) || !('units' in entry.value)) continue
          const key = typeof entry.path === 'string' && lookup.get(entry.path)
          if (key) units.set(key, entry.value.units)
        }
        if (!Array.isArray(update.values)) continue
        for (const leaf of update.values) {
          if (!object(leaf) || typeof leaf.path !== 'string') continue
          const key = lookup.get(leaf.path)
          if (key) save(key, leaf, update, frame.receivedAt, false)
        }
      }
    }
  }

  function read(now: number) {
    if (!clock(now)) throw new Error('Invalid replay clock')
    const readings = {} as Record<Key, Reading>
    for (const key of keys) {
      const sample = samples.get(key)
      const spec = rule(key)
      const result = classify(paths[key], sample, now, {
        rule: spec, ageFrom: 'observed', clockToleranceMs: 0, order: 'invalid-first',
      })
      const problem = !sample ? null : sample.conflict ? 'conflicting samples' :
        !sample.source ? 'missing source' : sample.observedAt === null ? 'missing observation time' :
        sample.observedAt > sample.receivedAt || sample.receivedAt > now ? 'future time' :
        units.has(key) && units.get(key) !== spec.unit ? 'unit mismatch' : null
      readings[key] = {
        ...result, unit: spec.unit, quality: problem ? 'invalid' : result.quality,
        reason: problem ?? result.reason,
        value: !problem && result.quality === 'valid' ? result.value as number : null,
      }
    }
    const { houseVoltage, houseCurrent, houseSoc } = readings
    const bank = [houseVoltage, houseCurrent]
    const netBatteryW = power(houseVoltage,houseCurrent)?.value ?? null
    const { mppt1V,mppt1A,mppt2V,mppt2A,wind,dcDc,shore } = readings
    const inputs = [mppt1V,mppt1A,mppt2V,mppt2A,wind,dcDc,shore]
    const basis = [[mppt1V,mppt1A], [mppt2V,mppt2A], [wind], [dcDc], [shore]]
    const sources = [
      { name: 'MPPT 1', kind: 'solar', reading: power(mppt1V,mppt1A) },
      { name: 'MPPT 2', kind: 'solar', reading: power(mppt2V,mppt2A) },
      { name: 'Wind', kind: 'wind-generator', reading: instrument(wind) },
      { name: 'DC-DC', kind: 'engine', reading: instrument(dcDc) },
      { name: 'Shore', kind: 'shore', reading: instrument(shore) },
    ] as const
    const complete = boundary === 'five-meter-fixture' && aligned(inputs) && sources.every(s => s.reading)
    const grossGenerationW = complete ? sources.reduce((sum,s) => sum + s.reading!.value, 0) : null
    const load = grossGenerationW !== null && netBatteryW !== null && aligned([...bank,...inputs])
      ? grossGenerationW - netBatteryW : null
    return {
      mode: 'simulation' as const, session, self: id, now, readings, boundary,
      sources: sources.map((s,i) => ({
        ...s, measured: boundary === 'five-meter-fixture' || s.reading !== null,
        problem: s.reading ? null : basis[i]!.find(r => r.value === null)?.reason ?? 'incompatible samples',
      })),
      instruments: { houseSoc: instrument(houseSoc,100), houseCurrent: instrument(houseCurrent),
        houseVoltage: instrument(houseVoltage) },
      netBatteryW, grossGenerationW,
      inferredConsumptionW: load !== null && load >= 0 ? load : null,
      inconsistentBalance: load !== null && load < 0,
    }
  }
  return { apply, read }
}
export type ElectricalEvidence = ReturnType<ReturnType<typeof electricalReplay>['read']>
