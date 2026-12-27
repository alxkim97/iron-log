// Plan builder and Holiday mode. Turns "what equipment do I have, how many
// days, how long per session" into a weekly routine, and builds the short
// maintenance sessions Holiday mode offers. Pure: callers pass the library
// and the numbers derived from history (see planContext in store.js).

// Keys match the library's `equipment` field. Bodyweight is always available.
export const EQUIPMENT = [
  ['Machine', 'Machines'],
  ['Cable', 'Cables'],
  ['Smith Machine', 'Smith machine'],
  ['Dumbbells', 'Dumbbells'],
  ['Barbell', 'Barbell'],
  ['EZ Bar', 'EZ bar'],
  ['Bench', 'Bench'],
  ['Pull-up Bar', 'Pull-up bar'],
  ['Cardio machine', 'Treadmill'],
]
export const GYM_EQUIPMENT = EQUIPMENT.map(([k]) => k)
export const DEFAULT_HOLIDAY = { on: false, equipment: ['Cardio machine'], minutes: 20 }

const norm = s => String(s || '').trim().toLowerCase()

// A library entry is usable when any of its listed equipment is available
// ("Cable, Smith Machine" = either works). Blank equipment = unknown = skipped.
export function hasEquipment(entry, equipment) {
  const parts = String(entry.equipment || '').split(/[,/]/).map(norm).filter(Boolean)
  if (!parts.length) return false
  const have = new Set(['bodyweight', ...equipment.map(norm)])
  return parts.some(p => have.has(p))
}

// Muscle slots per day type, most important first. Truncated to what fits
// in the session, so the tail is what a short day drops.
const TEMPLATES = {
  Full: ['Quads', 'Chest', 'Back', 'Hamstrings', 'Shoulders', 'Glutes', 'Core', 'Biceps', 'Triceps'],
  Upper: ['Chest', 'Back', 'Shoulders', 'Back', 'Triceps', 'Biceps', 'Chest', 'Forearms'],
  Lower: ['Quads', 'Hamstrings', 'Glutes', 'Quads', 'Core', 'Core'],
  Push: ['Chest', 'Shoulders', 'Triceps', 'Chest', 'Shoulders', 'Triceps'],
  Pull: ['Back', 'Back', 'Biceps', 'Forearms', 'Biceps', 'Back'],
  Legs: ['Quads', 'Hamstrings', 'Glutes', 'Quads', 'Core', 'Hamstrings'],
}
const PROGRAM_OF = { Full: 'Other', Upper: 'Upper', Lower: 'Legs', Push: 'Push', Pull: 'Pull', Legs: 'Legs' }

// [day name, template] per days-a-week, with the weekdays they land on
// (0 = Sun). Mon and Sat stay free where the count allows.
export const SPLITS = {
  2: { days: [['Full body A', 'Full'], ['Full body B', 'Full']], dows: [2, 5] },
  3: { days: [['Upper', 'Upper'], ['Lower', 'Lower'], ['Full body', 'Full']], dows: [0, 2, 4] },
  4: { days: [['Upper A', 'Upper'], ['Lower A', 'Lower'], ['Upper B', 'Upper'], ['Lower B', 'Lower']], dows: [0, 2, 3, 5] },
  5: { days: [['Push', 'Push'], ['Pull', 'Pull'], ['Legs', 'Legs'], ['Upper', 'Upper'], ['Lower', 'Lower']], dows: [0, 2, 3, 4, 5] },
  6: { days: [['Push A', 'Push'], ['Pull A', 'Pull'], ['Legs A', 'Legs'], ['Push B', 'Push'], ['Pull B', 'Pull'], ['Legs B', 'Legs']], dows: [0, 1, 2, 3, 4, 5] },
}

// Holiday sessions rotate through these so back-to-back days differ.
const HOLIDAY_TEMPLATES = [
  ['Quads', 'Chest', 'Hamstrings', 'Back', 'Core', 'Shoulders', 'Glutes'],
  ['Glutes', 'Shoulders', 'Quads', 'Triceps', 'Core', 'Chest', 'Hamstrings'],
  ['Hamstrings', 'Chest', 'Quads', 'Back', 'Core', 'Glutes', 'Shoulders'],
]

