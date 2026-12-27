// App state, the offline outbox, and the selectors every view shares.
import * as db from './data.js'
import { applyBlobOp } from './blobs.js'
import { buildLibrary, makeMuscleLookup, normalizeSession, exerciseStats, MUSCLES, round1, loadSteps } from './model.js'
import { DEFAULT_ROUTINE, cloneRoutine } from './routine.js'
import { today, addDays, weekStart, daysBetween, dow, dowMon } from './dates.js'
import { achievementDefs } from './achievements.js'
import { minutesPerSet, holidaySession, swapIdea, isMainEntry, GYM_EQUIPMENT, DEFAULT_HOLIDAY, planToday, phaseOf, BLOCK_START, PLAN_TARGETS, PLAN_MUSCLES, suggestMinutes } from './planner.js'

const DEVICE_KEY = 'il_prefs'
const CACHE_KEY = 'il_cache'
const OUTBOX_KEY = 'il_outbox'

const defaultDevice = { theme: 'system', sound: true, wake: true }
const loadJson = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d } catch { return d } }
const saveJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }

export const DEFAULT_PREFS = { restSecs: 90, priorityMuscles: [] }

export const state = {
  session: null,
  loaded: false,
  view: 'today',
  sessions: [],
  bwLog: [],
  checkins: [],
  userLib: [],
  prefs: { ...DEFAULT_PREFS },
  prefsCloud: true,          // false until iron_prefs exists (SQL not run yet)
  sync: { pending: 0, syncing: false, error: null, at: null, photoError: null },
  device: { ...defaultDevice, ...loadJson(DEVICE_KEY, {}) },
  ui: {},                    // per-view scratch: selected exercise, month, tabs…
  rev: 0,                    // bumps whenever data changes; derived caches key on it
}

export function saveDevice(patch) {
  Object.assign(state.device, patch)
  saveJson(DEVICE_KEY, state.device)
}

// ── Cache (instant + offline open) ──
function cacheData() {
  saveJson(CACHE_KEY, {
    user: state.session?.user?.id, sessions: state.sessions, bwLog: state.bwLog, checkins: state.checkins,
    userLib: state.userLib, prefs: state.prefs, prefsCloud: state.prefsCloud, at: state.sync.at,
  })
}
export function restoreCache() {
  const c = loadJson(CACHE_KEY, null)
  if (!c || c.user !== state.session?.user?.id) return false
  Object.assign(state, {
    sessions: (c.sessions || []).map(normalizeSession), bwLog: c.bwLog || [], checkins: c.checkins || [],
    userLib: c.userLib || [], prefs: { ...DEFAULT_PREFS, ...(c.prefs || {}) }, prefsCloud: c.prefsCloud !== false,
  })
  state.sync.at = c.at || null
  state.loaded = true
  touch(false)
  return true
}
export function clearLocal() {
  try { localStorage.removeItem(CACHE_KEY); localStorage.removeItem(OUTBOX_KEY) } catch {}
}

// ── Outbox: every change is applied locally first, then queued ──
let outbox = loadJson(OUTBOX_KEY, [])
const saveOutbox = () => { saveJson(OUTBOX_KEY, outbox); state.sync.pending = outbox.length }
state.sync.pending = outbox.length

const BLOB_STATE = { iron_bwlog: 'bwLog', iron_checkins: 'checkins', iron_exerciselib: 'userLib', iron_prefs: 'prefs' }

function applyLocal(op) {
  if (op.kind === 'put') {
    const s = normalizeSession(op.session)
    const i = state.sessions.findIndex(x => x.id === s.id)
    if (i === -1) state.sessions.push(s); else state.sessions[i] = s
  } else if (op.kind === 'del') {
    const ids = new Set(op.ids)
    state.sessions = state.sessions.filter(s => !ids.has(s.id))
  } else if (op.kind === 'blob') {
    const k = BLOB_STATE[op.table]
    state[k] = applyBlobOp(op.table, state[k], op.op)
  }
}

let onChange = () => {}
export const setOnChange = fn => { onChange = fn }

function touch(persist = true) {
  state.rev++
  derived = null
  if (persist) cacheData()
}

