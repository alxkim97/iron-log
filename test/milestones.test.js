import test from 'node:test'
import assert from 'node:assert/strict'
import { milestoneFor, MILESTONES } from '../src/milestones.js'
import { e1rm } from '../src/model.js'

test('bench 60 × 8 at 76 kg is exactly the 1× step, next 1.25×', () => {
  const m = milestoneFor('Smith Bench Press', e1rm(60, 8), 76)
  assert.equal(m.reached, 3)
  assert.deepEqual(m.next, { x: 1.25, kg: 95, set: 75, reps: 8 })
})
test('the suggested set always reaches the step', () => {
  for (const [name, steps] of Object.entries(MILESTONES)) for (const bw of [62, 75.7, 76.8, 80, 91]) for (const x of steps) {
    const m = milestoneFor(name, x * bw - 0.01, bw)
    assert.equal(m.next.x, x)
    assert.ok(e1rm(m.next.set, m.next.reps) >= x * bw - 1e-9)
  }
})
test('top step has no next; other lifts, no weight or no max give null', () => {
  assert.equal(milestoneFor('Smith Squat', 300, 76).next, null)
  assert.equal(milestoneFor('Lat Pulldown', 80, 76), null)
  assert.equal(milestoneFor('Smith Squat', 60, 0), null)
  assert.equal(milestoneFor('Smith Squat', 0, 76), null)
})
