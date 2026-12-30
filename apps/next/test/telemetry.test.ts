import test from 'node:test'
import assert from 'node:assert/strict'
import { electricalReplay, paths, type ReplayFrame } from '../src/telemetry/index.js'

const now = Date.UTC(2026, 11, 30)
const stamp = (ms: number) => new Date(ms).toISOString()
const replay = () => electricalReplay('vessels.urn:fixture', 1, 'five-meter-fixture')
type Values = Partial<Record<keyof typeof paths, unknown>>
function delta(values: Values, source = 'shunt', at = now): ReplayFrame {
  return {
    mode: 'simulation', session: 1, context: 'urn:fixture', kind: 'delta', receivedAt: now,
    data: { updates: [{ source: { label: source }, timestamp: stamp(at),
      values: Object.entries(values).map(([k,value]) => ({ path: paths[k as keyof typeof paths], value })) }] },
  }
}
function snapshot(value: number): ReplayFrame {
  return { ...delta({}), kind: 'snapshot', context: 'vessels.self',
    data: { electrical: { batteries: { house: { current: {
      value, timestamp: stamp(now-500), $source: 'shunt', meta: { units: 'A' },
    } } } } } }
}

test('snapshot, delta, delayed seed and out-of-order sample preserve signed SI and percent', () => {
  const r = replay()
  r.apply(snapshot(-2))
  const initial = r.read(now)
  assert.equal(initial.readings.houseCurrent.observedAt,now-500)
  assert.equal(initial.readings.houseCurrent.receivedAt,now)
  assert.equal(initial.readings.houseCurrent.source,'shunt')
  assert.equal(initial.netBatteryW,null)
  r.apply(delta({houseVoltage:12.5,houseSoc:0.74}))
  assert.equal(r.read(now).netBatteryW,-25)
  r.apply(delta({houseCurrent:4}))
  r.apply(snapshot(-9))
  r.apply(delta({houseCurrent:7},'shunt',now-200))
  const result = r.read(now)
  assert.equal(result.netBatteryW,50)
  assert.equal(result.readings.houseSoc.value,0.74)
  assert.deepEqual(result.instruments.houseSoc,{ value:74, observedAt:now })
  assert.equal(result.grossGenerationW,null)
  assert.equal(result.inferredConsumptionW,null)
})

test('complete bus counts battery-side charging only, including supported zero', () => {
  const r = replay()
  const unverified = electricalReplay('urn:fixture',1)
  for (const feed of [r,unverified]) {
    feed.apply(delta({houseCurrent:5,houseVoltage:12}))
    feed.apply(delta({renogy1:2,renogy2:3},'simulated-split'))
    feed.apply(delta({panel1:150,mppt1V:12,mppt1A:10},'controller1'))
    feed.apply(delta({panel2:90,mppt2V:12,mppt2A:5},'controller2'))
    feed.apply(delta({wind:0,dcDc:20},'fixture'))
    assert.equal(feed.read(now).grossGenerationW,null)
    feed.apply(delta({shore:0},'fixture'))
  }
  const e = r.read(now)
  assert.equal(e.mode,'simulation')
  assert.equal(e.readings.renogy3.quality,'missing')
  assert.equal(e.sources[0]?.reading?.value,120)
  assert.equal(e.grossGenerationW,200)
  assert.equal(e.netBatteryW,60)
  assert.equal(e.inferredConsumptionW,140)
  assert.equal(unverified.read(now).grossGenerationW,null)
  r.apply({...delta({houseCurrent:25},'shunt',now+1),receivedAt:now+1})
  assert.equal(r.read(now+1).inferredConsumptionW,null)
  assert.equal(r.read(now+1).inconsistentBalance,true)
})

test('own-vessel isolation and reconnect discard previous session and live frames', () => {
  const frame = delta({houseCurrent:3})
  const r = replay()
  r.apply({...frame,context:'vessels.other'})
  r.apply({...frame,mode:'live' as 'simulation'})
  r.apply({...frame,data:{ ...frame.data as object,context:'vessels.other' }})
  assert.equal(r.read(now).readings.houseCurrent.value,null)
  r.apply(frame)
  assert.equal(r.read(now).readings.houseCurrent.value,3)
  const fresh = electricalReplay('urn:fixture',2)
  fresh.apply(frame)
  assert.equal(fresh.read(now).readings.houseCurrent.quality,'missing')
  fresh.apply({...frame,session:2,context:'vessels.urn:fixture'})
  assert.equal(fresh.read(now).readings.houseCurrent.value,3)
})

test('stale, invalid, missing time, future, unit and source conflicts fail closed', () => {
  const r = replay()
  r.apply(delta({houseCurrent:1,houseVoltage:12,houseSoc:78,renogy1:NaN}))
  assert.equal(r.read(now).readings.houseSoc.quality,'invalid')
  assert.equal(r.read(now).readings.renogy1.value,null)
  assert.equal(r.read(now+20001).readings.houseCurrent.quality,'stale')
  assert.equal(r.read(now+20001).netBatteryW,null)
  r.apply(delta({houseVoltage:12},'other'))
  assert.equal(r.read(now).readings.houseVoltage.reason,'conflicting samples')
  for (const timestamp of [undefined,'bad',stamp(now+1)]) {
    const feed = replay()
    feed.apply({...delta({}),data:{updates:[{timestamp,$source:'x',values:[{path:paths.houseCurrent,value:1}]}]}})
    assert.equal(feed.read(now+5).readings.houseCurrent.value,null)
  }
  r.apply({...delta({}),data:{updates:[{meta:[{path:paths.houseCurrent,value:{units:'mA'}}]}]}})
  assert.equal(r.read(now).readings.houseCurrent.reason,'unit mismatch')
  assert.equal(r.read(now).instruments.houseCurrent,null)
})

test('incompatible publishers and skew prevent products and totals', () => {
  for (const frame of [delta({houseCurrent:1},'second'),delta({houseCurrent:1},'shunt',now-1001)]) {
    const r = replay()
    r.apply(delta({houseVoltage:13}))
    r.apply(frame)
    assert.equal(r.read(now).netBatteryW,null)
  }
  const r = replay()
  r.apply(delta({mppt1V:12,mppt1A:1,mppt2V:12,mppt2A:1,shore:0,dcDc:0}))
  r.apply(delta({wind:0},'wind',now-1001))
  assert.equal(r.read(now).grossGenerationW,null)
})
