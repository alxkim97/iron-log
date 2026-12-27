import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLibrary } from '../src/model.js'
import { suggestNext } from '../src/model.js'
import { phaseOf } from '../src/planner.js'
import { planToday, defaultReps, applyEaseBack, easeBack, PLAN_MUSCLES, PLAN_FLOORS, PLAN_TARGETS, GYM_EQUIPMENT } from '../src/planner.js'

const library = buildLibrary([])
const zero = () => Object.fromEntries(PLAN_MUSCLES.map(m => [m, 0]))
const base = { library, equipment: GYM_EQUIPMENT, rest: { main: 120, short: 60 } }

// Replays a week the way the app will: each session sees what came before.
function week(days, planned) {
  const done = zero(), last = new Map(), out = []
  let prevDay = -9, prev = zero(), prevNames = new Set()
  days.forEach((d, i) => {
    const near = d.day - prevDay <= 2
    const p = planToday({ ...base, weekend: d.day === 0 || d.day === 6, minutes: d.minutes, done, recent: near ? prev : zero(), recentNames: near ? prevNames : new Set(),
      yesterday: d.day - prevDay === 1 ? prev : zero(), sessionsLeft: Math.max(1, Math.min(planned - i, 7 - d.day)), lastDone: n => last.get(n) || '' })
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
  assert.match(p.exercises[0].notes, /Main lift/)
})

// Times now count one rest timer per exercise plus a changeover (pairs are a
// note only), so short sessions cover less than they used to on paper.
test('current schedule (4 × 20–30 min) clears the big floors and gives every muscle something', () => {
  const { done, sessions } = week([{ day: 0, minutes: 25 }, { day: 2, minutes: 30 }, { day: 4, minutes: 20 }, { day: 6, minutes: 25 }], 4)
  for (const m of ['Quads', 'Hamstrings', 'Chest', 'Shoulders', 'Glutes']) assert.ok(done[m] >= PLAN_FLOORS[m], `${m} ${done[m]}`)
  for (const m of PLAN_MUSCLES.filter(k => PLAN_FLOORS[k] > 0)) assert.ok(done[m] >= PLAN_FLOORS[m] * 0.35, `${m} ${done[m]}`)
  for (const s of sessions) assert.ok(s.sets >= 4)
})

test('goal schedule (4 × 45–60 min) gets the big muscles to 75%+ of target and clears every floor', () => {
  const { done } = week([{ day: 0, minutes: 50 }, { day: 2, minutes: 45 }, { day: 4, minutes: 60 }, { day: 6, minutes: 50 }], 4)
  for (const m of ['Quads', 'Hamstrings', 'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps']) assert.ok(done[m] >= PLAN_TARGETS[m] * 0.75, `${m} ${done[m]}`)
  for (const m of PLAN_MUSCLES) assert.ok(done[m] >= PLAN_FLOORS[m], `${m} ${done[m]}`)
})

test('an hour is about 8 exercises / 16 sets, not 11 / 22', () => {
  const p = planToday({ ...base, minutes: 60, sessionsLeft: 4 })
  assert.ok(p.exercises.length <= 9 && p.sets <= 18, `${p.exercises.length} ex, ${p.sets} sets`)
})

test('two sessions in a planned-4 week still get most of the big-muscle floors', () => {
  const { done } = week([{ day: 1, minutes: 30 }, { day: 5, minutes: 45 }], 4)
  for (const m of ['Quads', 'Hamstrings', 'Chest', 'Back', 'Shoulders']) assert.ok(done[m] >= PLAN_FLOORS[m] * 0.7, `${m} ${done[m]}`)
})

test('ease-back with everything at 2 sets drops the last accessories, keeps main lifts', () => {
  const ex = [{ name: 'A', sets: 2, notes: 'Main lift' }, { name: 'B', sets: 2, notes: '' }, { name: 'C', sets: 2, notes: '' }, { name: 'D', sets: 2, notes: '' }, { name: 'E', sets: 2, notes: '' }, { name: 'F', sets: 2, notes: '' }]
  const out = applyEaseBack(ex, easeBack(5))
  assert.deepEqual(out.map(e => e.name), ['A', 'B', 'C', 'D', 'E'])
  assert.ok(out.every(e => e.sets === 2 && /Easing back/.test(e.notes)))
  assert.equal(applyEaseBack(ex.slice(0, 3), easeBack(5)).length, 3)
  assert.equal(applyEaseBack([{ name: 'A', sets: 3, notes: '' }, ...ex.slice(1)], easeBack(5)).length, 6)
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

// ── v2.7.3 ──
test('weekdays never use one-side-at-a-time lifts; weekends may', () => {
  const uni = /bulgarian|single arm|single-leg|reverse lunge/i
  for (const minutes of [30, 45, 60]) {
    const wk = planToday({ ...base, minutes, sessionsLeft: 4, weekend: false })
    assert.ok(!wk.exercises.some(e => uni.test(e.name)), wk.exercises.map(e => e.name).join(', '))
  }
  const we = planToday({ ...base, minutes: 60, sessionsLeft: 4, weekend: true })
  assert.ok(we.exercises.some(e => uni.test(e.name)), 'weekend plan should include one')
})

test('a squat yesterday (any variant) keeps the next day from squatting again', () => {
  const p = planToday({ ...base, minutes: 45, sessionsLeft: 3, weekend: false, recentNames: new Set(['squat (dumbbell)']),
    recent: { ...zero(), Quads: 2 } })
  assert.ok(!p.exercises.some(e => /squat/i.test(e.name)), p.exercises.map(e => e.name).join(', '))
})

test('every plan entry carries a rep range, and defaultReps covers swapped-in lifts', () => {
  const p = planToday({ ...base, minutes: 60, sessionsLeft: 4, weekend: false })
  for (const e of p.exercises) assert.match(e.reps, /\d+–\d+/)
  assert.equal(defaultReps('Squat (Dumbbell)'), '8–12')
  assert.equal(defaultReps('Tricep Pushdown'), '12–20')
  assert.equal(defaultReps('Incline DB Curl'), '12–20')
})

test('back shows up in a 30-minute weekday plan when it is behind', () => {
  const p = planToday({ ...base, minutes: 30, sessionsLeft: 3, weekend: false, done: { ...zero(), Chest: 4, Quads: 4, Biceps: 3, Triceps: 5 } })
  assert.ok(p.exercises.some(e => /pulldown|row/i.test(e.name)), p.exercises.map(e => e.name).join(', '))
})

// ── v2.9.0 ──
test('main lifts stay the same for a whole 4-week phase, then move on', () => {
  const chestMain = phase => planToday({ ...base, minutes: 45, sessionsLeft: 4, weekend: false, phase }).exercises.find(e => /bench/i.test(e.name))?.name
  assert.equal(chestMain(0), 'Smith Bench Press')
  assert.equal(chestMain(1), 'Smith Incline Bench')
  assert.equal(phaseOf('2026-12-27'), 0) // block starts Mon 30 Nov since v2.11
  assert.equal(phaseOf('2026-12-28'), 1)
})

test('an hour is fewer exercises with more sets: main lifts get 3+', () => {
  const p = planToday({ ...base, minutes: 60, sessionsLeft: 4, weekend: false })
  assert.ok(p.exercises.length <= 7, `${p.exercises.length} exercises`)
  for (const e of p.exercises.filter(x => /Main lift/.test(x.notes))) assert.ok(e.sets >= 3, `${e.name} ${e.sets}`)
})

test('an easy last workout adds a set to the main lifts', () => {
  const plain = planToday({ ...base, minutes: 60, sessionsLeft: 4, weekend: false })
  const easy = planToday({ ...base, minutes: 60, sessionsLeft: 4, weekend: false, lastEffort: 2 })
  assert.ok(easy.exercises.some(e => /felt easy/.test(e.notes)))
  const main = n => plain.exercises.find(e => e.name === n)?.sets || 0
  assert.ok(easy.exercises.some(e => /felt easy/.test(e.notes) && e.sets === main(e.name) + 1))
})

test('missed days are not piled onto the last session of the week', () => {
  const p = planToday({ ...base, minutes: 90, sessionsLeft: 1, perWeek: 4, weekend: false })
  for (const m of ['Chest', 'Quads', 'Back']) assert.ok(p.week[m].today <= PLAN_TARGETS[m] / 4 * 4 / 3 + 1.5, `${m} ${p.week[m].today}`)
})

test('effort steers the weight suggestion', () => {
  const last = [{ weight: 60, reps: 10 }, { weight: 60, reps: 10 }]
  assert.equal(suggestNext(last, [6, 10], false, { effort: 3 }), 62.5)
  assert.equal(suggestNext(last, [6, 10], false, { effort: 2 }), 65)
  assert.equal(suggestNext(last, [6, 10], false, { effort: 5 }), null)
  assert.equal(suggestNext(last, [6, 10], false, { effort: 1, limit: 63 }), 62.5)
})

test('a muscle trained yesterday rests today (spare time: 2 sets of something different)', () => {
  const yesterday = { ...zero(), Quads: 4, Chest: 3 }
  const short = planToday({ ...base, minutes: 30, sessionsLeft: 3, weekend: false, yesterday, recentNames: new Set(['squat (dumbbell)', 'smith bench press']) })
  assert.ok(!short.exercises.some(e => /squat|leg extension|bench|fly/i.test(e.name)), short.exercises.map(e => e.name).join(', '))
  const long = planToday({ ...base, minutes: 90, sessionsLeft: 3, weekend: false, yesterday, recentNames: new Set(['squat (dumbbell)', 'smith bench press']) })
  assert.ok(long.week.Quads.today <= 2 && long.week.Chest.today <= 2.5, `Quads ${long.week.Quads.today}, Chest ${long.week.Chest.today}`)
  // Late in the week, under the minimum: it is trained anyway.
  const late = planToday({ ...base, minutes: 45, sessionsLeft: 1, weekend: false, yesterday, done: { ...zero(), Quads: 0 } })
  assert.ok(late.week.Quads.today >= 2)
})

test('back-to-back days (Sat, Sun, Mon, Tue) still clear every floor, core included', () => {
  const { done } = week([{ day: 0, minutes: 50 }, { day: 1, minutes: 45 }, { day: 2, minutes: 45 }, { day: 6, minutes: 50 }], 4)
  for (const m of PLAN_MUSCLES) assert.ok(done[m] >= PLAN_FLOORS[m], `${m} ${done[m]}`)
  assert.ok(done.Core >= 4)
})

test('rush days (≤30 min) are supersets: one main lift, no two leg lifts, labelled A1/A2', () => {
  for (const minutes of [20, 25, 30]) {
    const p = planToday({ ...base, minutes, sessionsLeft: 4, weekend: false })
    assert.ok(p.rush)
    assert.ok(p.minutes <= minutes, `${minutes} → ${p.minutes}`)
    const mains = p.exercises.filter(e => /Main lift/.test(e.notes))
    assert.ok(mains.length <= 1, `${minutes}: ${mains.length} main lifts`)
    const lower = p.exercises.filter(e => ['Quads', 'Hamstrings', 'Glutes'].includes(library.find(x => x.name === e.name)?.muscle))
    assert.ok(lower.length <= 1, `${minutes}: ${lower.map(e => e.name)}`)
    assert.equal(p.exercises[0].superset, 'A1')
    assert.equal(p.exercises[1].superset, 'A2')
  }
  const p20 = planToday({ ...base, minutes: 20, sessionsLeft: 4, weekend: false })
  assert.ok(p20.sets >= 6, `20 min only ${p20.sets} sets`)
  assert.ok(!planToday({ ...base, minutes: 45, sessionsLeft: 4 }).exercises.some(e => e.superset))
})