// Minutes per working set including rest, from the user's own sessions
// (median of the last 30 with a duration). Sessions with cardio or over
// 90 min are skipped: walking time and long weekend sessions aren't the
// pace of a normal lifting day. Falls back to 2.5.
export function minutesPerSet(sessions, isCardio = () => false) {
  const rates = []
  for (const s of sessions) {
    if (!(s.duration > 0) || s.duration > 90 || s.exercises.some(e => isCardio(e.name))) continue
    const n = s.exercises.reduce((a, e) => a + e.sets.filter(x => x.type !== 'warmup').length, 0)
    if (n >= 3) rates.push(s.duration / n)
    if (rates.length >= 30) break
  }
  if (!rates.length) return 2.5
  rates.sort((a, b) => a - b)
  const mid = rates[Math.floor(rates.length / 2)]
  return Math.min(4, Math.max(1.5, Math.round(mid * 10) / 10))
}

// ~1 min to set up each exercise on top of its sets.
export const exercisesThatFit = (minutes, sets, perSet) => Math.max(2, Math.floor(minutes / (sets * perSet + 1)))

function prescription(entry, slot, maintain) {
  const bw = norm(entry.equipment) === 'bodyweight'
  const iso = !entry.secondary?.length
  let reps = entry.name === 'Plank' ? '30–60 s'
    : bw ? (entry.muscle === 'Core' ? '12–20' : '10–20')
    : slot === 0 && !iso ? (maintain ? '8–10' : '6–10')
    : iso ? '12–15' : '8–12'
  const notes = [
    slot === 0 && !iso && !bw ? 'Compound anchor' : '',
    maintain ? 'Stop 2–3 reps short of failure' : '',
  ].filter(Boolean).join(' · ')
  return { name: entry.name, sets: maintain ? 2 : 3, reps, notes }
}

// Familiarity is capped so a well-known compound can still beat a very
// well-known isolation move; ties then go to whichever was done more.
// `avoid` (same day type earlier in the week) costs more than `week`
// (used on any other day) — repeats are allowed, just not preferred.
const bw = e => norm(e.equipment) === 'bodyweight' ? 1 : 0
function pick(muscle, slot, { pool, used, avoid, week, familiarity }) {
  let best = null, bestScore = -Infinity, bestFam = 0
  for (const e of pool) {
    if (e.muscle !== muscle || used.has(norm(e.name))) continue
    const fam = familiarity(e.name)
    const score = Math.min(3, Math.log1p(fam))
      + (slot === 0 && e.secondary?.length ? 1.5 : 0)
      + (/anchor/i.test(e.notes || '') ? 1 : 0)
      - (avoid.has(norm(e.name)) ? 2 : 0)
      - (week.has(norm(e.name)) ? 0.5 : 0)
    // Ties: more familiar, then loaded over bodyweight (a Nordic curl shouldn't
    // beat a leg curl machine on the alphabet), then by name.
    const tie = () => fam > bestFam || (fam === bestFam && (bw(e) < bw(best) || (bw(e) === bw(best) && e.name < best.name)))
    if (score > bestScore || (score === bestScore && tie())) {
      best = e; bestScore = score; bestFam = fam
    }
  }
  return best
}

// Fill a day's slots: the first stays put (the compound); muscles well
// under target (more than halfway short) move up next, once each; the rest
// keep the template's balanced order. Then cut to what fits in the time.
function buildDay(template, { pool, avoid, week = new Set(), familiarity, behind, count, maintain }) {
  const [lead, ...rest] = template
  const promoted = [...new Set(rest)].filter(m => m !== lead && (behind[m] || 0) >= 0.5).sort((a, b) => behind[b] - behind[a])
  const tail = [...rest]
  for (const m of promoted) tail.splice(tail.indexOf(m), 1)
  const ordered = [lead, ...promoted, ...tail]
  const used = new Set()
  const out = []
  for (const muscle of ordered) {
    if (out.length >= count) break
    const e = pick(muscle, out.length, { pool, used, avoid, week, familiarity })
    if (!e) continue
    used.add(norm(e.name))
    out.push(prescription(e, out.length, maintain))
  }
  return out
}

const usablePool = (library, equipment) =>
  library.filter(e => !e.hidden && e.muscle && e.muscle !== 'Cardio' && hasEquipment(e, equipment))

