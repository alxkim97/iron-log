// Prototype: "what should I do today?" from weekly set targets + minutes available.
// Pure. Muscles/secondaries come from Iron Log's DEFAULT_LIBRARY (+ 2 new entries).
import { DEFAULT_LIBRARY } from '../../src/model.js'

const L = (name, muscle, secondary = [], equipment = '') => ({ name, muscle, secondary, equipment })
const LIB = new Map([...DEFAULT_LIBRARY,
  L('Bulgarian Split Squat (Dumbbell)', 'Quads', ['Glutes'], 'Dumbbells'),
  L('Lying Leg Curl (Dumbbell)', 'Hamstrings', [], 'Dumbbells'),
  L('Nordic Curl (Negative)', 'Hamstrings', [], 'Bodyweight'),
].map(e => [e.name, e]))

export const MUSCLES = ['Quads', 'Hamstrings', 'Chest', 'Back', 'Shoulders', 'Glutes', 'Biceps', 'Triceps', 'Forearms', 'Core']
// Three tiers (fractional sets/week): floor = protect it, target = plan for it, plenty = only with spare time.
export const FLOOR = { Quads: 4, Hamstrings: 4, Chest: 4, Back: 4, Shoulders: 4, Glutes: 2, Biceps: 2, Triceps: 2, Forearms: 0, Core: 0 }
export const TARGET = { Quads: 12, Hamstrings: 10, Chest: 14, Back: 12, Shoulders: 10, Glutes: 6, Biceps: 10, Triceps: 10, Forearms: 4, Core: 4 }
export const PLENTY = { Quads: 16, Hamstrings: 14, Chest: 18, Back: 16, Shoulders: 14, Glutes: 10, Biceps: 14, Triceps: 14, Forearms: 8, Core: 8 }
// Priority when time is short (legs + chest are the lagging muscles).
const WEIGHT = { Quads: 1.3, Hamstrings: 1.3, Chest: 1.3, Back: 1, Shoulders: 0.9, Glutes: 0.6, Biceps: 1.3, Triceps: 1.3, Forearms: 0.5, Core: 0.5 }

// Stable menu: `main` options rotate (each lift repeats every other time → progression works);
// `iso` is the second exercise for a muscle that still needs sets.
export const MENU = {
  Quads: { main: ['Smith Squat', 'Bulgarian Split Squat (Dumbbell)'], iso: 'Leg Extension' },
  Hamstrings: { main: ['Romanian Deadlift (Dumbbell)'], iso: 'Lying Leg Curl (Dumbbell)' },
  Chest: { main: ['Smith Incline Bench', 'Smith Bench Press'], iso: 'Cable Fly Low-High' },
  Back: { main: ['Lat Pulldown', 'Single Arm Cable Row'], iso: 'Straight-Arm Pulldown' },
  Shoulders: { main: ['Lateral Raise'], iso: 'Face Pull' },
  Glutes: { main: ['Hip Thrust (Smith Machine)'] },
  Biceps: { main: ['Incline DB Curl', 'EZ Bar Curl'] },
  Triceps: { main: ['Tricep Extension Cable', 'Tricep Pushdown'] },
  Forearms: { main: ['Wrist Curl', 'Reverse Curl EZ Bar'] },
  Core: { main: ['Decline Crunch', 'Pallof Press'] },
}
const ANCHORS = new Set(['Smith Squat', 'Bulgarian Split Squat (Dumbbell)', 'Romanian Deadlift (Dumbbell)', 'Smith Incline Bench', 'Smith Bench Press'])
const LOWER = new Set(['Quads', 'Hamstrings', 'Glutes'])
const UNILATERAL = new Set(['Bulgarian Split Squat (Dumbbell)', 'Single Arm Cable Row'])
const REPS = name => ANCHORS.has(name) ? (/Romanian|Bulgarian/.test(name) ? '8–12' : '6–10')
  : /Lateral|Wrist|Crunch|Face/.test(name) ? '12–20' : /Fly|Leg Extension|Leg Curl|Straight|Tricep Extension/.test(name) ? '10–15' : '8–12'