const isPhotoOp = o => o.kind === 'photo' || o.kind === 'photo-del'
export const pendingPhoto = path => outbox.find(o => o.kind === 'photo' && o.path === path)?.dataUrl || null
export const queuePhoto = (path, dataUrl) => queue({ kind: 'photo', path, dataUrl })
export function queuePhotoDelete(paths) {
  if (!paths.length) return
  // Not uploaded yet → just drop it from the queue.
  const pending = new Set(outbox.filter(o => o.kind === 'photo' && paths.includes(o.path)).map(o => o.path))
  outbox = outbox.filter(o => !(o.kind === 'photo' && pending.has(o.path)))
  const rest = paths.filter(p => !pending.has(p))
  if (rest.length) queue({ kind: 'photo-del', paths: rest })
  else saveOutbox()
}

function queue(...ops) {
  for (const op of ops) applyLocal(op)
  outbox.push(...ops)
  saveOutbox()
  touch()
  onChange()
  flush()
}

let flushing = null
export function flush() {
  if (flushing) return flushing
  if (!outbox.length || !state.session) return Promise.resolve()
  flushing = (async () => {
    state.sync.syncing = true
    onChange()
    try {
      let i = 0
      while (i < outbox.length) {
        const head = outbox[i]
        // Photos never block sessions: a failed upload waits for the next flush.
        if (isPhotoOp(head)) {
          try {
            if (head.kind === 'photo') await db.uploadPhoto(head.path, await (await fetch(head.dataUrl)).blob())
            else await db.deletePhotos(head.paths)
            outbox.splice(i, 1)
            saveOutbox()
            state.sync.photoError = null
          } catch (e) {
            state.sync.photoError = db.isMissingBucket(e) ? 'setup' : (e?.message || String(e))
            i++
          }
          continue
        }
        let n = 1
        if (head.kind === 'put' || head.kind === 'del') {
          while (i + n < outbox.length && outbox[i + n].kind === head.kind) n++
          const batch = outbox.slice(i, i + n)
          if (head.kind === 'put') {
            const latest = new Map(batch.map(o => [o.session.id, o.session]))
            await db.putSessions([...latest.values()])
          } else {
            await db.deleteSessions([...new Set(batch.flatMap(o => o.ids))])
          }
        } else {
          while (i + n < outbox.length && outbox[i + n].kind === 'blob' && outbox[i + n].table === head.table) n++
          const ops = outbox.slice(i, i + n)
          try {
            let cur = await db.readBlob(head.table)
            for (const o of ops) cur = applyBlobOp(head.table, cur, o.op)
            await db.writeBlob(head.table, cur)
          } catch (e) {
            if (!(head.table === 'iron_prefs' && db.isMissingTable(e))) throw e
            state.prefsCloud = false // kept on this device until the table exists
          }
        }
        outbox.splice(i, n)
        saveOutbox()
      }
      state.sync.error = null
      state.sync.at = new Date().toISOString()
      cacheData()
    } catch (e) {
      state.sync.error = e?.message || String(e)
    } finally {
      state.sync.syncing = false
      flushing = null
      onChange()
    }
  })()
  return flushing
}

// ── Load ──
export async function loadAll() {
  await flush()
  if (outbox.some(o => !isPhotoOp(o))) throw new Error(state.sync.error || 'Offline')
  const missing = Symbol('missing')
  const blob = t => db.readBlob(t).catch(e => { if (t === 'iron_prefs' && db.isMissingTable(e)) return missing; throw e })
  const [sessions, bw, ci, lib, prefs] = await Promise.all([
    db.fetchSessions(), blob('iron_bwlog'), blob('iron_checkins'), blob('iron_exerciselib'), blob('iron_prefs'),
  ])
  state.sessions = sessions.map(normalizeSession)
  state.bwLog = Array.isArray(bw) ? bw : []
  state.checkins = Array.isArray(ci) ? ci : []
  state.userLib = Array.isArray(lib) ? lib : []
  const wasLocalOnly = !state.prefsCloud
  state.prefsCloud = prefs !== missing
  // Table just created: push what this device kept meanwhile instead of
  // replacing it with an empty row.
  const promote = prefs === null && wasLocalOnly && Object.keys(state.prefs).length > Object.keys(DEFAULT_PREFS).length
  if (prefs !== missing && !promote) state.prefs = { ...DEFAULT_PREFS, ...(prefs || {}) }
  for (const op of outbox) applyLocal(op) // anything queued meanwhile
  if (promote) { outbox.push({ kind: 'blob', table: 'iron_prefs', op: { type: 'merge', patch: { ...state.prefs } } }); saveOutbox(); flush() }
  state.loaded = true
  state.sync.at = new Date().toISOString()
  state.sync.error = null
  touch()
}

