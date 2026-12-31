// The workout screen. Two modes, one UI:
//  live — at the gym: elapsed clock, previous numbers as placeholders, tick a
//         set to log it (an empty tick takes last time's numbers), rest timer.
//         The draft lives in localStorage, so closing the app loses nothing.
//  edit — backfill or fix a session: date + duration fields, typing a value
//         ticks the set.
// Only ticked sets are saved.
import { openModal, confirmBox, toast, esc, icon } from './ui.js'
import {
  state, saveSession, deleteSessions, sessionById, lastFor, bestFor, isCardio, muscles, routine, latestBw, blobOp, historyFor, queuePhotoDelete,
  activeGym, gymById, gymLoad, setCap, isMainLift, restFor, targetReps, setTargetReps,
  overworkFor, overworkSkipped, skipOverworkToday,
  setsByMuscle,
} from './store.js'
import { EFFORT, effortPicker } from './effort.js'
import { addPhotos, photoImg } from './photos.js'
import { openGuide } from './guideview.js'
import { defaultReps } from './planner.js'
import { PROGRAMS, programColor, parseRepRange, suggestNext, fmtKg, fmtSet, exerciseStats, fmtVol } from './model.js'
import { dayById, dayForDate } from './routine.js'
import { today, clock, longDate, relDay, shortDate } from './dates.js'
import { pickExercise } from './picker.js'
import { bodyMap, sessionLevels, muscleBreakdown } from './bodymap.js'
import { exThumb, weekChart } from './components.js'
import { movesBlock } from './musclesheet.js'
import { warmupFor, stretchFor } from './warmups.js'
import { startRest, stopRest, adjustRest, restBar, restoreRest, setRestEndHandler, unlockAudio, restState, enableRestAlert } from './timer.js'

const LIVE_KEY = 'il_draft'
const loadLive = () => { try { return JSON.parse(localStorage.getItem(LIVE_KEY) || 'null') } catch { return null } }
let live = loadLive()
let shown = null          // the draft on screen (live or an edit draft)
let modal = null
let dirty = false
let hooks = { rerender: () => {}, afterSave: () => {} }

export const initWorkout = h => { hooks = { ...hooks, ...h }; if (live?.rest) restoreRest(live.rest) }
export const liveDraft = () => live
export const workoutOpen = () => !!modal

function persistLive() {
  try { live ? localStorage.setItem(LIVE_KEY, JSON.stringify(live)) : localStorage.removeItem(LIVE_KEY) } catch {}
}
setRestEndHandler(r => { if (live) { live.rest = r; persistLive() } })

const uid = () => Math.random().toString(36).slice(2, 9)
const genId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
const str = v => v ? fmtKg(v) : ''

// Rep target, most specific first: your own (set on the exercise), then the
// plan / routine entry, then the routine, then the planner's default.
function rangeFor(name, entry) {
  const mine = parseRepRange(targetReps(name))
  if (mine) return mine
  const own = parseRepRange(entry?.reps)
  if (own) return own
  for (const d of routine().days) for (const e of d.exercises) if (e.name.toLowerCase() === name.toLowerCase()) { const r = parseRepRange(e.reps); if (r) return r }
  if (isCardio(name)) return null
  // Nothing set for it (swapped in, hand-added): show the planner's range so there is always a target.
  return parseRepRange(defaultReps(name, muscles(name).primary))
}

function makeExercise(name, { entry = null, date = today(), exceptId = null, count = null, values = false, gymId = activeGym()?.id || null } = {}) {
  const last = lastFor(name, date, exceptId, gymId)
  const prev = last ? last.ex.sets.map(s => ({ type: s.type, weight: s.weight, reps: s.reps })) : []
  const range = rangeFor(name, entry)
  const load = gymLoad(name, gymById(gymId))
  const lastEffort = last ? sessionById(last.sid)?.effort || 0 : 0
  const top = Math.max(0, ...prev.filter(s => s.type !== 'warmup').map(s => s.weight))
  const n = count ?? entry?.sets ?? (prev.length || 3)
  const sets = Array.from({ length: Math.max(1, n) }, (_, i) => {
    const p = prev[i] || prev.filter(s => s.type !== 'warmup').at(-1)
    return { uid: uid(), type: prev[i]?.type === 'warmup' ? 'warmup' : 'working', w: values && p ? str(p.weight) : '', r: values && p ? str(p.reps) : '', done: false }
  })
  return {
    uid: uid(), name, note: '', hint: entry?.notes || '', range, planReps: entry?.reps || '', prev, ss: entry?.superset || '',
    lastDate: last?.date || null,
    lastEffort,
    suggest: suggestNext(prev, range, isCardio(name), { ...load, effort: lastEffort }),
    atMax: !!(load.limit && top >= load.limit),
    main: isMainLift(name, entry),
    sets,
  }
}

// Rows for planText: the weight is the one the kg box would suggest (next
// step up, else last time's heaviest working set).
export const planRows = entries => entries.map(entry => {
  const cardio = isCardio(entry.name)
  const x = makeExercise(entry.name, { entry })
  const r = x.range
  const top = Math.max(0, ...x.prev.filter(s => s.type !== 'warmup').map(s => s.weight))
  return {
    name: entry.name, ss: entry.superset || '', sets: cardio ? 0 : entry.sets,
    reps: cardio || !r ? entry.reps || '' : r[0] === r[1] ? String(r[0]) : `${r[0]}–${r[1]}`,
    kg: cardio ? 0 : x.suggest || top,
  }
})

