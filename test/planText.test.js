import test from 'node:test'
import assert from 'node:assert/strict'
import { planText } from '../src/planText.js'

test('plan as text: sets, reps, kg, note', () => {
  assert.equal(planText({ title: "Today's plan", date: 'Thu 31 Dec', minutes: 45, note: 'Go ~10% lighter today.', rows: [
    { name: 'Smith Incline Bench', sets: 4, reps: '6–10', kg: 47.5 },
    { name: 'Decline Crunch', sets: 3, reps: '12–15', kg: 0 },
    { name: 'Treadmill', sets: 0, reps: '30 min' },
  ] }), "Today's plan · Thu 31 Dec · about 45 min\nGo ~10% lighter today.\n\nSmith Incline Bench: 4 × 6–10, 47.5 kg\nDecline Crunch: 3 × 12–15\nTreadmill: 30 min")
})

test('supersets keep their tag and get one line of explanation', () => {
  const out = planText({ title: 'T', date: 'D', rows: [{ name: 'A', sets: 2, reps: '8', kg: 10, ss: 'A1' }, { name: 'B', sets: 2, reps: '8', kg: 5, ss: 'A2' }] })
  assert.match(out, /^A1 A: 2 × 8, 10 kg$/m)
  assert.match(out, /superset/)
})