const SESSION_SETS = 24 // practical cap on total working sets in one session (fatigue, quality)
const CAP = 8          // max fractional sets per muscle per session (Remmert 2025: benefit flattens ~11)
const REST = { main: 2, short: 1, pair: 0.75 } // min; `pair` = between the two halves of a superset
const work = n => UNILATERAL.has(n) ? 1.4 : 0.75
const muscleSet = n => { const e = LIB.get(n); return [e.muscle, ...e.secondary] }
const overlaps = (a, b) => muscleSet(a).includes(LIB.get(b).muscle) || muscleSet(b).includes(LIB.get(a).muscle)

export function credit(exs) {
  const out = Object.fromEntries(MUSCLES.map(m => [m, 0]))
  for (const e of exs) {
    const lib = LIB.get(e.name)
    out[lib.muscle] += e.sets
    for (const s of lib.secondary) if (s in out) out[s] += e.sets / 2
  }
  return out
}

// Blocks: each anchor alone or paired with one small non-overlapping accessory
// (the accessory sits in the anchor's rest, so the anchor still gets ~2.5 min);
// remaining accessories paired with each other. Ramp-up: 2 min before the first
// lower and first upper anchor, 1 min before other anchors.
export function pairAndTime(exs) {
  const anchors = exs.filter(e => e.anchor), acc = exs.filter(e => !e.anchor).sort((a, b) => b.prio - a.prio)
  const blocks = []
  for (const a of anchors) {
    const i = acc.findIndex(b => !overlaps(a.name, b.name) && !LOWER.has(b.muscle))
    blocks.push(i >= 0 ? [a, acc.splice(i, 1)[0]] : [a])
  }
  acc.sort((a, b) => a.prio - b.prio)
  while (acc.length) {
    const a = acc.shift(), i = acc.findIndex(b => !overlaps(a.name, b.name))
    blocks.push(i >= 0 ? [a, acc.splice(i, 1)[0]] : [a])
  }
  let t = 0, warmL = false, warmU = false
  for (const b of blocks) {
    const a = b[0]
    if (a.anchor) {
      const lower = LOWER.has(a.muscle)
      t += (lower ? !warmL : !warmU) ? 2 : 1
      if (lower) warmL = true; else warmU = true
    }
    if (b.length === 1) t += a.sets * (work(a.name) + (a.anchor ? REST.main : REST.short)) + 1
    else {
      const rounds = Math.max(b[0].sets, b[1].sets)
      t += b[0].sets * (work(b[0].name) + REST.pair) + b[1].sets * (work(b[1].name) + REST.pair) + 2
      if (a.anchor) t += rounds * 0.25 // a little extra so the anchor gets its full rest
    }
  }
  return { minutes: Math.round(t), blocks }
}

const zero = () => Object.fromEntries(MUSCLES.map(m => [m, 0]))