// ── Entry points ──
// `custom` is a picked list of { name, entry } (catch-up sheet, Holiday
// mode) — not tied to any single routine day, so it gets its own title
// rather than borrowing one day's.
export function startWorkout({ dayId = null, fromSessionId = null, custom = null, title = 'Catch-up', program = null } = {}) {
  if (live) return resume()
  const day = dayId ? dayById(routine(), dayId) : null
  const src = fromSessionId ? sessionById(fromSessionId) : null
  const exercises = custom ? custom.map(c => makeExercise(c.name, { entry: c.entry }))
    : day ? day.exercises.map(e => makeExercise(e.name, { entry: e }))
    : src ? src.exercises.map(e => makeExercise(e.name, { count: e.sets.length }))
    : []
  live = {
    mode: 'live', id: genId(), date: today(), startedAt: Date.now(),
    program: custom ? (program || 'Other') : (day?.program || src?.program || 'Other'),
    title: custom ? title : (day?.name || ''),
    dayId: day?.id || null,
    gymId: activeGym()?.id || null,
    notes: '', exercises, rest: null, photos: [],
  }
  persistLive()
  open(live)
  hooks.rerender()
  if (!exercises.length) addExercise()
}

export function resume() { if (live) open(live) }

export function newSession(date = today()) {
  const day = dayForDate(routine(), date)
  open({
    mode: 'edit', id: genId(), date, program: day?.program || 'Other', title: '', duration: '', notes: '', photos: [], added: [],
    exercises: day ? day.exercises.map(e => makeExercise(e.name, { entry: e, date })) : [],
  })
}

export function editSession(id) {
  const s = sessionById(id)
  if (!s) return
  open({
    mode: 'edit', existing: true, base: s, id: s.id, date: s.date, program: s.program, title: s.title || '',
    duration: s.duration ? String(s.duration) : '', notes: s.notes || '', photos: [...(s.photos || [])], added: [],
    exercises: s.exercises.map(e => {
      const last = lastFor(e.name, s.date, s.id)
      return {
        uid: uid(), name: e.name, note: e.note || '', hint: '', range: rangeFor(e.name), lastDate: last?.date || null,
        prev: last ? last.ex.sets.map(x => ({ type: x.type, weight: x.weight, reps: x.reps })) : [], suggest: null,
        sets: e.sets.map(x => ({ uid: uid(), type: x.type, w: str(x.weight), r: str(x.reps), done: true, ...(x.timed ? { timed: true } : {}) })),
      }
    }),
  })
}

// ── Screen ──
function open(d) {
  if (modal) modal.close(true)
  shown = d
  dirty = false
  modal = openModal('', {
    cls: 'workout', wide: true,
    beforeClose: async () => {
      if (shown.mode === 'live') return true // minimise; the draft stays
      if (!dirty) return true
      return confirmBox('Discard changes to this session?', { ok: 'Discard' })
    },
    onClose: () => {
      // Edit closed without saving: drop photos added in it.
      if (shown?.mode === 'edit' && !shown.saved && shown.added?.length) queuePhotoDelete(shown.added)
      modal = null; shown = null; keepAwake(false); hooks.rerender()
    },
  })
  modal.el.addEventListener('click', onClick)
  modal.el.addEventListener('input', onInput)
  modal.el.addEventListener('change', onChange)
  modal.el.addEventListener('focusin', onFocusIn)
  modal.el.addEventListener('focusout', onFocusOut)
  render()
  if (d.mode === 'live') keepAwake(true)
}

// Only ticked sets count, so the map fills in as the workout goes.
const doneSession = d => ({ exercises: d.exercises.map(e => ({ name: e.name, sets: e.sets.filter(s => s.done) })) })

const cardioLabels = name => isCardio(name) ? ['km/h', 'min'] : ['kg', 'reps']

// A ticked working set heavier than last time (green "+2.5") or than ever
// before (gold trophy). Pops once per set; redraws show it without the pop.
const popped = new Set()
function upBadge(e, s, d) {
  if (!s.done || s.type === 'warmup' || isCardio(e.name)) return ''
  const w = num(s.w)
  if (!(w > 0)) return ''
  const lastTop = Math.max(0, ...e.prev.filter(p => p.type !== 'warmup').map(p => p.weight))
  const best = bestFor(e.name, d.existing ? d.id : null).maxW
  const pr = best > 0 && w > best
  if (!pr && !(lastTop > 0 && w > lastTop)) return ''
  const pop = !popped.has(s.uid); popped.add(s.uid)
  return `<span class="set-up${pr ? ' pr' : ''}${pop ? ' pop' : ''}" title="${pr ? `Heaviest ever (was ${fmtKg(best)} kg)` : `Heavier than last time (${fmtKg(lastTop)} kg)`}">${pr ? `${icon('trophy', 11)} PR` : `${icon('up', 11)}+${fmtKg(Math.round((w - lastTop) * 100) / 100)}`}</span>`
}