// A weekly routine in the same shape as DEFAULT_ROUTINE.
export function buildPlan({ equipment, days, minutes, library, familiarity = () => 0, behind = {}, perSet = 2.5 }) {
  const split = SPLITS[days] || SPLITS[3]
  const pool = usablePool(library, equipment)
  const count = exercisesThatFit(minutes, 3, perSet)
  const usedBy = {}
  const week = new Set()
  return {
    days: split.days.map(([name, tpl], i) => {
      const avoid = usedBy[tpl] || new Set()
      const exercises = buildDay(TEMPLATES[tpl], { pool, avoid, week, familiarity, behind, count, maintain: false })
      usedBy[tpl] = new Set([...avoid, ...exercises.map(e => norm(e.name))])
      for (const e of exercises) week.add(norm(e.name))
      return { id: `plan-${i}`, name, program: PROGRAM_OF[tpl], dow: split.dows[i], exercises }
    }),
  }
}

// Best exercise for one muscle with this equipment, as an accessory.
export function suggestFor(muscle, { library, equipment, familiarity = () => 0, exclude = [] }) {
  const skip = new Set(exclude.map(norm))
  const pool = usablePool(library, equipment).filter(e => !skip.has(norm(e.name)))
  const e = pick(muscle, 1, { pool, used: new Set(), avoid: new Set(), week: new Set(), familiarity })
  return e ? prescription(e, 1, false) : null
}

// Main lifts (marked anchor/compound) get the long rest.
export const isMainEntry = e => /anchor|compound|main lift/i.test(e?.notes || '')

// Minutes a planned exercise takes: ~45 s per set of work, the rest after
// each set, and a minute to set up.
export const exerciseMinutes = (e, restSecs) => e.sets * (0.75 + restSecs / 60) + 1

// Time-box a planned day: keep exercises in order (most important first)
// while they fit. Always keeps the first one.
export function fitToTime(exercises, minutes, restFor) {
  const out = []
  let used = 0
  for (const e of exercises) {
    const t = exerciseMinutes(e, restFor(e))
    if (out.length && used + t > minutes) break
    out.push(e)
    used += t
  }
  return { exercises: out, minutes: Math.round(used) }
}

// One swap for a planned day: the muscle furthest under target that the
// day doesn't train replaces the day's last accessory whose muscle is
// already on track. null when nothing is far enough behind.
export function swapIdea(day, { library, equipment, familiarity, behind, muscleOf }) {
  const trained = new Set(day.exercises.map(e => muscleOf(e.name)))
  const lag = Object.entries(behind).filter(([m, b]) => b >= 0.5 && !trained.has(m)).sort((a, b) => b[1] - a[1])[0]
  if (!lag) return null
  let index = -1
  day.exercises.forEach((e, i) => { if (!isMainEntry(e) && (behind[muscleOf(e.name)] || 0) < 0.5) index = i })
  if (index < 0) return null
  const add = suggestFor(lag[0], { library, equipment, familiarity, exclude: day.exercises.map(e => e.name) })
  return add ? { muscle: lag[0], index, out: day.exercises[index], in: add } : null
}

// One short full-body maintenance session. `variant` rotates the template
// so consecutive holiday days hit muscles in a different order. Balanced on
// purpose (no catching up on lagging muscles), and paced for ~60 s rests.
const HOLIDAY_PER_SET = 1.5
export function holidaySession({ equipment, minutes, library, familiarity = () => 0, variant = 0, finisher = true }) {
  const pool = usablePool(library, equipment)
  const count = exercisesThatFit(minutes, 2, HOLIDAY_PER_SET)
  const day = (v, avoid) => buildDay(HOLIDAY_TEMPLATES[v % 3], { pool, avoid, familiarity, behind: {}, count, maintain: true })
  const prev = day(variant + 2, new Set())
  const exercises = day(variant, new Set(prev.map(e => norm(e.name))))
  const cardio = !finisher ? null : library
    .filter(e => !e.hidden && e.muscle === 'Cardio' && hasEquipment(e, equipment))
    .sort((a, b) => familiarity(b.name) - familiarity(a.name) || (b.name === 'Treadmill') - (a.name === 'Treadmill'))[0]
  if (cardio) exercises.push({ name: cardio.name, sets: 1, reps: '10–15', notes: 'Optional finisher — easy incline walk if there\'s time' })
  return exercises
}