// ── Mutations ──
export function saveSession(s) {
  const clean = normalizeSession(s)
  clean.totalVol = Math.round(sessionVol(clean) * 100) / 100
  for (const e of clean.exercises) e.totalVol = Math.round(exerciseStats(e, isCardio(e.name)).vol * 100) / 100
  queue({ kind: 'put', session: clean })
  return clean
}
export const saveSessions = list => queue(...list.map(s => ({ kind: 'put', session: normalizeSession(s) })))
export const deleteSessions = ids => queue({ kind: 'del', ids })
export const blobOp = (table, op) => queue({ kind: 'blob', table, op })
export const setPrefs = patch => blobOp('iron_prefs', { type: 'merge', patch })

// "For Claude" notes (v2.13): suggestions/questions typed in the app, read by
// the helper (`node scripts/iron-claude.js notes`). prefs.claudeNotes =
// { id: { at, text, done? } }.
export const claudeNotes = () => Object.entries(state.prefs.claudeNotes || {})
  .map(([id, n]) => ({ id, ...n })).filter(n => n && n.text).sort((a, b) => String(b.at).localeCompare(String(a.at)))
const setNote = (id, value) => blobOp('iron_prefs', { type: 'mapSet', key: 'claudeNotes', id, value })
export function addClaudeNote(text) {
  const t = String(text || '').trim().slice(0, 2000)
  if (t) setNote('n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), { at: new Date().toISOString(), text: t })
}
export function toggleClaudeNote(id) {
  const n = (state.prefs.claudeNotes || {})[id]
  if (n) setNote(id, { ...n, done: n.done ? undefined : new Date().toISOString() })
}
export const deleteClaudeNote = id => setNote(id, null)

export const routine = () => state.prefs.routine || DEFAULT_ROUTINE
export const setRoutine = r => setPrefs({ routine: cloneRoutine(r) })

// ── Derived (rebuilt when rev changes) ──
let derived = null
function D() {
  if (derived) return derived
  const library = buildLibrary(state.userLib)
  const lookup = makeMuscleLookup(library)
  const sorted = [...state.sessions].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0))
  const ex = new Map()
  for (let i = sorted.length - 1; i >= 0; i--) {
    const s = sorted[i]
    for (const e of s.exercises) {
      const k = e.name.toLowerCase()
      if (!ex.has(k)) ex.set(k, { key: k, name: e.name, entries: [] })
      const rec = ex.get(k)
      rec.name = e.name
      rec.entries.push({ date: s.date, sid: s.id, gym: s.gymId || null, ex: e, st: exerciseStats(e, lookup(e.name).primary === 'Cardio') })
    }
  }
  derived = { library, lookup, sorted, ex, vol: new Map() }
  return derived
}

export const library = () => D().library
export const muscles = name => D().lookup(name)
export const isCardio = name => D().lookup(name).primary === 'Cardio'
export const sortedSessions = () => D().sorted
export const exerciseIndex = () => D().ex
// Your own rep target for an exercise (Exercises page or the range chip in a
// workout), kept on its library entry. '' = use the routine / planner range.
export const targetReps = name => library().find(e => e.name.toLowerCase() === String(name || '').trim().toLowerCase())?.reps || ''
export function setTargetReps(name, reps) {
  const cur = library().find(e => e.name.toLowerCase() === String(name || '').trim().toLowerCase())
  const { id, guessed, hidden, ...keep } = cur || { name, muscle: muscles(name).primary, secondary: muscles(name).secondary || [] }
  blobOp('iron_exerciselib', { type: 'upsert', item: { ...keep, name: keep.name || name, reps: String(reps || '').trim() } })
}
export const historyFor = name => D().ex.get(String(name || '').trim().toLowerCase()) || null
export const sessionById = id => state.sessions.find(s => s.id === id) || null

export function sessionVol(s) {
  const cache = derived?.vol
  if (cache?.has(s)) return cache.get(s)
  const v = s.exercises.reduce((a, e) => a + exerciseStats(e, isCardio(e.name)).vol, 0)
  cache?.set(s, v)
  return v
}

// Last time this exercise was done, before a given date (or ever). With a
// gym, that gym's last time wins (machines differ between gyms); otherwise
// the latest anywhere.
export function lastFor(name, beforeDate = '9999', exceptId = null, gymId = null) {
  const h = historyFor(name)
  if (!h) return null
  let any = null
  for (let i = h.entries.length - 1; i >= 0; i--) {
    const e = h.entries[i]
    if (e.date > beforeDate || e.sid === exceptId) continue
    if (!gymId || e.gym === gymId) return e
    any ||= e
  }
  return any
}