// Gray value in a box: what was there before it was cleared (ghost), else
// the next weight to try (working sets), else last time's number.
function ghostOf(e, s, si, f) {
  const g = f === 'w' ? s.gw : s.gr
  if (g) return g
  const p = e.prev[si]
  if (f === 'w') return s.type !== 'warmup' && e.suggest ? str(e.suggest) : p ? str(p.weight) || '0' : ''
  return p ? str(p.reps) : ''
}

// What used to sit under the exercise name; now in its ⓘ sheet.
function infoLines(e) {
  const out = []
  if (e.prev.length) out.push(`Last ${relDay(e.lastDate).toLowerCase() === 'today' ? 'today' : shortDate(e.lastDate)}: ${e.prev.filter(s => s.type !== 'warmup').map(s => fmtSet(s, isCardio(e.name))).join(', ')}`)
  else out.push('First time: no history yet')
  for (const h of String(e.hint || '').split(' · ').map(x => x.trim()).filter(Boolean)) out.push(h)
  if (e.suggest) out.push(`Try ${fmtKg(e.suggest)} kg: ${e.lastEffort && e.lastEffort <= 2 ? 'every set hit the top of the range and it felt easy, so two steps up' : 'every set hit the top of the range last time'}`)
  if (e.atMax) out.push('Heaviest weight here: add reps or slow the lowering instead')
  return out
}

// Warm-up moves, only on the workout's first exercise for that muscle.
function warmupBlock(ex) {
  const m = muscles(ex.name).primary
  return shown.exercises.find(e => muscles(e.name).primary === m) === ex ? movesBlock('Warm-up', warmupFor(m)) : ''
}

// Finish card: one stretch for each of the (up to 4) most trained muscles.
function stretchBlock(exercises) {
  const top = Object.entries(setsByMuscle(exercises)).filter(([, n]) => n >= 1).sort((a, b) => b[1] - a[1]).slice(0, 4)
  if (!top.length) return ''
  return `<details class="sum-stretch"><summary>Stretches for today</summary><ul>${top.map(([m]) => `<li><b>${esc(m)}</b> ${esc(stretchFor(m)[0])}</li>`).join('')}</ul></details>`
}

function exerciseCard(e, i, d) {
  const [wl, rl] = cardioLabels(e.name)
  const mu = muscles(e.name)
  return `
    <section class="wk-ex" data-ex="${e.uid}">
      <header class="wk-ex-head">
        ${exThumb(e.name)}
        <div class="wk-ex-title">
          <button type="button" class="wk-ex-name" data-wk="ex-menu">${esc(e.name)}</button>
          <div class="wk-ex-sub">${e.ss ? `<span class="mchip ss" title="Superset: do one set of each, then rest">${esc(e.ss)}</span>` : ''}${mu.primary ? `<span class="mchip">${esc(mu.primary)}</span>` : ''}${isCardio(e.name) ? (e.range ? `<span class="mchip ghost">${fmtRange(e.range)} min</span>` : '') : `<button type="button" class="mchip ghost range-chip" data-wk="range" title="Rep target: reach the top on every set, then add weight. Tap to change.">${e.range ? `${fmtRange(e.range)} reps` : 'Set reps'}</button>`}${e.suggest ? `<span class="mchip up" title="Every set hit the top of the range last time">${icon('up', 12)} ${fmtKg(e.suggest)} kg</span>` : ''}${e.atMax ? `<span class="mchip max" title="Heaviest weight here: add reps or slow the lowering">Max</span>` : ''}</div>
        </div>
        <button type="button" class="icon-btn" data-wk="guide" aria-label="How to do ${esc(e.name)}" title="How to">${icon('info')}</button>
        <button type="button" class="icon-btn" data-wk="ex-menu" aria-label="Exercise options">${icon('more')}</button>
      </header>
      ${e.note || e.showNote ? `<input class="wk-note" data-f="note" value="${esc(e.note)}" placeholder="Note (seat 4, cable level 3…)" autocomplete="off">` : ''}
      <div class="sets">
        <div class="set-row head"><span>Set</span><span>Previous</span><span>${wl}</span><span>${rl}</span><span>${icon('check', 16)}</span></div>
        ${e.sets.map((s, si) => {
          const p = e.prev[si]
          const n = e.sets.slice(0, si + 1).filter(x => x.type !== 'warmup').length
          return `
          <div class="set-row${s.done ? ' done' : ''}" data-set="${s.uid}">
            <button type="button" class="set-no${s.type === 'warmup' ? ' warm' : ''}" data-wk="set-type" title="Tap: warm-up / working">${s.type === 'warmup' ? 'W' : n}</button>
            <button type="button" class="set-prev" data-wk="prev-fill" ${p ? '' : 'disabled'}>${p ? esc(fmtSet(p, isCardio(e.name))) : '—'}</button>
            <span class="set-w"><input class="set-in" data-f="w" inputmode="decimal" enterkeyhint="next" value="${esc(s.w)}" placeholder="${esc(ghostOf(e, s, si, 'w'))}" aria-label="${wl}" autocomplete="off">${upBadge(e, s, d)}</span>
            <input class="set-in" data-f="r" inputmode="decimal" enterkeyhint="done" value="${esc(s.r)}" placeholder="${esc(ghostOf(e, s, si, 'r'))}" aria-label="${rl}" autocomplete="off">
            <button type="button" class="set-tick" data-wk="tick" aria-pressed="${s.done}" aria-label="Log set">${icon('check', 18)}</button>
          </div>`
        }).join('')}
      </div>
      <div class="wk-ex-foot">
        <button type="button" class="btn small soft" data-wk="add-set">${icon('plus', 15)} Add set</button>
        ${e.sets.length > 1 ? `<button type="button" class="btn small ghost" data-wk="del-set">${icon('minus', 15)} Remove set</button>` : ''}
      </div>
    </section>`
}