// done = fractional sets so far this week; recent = sets in the last 2 days;
// sessionsLeft includes today; uses = how often each muscle's main lift was picked (rotation).
export function planToday({ minutes, done, recent = zero(), recentNames = new Set(), sessionsLeft, uses = {} }) {
  // Plan as if one of the remaining planned sessions won't happen (irregular weeks):
  // a mild front-load that protects the week without emptying the last days.
  const per = Math.max(1, sessionsLeft - 1)
  const fresh = m => recent[m] >= 4 ? 0.5 : 1          // trained hard in the last 2 days → half today
  const want = level => {
    const out = {}
    for (const m of MUSCLES) {
      let s = Math.max(0, level[m] - done[m]) / per
      if (level === TARGET && sessionsLeft <= 2 && done[m] < FLOOR[m]) s = Math.max(s, FLOOR[m] - done[m]) // protect the floor
      out[m] = Math.min(CAP, s * fresh(m))
    }
    return out
  }
  let list = []
  const fits = () => pairAndTime(list).minutes <= minutes && list.reduce((a, e) => a + e.sets, 0) <= SESSION_SETS
  const gapOf = level => { const c = credit(list), w = want(level), base = Object.fromEntries(MUSCLES.map(m => [m, w[m] - c[m]])); return base }

  // Add exercises at 2 sets, most important muscle first, while they fit.
  const addAtLevel = level => {
    const skipped = new Set()
    for (let guard = 0; guard < 25; guard++) {
      const gap = gapOf(level)
      const m = MUSCLES.filter(k => gap[k] >= 1.5 && !skipped.has(k)).sort((a, b) => gap[b] * WEIGHT[b] - gap[a] * WEIGHT[a])[0]
      if (!m) return
      const has = list.filter(e => e.muscle === m).length
      const mains = MENU[m].main, first = mains[(uses[m] || 0) % mains.length]
      const main = [first, ...mains.filter(x => x !== first)].find(x => !recentNames.has(x))
      const name = has === 0 ? (main || MENU[m].iso) : has === 1 && main ? MENU[m].iso : null
      if (!name || list.some(e => e.name === name)) { skipped.add(m); continue }
      const e = { name, sets: 2, reps: REPS(name), anchor: ANCHORS.has(name), muscle: m, prio: list.length }
      list.push(e)
      if (!fits()) { list.pop(); skipped.add(m) }
    }
  }
  // Add one set at a time where the gap is biggest (max 3 sets; anchors 4), while it fits.
  const topUp = (level, maxAcc) => {
    for (let guard = 0; guard < 40; guard++) {
      const gap = gapOf(level), c = credit(list)
      const cand = list.filter(e => e.sets < (e.anchor ? 4 : maxAcc) && gap[e.muscle] >= 0.75 && c[e.muscle] + 1 <= CAP)
        .sort((a, b) => gap[b.muscle] * WEIGHT[b.muscle] - gap[a.muscle] * WEIGHT[a.muscle])
      let added = false
      for (const e of cand) { e.sets++; if (fits()) { added = true; break } e.sets-- }
      if (!added) return
    }
  }
  addAtLevel(TARGET)     // 1. every muscle that needs work today, 2 sets each
  topUp(TARGET, 3)       // 2. third sets where the week needs them
  addAtLevel(PLENTY)     // 3. spare time: more muscles toward "plenty"
  topUp(PLENTY, 3)       // 4. and more sets
  if (!list.length) {    // 20 min and nothing fits: still give the top anchor
    const m = MUSCLES.sort((a, b) => TARGET[b] * WEIGHT[b] - TARGET[a] * WEIGHT[a])[0]
    list.push({ name: MENU[m].main[0], sets: 2, reps: REPS(MENU[m].main[0]), anchor: true, muscle: m, prio: 0 })
  }
  const { minutes: est, blocks } = pairAndTime(list)
  return { exercises: list, blocks, minutes: est, credit: credit(list) }
}

// Run a week: [{ day, minutes }], planned = sessions you intend this week.
export function simulateWeek(days, planned) {
  const done = zero(), uses = {}, log = []
  let prevDay = -9, prev = zero(), prevNames = new Set()
  days.forEach((d, i) => {
    const recent = d.day - prevDay <= 2 ? prev : zero()
    const recentNames = d.day - prevDay <= 2 ? prevNames : new Set()
    const p = planToday({ minutes: d.minutes, done, recent, recentNames, sessionsLeft: Math.max(1, planned - i), uses })
    for (const e of p.exercises) if (MENU[e.muscle].main.includes(e.name)) uses[e.muscle] = (uses[e.muscle] || 0) + 1
    for (const m of MUSCLES) done[m] += p.credit[m]
    log.push({ ...d, ...p }); prev = p.credit; prevNames = new Set(p.exercises.map(e => e.name)); prevDay = d.day
  })
  return { log, done }
}