// Best-ever numbers, optionally ignoring one session (to detect new PRs).
export function bestFor(name, exceptId = null) {
  const h = historyFor(name)
  let maxW = 0, e1 = 0, vol = 0
  for (const e of h?.entries || []) {
    if (e.sid === exceptId) continue
    maxW = Math.max(maxW, e.st.maxW); e1 = Math.max(e1, e.st.e1rm); vol = Math.max(vol, e.st.vol)
  }
  return { maxW, e1rm: e1, vol }
}

export function sessionsBetween(from, to) {
  return sortedSessions().filter(s => s.date >= from && s.date <= to)
}

// Working sets per muscle in a date range: primary 1, secondary ½.
export function muscleSets(from, to) {
  const out = Object.fromEntries(MUSCLES.map(m => [m.key, 0]))
  for (const s of sessionsBetween(from, to)) {
    for (const e of s.exercises) {
      const m = muscles(e.name)
      if (!m.primary || m.primary === 'Cardio') continue
      const n = e.sets.filter(x => x.type !== 'warmup').length
      if (m.primary in out) out[m.primary] += n
      for (const sec of m.secondary) if (sec in out) out[sec] += n / 2
    }
  }
  for (const k in out) out[k] = round1(out[k])
  return out
}

// Days since each muscle last worked (primary or secondary).
export function lastTrained() {
  const out = {}
  for (const s of sortedSessions()) {
    for (const e of s.exercises) {
      const m = muscles(e.name)
      for (const k of [m.primary, ...m.secondary]) if (k && k !== 'Cardio' && !out[k]) out[k] = s.date
    }
  }
  return out
}

// Weeks in a row (ending this week, or last week if this one's still young)
// with at least `min` sessions.
export function weekStreak(min = 3) {
  const counts = new Map()
  for (const s of state.sessions) { const w = weekStart(s.date); counts.set(w, (counts.get(w) || 0) + 1) }
  // Days marked sick / day off count toward their week so time off doesn't break the streak.
  for (const d of Object.keys(state.prefs.offDays || {})) { const w = weekStart(d); counts.set(w, (counts.get(w) || 0) + 1) }
  let w = weekStart(today())
  if ((counts.get(w) || 0) < min) w = addDays(w, -7)
  let n = 0
  while ((counts.get(w) || 0) >= min) { n++; w = addDays(w, -7) }
  return n
}

export function latestBw() {
  return [...state.bwLog].sort((a, b) => b.date.localeCompare(a.date))[0] || null
}

export function achievements() {
  return achievementDefs({ sessions: state.sessions, bwLog: state.bwLog, checkins: state.checkins, volOf: sessionVol })
}

// ── Gyms ──
// Each { id, name, equipment: [keys], weights: { key: { max, step } },
// caps: { exercise name (lower case): heaviest kg } }.
export const gyms = () => state.prefs.gyms || []
export const activeGym = () => gyms().find(g => g.id === state.prefs.activeGym) || null
export const gymById = id => gyms().find(g => g.id === id) || null
export const saveGym = g => setPrefs({ gyms: [...gyms().filter(x => x.id !== g.id), g] })
export const setActiveGym = id => setPrefs({ activeGym: id || null })
export function deleteGym(id) {
  setPrefs({ gyms: gyms().filter(g => g.id !== id), ...(state.prefs.activeGym === id ? { activeGym: null } : {}) })
}

// Heaviest weight and increment for an exercise at a gym: a per-exercise
// cap beats the equipment-wide range. No gym set up: the exercise's own max
// (library `max`, e.g. the cable stack) still stops the weight hints.
export function gymLoad(name, gym = activeGym()) {
  const entry = library().find(e => e.name.toLowerCase() === String(name).toLowerCase())
  const own = Number(entry?.max) || null
  // Real weight steps from the equipment (v2.15): ladder or fixed step.
  const steps = loadSteps(entry?.equipment)
  if (!gym) return { ...steps, ...(own ? { limit: own } : {}) }
  const w = String(entry?.equipment || '').split(/[,/]/).map(s => gym.weights?.[s.trim()]).find(Boolean) || {}
  return { ...steps, limit: gym.caps?.[String(name).toLowerCase()] || own || w.max || null, step: w.step || steps.step || null }
}
export function setCap(name, kg) {
  const g = activeGym()
  if (!g) {
    const cur = library().find(e => e.name.toLowerCase() === String(name || '').trim().toLowerCase())
    const { id, guessed, hidden, max, ...keep } = cur || { name, muscle: muscles(name).primary, secondary: muscles(name).secondary || [] }
    return blobOp('iron_exerciselib', { type: 'upsert', item: { ...keep, name: keep.name || name, ...(kg > 0 ? { max: kg } : {}) } })
  }
  const caps = { ...(g.caps || {}) }
  if (kg > 0) caps[name.toLowerCase()] = kg
  else delete caps[name.toLowerCase()]
  saveGym({ ...g, caps })
}