function html(d) {
  const isLive = d.mode === 'live'
  const doneSets = d.exercises.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0)
  const title = isLive ? (d.title || `${d.program} workout`) : d.existing ? 'Edit session' : 'Log a session'
  return `
    <header class="wk-head">
      <button type="button" class="icon-btn" data-close aria-label="${isLive ? 'Minimise' : 'Close'}">${icon(isLive ? 'down' : 'x')}</button>
      <div class="wk-head-mid">
        <h2>${esc(title)}</h2>
        <p>${isLive ? `<span class="wk-clock">${clock((Date.now() - d.startedAt) / 1000)}</span> · ` : ''}${gymById(d.gymId) ? `${esc(gymById(d.gymId).name)} · ` : ''}<span class="wk-count">${doneSets} set${doneSets === 1 ? '' : 's'} logged</span></p>
      </div>
      <button type="button" class="wk-map" data-wk="map" aria-label="Muscles worked so far">${bodyMap(sessionLevels(doneSession(d), muscles).levels, { size: 'xs' })}</button>
      <button type="button" class="btn primary" data-wk="finish">${isLive ? 'Finish' : 'Save'}</button>
    </header>
    <div class="wk-body">
      ${isLive ? '' /* v2.13: a live workout is Today's plan, so no program chips */ : `<div class="prog-row" role="radiogroup" aria-label="Workout type">
        ${PROGRAMS.map(p => `<button type="button" class="pchip${d.program === p ? ' on' : ''}" style="--c:${programColor(p)}" data-wk="program" data-v="${p}">${p}</button>`).join('')}
      </div>`}
      ${isLive ? '' : `
        <div class="field-row">
          <label class="field">Date<input type="date" data-f="date" value="${esc(d.date)}" max="${today()}"></label>
          <label class="field">Minutes<input data-f="duration" inputmode="numeric" value="${esc(d.duration)}" placeholder="45"></label>
        </div>`}
      ${d.exercises.map((e, i) => exerciseCard(e, i, d)).join('') || `<div class="empty"><div class="empty-emoji">🏋️</div><p>Add your first exercise.</p></div>`}
      <button type="button" class="btn soft block add-ex" data-wk="add-ex">${icon('plus', 18)} Add exercise</button>
      <div class="wk-photos">
        <span class="field-label">Photos</span>
        <div class="ph-row">
          ${(d.photos || []).map((p, i) => `<div class="ph-thumb">${photoImg(p.path)}<button type="button" class="ph-del" data-wk="del-photo" data-i="${i}" aria-label="Remove photo">${icon('x', 12)}</button></div>`).join('')}
          <button type="button" class="ph-add" data-wk="add-photo">${icon('camera', 22)}<span>Add photo</span></button>
        </div>
      </div>
      ${d.notes || d.showNotes ? `<label class="field">Session notes<textarea data-f="notes" rows="2" placeholder="How did it go?">${esc(d.notes)}</textarea></label>` : '<button type="button" class="link-btn small" data-wk="show-notes">+ Session note</button>'}
      <div class="wk-danger">
        ${isLive ? `<button type="button" class="btn ghost danger-text" data-wk="discard">${icon('trash', 16)} Discard workout</button>`
          : d.existing ? `<button type="button" class="btn ghost danger-text" data-wk="delete">${icon('trash', 16)} Delete session</button>` : ''}
      </div>
    </div>
    ${isLive ? restBar() : ''}`
}

function render() {
  if (!modal || !shown) return
  const body = modal.el.querySelector('.wk-body')
  const y = body?.scrollTop || 0
  modal.el.innerHTML = html(shown)
  modal.el.querySelector('.wk-body').scrollTop = y
}

function save() {
  dirty = true
  if (shown === live) persistLive()
}

const exOf = el => shown.exercises.find(e => e.uid === el.closest('[data-ex]')?.dataset.ex)
const setOf = (ex, el) => ex?.sets.find(s => s.uid === el.closest('[data-set]')?.dataset.set)

function paintCounts() {
  const n = shown.exercises.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0)
  const el = modal?.el.querySelector('.wk-count')
  if (el) el.textContent = `${n} set${n === 1 ? '' : 's'} logged`
}

