import assert from 'node:assert/strict'
import test from 'node:test'
import { energy, water, type Evidence } from '../src/resource-outlook/index.js'

const q = (value: number): Evidence => ({ value, atMs: 1, expiresMs: 3, quality: 'entered' })
const bank = {
  nowMs: 2, initialWh: q(4096), capacityWh: q(5120), reserveWh: q(2048), horizonH: 72,
  intervals: [0,24,48].map(startH => ({ startH, endH: startH + 24, essentialWh: q(1400) }))
}
const plan = (meal = 0, low = false) =>
  (low ? [2000,250,150] : [2000,450,350]).map((g,i) =>
    ({ generationWh: q(g), discretionaryWh: q(i ? 0 : meal) }))

test('daily Wh and conditional margins', () => {
  for (const [low, ends] of [[false,[2696,2096,1496]], [true,[2296,1696,1096]]] as const) {
    ends.forEach((end,i) => {
      const result = energy(bank, plan(i * 600, low))
      assert.equal(result.status, 'complete')
      assert.deepEqual(result.trajectory.map(p => p.energyWh),
        [4096,4696-i*600,(low ? 3546 : 3746)-i*600,end])
      assert.equal(result.endingMarginWh, end - 2048)
      assert.equal(result.minimumCoveredMarginWh, end - 2048)
      assert.equal(result.firstKnownBreachH, end < 2048 ? 72 : null)
    })
  }
})

test('boundary evidence, clipping and unserved load', () => {
  const fine = { ...bank, horizonH: 24, intervals: [
    {startH:0,endH:6,essentialWh:q(5000)}, {startH:6,endH:24,essentialWh:q(0)}
  ]}
  const inputs = [0,6000].map(g => ({generationWh:q(g),discretionaryWh:q(0)}))
  const result = energy(fine, inputs)
  assert.equal(result.firstKnownBreachH, 6)
  assert.equal(result.trajectory[1]!.unmetWh,904)
  assert.equal(result.trajectory[1]!.energyWh,0)
  assert.equal(result.trajectory[2]!.spilledWh,880)
  assert.equal(result.trajectory[2]!.energyWh,5120)
  assert.equal(energy({...bank,initialWh:q(500)},plan()).firstKnownBreachH,0)
  assert.equal(energy({...bank,horizonH:24,intervals:[{startH:0,endH:24,essentialWh:q(5000)}]},
    inputs.slice(1)).firstKnownBreachH,null)
})

test('partial coverage never reports a final margin', () => {
  for (const startH of [23,25,NaN]) {
    const intervals = bank.intervals.map((s,i) => i===1 ? {...s,startH} : s)
    const result = energy({...bank,intervals},plan())
    assert.equal(result.coveredH,24)
    assert.equal(result.endingMarginWh,null)
    assert.equal(result.status,'partial')
  }
  for (const generationWh of [null,q(-1),q(Infinity),{...q(3),expiresMs:2}]) {
    const result = energy(bank,[plan()[0]!,{generationWh,discretionaryWh:q(0)}])
    assert.equal(result.currentWh,4096)
    assert.equal(result.coveredH,24)
    assert.ok(result.reasons.length)
  }
  assert.equal(energy(bank,plan().slice(0,1)).endingMarginWh,null)
  assert.equal(energy({...bank,initialWh:{...q(100),quality:'simulated',atMs:3,expiresMs:4}},plan()).status,'unknown')
})

const tank = { nowMs:2, usableL:q(105), reserveL:q(30) }
const times = [6,32,56]
test('arrival balances before any refill', () => {
  for (const [rate,days,litres] of [[30,2.5,[97.5,65,35]],[40,1.875,[95,155/3,35/3]]] as const) {
    const result = water(tank,q(rate),times)
    assert.equal(result.daysToReserve,days)
    assert.equal(result.arrivals.length,3)
    result.arrivals.forEach((p,i) => {
      assert.ok(Math.abs(p.remainingL-litres[i]!) < 1e-10)
      assert.ok(Math.abs(p.marginL-(litres[i]!-30)) < 1e-10)
    })
    assert.equal(result.currentL,105)
  }
  assert.equal(water({...tank,usableL:q(150)},q(30),times).daysToReserve,4)
  assert.equal(water({...tank,usableL:{...q(150),quality:'forecast'}},q(30),times).currentL,null)
})

test('immediate condition, depletion and unknown usage', () => {
  const low = {...tank,usableL:q(20)}
  const result = water(low,q(30),[24])
  assert.equal(result.daysToReserve,0)
  assert.deepEqual(result.arrivals,[{elapsedH:24,remainingL:0,marginL:-30,unmetL:10}])
  for (const rate of [null,q(0),q(NaN),q(-2)]) {
    const missing = water(low,rate,times)
    assert.equal(missing.daysToReserve,null)
    assert.equal(missing.atOrBelowReserve,true)
    assert.deepEqual(missing.arrivals,[])
  }
  assert.equal(water(tank,q(30),[-1]).status,'partial')
})

test('repeatable without mutating inputs', () => {
  const scenario = plan(600,true)
  const before = structuredClone({bank,scenario,tank,times})
  const run = () => [energy(bank,scenario),water(tank,q(40),times)]
  assert.deepEqual(run(),run())
  assert.deepEqual({bank,scenario,tank,times},before)
})