// ── "How long do you have?" ──
// Which routine day to do now. Not tied to the weekday: the day whose
// program has gone longest without a session wins (never done = longest), so
// a week lost to illness resumes at the day that was missed first instead
// of jumping to whatever today's weekday says. Today's scheduled day gets a
// small bonus to break ties. `sessions` = [{ date, program, title }].
// A session belongs to a day by its title (the day's name); when only one
// day uses a program, the program counts too (older sessions, renamed days).
// Two days on the same program (A/B rotation) are told apart by title alone.
export function pickDay(days, sessions, { today, todayDow, daysBetween }) {
  let best = null, bestScore = -Infinity
  const lc = v => String(v || '').trim().toLowerCase()
  for (const d of days) {
    const uniqueProgram = days.filter(x => x.program === d.program).length === 1
    const mine = s => (d.name && lc(s.title) === lc(d.name)) || (uniqueProgram && s.program === d.program)
    const last = sessions.filter(mine).map(s => s.date).sort().pop()
    const since = last ? daysBetween(last, today) : 30
    const score = since + (d.dow === todayDow ? 1.5 : 0)
    if (score > bestScore) { best = d; bestScore = score }
  }
  return best
}

// Coming back after time off: fewer sets and lighter first week. Returns
// null when the gap is short (under 4 days = normal training).
export function easeBack(gapDays) {
  if (!(gapDays >= 4)) return null
  const heavy = gapDays >= 10
  return {
    gapDays,
    dropSets: 1,
    pct: heavy ? 20 : 10,
    note: `Easing back in · start ~${heavy ? 20 : 10}% lighter, stop 2–3 reps short`,
  }
}

// Apply ease-back to planned exercises: one set fewer (never below 2) and
// a note. Returns new objects; the routine itself is untouched.
// When every exercise is already at 2 sets nothing can be trimmed, so the
// lowest-priority accessories (the last non-main ones) are dropped instead:
// about a fifth of the exercises, at least one, always keeping 3.
export function applyEaseBack(exercises, eb) {
  if (!eb) return exercises
  let out = exercises.map(e => ({ ...e, sets: Math.max(2, e.sets - eb.dropSets), notes: [e.notes, eb.note].filter(Boolean).join(' · ') }))
  const trimmed = out.some((e, i) => e.sets < exercises[i].sets)
  if (!trimmed && out.length > 3) {
    let drop = Math.min(Math.max(1, Math.round(out.length * 0.2)), out.length - 3)
    for (let i = out.length - 1; i >= 0 && drop > 0; i--) if (!isMainEntry(out[i])) { out.splice(i, 1); drop-- }
  }
  return out
}

// ── Today's plan: the week's set budget × the minutes you have ──
// See the "Iron Log Planner" page (2026-11-29) and scripts/planner-proto.
// Counts this week's sets per muscle (primary 1, secondary ½), shares what's
// left across the planned sessions still to come (minus one, as a buffer for
// the day that won't happen), halves muscles trained hard in the last 2 days,
// then fills the minutes: 2 sets of everything needed → 3rd sets where the
// week falls most short → toward "plenty". Main lifts rotate (squat ↔ split
// squat, incline ↔ flat …) and never repeat within 2 days.