function onInput(e) {
  const f = e.target.dataset.f
  if (!f || !shown) return
  if (f === 'w' || f === 'r') {
    const ex = exOf(e.target), s = setOf(ex, e.target)
    if (!s) return
    s[f] = e.target.value
    if (shown.mode === 'edit' && !s.done && (s.w || s.r)) {
      s.done = true
      e.target.closest('.set-row').classList.add('done')
      e.target.closest('.set-row').querySelector('.set-tick').setAttribute('aria-pressed', 'true')
      paintCounts()
    }
  } else if (f === 'note') exOf(e.target).note = e.target.value
  else if (f === 'notes') shown.notes = e.target.value
  else if (f === 'duration') shown.duration = e.target.value
  save()
}

// Tap a filled kg/reps box: its value turns gray and typing replaces it.
// Leave it empty: a ticked set keeps its value; an open set stays empty and
// shows the old value in gray (it's what a tick would log).
function onFocusIn(e) {
  const el = e.target
  if (!el.classList?.contains('set-in') || !el.value) return
  el.dataset.orig = el.value
  el.dataset.ph = el.placeholder
  el.placeholder = el.value
  el.value = ''
}
function onFocusOut(e) {
  const el = e.target
  if (!el.classList?.contains('set-in') || el.dataset.orig == null || !shown) return
  const orig = el.dataset.orig, ph = el.dataset.ph || ''
  delete el.dataset.orig; delete el.dataset.ph
  if (el.value !== '') { el.placeholder = ph; return }
  const ex = exOf(el), st = setOf(ex, el), f = el.dataset.f
  if (!st) return
  if (st.done) { el.value = orig; st[f] = orig; el.placeholder = ph; return }
  st[f] = ''
  st[f === 'w' ? 'gw' : 'gr'] = orig
  el.placeholder = orig
  save()
}

function onChange(e) {
  if (e.target.dataset.f === 'date' && e.target.value) { shown.date = e.target.value; save() }
}

async function onClick(e) {
  const b = e.target.closest('[data-wk]')
  if (!b || !shown) return
  const act = b.dataset.wk
  const ex = exOf(b)
  switch (act) {
    case 'program': shown.program = b.dataset.v; save(); return render()
    case 'tick': return tick(ex, setOf(ex, b), b)
    case 'prev-fill': {
      const s = setOf(ex, b), i = ex.sets.indexOf(s), p = ex.prev[i]
      if (!p) return
      s.w = str(p.weight); s.r = str(p.reps)
      save(); return render()
    }
    case 'set-type': { const s = setOf(ex, b); s.type = s.type === 'warmup' ? 'working' : 'warmup'; save(); return render() }
    case 'add-set': {
      if (shown.mode === 'live' && !(await confirmOverwork([ex.name], shown.exercises))) return
      const last = ex.sets.at(-1)
      ex.sets.push({ uid: uid(), type: 'working', w: last?.w || '', r: '', done: false })
      save(); render()
      modal.el.querySelector(`[data-ex="${ex.uid}"] .set-row:last-child .set-in`)?.focus()
      return
    }
    case 'del-set': ex.sets.pop(); save(); return render()
    case 'add-ex': return addExercise()
    case 'ex-menu': return exerciseMenu(ex)
    case 'range': return rangeSheet(ex)
    case 'guide': return openGuide(ex.name, shown.mode === 'live' ? { info: infoLines(ex), extra: warmupBlock(ex) } : {})
    case 'map': return openModal(`
      <header class="modal-head"><div><p class="eyebrow">This workout so far</p><h2>${(n => `${n} set${n === 1 ? '' : 's'} logged`)(shown.exercises.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0))}</h2></div><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">${muscleBreakdown(doneSession(shown), muscles, '<p class="muted">Tick a set and the muscles it works light up here.</p>')}</div>`, { cls: 'small' })
    case 'add-photo': {
      const d = shown
      const got = await addPhotos(d.id)
      if (!got.length || shown !== d) return
      d.photos = [...(d.photos || []), ...got]
      if (d.mode === 'edit') d.added.push(...got.map(p => p.path))
      save(); return render()
    }
    case 'del-photo': {
      const [p] = shown.photos.splice(Number(b.dataset.i), 1)
      // Live / newly added: delete now. Existing in an edit: on save.
      if (shown.mode === 'live' || shown.added?.includes(p.path)) queuePhotoDelete([p.path])
      save(); return render()
    }
    case 'finish': return finish()
    case 'discard':
      if (!(await confirmBox('Discard this workout? Nothing from it will be saved.', { ok: 'Discard' }))) return
      queuePhotoDelete((live.photos || []).map(p => p.path))
      live = null; persistLive(); stopRest(); modal.close(true); return
    case 'delete': {
      if (!(await confirmBox('Delete this session?'))) return
      const s = shown.base
      deleteSessions([s.id])
      modal.close(true)
      toast('Session deleted', { label: 'Undo', run: () => { saveSession(s); hooks.rerender() } })
      return
    }
    case 'rest-adj': return adjustRest(Number(b.dataset.v))
    case 'rest-skip': return stopRest()
    case 'rest-alert': return enableRestAlert()
    case 'show-notes': shown.showNotes = true; render(); return modal.el.querySelector('[data-f="notes"]')?.focus()
  }
}

