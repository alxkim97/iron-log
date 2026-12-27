import test from 'node:test'
import assert from 'node:assert/strict'
import { weekStart, sunWeekStart, dowMon } from '../src/dates.js'
import { phaseOf } from '../src/planner.js'

test('training weeks run Monday to Sunday; check-ins keep Sunday keys', () => {
  assert.equal(weekStart('2026-12-28'), '2026-12-28') // Mon
  assert.equal(weekStart('2027-01-03'), '2026-12-28') // Sun → same week
  assert.equal(weekStart('2026-12-27'), '2026-12-21') // Sun belongs to the week before
  assert.equal(dowMon('2026-12-28'), 0)
  assert.equal(dowMon('2027-01-03'), 6)
  assert.equal(sunWeekStart('2026-12-30'), '2026-12-27')
})

test('phase 2 of the block starts Monday 28 Dec, phase 3 on 25 Jan', () => {
  assert.equal(phaseOf('2026-12-27'), 0)
  assert.equal(phaseOf('2026-12-28'), 1)
  assert.equal(phaseOf('2027-01-24'), 1)
  assert.equal(phaseOf('2027-01-25'), 2)
})
