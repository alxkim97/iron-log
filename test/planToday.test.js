import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLibrary } from '../src/model.js'
import { planToday, PLAN_MUSCLES, PLAN_FLOORS, PLAN_TARGETS, GYM_EQUIPMENT } from '../src/planner.js'

const library = buildLibrary([])
const zero = () => Object.fromEntries(PLAN_MUSCLES.map(m => [m, 0]))
const base = { library, equipment: GYM_EQUIPMENT, rest: { main: 120, short: 60 } }

// Replays a week the way the app will: each session sees what came before.
function week(days, planned) {
  const done = zero(), last = new Map(), out = []
  let prevDay = -9, prev = zero(), prevNames = new Set()
  days.forEach((d, i) => {
    const near = d.day - prevDay <= 2
    const p = planToday({ ...base, minutes: d.minutes, done, recent: near ? prev : zero(), recentNames: near ? prevNames : new Set(),
      sessionsLeft: Math.max(1, planned - i), lastDone: n => last.get(n) || '' })
    const credit = Object.fromEntries(PLAN_MUSCLES.map(m => [m, p.week[m].today]))
    for (const m of PLAN_MUSCLES) done[m] += credit[m]
    for (const e of p.exercises) last.set(e.name.toLowerCase(), String(d.day).padStart(2, '0'))
    out.push(p); prev = credit; prevNames = new Set(p.exercises.map(e => e.name.toLowerCase())); prevDay = d.day
  })
  return { sessions: out, done }
}

test('every plan fits its minutes and the 24-set cap', () => {
  for (const minutes of [20, 30, 45, 60, 90]) {
    const p = planToday({ ...base, minutes, sessionsLeft: 4 })
    assert.ok(p.minutes <= minutes, `${minutes} min → ${p.minutes}`)
    assert.ok(p.sets <= 24)
    assert.ok(p.exercises.length >= 1)
  }
})

test('a 20-minute day still starts with a main lift', () => {
  const p = planToday({ ...base, minutes: 20, sessionsLeft: 4 })
  assert.match(p.exercises[0].notes, /Compound anchor/)
})

test('current schedule (4 × 20–30 min) clears every floor', () => {
  const { done, sessions } = week([{ day: 0, minutes: 25 }, { day: 2, minutes: 30 }, { day: 4, minutes: 20 }, { day: 6, minutes: 25 }], 4)
  for (const m of PLAN_MUSCLES) assert.ok(done[m] >= PLAN_FLOORS[m], `${m} ${done[m]}`)
  for (const s of sessions) assert.ok(s.sets >= 6)
})

test('goal schedule (4 × 45–60 min) reaches every target', () => {
  const { done } = week([{ day: 0, minutes: 50 }, { day: 2, minutes: 45 }, { day: 4, minutes: 60 }, { day: 6, minutes: 50 }], 4)
  for (const m of PLAN_MUSCLES) assert.ok(done[m] >= PLAN_TARGETS[m], `${m} ${done[m]}`)
})

test('two sessions in a planned-4 week still clear the big-muscle floors', () => {
  const { done } = week([{ day: 1, minutes: 30 }, { day: 5, minutes: 45 }], 4)
  for (const m of ['Quads', 'Hamstrings', 'Chest', 'Back', 'Shoulders']) assert.ok(done[m] >= PLAN_FLOORS[m], `${m} ${done[m]}`)
})

test('a main lift done in the last 2 days is swapped for its alternative', () => {
  const p = planToday({ ...base, minutes: 45, sessionsLeft: 3, recentNames: new Set(['smith squat', 'smith incline bench']) })
  const names = p.exercises.map(e => e.name)
  assert.ok(!names.includes('Smith Squat') && !names.includes('Smith Incline Bench'))
  assert.ok(names.includes('Smith Bench Press'))
})

test('missing equipment drops exercises that need it', () => {
  const p = planToday({ ...base, equipment: ['Dumbbells', 'Bench'], minutes: 45, sessionsLeft: 3 })
  for (const e of p.exercises) assert.match(library.find(x => x.name === e.name).equipment, /Dumbbells|Bodyweight|Bench/)
})

test('a met target gets nothing more that week', () => {
  const done = { ...zero(), Chest: 20, Triceps: 14, Shoulders: 14 }
  const p = planToday({ ...base, minutes: 45, sessionsLeft: 2, done })
  assert.equal(p.week.Chest.today, 0)
})