function tick(ex, s, btn) {
  if (!s) return
  unlockAudio()
  const i = ex.sets.indexOf(s)
  if (!s.done) {
    const gw = ghostOf(ex, s, i, 'w')
    if (!s.w && gw !== '0') s.w = gw
    if (!s.r) s.r = ghostOf(ex, s, i, 'r')
    if (!num(s.r) && !num(s.w)) {
      const row = btn.closest('.set-row')
      row.classList.add('shake'); setTimeout(() => row.classList.remove('shake'), 400)
      row.querySelector('[data-f="r"]').focus()
      return
    }
    s.done = true
    // Superset: no rest after the first exercise of the pair (go straight to
    // its partner), ~75 s after the second.
    if (shown.mode === 'live' && s.type !== 'warmup' && !/1$/.test(ex.ss || '')) startRest(ex.ss ? 75 : restFor(ex.main))
  } else s.done = false
  save()
  render()
}

// Warn (don't block) before adding work a muscle doesn't need: at its weekly
// goal, trained yesterday, or 8+ sets today. One OK silences it for the day.
export async function confirmOverwork(names, extra = []) {
  if (overworkSkipped()) return true
  const lines = overworkFor(names, extra)
  if (!lines.length) return true
  const ok = await confirmBox(`${lines.join('. ')}. Add anyway?`, { ok: 'Add anyway', danger: false })
  if (ok) skipOverworkToday()
  return ok
}