// Rest after a set: main lifts get the long rest, everything else the short one. 0 = off.
export const isMainLift = (name, entry) =>
  isMainEntry(entry) || /anchor/i.test(library().find(e => e.name.toLowerCase() === name.toLowerCase())?.notes || '')
export const restFor = main => main ? (state.prefs.restSecs ?? 90) : (state.prefs.restShort ?? 90)

// ── Body measurements (cm), keyed by date ──
export const MEASURES = [['waist', 'Waist'], ['chest', 'Chest'], ['arm', 'Arm'], ['thigh', 'Thigh']]
export const measurements = () => Object.entries(state.prefs.measure || {}).map(([date, v]) => ({ date, ...v })).sort((a, b) => b.date.localeCompare(a.date))
export function setMeasurement(date, values) {
  const all = { ...(state.prefs.measure || {}) }
  if (values) all[date] = values
  else delete all[date]
  setPrefs({ measure: all })
}

// Days off logged on purpose ('sick' or 'rest'), keyed by date.
export const offDay = date => (state.prefs.offDays || {})[date] || null
export function setOffDay(date, kind) {
  const all = { ...(state.prefs.offDays || {}) }
  if (kind) all[date] = kind
  else delete all[date]
  setPrefs({ offDays: all })
}

// Today's plan (planner.js planToday) from this week's log, the minutes you
// have, the active gym and the rest timers. Weeks run Mon–Sun.
export const plannedPerWeek = () => state.prefs.plannedPerWeek ?? 4
export const planTargets = () => state.prefs.planTargets || {}
// The weekly goal per muscle the planner aims for (defaults + your overrides).
export const weekTargets = () => ({ ...PLAN_TARGETS, ...planTargets() })

// Sets per muscle in a list of workout exercises (draft or plan entries):
// primary 1, secondary ½. Plan entries have a number of sets, drafts a list.
export function setsByMuscle(exercises) {
  const out = Object.fromEntries(PLAN_MUSCLES.map(m => [m, 0]))
  for (const e of exercises || []) {
    const m = muscles(e.name)
    const n = Array.isArray(e.sets) ? e.sets.filter(x => x.type !== 'warmup').length : Number(e.sets) || 0
    if (m.primary in out) out[m.primary] += n
    for (const s of m.secondary) if (s in out) out[s] += n / 2
  }
  return out
}

// Too much for a muscle? At its weekly goal already, trained hard (2+ sets)
// yesterday, or 8+ sets today (benefit flattens past that). `extra` = the
// workout in progress. Returns one line per muscle that's over.
const WARN_KEY = 'il_warn_ok'
export const overworkSkipped = () => loadJson(WARN_KEY, '') === today()
export const skipOverworkToday = () => saveJson(WARN_KEY, today())
export function overworkFor(names, extra = []) {
  const t = today(), y = addDays(t, -1)
  const week = muscleSets(weekStart(t), t), yest = muscleSets(y, y), now = muscleSets(t, t), add = setsByMuscle(extra)
  const goal = weekTargets(), out = [], seen = new Set()
  for (const name of names) {
    const m = muscles(name).primary
    if (!m || !(m in goal) || seen.has(m)) continue
    seen.add(m)
    const wk = round1((week[m] || 0) + add[m]), td = round1((now[m] || 0) + add[m])
    if (wk >= goal[m]) out.push(`${m} is done for this week (${wk}/${goal[m]} sets)`)
    else if ((yest[m] || 0) >= 2) out.push(`${m} was trained yesterday, so it hasn't had a day's rest`)
    else if (td >= 8) out.push(`${m} already has ${td} sets today`)
  }
  return out
}
// Suggested minutes for the time sheet: plans for each choice compared
// against what's still missing this week (`suggestMinutes` in planner.js).
export function suggestedTime(choices = [20, 30, 45, 60]) {
  const t = today(), done = muscleSets(weekStart(t), t), goal = weekTargets()
  const under = Object.fromEntries(PLAN_MUSCLES.map(m => [m, Math.max(0, (goal[m] || 0) - (done[m] || 0))]))
  const last = sortedSessions()[0]
  const gap = last ? daysBetween(last.date, t) : 9
  const tired = !!last && gap <= 1 && ((Number(last.duration) || 0) >= 90 || (last.effort || 0) >= 4)
  const options = choices.map(minutes => ({ minutes, sets: setsByMuscle(todaysPlan(minutes).exercises) }))
  return suggestMinutes(options, under, { tired })
}

