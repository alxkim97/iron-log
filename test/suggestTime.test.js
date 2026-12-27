import test from 'node:test'
import assert from 'node:assert/strict'
import { suggestMinutes } from '../src/planner.js'

const opt = (minutes, sets) => ({ minutes, sets })
// Real 27 Dec 2026 numbers: 30 min of supersets already does what 45 does.
const under = { Quads: 3, Hamstrings: 6, Chest: 10, Back: 6, Shoulders: 4, Glutes: 1.5, Biceps: 3, Triceps: 6, Forearms: 4, Core: 2 }
const dec27 = [
  opt(20, { Hamstrings: 4, Forearms: 3 }),
  opt(30, { Hamstrings: 4, Chest: 3, Back: 3, Biceps: 1.5, Forearms: 3 }),
  opt(45, { Hamstrings: 4.5, Chest: 2, Back: 2, Glutes: 3, Biceps: 1, Forearms: 3 }),
  opt(60, { Hamstrings: 4.5, Chest: 2, Back: 2, Shoulders: 2, Glutes: 3, Biceps: 1, Forearms: 3 }),
]

test('picks the shortest time after which more time adds under 2 useful sets', () => {
  const s = suggestMinutes(dec27, under)
  assert.equal(s.minutes, 30)
  assert.deepEqual(s.muscles.slice(0, 2), ['Hamstrings', 'Chest'])
})

test('tired steps back only when the shorter option keeps 75% of the useful sets', () => {
  assert.equal(suggestMinutes(dec27, under, { tired: true }).minutes, 30) // 20 min keeps 7 of 14.5
  const flat = [opt(20, { Chest: 7.5 }), opt(30, { Chest: 9.5 }), opt(45, { Chest: 10 })]
  const s = suggestMinutes(flat, { Chest: 10 }, { tired: true })
  assert.equal(s.minutes, 20)
  assert.equal(s.easier, true)
})

test('sets past a muscle goal count for nothing; a done week suggests the shortest', () => {
  const s = suggestMinutes([opt(20, { Chest: 4 }), opt(45, { Chest: 12 })], { Chest: 0 })
  assert.equal(s.minutes, 20)
  assert.deepEqual(s.muscles, [])
  assert.equal(suggestMinutes([opt(20, { Back: 3 }), opt(45, { Back: 9 })], { Back: 12 }).minutes, 45)
})