async function addExercise() {
  const name = await pickExercise({ exclude: shown.exercises.map(e => e.name) })
  if (!name || !shown) return
  if (shown.mode === 'live' && !(await confirmOverwork([name], shown.exercises))) return
  shown.exercises.push(makeExercise(name, { date: shown.date, exceptId: shown.id, values: false }))
  save(); render()
  const cards = modal.el.querySelectorAll('.wk-ex')
  cards[cards.length - 1]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

function exerciseMenu(ex) {
  const i = shown.exercises.indexOf(ex)
  const h = historyFor(ex.name)
  const recent = (h?.entries || []).slice(-5).reverse()
  const m = openModal(`
    <div class="sheet-menu">
      <header class="modal-head"><h2>${esc(ex.name)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">
        ${recent.length ? `<div class="mini-hist">${recent.map(r => `<div><b>${esc(shortDate(r.date))}</b><span>${esc(r.ex.sets.filter(s => s.type !== 'warmup').map(s => fmtSet(s, isCardio(ex.name))).join(' · '))}</span></div>`).join('')}</div>` : ''}
        <div class="menu-list">
          <button type="button" data-m="note">${icon('note', 18)} ${ex.note || ex.showNote ? 'Edit note' : 'Add note'}</button>
          <button type="button" data-m="guide">${icon('info', 18)} How to do it</button>
          <button type="button" data-m="swap">${icon('swap', 18)} Replace exercise</button>
          ${isCardio(ex.name) ? '' : `<button type="button" data-m="reps">${icon('edit', 18)} Rep target: ${ex.range ? fmtRange(ex.range) : 'not set'}</button>`}
          ${!isCardio(ex.name) ? `<button type="button" data-m="cap">${icon('trophy', 18)} ${(c => c ? `Heaviest ${placeName()}: ${fmtKg(c)} kg` : `Set the heaviest weight ${placeName()}`)(gymLoad(ex.name).limit)}</button>` : ''}
          ${i > 0 ? `<button type="button" data-m="up">${icon('up', 18)} Move up</button>` : ''}
          ${i < shown.exercises.length - 1 ? `<button type="button" data-m="down">${icon('down', 18)} Move down</button>` : ''}
          <button type="button" data-m="remove" class="danger-text">${icon('trash', 18)} Remove exercise</button>
        </div>
      </div>
    </div>`, { cls: 'small' })
  m.el.addEventListener('click', async e => {
    const a = e.target.closest('[data-m]')?.dataset.m
    if (!a) return
    m.close(true)
    if (a === 'guide') return openGuide(ex.name)
    if (a === 'cap') return capSheet(ex)
    if (a === 'reps') return rangeSheet(ex)
    if (a === 'note') { ex.showNote = true; render(); modal.el.querySelector(`[data-ex="${ex.uid}"] .wk-note`)?.focus(); return }
    if (a === 'up' || a === 'down') { const j = a === 'up' ? i - 1 : i + 1; [shown.exercises[i], shown.exercises[j]] = [shown.exercises[j], shown.exercises[i]] }
    if (a === 'remove') {
      if (ex.sets.some(s => s.done) && !(await confirmBox(`Remove ${ex.name} and its logged sets?`, { ok: 'Remove' }))) return
      shown.exercises.splice(shown.exercises.indexOf(ex), 1)
    }
    if (a === 'swap') {
      const name = await pickExercise({ title: `Replace ${ex.name}`, exclude: shown.exercises.map(x => x.name), similarTo: ex.name })
      if (!name) return
      const fresh = makeExercise(name, { date: shown.date, exceptId: shown.id, count: ex.sets.length })
      shown.exercises[shown.exercises.indexOf(ex)] = fresh
    }
    save(); render()
  })
}

// Heaviest weight this gym has for one exercise (e.g. a machine's full stack).
const fmtRange = r => r[0] === r[1] ? String(r[0]) : `${r[0]}–${r[1]}`

// Your own rep target for this exercise, saved on it for every workout
// (e.g. 30–40 on a machine you have already maxed out).
function rangeSheet(ex) {
  const mine = targetReps(ex.name)
  const m = openModal(`
    <header class="modal-head"><h2>Rep target</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
    <div class="modal-body">
      <p class="muted small">For ${esc(ex.name)}, every workout. When every set reaches the top number, Iron Log suggests more weight (or more reps / a slower lowering at the machine's max).</p>
      <label class="field">Reps, low–high<input id="rt-reps" inputmode="numeric" value="${esc(mine || (ex.range ? fmtRange(ex.range) : ''))}" placeholder="e.g. 8–12" autocomplete="off"></label>
      <div class="row-end">
        ${mine ? '<button type="button" class="btn ghost" data-c="clear">Use the app’s range</button>' : ''}
        <button type="button" class="btn primary" data-c="save">Save</button>
      </div>
    </div>`, { cls: 'small' })
  m.el.addEventListener('click', e => {
    const c = e.target.closest('[data-c]')?.dataset.c
    if (!c) return
    let r = null
    if (c === 'save') {
      r = parseRepRange(m.el.querySelector('#rt-reps').value)
      if (!r || r[0] < 1 || r[1] > 200 || r[0] > r[1]) return toast('Enter reps like 8–12')
      setTargetReps(ex.name, fmtRange(r))
    } else {
      setTargetReps(ex.name, '')
      r = rangeFor(ex.name, { reps: ex.planReps })
    }
    ex.range = r
    ex.suggest = suggestNext(ex.prev, r, false, { ...gymLoad(ex.name, gymById(shown.gymId || null)), effort: ex.lastEffort || 0 })
    m.close(true); save(); render()
    toast(c === 'save' ? `Rep target ${fmtRange(r)} saved` : 'Using the app’s range')
  })
}

const placeName = () => activeGym() ? `at ${esc(activeGym().name)}` : 'on this machine'
function capSheet(ex) {
  const cur = gymLoad(ex.name).limit
  const used = Math.max(0, ...ex.sets.map(s => num(s.w)), ...ex.prev.map(s => s.weight))
  const m = openModal(`
    <header class="modal-head"><h2>Heaviest ${placeName()}</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
    <div class="modal-body">
      <p class="muted small">For ${esc(ex.name)}. Once you reach it, Iron Log stops suggesting more weight and suggests more reps or a slower lowering instead.</p>
      <label class="field">Heaviest weight, kg<input id="cap-kg" inputmode="decimal" value="${cur ? esc(fmtKg(cur)) : used ? esc(fmtKg(used)) : ''}" autocomplete="off"></label>
      <div class="row-end">
        ${cur ? '<button type="button" class="btn ghost" data-c="clear">Remove</button>' : ''}
        <button type="button" class="btn primary" data-c="save">Save</button>
      </div>
    </div>`, { cls: 'small' })
  m.el.addEventListener('click', e => {
    const c = e.target.closest('[data-c]')?.dataset.c
    if (!c) return
    const kg = c === 'clear' ? 0 : num(m.el.querySelector('#cap-kg').value)
    if (c === 'save' && !(kg > 0)) return toast('Enter the heaviest weight in kg')
    setCap(ex.name, kg)
    const top = Math.max(0, ...ex.prev.filter(s => s.type !== 'warmup').map(s => s.weight))
    ex.atMax = !!(kg && top >= kg)
    if (kg && ex.suggest > kg) ex.suggest = null
    m.close(true); save(); render()
    toast(kg ? `Saved: ${fmtKg(kg)} kg max` : 'Max removed')
  })
}

// ── Finish ──
function collect(d) {
  return d.exercises.map(e => ({
    name: e.name,
    note: e.note.trim(),
    effort: 0,
    sets: e.sets.filter(s => s.done).map(s => ({ type: s.type, weight: num(s.w), reps: num(s.r), ...(s.timed ? { timed: true } : {}) })),
  })).filter(e => e.sets.length)
}

async function finish() {
  const d = shown
  const exercises = collect(d)
  if (!exercises.length) return toast(d.mode === 'live' ? 'Tick at least one set first' : 'Add at least one set')
  const loose = d.exercises.reduce((a, e) => a + e.sets.filter(s => !s.done && (s.w || s.r)).length, 0)
  if (d.mode === 'live' && loose && !(await confirmBox(`${loose} set${loose === 1 ? ' has' : 's have'} numbers but no tick and won't be saved. Finish anyway?`, { ok: 'Finish', danger: false, cancel: 'Back' }))) return

  const base = d.base || {}
  const session = {
    ...base,
    id: d.id,
    date: d.date,
    program: d.program,
    title: d.title || base.title || '',
    duration: d.mode === 'live' ? Math.min(300, Math.max(1, Math.round((Date.now() - d.startedAt) / 60000))) : num(d.duration),
    notes: d.notes.trim(),
    exercises,
    photos: d.photos || [],
    createdAt: base.createdAt || d.startedAt || Date.now(),
    ...(d.mode === 'live' ? { startedAt: d.startedAt, source: 'live' } : {}),
    ...(d.gymId ? { gymId: d.gymId } : {}),
    updatedAt: Date.now(),
  }
  const prs = []
  for (const e of exercises) {
    if (isCardio(e.name)) continue
    const st = exerciseStats(e, false)
    const best = bestFor(e.name, session.id)
    if (best.maxW > 0 && st.maxW > best.maxW) prs.push({ name: e.name, what: `${fmtKg(st.maxW)} kg — heaviest yet (was ${fmtKg(best.maxW)})` })
    else if (best.e1rm > 0 && st.e1rm > best.e1rm + 0.05) prs.push({ name: e.name, what: `est. 1RM ${fmtKg(Math.round(st.e1rm * 10) / 10)} kg (was ${fmtKg(Math.round(best.e1rm * 10) / 10)})` })
  }
  if (d.base?.photos?.length) queuePhotoDelete(d.base.photos.map(p => p.path).filter(p => !session.photos.some(x => x.path === p)))
  d.saved = true
  const saved = saveSession(session)
  if (d.mode === 'live') { live = null; persistLive(); stopRest() }
  modal.close(true)
  if (d.mode === 'live') summary(saved, prs)
  else toast(d.existing ? 'Saved' : 'Session logged ✓')
  hooks.afterSave(saved)
}

function summary(s, prs) {
  const sets = s.exercises.reduce((a, e) => a + e.sets.filter(x => x.type !== 'warmup').length, 0)
  const bw = latestBw()
  const m = openModal(`
    <div class="summary">
      <div class="summary-hero">
        <div class="summary-emoji">${prs.length ? '🏆' : '💪'}</div>
        <h2>${prs.length ? `${prs.length} new PR${prs.length > 1 ? 's' : ''}!` : 'Workout done'}</h2>
        <p>${esc(longDate(s.date))}</p>
      </div>
      <div class="summary-stats">
        <div><b>${s.duration}</b><span>min</span></div>
        <div><b>${sets}</b><span>sets</span></div>
        <div><b>${esc(fmtVol(s.totalVol || 0))}</b><span>volume</span></div>
      </div>
      <div class="eff-ask"><p>How hard was it?</p>${effortPicker(s.effort, 'sum-eff')}</div>
      <div class="sum-week"><p class="field-label">This week</p>${weekChart()}</div>
      ${stretchBlock(s.exercises)}
      ${prs.length ? `<ul class="pr-list">${prs.map(p => `<li>${icon('trophy', 16)}<div><b>${esc(p.name)}</b><span>${esc(p.what)}</span></div></li>`).join('')}</ul>` : ''}
      <form class="bw-quick">
        <label>Body weight<input name="w" inputmode="decimal" placeholder="${bw ? esc(fmtKg(bw.weight)) : 'kg'}" autocomplete="off"></label>
        <button class="btn soft" type="submit">Log</button>
      </form>
      <div class="ph-row sum-photos"></div>
      <div class="row-gap sum-btns">
        <button type="button" class="btn soft" data-sum="photo">${icon('camera', 16)} Add photo</button>
        <button type="button" class="btn primary" data-close>Done</button>
      </div>
    </div>`, { cls: 'small' + (prs.length ? ' celebrate' : '') })
  let cur = s
  m.el.querySelector('.eff-ask').onclick = e => {
    const n = Number(e.target.closest('[data-eff]')?.dataset.eff)
    if (!n) return
    cur = saveSession({ ...cur, effort: n })
    for (const b of m.el.querySelectorAll('[data-eff]')) b.classList.toggle('on', Number(b.dataset.eff) === n)
    m.el.querySelector('.eff-ask p').textContent = `Saved: ${EFFORT[n - 1].label}`
    hooks.rerender()
  }
  m.el.querySelector('[data-sum="photo"]').onclick = async () => {
    const got = await addPhotos(s.id)
    if (!got.length) return
    cur = saveSession({ ...cur, photos: [...(cur.photos || []), ...got] })
    m.el.querySelector('.sum-photos').innerHTML = cur.photos.map(p => `<div class="ph-thumb">${photoImg(p.path)}</div>`).join('')
    hooks.rerender()
  }
  m.el.querySelector('form').onsubmit = e => {
    e.preventDefault()
    const w = num(e.target.elements.w.value)
    if (w < 30 || w > 250) return toast('Enter your weight in kg')
    blobOp('iron_bwlog', { type: 'upsert', item: { date: s.date, weight: w, note: 'Post-workout' } })
    e.target.innerHTML = `<p class="muted">Logged ${fmtKg(w)} kg ✓</p>`
  }
}

// ── Screen awake + live clock ──
let wake = null
async function keepAwake(on) {
  try {
    if (on && state.device.wake && 'wakeLock' in navigator) wake = await navigator.wakeLock.request('screen')
    else { await wake?.release(); wake = null }
  } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && modal && shown?.mode === 'live') keepAwake(true)
})
setInterval(() => {
  if (!live) return
  const t = clock((Date.now() - live.startedAt) / 1000)
  for (const el of document.querySelectorAll('.wk-clock')) el.textContent = t
}, 1000)

export const liveSummary = () => live && {
  title: live.title || `${live.program} workout`,
  sets: live.exercises.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0),
  startedAt: live.startedAt,
  rest: restState(),
}