export const PLAN_MUSCLES = ['Quads', 'Hamstrings', 'Chest', 'Back', 'Shoulders', 'Glutes', 'Biceps', 'Triceps', 'Forearms', 'Core']
// Weekly fractional sets. Plenty = target + 4. Priority weight decides who
// goes first when time is short (legs lagging; chest + arms are favourites).
export const PLAN_TARGETS = { Quads: 12, Hamstrings: 10, Chest: 14, Back: 12, Shoulders: 10, Glutes: 6, Biceps: 10, Triceps: 10, Forearms: 4, Core: 6 }
export const PLAN_FLOORS = { Quads: 4, Hamstrings: 4, Chest: 4, Back: 4, Shoulders: 4, Glutes: 2, Biceps: 2, Triceps: 2, Forearms: 0, Core: 4 }
export const PLAN_WEIGHTS = { Quads: 1.3, Hamstrings: 1.3, Chest: 1.3, Back: 1.2, Shoulders: 0.9, Glutes: 0.6, Biceps: 1.3, Triceps: 1.3, Forearms: 0.5, Core: 0.8 }
// main: the muscle's first exercise. One of them is fixed for a whole
// 4-week phase (see blockLift) so the numbers stay comparable; one-side-at-a-
// time options are the weekend lift. second: what comes next for the same
// muscle, first usable one wins.
export const PLAN_MENU = {
  Quads: { main: ['Squat (Dumbbell)', 'Smith Squat', 'Bulgarian Split Squat (Dumbbell)'], second: ['Leg Extension'] },
  Hamstrings: { main: ['Romanian Deadlift (Dumbbell)'], second: ['Lying Leg Curl (Dumbbell)'] },
  Chest: { main: ['Smith Bench Press', 'Smith Incline Bench'], second: ['Cable Fly Low-High'] },
  // Seated Cable Row tops out at the 34 kg stack (done for 40 reps), so the
  // chest-supported DB row is the heavier second-phase back lift.
  Back: { main: ['Lat Pulldown', 'Chest Supported Row (Dumbbell)', 'Single Arm Cable Row'], second: ['Chest Supported Row (Dumbbell)', 'Lat Pulldown', 'Straight-Arm Pulldown'] },
  Shoulders: { main: ['Lateral Raise'], second: ['Face Pull'] },
  Glutes: { main: ['Hip Thrust (Smith Machine)'] },
  Biceps: { main: ['Incline DB Curl', 'EZ Bar Curl'] },
  Triceps: { main: ['Tricep Pushdown', 'Tricep Extension Cable'] },
  Forearms: { main: ['Wrist Curl', 'Reverse Curl EZ Bar'] },
  Core: { main: ['Decline Crunch', 'Pallof Press'] },
}
// The 12-week block (29 Nov 2026 → 20 Feb 2027) runs in 4-week phases; each
// phase keeps the same main lift per muscle and the next phase moves to the
// next option. Settings can move the start (prefs.blockStart).
export const BLOCK_START = '2026-11-30' // a Monday: weeks run Mon–Sun
export const PHASE_WEEKS = 4
export const phaseOf = (date, start = BLOCK_START) => {
  const days = Math.floor((Date.parse(date + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 864e5)
  return Math.max(0, Math.floor(days / (7 * PHASE_WEEKS)))
}
// Heavy compounds: long rest, ramp-up sets, never repeated within 2 days.
const PLAN_ANCHORS = new Set(['squat (dumbbell)', 'smith squat', 'bulgarian split squat (dumbbell)', 'romanian deadlift (dumbbell)', 'smith incline bench', 'smith bench press'])
const LOWER = new Set(['Quads', 'Hamstrings', 'Glutes'])
const PER_MUSCLE_CAP = 8   // sets per muscle per session (benefit flattens ~11: Remmert 2025)
const SESSION_CAP = 24     // total working sets per session (practical)
const CHANGEOVER = 2       // minutes to walk to the next station, set the weight, get in position
// Rush days (30 min or less) are supersets: two exercises that don't share
// muscles, alternated with this much rest after each round (Iversen 2021:
// same results in about a third less time).
export const RUSH_MINUTES = 30
const ROUND_REST = 1.25

const planReps = (name, anchor, muscle) => anchor ? (/romanian|bulgarian|squat \(dumbbell\)/i.test(name) ? '8–12' : '6–10')
  : /lateral|wrist|crunch|face pull|pushdown|incline db curl|incline curl/i.test(name) ? '12–20'
  : /fly|leg extension|leg curl|straight-arm|extension cable|pallof/i.test(name) || muscle === 'Core' ? '10–15' : '8–12'

// Rep range to aim for when an exercise has none of its own (routine entry,
// swapped-in or hand-added): the same ranges the planner prescribes.
export const defaultReps = (name, muscle = '') => planReps(name, PLAN_ANCHORS.has(norm(name)), muscle)

// One side at a time (single arm, Bulgarian, single leg): more setup and
// twice the sets in effect, so the planner keeps them for Sat/Sun.
export const isUnilateral = (name, notes = '') => /bulgarian|single[- ](arm|leg)|one[- ]arm|split squat/i.test(name) || /\beach (leg|arm|side)\b|per side/i.test(notes || '')
// Squat variants count as one lift when spacing heavy days.
const family = n => /squat/.test(norm(n)) ? 'squat' : norm(n)

const zeroMuscles = () => Object.fromEntries(PLAN_MUSCLES.map(m => [m, 0]))
const round = n => Math.round(n * 10) / 10

/**
 * minutes        time available today
 * done           sets per muscle so far this week (fractional)
 * recent         sets per muscle in the last 2 days
 * recentNames    exercise names (lower case) done in the last 2 days
 * yesterday      sets per muscle yesterday (and earlier today): such a muscle rests today
 * sessionsLeft   planned sessions still to come this week, today included
 * library        buildLibrary() output · equipment: what the gym has
 * rest           { main, short } seconds from Settings · targets: per-muscle overrides
 * weekend        Sat/Sun: one-side-at-a-time exercises are allowed (default true)
 * phase          4-week phase of the block (phaseOf): picks each muscle's fixed main lift
 * perWeek        sessions planned per week: caps how much of a missed day is made up
 * lastEffort     how hard the last workout was (1–5, 0 = not rated): 1–2 adds a set to the main lifts
 */
export function planToday({ minutes, done = zeroMuscles(), recent = zeroMuscles(), recentNames = new Set(), yesterday = zeroMuscles(), sessionsLeft = 1,
  library, equipment, rest = {}, targets = {}, menu = PLAN_MENU, weekend = true, phase = 0, perWeek = 4, lastEffort = 0 }) {
  const byName = new Map(library.filter(e => !e.hidden).map(e => [norm(e.name), e]))
  const usable = n => { const e = byName.get(norm(n)); return e && hasEquipment(e, equipment) && (weekend || !isUnilateral(e.name, e.notes)) ? e : null }
  const TARGET = { ...PLAN_TARGETS, ...targets }
  const PLENTY = Object.fromEntries(PLAN_MUSCLES.map(m => [m, TARGET[m] + 4]))
  const restMain = (rest.main || 120) / 60, restShort = (rest.short || 60) / 60
  const rush = minutes <= RUSH_MINUTES
  const work = n => /bulgarian|single arm|single-leg/i.test(n) ? 1.6 : 1

  const credit = list => {
    const out = zeroMuscles()
    for (const e of list) {
      const lib = byName.get(norm(e.name))
      if (lib && lib.muscle in out) out[lib.muscle] += e.sets
      for (const s of lib?.secondary || []) if (s in out) out[s] += e.sets / 2
    }
    return out
  }
  const touches = n => { const e = byName.get(norm(n)); return e ? [e.muscle, ...(e.secondary || [])] : [] }
  const overlaps = (a, b) => touches(a.name).includes(b.muscle) || touches(b.name).includes(a.muscle)

  // Blocks: each anchor alone or with one small non-overlapping upper-body
  // accessory in its rest; other accessories paired with each other.
  const blocksOf = list => {
    const anchors = list.filter(e => e.anchor), acc = list.filter(e => !e.anchor).sort((a, b) => b.prio - a.prio)
    const blocks = []
    for (const a of anchors) {
      // Rush: any non-overlapping partner will do (an upper-body one first).
      let i = acc.findIndex(b => !overlaps(a, b) && !LOWER.has(b.muscle))
      if (i < 0 && rush) i = acc.findIndex(b => !overlaps(a, b) && !(LOWER.has(a.muscle) && LOWER.has(b.muscle)))
      blocks.push(i >= 0 ? [a, acc.splice(i, 1)[0]] : [a])
    }
    acc.sort((a, b) => a.prio - b.prio)
    while (acc.length) {
      const a = acc.shift(), i = acc.findIndex(b => !overlaps(a, b))
      blocks.push(i >= 0 ? [a, acc.splice(i, 1)[0]] : [a])
    }
    return blocks
  }
  const timeOf = list => {
    let t = 0, warmL = false, warmU = false
    for (const b of blocksOf(list)) {
      const a = b[0]
      if (a.anchor) {
        const lower = LOWER.has(a.muscle)
        t += (lower ? !warmL : !warmU) ? 2 : 1
        if (lower) warmL = true; else warmU = true
      }
      if (rush && b.length === 2) {
        // Superset: both stations set up once, then rounds of A1 → A2 → rest.
        const rounds = Math.min(b[0].sets, b[1].sets)
        t += 2 * CHANGEOVER - 1 + rounds * (work(b[0].name) + work(b[1].name) + ROUND_REST)
        for (const e of b) t += (e.sets - rounds) * (work(e.name) + restShort)
        continue
      }
      // Otherwise each exercise costs its full sets × (work + rest) plus a
      // changeover (no superset, one rest timer per exercise).
      for (const e of b) t += e.sets * (work(e.name) + (e.anchor ? restMain : restShort)) + CHANGEOVER
    }
    return t
  }

  const per = Math.max(1, sessionsLeft - 1)
  const behind = m => sessionsLeft <= 2 && (done[m] || 0) < PLAN_FLOORS[m]
  const rested = m => (yesterday[m] || 0) >= 2 && !behind(m)
  const want = level => Object.fromEntries(PLAN_MUSCLES.map(m => {
    let s = Math.max(0, level[m] - (done[m] || 0)) / per
    // A missed day isn't piled onto the next ones: at most a normal day's
    // share plus a third. The rest of the shortfall just drops.
    s = Math.min(s, level[m] / Math.max(1, perWeek) * 4 / 3)
    if (level === TARGET && sessionsLeft <= 2 && (done[m] || 0) < PLAN_FLOORS[m]) s = Math.max(s, PLAN_FLOORS[m] - (done[m] || 0))
    if ((recent[m] || 0) >= 4) s *= 0.5
    // Every other day per muscle: trained yesterday → rests today, unless it is
    // late in the week and still under its minimum. Spare time may still give it
    // 2 sets of a different exercise (anything done in the last 2 days is out).
    if (rested(m)) s = level === TARGET ? 0 : Math.min(s, 2)
    return [m, Math.min(PER_MUSCLE_CAP, s)]
  }))
  let list = []
  const totalSets = () => list.reduce((a, e) => a + e.sets, 0)
  const fits = () => timeOf(list) <= minutes && totalSets() <= SESSION_CAP
  const gapOf = level => { const c = credit(list), w = want(level); return Object.fromEntries(PLAN_MUSCLES.map(m => [m, w[m] - c[m]])) }
  const used = n => list.some(e => norm(e.name) === norm(n))
  // Main lift: this phase's fixed lift for the muscle (weekend: its one-side
  // option when there is one). Done in the last 2 days → none today; the
  // muscle's second exercise stands in.
  const recentFamilies = new Set([...recentNames].map(family))
  const fixedLift = m => {
    const opts = (menu[m]?.main || []).filter(n => { const e = byName.get(norm(n)); return e && hasEquipment(e, equipment) })
    const uni = opts.filter(n => isUnilateral(n, byName.get(norm(n)).notes)), two = opts.filter(n => !uni.includes(n))
    if (weekend && uni.length) return uni[phase % uni.length]
    return two.length ? two[phase % two.length] : null
  }
  const mainFor = m => { const n = fixedLift(m); return n && usable(n) && !used(n) && !recentNames.has(norm(n)) && !recentFamilies.has(family(n)) ? n : null }
  const secondFor = m => (menu[m]?.second || []).find(n => usable(n) && !used(n) && !recentFamilies.has(family(n))) || null

  // Fewer exercises, more sets: every muscle that needs work gets its first
  // exercise (2 sets, so short days still cover the body), then those fill up
  // to 3–4 sets before any extra exercise joins.
  // Late in the week, a muscle still under its minimum goes first.
  const urgent = m => sessionsLeft <= 2 && (done[m] || 0) + credit(list)[m] < PLAN_FLOORS[m] ? 2 : 1
  const addAtLevel = (level, secondToo = true) => {
    const skipped = new Set()
    for (let guard = 0; guard < 30; guard++) {
      const gap = gapOf(level)
      const score = k => gap[k] * PLAN_WEIGHTS[k] * urgent(k) * (rested(k) ? 0.3 : 1)
      const m = PLAN_MUSCLES.filter(k => gap[k] >= 1.5 && !skipped.has(k)).sort((a, b) => (urgent(b) - urgent(a)) || score(b) - score(a))[0]
      if (!m) return
      const has = list.filter(e => e.muscle === m).length
      let name = has === 0 ? (mainFor(m) || secondFor(m)) : has === 1 && secondToo ? secondFor(m) : null
      // Rush: one main lift a day, never two lower-body exercises.
      if (rush && name && PLAN_ANCHORS.has(norm(name)) && list.some(e => e.anchor)) name = has === 0 ? secondFor(m) : null
      if (rush && name && LOWER.has(m) && list.some(e => LOWER.has(e.muscle))) name = null
      if (!name) { skipped.add(m); continue }
      const entry = { name: usable(name).name, sets: has === 0 && (rush || (minutes >= 45 && gap[m] >= 2.5)) ? 3 : 2, anchor: PLAN_ANCHORS.has(norm(name)), muscle: m, first: has === 0, prio: list.length }
      list.push(entry)
      if (!fits() && entry.sets === 3) entry.sets = 2
      if (!fits()) { list.pop(); skipped.add(m) }
    }
  }
  const topUp = level => {
    for (let guard = 0; guard < 40; guard++) {
      const gap = gapOf(level), c = credit(list)
      const cand = list.filter(e => e.sets < (e.first ? 4 : 3) && gap[e.muscle] >= 0.75 && c[e.muscle] + 1 <= PER_MUSCLE_CAP)
        .sort((a, b) => (b.first - a.first) || gap[b.muscle] * PLAN_WEIGHTS[b.muscle] - gap[a.muscle] * PLAN_WEIGHTS[a.muscle])
      let added = false
      for (const e of cand) { e.sets++; if (fits()) { added = true; break } e.sets-- }
      if (!added) return
    }
  }
  const easyBump = () => {
    for (const e of list.filter(x => x.first && x.sets < 5)) {
      if (credit(list)[e.muscle] + 1 > PER_MUSCLE_CAP) continue
      e.sets++
      if (fits()) e.easy = true; else e.sets--
    }
  }
  addAtLevel(TARGET, false); topUp(TARGET)
  // Last workout felt easy (1–2): one more set on each main lift, before extras.
  if (lastEffort >= 1 && lastEffort <= 2) easyBump()
  addAtLevel(TARGET); topUp(PLENTY); addAtLevel(PLENTY); topUp(PLENTY)
  if (!list.length) { // not even one block fits: give the most needed main lift anyway
    const m = PLAN_MUSCLES.filter(k => mainFor(k)).sort((a, b) => TARGET[b] * PLAN_WEIGHTS[b] - TARGET[a] * PLAN_WEIGHTS[a])[0]
    if (m) { const n = mainFor(m); list.push({ name: usable(n).name, sets: 2, anchor: PLAN_ANCHORS.has(norm(n)), muscle: m, first: true, prio: 0 }) }
  }

  // Routine-shaped entries in workout order, with pairing notes. On rush days
  // each pair is a superset, labelled A1/A2, B1/B2 …
  const exercises = []
  let letter = 0
  for (const b of blocksOf(list)) {
    const ss = rush && b.length === 2 ? 'ABCDEF'[letter++] : ''
    b.forEach((e, i) => {
      const other = b[1 - i]
      const notes = [e.anchor ? 'Main lift' : '', e.easy ? 'Last one felt easy · +1 set' : '', other ? (ss ? `Superset with ${other.name}` : `Pair with ${other.name}`) : ''].filter(Boolean).join(' · ')
      exercises.push({ name: e.name, sets: e.sets, reps: planReps(e.name, e.anchor, e.muscle), notes, ...(ss ? { superset: `${ss}${i + 1}` } : {}) })
    })
  }
  const after = credit(list)
  const week = Object.fromEntries(PLAN_MUSCLES.map(m => [m, { done: round(done[m] || 0), today: round(after[m]), target: TARGET[m], floor: PLAN_FLOORS[m] }]))
  return { exercises, minutes: Math.round(timeOf(list)), sets: totalSets(), week, rush }
}

// Suggested time for today (v2.14), a hint only; the user still picks.
// options: [{ minutes, sets: { muscle: sets } }] shortest first; `under` =
// sets each muscle still needs to reach its weekly goal. Picks the shortest
// option after which more time adds < 2 sets toward those goals, then one
// step shorter if the last workout was long or hard (`tired`) and that
// loses little.
export function suggestMinutes(options, under, { tired = false } = {}) {
  if (!options.length) return null
  const useful = o => PLAN_MUSCLES.reduce((a, m) => a + Math.min(o.sets[m] || 0, Math.max(0, under[m] || 0)), 0)
  const gain = options.map(useful)
  let i = 0
  while (i < options.length - 1 && gain[i + 1] - gain[i] >= 2) i++
  // Tired: one step shorter, but only if it keeps 75%+ of the useful sets.
  const easier = tired && i > 0 && gain[i - 1] >= gain[i] * 0.75
  if (easier) i--
  const o = options[i]
  const got = m => Math.min(o.sets[m] || 0, Math.max(0, under[m] || 0))
  const muscles = PLAN_MUSCLES.filter(m => got(m) >= 1).sort((a, b) => got(b) - got(a))
  return { minutes: o.minutes, muscles, easier }
}