export function todaysPlan(minutes) {
  const t = today(), from = weekStart(t)
  const near = sessionsBetween(addDays(t, -2), t)
  const daysTrained = new Set(sessionsBetween(from, t).map(s => s.date)).size
  const last = sortedSessions()[0]
  const p = planToday({
    minutes,
    done: muscleSets(from, t),
    recent: muscleSets(addDays(t, -2), t),
    yesterday: muscleSets(addDays(t, -1), t),
    recentNames: new Set(near.flatMap(s => s.exercises.map(e => e.name.toLowerCase()))),
    // Can't be more sessions left than days left in the week (Mon–Sun).
    sessionsLeft: Math.max(1, Math.min(plannedPerWeek() - daysTrained, 7 - dowMon(t))),
    perWeek: plannedPerWeek(),
    phase: phaseOf(t, state.prefs.blockStart || BLOCK_START),
    lastEffort: last && daysBetween(last.date, t) <= 7 ? last.effort || 0 : 0,
    library: library(),
    equipment: gymEquipment(),
    rest: { main: restFor(true) || 120, short: restFor(false) || 60 },
    targets: planTargets(),
    weekend: [0, 6].includes(dow(t)),
  })
  p.exercises = p.exercises.map(e => ({ ...e, reps: targetReps(e.name) || e.reps }))
  return p
}

// A short full-body mix for a time-boxed day: balanced across muscles, 2 sets each.
export function quickFullBody(minutes, variant = 0) {
  return holidaySession({ ...planContext(), equipment: gymEquipment(), minutes, variant, finisher: false })
}

// ── Plan builder / Holiday mode ──
export const gymEquipment = () => activeGym()?.equipment || state.prefs.equipment || GYM_EQUIPMENT

// How far each muscle is under its weekly minimum over the last 7 days.
export function weekBehind() {
  const sets = muscleSets(addDays(today(), -6), today())
  return Object.fromEntries(MUSCLES.map(m => [m.key, Math.max(0, 1 - sets[m.key] / m.min)]))
}

// Today's swap suggestion for a routine day (see swapIdea in planner.js).
export function swapFor(day, gym = activeGym()) {
  const ctx = planContext()
  return swapIdea(day, { ...ctx, behind: weekBehind(), equipment: gym?.equipment || gymEquipment(), muscleOf: n => muscles(n).primary })
}
export const holiday = () => ({ ...DEFAULT_HOLIDAY, ...(state.prefs.holiday || {}) })
export const setHoliday = patch => setPrefs({ holiday: { ...holiday(), ...patch } })

// What the planner reads from history: how often each exercise has been
// done, how far each muscle is under its minimum over the last 4 weeks
// (0 = on target, 1 = untouched), and the user's own minutes per set.
export function planContext() {
  const { ex, library: lib, sorted, lookup } = D()
  const sets = muscleSets(addDays(today(), -27), today())
  return {
    library: lib,
    familiarity: name => ex.get(name.toLowerCase())?.entries.length || 0,
    behind: Object.fromEntries(MUSCLES.map(m => [m.key, Math.max(0, 1 - sets[m.key] / 4 / m.min)])),
    perSet: minutesPerSet(sorted, n => lookup(n).primary === 'Cardio'),
  }
}

export function todaysHoliday() {
  const h = holiday()
  const done = sessionsBetween(addDays(today(), -13), today()).filter(s => s.title === 'Holiday').length
  return holidaySession({ ...planContext(), equipment: h.equipment, minutes: h.minutes, variant: done })
}

export const plannedThisWeek = r => (r || routine()).days.filter(d => d.dow != null).length
export const isToday = d => d === today()
export { daysBetween, dow }
