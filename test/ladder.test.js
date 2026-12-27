import test from 'node:test'
import assert from 'node:assert/strict'
import { suggestNext, loadSteps, LADDERS } from '../src/model.js'

const sets = list => list.map(([weight, reps]) => ({ type: 'working', weight, reps }))

test('ladders match the Building C weights logged', () => {
  for (const w of [11.3, 20.4, 22.7, 24.9, 27.2, 34]) assert.ok(LADDERS.cable.includes(w), `cable ${w}`)
  assert.equal(LADDERS.machine.at(-1), 72)
  assert.deepEqual(LADDERS.dumbbells.slice(-2), [25, 31.5])
})

test('next weight is the next real rung (27 Dec 2026 workout)', () => {
  const cable = { ...loadSteps('Cable'), limit: 34 }
  const db = { ...loadSteps('Dumbbells'), limit: 31.5 }
  assert.equal(suggestNext(sets([[11.3, 16], [11.3, 16]]), [10, 15], false, cable), 13.6)    // Cable Fly
  assert.equal(suggestNext(sets([[10, 20]]), [10, 15], false, db), 12.5)                     // Leg Curl top set
  assert.equal(suggestNext(sets([[15, 20], [15, 20]]), [12, 20], false, db), 17.5)           // Wrist Curl
  assert.equal(suggestNext(sets([[25, 20], [25, 20]]), [8, 12], false, db), 31.5)            // past 25: the hex pair
  assert.equal(suggestNext(sets([[24.9, 12], [27.2, 8]]), [8, 12], false, cable), null)      // row: not at the top yet
})

test('easy last time = two rungs; at the max = nothing', () => {
  const cable = { ...loadSteps('Cable'), limit: 34 }
  assert.equal(suggestNext(sets([[11.3, 15]]), [10, 15], false, { ...cable, effort: 2 }), 15.9)
  assert.equal(suggestNext(sets([[34, 40]]), [12, 15], false, cable), null)
  assert.equal(suggestNext(sets([[72, 16]]), [10, 15], false, { ...loadSteps('Machine'), limit: 72 }), null)
})

test('Smith / barbell use a fixed step; unknown equipment keeps the old default', () => {
  assert.deepEqual(loadSteps('Smith Machine'), { step: 5 })
  assert.equal(suggestNext(sets([[60, 10]]), [6, 10], false, loadSteps('Smith Machine')), 65)
  assert.equal(suggestNext(sets([[10, 15]]), [10, 15], false, loadSteps('Kettlebell')), 11)
})
