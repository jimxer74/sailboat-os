import test from 'node:test'
import assert from 'node:assert/strict'
import { derive, type Plan, type Scenario, type Input, type Activity } from '../src/energy-inputs/index.js'
import { energy } from '../src/resource-outlook/index.js'

const hour = 3600000
const nowMs = hour
function q<U extends string>(value: number, unit: U): Input<U> {
  return { value, unit, source: 'fictional assumption', quality: 'entered',
    issuedMs: 1, receivedMs: 2, expiresMs: 2 * hour,
    validFromMs: nowMs, validToMs: nowMs + 4 * hour }
}
const array = { rated: q(500,'Wp'), retained: q(0.8,'fraction'), chargeLimit: q(300,'DC W') }
const plan: Plan = {
  nowMs, array, horizonH: 4, steps: [
    { startH: 0, endH: 2, base: q(100,'battery W') },
    { startH: 2, endH: 3, base: q(100,'battery Wh') },
    { startH: 3, endH: 4, base: q(100,'battery W') },
  ]
}
const ac = { power: q(800,'AC W'), duration: q(0.25,'h'), efficiency: q(0.8,'fraction') }
const dc: Activity = { power: q(100,'battery W'), duration: q(0.5,'h'), efficiency: 'battery-side' }
function scenario(day: Input<'POA W/m2'> | null, activities: Activity[] | null): Scenario {
  return { name: 'fictional sensitivity', steps: [
    { irradiance: day, activities },
    { irradiance: q(500,'POA W/m2'), activities: [] },
    { irradiance: q(0,'POA W/m2'), activities: [] },
  ] }
}
const sun = { ...q(1000,'POA W/m2'), quality: 'forecast' as const, expiresMs: nowMs + 1 }
const baseline = scenario(sun, [])
const stock = (value: number) => ({...q(value,'battery Wh'), atMs: nowMs})
function project(result: ReturnType<typeof derive>) {
  return energy({ ...result.schedule, initialWh: stock(1000), capacityWh: stock(2000),
    reserveWh: stock(800) }, result.balances)
}

test('mixed daylight, cap, night and optional demand feed RES-01', () => {
  const before = structuredClone({ plan, baseline })
  const normal = derive(plan,baseline)
  assert.equal(normal.status,'complete')
  assert.equal(normal.expiresMs,sun.expiresMs)
  assert.equal(normal.coveredH,4)
  assert.deepEqual(normal.balances.map(b => b.generationWh?.value),[600,200,0])
  assert.deepEqual(normal.schedule.intervals.map(i => i.essentialWh?.value),[200,100,100])
  assert.equal(project(normal).endingMarginWh,600)
  const low = derive(plan,scenario({...sun,value:125,quality:'simulated'},[ac,dc]))
  assert.deepEqual(low.schedule,normal.schedule)
  assert.equal(low.balances[0]?.generationWh?.quality,'estimated')
  assert.equal(low.basis.scenario.steps[0]?.irradiance?.quality,'simulated')
  assert.equal(low.balances[0]?.discretionaryWh?.value,300)
  assert.equal(project(low).endingMarginWh,-200)
  assert.equal(project(low).firstKnownBreachH,2)
  assert.deepEqual(derive(plan,baseline),normal)
  assert.deepEqual({ plan, baseline },before)
})

test('unknown limit is explicit, missing configuration is not zero', () => {
  const potential = derive({...plan,array:{...array,chargeLimit:'unknown'}},baseline)
  assert.equal(potential.capKnown,false)
  assert.equal(potential.balances[0]?.generationWh?.value,800)
  for (const config of [null,{...array,chargeLimit:null},{...array,retained:q(1.1,'fraction')}]) {
    const result = derive({...plan,array:config},baseline)
    assert.equal(result.balances[0]?.generationWh,null)
    assert.equal(result.schedule.intervals[0]?.essentialWh?.value,200)
    assert.equal(project(result).endingMarginWh,null)
  }
})

test('bad irradiance evidence does not erase independent loads or later intervals', () => {
  for (const bad of [null,{...sun,expiresMs:nowMs},{...sun,receivedMs:nowMs+1},
    {...sun,validToMs:nowMs+hour},{...sun,value:NaN},{...sun,quality:'observed' as const},
    {...sun,unit:'GHI W/m2' as 'POA W/m2'}]) {
    const result = derive(plan,scenario(bad,[]))
    assert.equal(result.status,'partial')
    assert.equal(result.coveredH,0)
    assert.equal(result.balances[0]?.generationWh,null)
    assert.equal(result.balances[0]?.discretionaryWh?.value,0)
    assert.equal(result.balances[2]?.generationWh?.value,0)
    assert.equal(project(result).endingMarginWh,null)
  }
})

test('invalid optional demand and missing base cannot create free energy', () => {
  for (const activities of [null,[{...ac,efficiency:q(0,'fraction')}],
    [{...dc,efficiency:q(1,'fraction')}],[{...ac,duration:q(3,'h')}]] as const) {
    const result = derive(plan,scenario(sun,activities && [...activities]))
    assert.equal(result.balances[0]?.discretionaryWh,null)
    assert.equal(project(result).endingMarginWh,null)
  }
  for (const base of [null,q(0,'battery W')]) {
    const result = derive({...plan,steps:plan.steps.map(s => ({...s,base}))},baseline)
    assert.equal(project(result).endingMarginWh,base ? 1000 : null)
  }
})

test('gap, overlap and incomplete validity limit the shared usable prefix', () => {
  for (const startH of [1,2.5]) {
    const steps = plan.steps.map((s,i) => i === 1 ? {...s,startH} : s)
    assert.equal(project(derive({...plan,steps},baseline)).coveredH,2)
  }
  const rated = {...array.rated,validToMs:nowMs+2*hour}
  const partial = derive({...plan,array:{...array,rated}},baseline)
  assert.equal(partial.coveredH,2)
  assert.equal(project(partial).endingMarginWh,null)
  assert.equal(derive({...plan,horizonH:0},baseline).status,'unknown')
})
