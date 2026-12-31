import './style.css'
import { isConfigured } from './config.js'
import { getSession, onAuthChange, signOut, isMissingTable } from './data.js'
import {
  state, saveDevice, restoreCache, clearLocal, loadAll, flush, setOnChange, setPrefs, blobOp, routine, sortedSessions, achievements,
  holiday, setHoliday, todaysHoliday, activeGym, setActiveGym, swapFor, restFor, setMeasurement, MEASURES, offDay, setOffDay, quickFullBody, todaysPlan, queuePhotoDelete, suggestedTime,
  addClaudeNote, toggleClaudeNote, deleteClaudeNote, claudeNotes,
} from './store.js'
import { editGym, gymChips } from './views/gyms.js'
import { fitToTime, isMainEntry, exerciseMinutes, pickDay, easeBack, applyEaseBack } from './planner.js'
import { enableNotify } from './timer.js'
import { pushSupported, enablePush, testPush, REST_PUSH_SQL } from './restPush.js'
import { dayById } from './routine.js'
import { shortDate, today, addMonths, monthStart, clock, relDay, daysBetween, dow } from './dates.js'
import { esc, icon, toast, closeTopModal, modalOpen, openModal, seg } from './ui.js'
import { applyTheme } from './theme.js'
import { mountClaudeAccess, loadClaudeStatus, claudeBanner, claudeConnected, stopClaudeEditing, renderClaudeLog } from './claudeAccess.js'
import { bodySprite } from './bodymap.js'
import { initUpdateReload } from './swUpdate.js'
import { renderAuth, logo } from './views/auth.js'
import { renderToday } from './views/today.js'
import { renderHistory, historyTitle, openSessionDetail, openPhoto } from './views/history.js'
import { renderProgress } from './views/progress.js'
import { renderBody } from './views/body.js'
import { renderRoutine, editDay, resetRoutine, planBuilder, loadAB } from './views/routine.js'
import { renderExercises, editExercise, gymPhotos } from './views/exercises.js'
import { addPhotos, viewPhotos } from './photos.js'
import { renderSettings, syncLine, PREFS_SQL, PHOTOS_SQL } from './views/settings.js'
import { initWorkout, startWorkout, resume, newSession, editSession, liveDraft, liveSummary, workoutOpen, confirmOverwork, planRows } from './workout.js'
import { weekChart } from './components.js'
import { openMuscle } from './musclesheet.js'
import { planText } from './planText.js'
import { importHevy, importBackup, exportBackup, exportCsv, exportForHevy } from './importer.js'
import { sortedDays } from './routine.js'
import { programColor, fmtKg } from './model.js'
import { resetCharts } from './charts.js'
import { catchupSuggestions } from './catchup.js'

const measurementsAt = d => state.prefs.measure?.[d] || null
const STATUS_LABEL ={ none: 'Not trained', low: 'Under target', good: 'On target', over: 'Above target' }

const root = document.getElementById('app')
const PHONE = window.matchMedia('(max-width: 859px)')
const isPhone = () => PHONE.matches

applyTheme(state.device.theme)
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(state.device.theme))

document.body.insertAdjacentHTML('afterbegin', bodySprite())

// ── Boot / auth ──
async function boot() {
  if (!isConfigured() && import.meta.env.MODE !== 'demo') { root.textContent = 'Supabase is not configured (src/config.js).'; return }
  state.session = await getSession()
  onAuthChange(session => {
    const was = state.session?.user?.id
    state.session = session
    if (session?.user?.id !== was) start()
  })
  start()
}

async function start() {
  if (!state.session) { clearLocal(); state.loaded = false; return renderAuth(root) }
  if (restoreCache()) render()
  else root.innerHTML = `<div class="auth"><div class="loading">${logo('pulse')}<p class="muted">Loading your training…</p></div></div>`
  await load()
}

async function load({ quiet = false } = {}) {
  try {
    await loadAll()
    await loadClaudeStatus().catch(() => {})
  } catch (e) {
    if (!state.loaded) {
      root.innerHTML = `<div class="auth"><div class="auth-card"><h2>Can't reach Iron Log</h2><p class="auth-sub">${esc(e.message)}</p><button class="btn primary" onclick="location.reload()">Retry</button></div></div>`
      return
    }
    if (!quiet) toast('Offline — showing saved data')
  }
  render()
  checkAchievements()
}

setOnChange(() => { if (state.loaded) paintSync() })
window.addEventListener('online', () => flush())

let lastFocusLoad = Date.now()
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.loaded) return
  flush()
  if (Date.now() - lastFocusLoad < 60_000 || workoutOpen() || modalOpen()) return
  lastFocusLoad = Date.now()
  load({ quiet: true })
})

// ── Achievements ──
let achQueue = [], achShowing = false
function checkAchievements() {
  const unlocked = achievements().filter(a => a.u).map(a => a.name)
  const seen = state.prefs.achSeen
  if (!Array.isArray(seen)) { setPrefs({ achSeen: unlocked }); return } // first run: no flood
  const fresh = achievements().filter(a => a.u && !seen.includes(a.name))
  if (!fresh.length) return
  setPrefs({ achSeen: [...seen, ...fresh.map(a => a.name)] })
  achQueue.push(...fresh)
  if (!achShowing) nextAch()
}
function nextAch() {
  const a = achQueue.shift()
  if (!a) { achShowing = false; return }
  achShowing = true
  const el = document.createElement('button')
  el.className = `ach-pop r-${a.tier || 'common'}`
  const tier = (a.tier || 'common')[0].toUpperCase() + (a.tier || 'common').slice(1)
  const sparks = Array.from({ length: 14 }, (_, i) => `<i class="ach-spark" style="--a:${i * (360 / 14)}deg;--d:${40 + (i % 3) * 18}px"></i>`).join('')
  el.innerHTML = `<span class="ach-icon">${a.icon}${sparks}</span><span><em>${tier} award unlocked</em><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></span>`
  navigator.vibrate?.([60, 40, 120])
  document.body.append(el)
  requestAnimationFrame(() => el.classList.add('show'))
  const done = () => { el.classList.remove('show'); setTimeout(() => { el.remove(); nextAch() }, 300) }
  el.onclick = () => { done(); state.view = 'progress'; state.ui.ptab = 'awards'; render() }
  setTimeout(done, 4200)
}

// ── Rendering ──
const NAV = [
  { view: 'today', label: 'Today', icon: 'home' },
  { view: 'history', label: 'History', icon: 'history' },
  { view: 'progress', label: 'Progress', icon: 'chart' },
  { view: 'body', label: 'Body', icon: 'scale' },
  { view: 'routine', label: 'Routine', icon: 'list' },
  { view: 'exercises', label: 'Exercises', icon: 'book' },
  { view: 'settings', label: 'Settings', icon: 'settings' },
  { view: 'claude', label: 'Claude', icon: 'zap' },
]
const TITLES = { today: 'Today', progress: 'Progress', body: 'Body', routine: 'Routine', exercises: 'Exercises', settings: 'Settings', claude: 'Claude activity' }
const viewTitle = () => state.view === 'settings' && isPhone() ? 'More' : state.view === 'history' ? 'History' : TITLES[state.view]

function content() {
  const phone = isPhone()
  switch (state.view) {
    case 'history': return renderHistory({ isPhone: phone })
    case 'progress': return renderProgress({ isPhone: phone })
    case 'body': return renderBody()
    case 'routine': return renderRoutine()
    case 'exercises': return renderExercises()
    case 'settings': return renderSettings({ isPhone: phone })
    case 'claude': return renderClaudeLog()
    default: return renderToday({ isPhone: phone })
  }
}

function syncIcon() {
  const s = state.sync
  const cls = s.syncing ? ' spinning' : s.error ? ' failed' : s.pending ? ' pending' : ''
  return `<button class="sync-btn${cls}" data-act="sync" title="${esc(syncLine())}" aria-label="${esc(syncLine())}">${icon(s.error && !s.syncing ? 'cloudOff' : 'sync', 16)}${s.pending ? `<b>${s.pending}</b>` : ''}<span class="sync-text">${esc(s.syncing ? 'Syncing…' : s.error ? 'Offline' : s.pending ? 'Waiting' : 'Synced')}</span></button>`
}
function paintSync() {
  for (const el of root.querySelectorAll('.sync-btn')) el.outerHTML = syncIcon()
}

function liveBar() {
  const l = liveSummary()
  if (!l || workoutOpen()) return ''
  return `<button class="live-bar" data-act="resume"><span class="live-dot"></span><b>${esc(l.title)}</b><span class="wk-clock">${clock((Date.now() - l.startedAt) / 1000)}</span><span class="live-go">Resume ${icon('right', 16)}</span></button>`
}

function desktopShell() {
  const live = liveDraft()
  return `
    <div class="shell desktop">
      <aside class="sidebar">
        <div class="brand">${logo()}<span>Iron Log</span></div>
        <button class="btn primary block new-btn" data-act="${live ? 'resume' : 'time-sheet'}">${icon('play', 18)} ${live ? 'Resume workout' : 'Start workout'}</button>
        <nav>
          ${NAV.filter(n => n.view !== 'claude' || claudeConnected() || state.view === 'claude').map(n => `<button class="nav-item${state.view === n.view ? ' on' : ''}" data-act="nav" data-view="${n.view}">${icon(n.icon, 18)}<span>${n.label}</span></button>`).join('')}
        </nav>
        <div class="sidebar-foot">${syncIcon()}<p class="version">v${__APP_VERSION__}</p></div>
      </aside>
      <main class="main">
        <header class="topbar">
          <h1>${esc(viewTitle())}</h1>
          <div class="topbar-right">${state.view === 'history' ? `<button class="btn soft small" data-act="log-day" data-date="${today()}">${icon('plus', 15)} Log past session</button>` : ''}</div>
        </header>
        ${claudeBanner(render)}
        ${liveBar()}
        <div class="content view-${state.view}">${content()}</div>
      </main>
    </div>`
}

function phoneShell() {
  const live = liveDraft()
  const tabs = [
    { view: 'today', label: 'Today', icon: 'home' },
    { view: 'history', label: 'History', icon: 'history' },
    { add: true },
    { view: 'progress', label: 'Progress', icon: 'chart' },
    { view: 'settings', label: 'More', icon: 'more', also: ['body', 'routine', 'exercises', 'claude'] },
  ]
  const back = ['body', 'routine', 'exercises', 'claude'].includes(state.view)
  return `
    <div class="shell phone">
      <header class="phone-top">
        ${back ? `<button class="icon-btn" data-act="nav" data-view="settings" aria-label="Back">${icon('left')}</button>` : ''}
        ${state.view === 'today' ? `<div class="brand">${logo()}<span>Iron Log</span></div>` : `<h1>${esc(viewTitle())}</h1>`}
        <div class="phone-top-right">${syncIcon()}</div>
      </header>
      ${claudeBanner(render)}
      <main class="content view-${state.view}">${content()}</main>
      ${liveBar()}
      <nav class="tabbar">
        ${tabs.map(t => t.add
          ? `<button class="tab-add${live ? ' live' : ''}" data-act="${live ? 'resume' : 'time-sheet'}" aria-label="${live ? 'Resume workout' : 'Start workout'}">${icon(live ? 'timer' : 'play', 26)}</button>`
          : `<button class="tab${state.view === t.view || t.also?.includes(state.view) ? ' on' : ''}" data-act="nav" data-view="${t.view}">${icon(t.icon, 22)}<span>${t.label}</span></button>`).join('')}
      </nav>
    </div>`
}

function render() {
  if (!state.loaded) return
  const active = document.activeElement
  const focusKey = active?.dataset?.input
  const caret = focusKey ? active.selectionStart : null
  const scroller = isPhone() ? document.scrollingElement : root.querySelector('.content')
  const keep = render.lastView === state.view ? scroller?.scrollTop || 0 : 0
  resetCharts()
  root.innerHTML = isPhone() ? phoneShell() : desktopShell()
  render.lastView = state.view
  const sc = isPhone() ? document.scrollingElement : root.querySelector('.content')
  if (sc) sc.scrollTop = keep
  if (focusKey) {
    const inp = root.querySelector(`[data-input="${focusKey}"]`)
    if (inp) { inp.focus(); try { inp.setSelectionRange(caret, caret) } catch {} }
  }
  mountClaudeAccess({ reload: load, rerender: render })
}
PHONE.addEventListener('change', render)

function setView(view) {
  state.view = view
  render()
  ;(isPhone() ? document.scrollingElement : root.querySelector('.content'))?.scrollTo(0, 0)
}

const afterSave = () => { render(); setTimeout(checkAchievements, 600) }
initWorkout({ rerender: render, afterSave })

// ── Start sheet ──
function startSheet() {
  const r = routine()
  const todayDay = r.days.find(d => d.dow === new Date().getDay())
  const recent = sortedSessions().slice(0, 3)
  const m = openModal(`
    <header class="modal-head"><h2>Start a workout</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
    <div class="modal-body">
      ${gymChips('data-g')}
      <div class="start-days">
        ${sortedDays(r).map(d => `<button type="button" class="start-day${d === todayDay ? ' today' : ''}" style="--c:${programColor(d.program)}" data-s="day" data-id="${esc(d.id)}">
          <b>${esc(d.name)}</b><span>${d === todayDay ? 'Today' : d.dow != null ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.dow] : 'Any day'} · ${d.exercises.length} exercises</span></button>`).join('')}
      </div>
      ${recent.length ? `<p class="field-label">Repeat a recent one</p><div class="list">${recent.map(s => `<button type="button" class="srow" style="--c:${programColor(s.program)}" data-s="repeat" data-id="${esc(s.id)}"><span class="srow-bar"></span><span class="srow-main"><span class="srow-top"><b>${esc(relDay(s.date))}</b><span class="srow-prog">${esc(s.program)}</span></span><span class="srow-ex">${esc(s.exercises.map(e => e.name).join(' · '))}</span></span></button>`).join('')}</div>` : ''}
      <div class="row-gap">
        <button type="button" class="btn soft" data-s="empty">${icon('plus', 16)} Empty workout</button>
        <button type="button" class="btn ghost" data-s="past">${icon('calendar', 16)} Log a past session</button>
      </div>
    </div>`)
  m.el.addEventListener('click', e => {
    const g = e.target.closest('[data-g]')
    if (g) {
      setActiveGym(g.dataset.value)
      for (const c of m.el.querySelectorAll('[data-g]')) c.classList.toggle('on', c === g)
      return render()
    }
    const b = e.target.closest('[data-s]')
    if (!b) return
    m.close(true)
    const k = b.dataset.s
    if (k === 'day') startWorkout({ dayId: b.dataset.id })
    else if (k === 'repeat') startWorkout({ fromSessionId: b.dataset.id })
    else if (k === 'empty') startWorkout({})
    else newSession(today())
  })
}

// ── "How long do you have?" ──
// Asks for the time, picks the routine day that's been missed longest
// (so a stretch off sick resumes where it left off), trims it to fit, and
// eases the load after 4+ days away. Day chips override the pick.
const TIME_CHOICES = [['20', '20 min'], ['30', '30 min'], ['45', '45 min'], ['60', '1 hour'], ['90', '1.5 h+']]
function timeSheet(preDayId = null) {
  const r = routine()
  const days = sortedDays(r)
  if (!days.length) return startSheet()
  const last = sortedSessions()[0]
  const gap = last ? daysBetween(last.date, today()) : 0
  // After 4+ days off, or when the last workout was rated all-out (1–3 days ago).
  const eb = easeBack(gap) || (last?.effort >= 5 && gap >= 1 && gap <= 3
    ? { gapDays: gap, dropSets: 1, pct: 10, allOut: true, note: 'Last one was all-out · ~10% lighter, stop 2–3 reps short' } : null)
  const rest = e => restFor(isMainEntry(e))
  const auto = pickDay(days, sortedSessions(), { today: today(), todayDow: dow(today()), daysBetween })
  // Today's plan is the default; the routine days and the full-body mix sit
  // behind "Other workouts" (shown straight away when a day card was tapped).
  const v = { minutes: 45, dayId: preDayId || 'smart', ease: !!eb, mix: false, others: !!preDayId }
  // A hint only (v2.14): the chip gets a mark, the choice stays the user's.
  let sug = null
  try { sug = suggestedTime() } catch { sug = null }
  const SHORT_M = { Hamstrings: 'hams', Shoulders: 'delts', Forearms: 'grip', Biceps: 'bis', Triceps: 'tris' }
  const sugWhy = sug ? (sug.muscles.length ? 'Covers ' + sug.muscles.slice(0, 3).map(m => SHORT_M[m] || m.toLowerCase()).join(', ') : 'Week is mostly done') + (sug.easier ? ' · easier after yesterday' : '') : ''
  const timeChoices = () => TIME_CHOICES.map(([val, label]) => [val, sug && Number(val) === sug.minutes ? label + '<i class="sug-dot" aria-label="suggested"></i>' : label])
  const m = openModal('', { wide: true })
  const plan = () => {
    if (v.dayId === 'smart') {
      const p = todaysPlan(Math.min(v.minutes, 75))
      const day = { id: 'smart', name: "Today's plan", program: 'Full', exercises: p.exercises }
      const base = applyEaseBack(p.exercises, v.ease ? eb : null)
      return { day, base, fit: { exercises: base, minutes: p.minutes }, week: p.week, sets: p.sets }
    }
    const mixOn = v.mix && v.minutes <= 30
    const day = mixOn ? { id: 'mix', name: 'Full-body mix', program: 'Other', exercises: quickFullBody(v.minutes, sortedSessions().length) } : (dayById(r, v.dayId) || days[0])
    const base = applyEaseBack(day.exercises, v.ease ? eb : null)
    const fit = v.minutes >= 90
      ? { exercises: base, minutes: Math.round(base.reduce((a, e) => a + exerciseMinutes(e, rest(e)), 0)) }
      : fitToTime(base, v.minutes, rest)
    return { day, fit, base }
  }
  const draw = () => {
    const { day, fit, base, week } = plan()
    const kept = new Set(fit.exercises)
    const smart = day.id === 'smart'
    m.el.innerHTML = `
      <header class="modal-head"><h2>${icon('clock', 18)} How long do you have?</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">
        ${eb ? `<label class="toggle"><input type="checkbox" id="tm-ease" ${v.ease ? 'checked' : ''}><span>${eb.allOut ? 'Last workout was all-out' : `Back after ${gap} days`}: go easier (1 set less, ~${eb.pct}% lighter)</span></label>` : ''}
        ${seg('tm-min', String(v.minutes), smart ? timeChoices() : TIME_CHOICES)}
        ${smart && sug ? `<p class="sug-line" title="${esc('Shortest time that gets most of what this week still needs. Pick whatever time you really have.')}"><i class="sug-dot"></i>Suggested ${sug.minutes} min · ${esc(sugWhy)}</p>` : ''}
        ${!smart && v.minutes <= 30 ? `<label class="toggle"><input type="checkbox" id="tm-mix" ${v.mix ? 'checked' : ''}><span>Quick full-body mix instead</span></label>` : ''}
        ${v.others ? `
        <label class="setting-label">Workout</label>
        <div class="start-days">
          <button type="button" class="start-day${smart ? ' today' : ''}" style="--c:${programColor('Full')}" data-t="day" data-id="smart"><b>Today's plan</b><span>Made for your time</span></button>
          ${days.map(d => `<button type="button" class="start-day${d.id === day.id ? ' today' : ''}" style="--c:${programColor(d.program)}" data-t="day" data-id="${esc(d.id)}"><b>${esc(d.name)}</b><span>${d.id === auto?.id ? 'Due next' : `${d.exercises.length} exercises`}</span></button>`).join('')}
        </div>` : `<label class="setting-label">Today's plan</label>`}
        <ol class="adj-list">
          ${base.map(e => `<li class="${kept.has(e) ? '' : 'skip'}"><span>${e.superset ? `<b class="ss-tag">${esc(e.superset)}</b>` : ''}${esc(e.name)}</span><em>${kept.has(e) ? `${e.sets} × ${esc(e.reps || '—')}` : 'no time'}</em></li>`).join('')}
        </ol>
        ${weekChart({ plan: fit.exercises })}
        <p class="muted small">About ${fit.minutes} min.${smart && fit.exercises.some(x => x.superset) ? ' Superset: A1 then A2, rest ~75 s, repeat.' : smart && fit.exercises.some(x => /Pair with/.test(x.notes || '')) ? ' Paired exercises: alternate one set of each.' : ''}${!smart ? ' Less important exercises drop off first.' : ''}</p>
        ${v.others ? '' : '<button type="button" class="link-btn small" data-t="others">Other workouts</button>'}
        <div class="row-gap"><button type="button" class="btn primary" data-t="go">${icon('play', 16)} Start ${esc(day.name)}</button><button type="button" class="btn ghost" data-t="manual">More options</button><button type="button" class="icon-btn" data-t="share" title="Share as text" aria-label="Share as text">${icon('share', 18)}</button></div>
      </div>`
  }
  m.el.addEventListener('click', async e => {
    const s = e.target.closest('[data-act="tm-min"]')
    if (s) { v.minutes = Number(s.dataset.value); if (v.minutes <= 20) v.mix = true; return draw() }
    const b = e.target.closest('[data-t]')
    if (!b) return
    if (b.dataset.t === 'day') { v.dayId = b.dataset.id; return draw() }
    if (b.dataset.t === 'others') { v.others = true; return draw() }
    if (b.dataset.t === 'manual') { m.close(true); return startSheet() }
    if (b.dataset.t === 'off') { m.close(true); setOffDay(today(), b.dataset.kind); return toast(b.dataset.kind === 'sick' ? 'Marked sick — get well soon. Streak is safe.' : 'Marked as a rest day.') }
    const { day, fit } = plan()
    if (b.dataset.t === 'share') {
      return shareText(planText({
        title: day.name, date: shortDate(today()), minutes: fit.minutes,
        note: v.ease && eb ? `Go ~${eb.pct}% lighter than the kg below.` : '', rows: planRows(fit.exercises),
      }))
    }
    if (day.id !== 'smart' && !(await confirmOverwork(fit.exercises.map(x => x.name)))) return
    m.close(true)
    startWorkout({ custom: fit.exercises.map(x => ({ name: x.name, entry: x })), title: day.name, program: day.program })
  })
  m.el.addEventListener('change', e => {
    if (e.target.id === 'tm-ease') { v.ease = e.target.checked; draw() }
    if (e.target.id === 'tm-mix') { v.mix = e.target.checked; draw() }
  })
  draw()
}

// Phone: the share menu. Desktop (or no share menu): the clipboard.
async function shareText(text) {
  if (isPhone() && navigator.share) {
    try { return await navigator.share({ text }) } catch (e) { if (e.name === 'AbortError') return }
  }
  try { await navigator.clipboard.writeText(text); toast('Plan copied') } catch { toast("Couldn't copy the plan") }
}

// ── Adjust a routine day: gym, time box, lagging-muscle swap ──
const TIME_OPTIONS = [['0', 'Full'], ['45', '45 min'], ['30', '30 min'], ['20', '20 min']]
function adjustSheet(dayId) {
  const day = dayById(routine(), dayId)
  if (!day) return
  const v = { minutes: 0, swap: null }
  const rest = e => restFor(isMainEntry(e))
  const m = openModal('', { wide: true })
  const plan = () => {
    const idea = swapFor(day)
    const swapOn = idea && v.swap !== false
    const entries = day.exercises.map((e, i) => swapOn && i === idea.index ? idea.in : e)
    const fit = v.minutes ? fitToTime(entries, v.minutes, rest) : { exercises: entries, minutes: Math.round(entries.reduce((a, e) => a + exerciseMinutes(e, rest(e)), 0)) }
    return { idea, swapOn, entries, fit }
  }
  const draw = () => {
    const { idea, swapOn, entries, fit } = plan()
    const kept = new Set(fit.exercises)
    m.el.innerHTML = `
      <header class="modal-head"><h2>${icon('clock', 18)} ${esc(day.name)} today</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">
        ${gymChips('data-a')}
        <label class="setting-label">Time you have</label>
        ${seg('adj-min', String(v.minutes), TIME_OPTIONS)}
        ${idea ? `<label class="toggle"><input type="checkbox" id="adj-swap" ${swapOn ? 'checked' : ''}><span>Swap ${esc(idea.out.name)} for ${esc(idea.in.name)} — ${esc(idea.muscle)} is furthest behind this week</span></label>` : ''}
        <ol class="adj-list">
          ${entries.map(e => `<li class="${kept.has(e) ? '' : 'skip'}"><span>${esc(e.name)}</span><em>${kept.has(e) ? `${e.sets} × ${esc(e.reps || '—')}` : 'no time'}</em></li>`).join('')}
        </ol>
        <p class="muted small">About ${fit.minutes} min with your rest timers. Exercises run in order of importance, so the ones dropped are the least needed.</p>
        <div class="row-gap"><button type="button" class="btn primary" data-a="go">${icon('play', 16)} Start ${esc(day.name)}</button></div>
      </div>`
  }
  m.el.addEventListener('click', e => {
    const s = e.target.closest('[data-act="adj-min"]')
    if (s) { v.minutes = Number(s.dataset.value); return draw() }
    const a = e.target.closest('[data-a]')
    if (!a) return
    if (a.dataset.a === 'gym') { setActiveGym(a.dataset.value); render(); return draw() }
    if (a.dataset.a === 'go') {
      const { fit } = plan()
      m.close(true)
      startWorkout({ custom: fit.exercises.map(x => ({ name: x.name, entry: x })), title: day.name, program: day.program })
    }
  })
  m.el.addEventListener('change', e => { if (e.target.id === 'adj-swap') { v.swap = e.target.checked; draw() } })
  draw()
}

// ── Catch-up sheet (rest-day suggestions) ──
function catchupSheet() {
  const { items } = catchupSuggestions(today(), state.prefs.priorityMuscles || [])
  if (!items.length) {
    const m = openModal(`
      <header class="modal-head"><h2>Catch-up</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">
        <p class="muted">Nothing missed this week — nice.</p>
        <div class="row-gap"><button type="button" class="btn soft" data-s="plain">${icon('play', 16)} Train anyway</button></div>
      </div>`)
    m.el.addEventListener('click', e => { if (e.target.closest('[data-s="plain"]')) { m.close(true); startSheet() } })
    return
  }
  const preCount = Math.min(5, items.length)
  const rows = items.map((it, i) => `
    <label class="catchup-row">
      <input type="checkbox" value="${i}" ${i < preCount ? 'checked' : ''}>
      <span class="catchup-main">
        <b>${esc(it.name)}</b>
        <span class="catchup-meta">${esc(it.dayName)} · <span class="mstat s-${it.status}">${STATUS_LABEL[it.status]}</span>${it.isPriority ? ` · ${icon('heart', 12)} priority` : ''}${!it.wholeDayMissed ? ' · partial day' : ''}</span>
      </span>
    </label>`).join('')
  const m = openModal(`
    <header class="modal-head"><h2>${icon('repeat', 18)} Catch-up</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
    <div class="modal-body">
      <p class="muted small">Ranked by what you missed this week and which muscles are furthest behind target. Check what you want, uncheck the rest.</p>
      <div class="list catchup-list">${rows}</div>
      <div class="row-gap">
        <button type="button" class="btn primary" data-s="go">${icon('play', 16)} Start catch-up workout</button>
        <button type="button" class="btn ghost" data-s="plain">Something else</button>
      </div>
    </div>`, { wide: true })
  m.el.addEventListener('click', e => {
    const b = e.target.closest('[data-s]')
    if (!b) return
    if (b.dataset.s === 'plain') { m.close(true); return startSheet() }
    if (b.dataset.s === 'go') {
      const checked = [...m.el.querySelectorAll('.catchup-row input:checked')].map(c => items[Number(c.value)])
      if (!checked.length) return toast('Pick at least one exercise')
      m.close(true)
      startWorkout({ custom: checked.map(c => ({ name: c.name, entry: c.entry })) })
    }
  })
}

// ── Interaction (one delegated handler) ──
root.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]')
  if (!el || !root.contains(el) || el.type === 'checkbox') return
  const { act, id, view, date, value, name } = el.dataset
  switch (act) {
    case 'nav': return setView(view)
    case 'start': return liveDraft() ? resume() : timeSheet(el.dataset.day)
    case 'start-sheet': return liveDraft() ? resume() : timeSheet()
    case 'muscle': return openMuscle(name)
    case 'time-sheet': return liveDraft() ? resume() : timeSheet()
    case 'catchup-sheet': return catchupSheet()
    case 'resume': return resume()
    case 'session': return openSessionDetail(id, { onEdit: editSession, onRepeat: sid => startWorkout({ fromSessionId: sid }), rerender: render })
    case 'log-day': return newSession(date)
    case 'htab': state.ui.htab = value; state.ui.hpage = 0; return render()
    case 'hpage': state.ui.hpage = Math.max(0, Number(value) || 0); render(); return document.querySelector('.hist-list, .ph-month')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    case 'photo': return openPhoto(id, Number(el.dataset.i), { onOpenSession: () => openSessionDetail(id, { onEdit: editSession, onRepeat: sid => startWorkout({ fromSessionId: sid }), rerender: render }) })
    case 'month': {
      const cur = state.ui.month || monthStart(today())
      const next = addMonths(cur, Number(el.dataset.v))
      if (next > monthStart(today())) return
      state.ui.month = next
      state.ui.hpage = 0
      return render()
    }
    case 'ptab': state.ui.ptab = value; return render()
    case 'exercise': state.ui.exercise = name || null; state.ui.exAll = false; state.view = 'progress'; state.ui.ptab = 'exercises'; render(); if (isPhone()) window.scrollTo(0, 0); return
    case 'ex-range': state.ui.exRange = value; return render()
    case 'ex-all': state.ui.exAll = true; return render()
    case 'bw-range': state.ui.bwRange = value; return render()
    case 'bw-all': state.ui.bwAll = true; return render()
    case 'bw-del': {
      const entry = state.bwLog.find(b => b.date === date)
      blobOp('iron_bwlog', { type: 'remove', key: date })
      render()
      return toast('Weight deleted', { label: 'Undo', run: () => { blobOp('iron_bwlog', { type: 'upsert', item: entry }); render() } })
    }
    case 'ci-effort': case 'ci-recovery':
      state.ui.ci[act === 'ci-effort' ? 'effort' : 'recovery'] = Number(value)
      return render()
    case 'ci-save': {
      const ci = state.ui.ci
      if (!ci.effort || !ci.recovery) return toast('Rate effort and recovery first')
      const old = state.checkins.find(c => c.weekStart === ci.ws)
      blobOp('iron_checkins', { type: 'upsert', item: { id: old?.id || `ci-${ci.ws}`, weekStart: ci.ws, effort: ci.effort, recovery: ci.recovery, notes: (ci.notes || '').trim(), savedAt: today() } })
      render()
      setTimeout(checkAchievements, 400)
      return toast('Check-in saved ✓')
    }
    case 'day-edit': return editDay(id, render)
    case 'day-new': return editDay(null, render)
    case 'routine-reset': return resetRoutine(render)
    case 'routine-ab': return loadAB(render)
    case 'plan-build': return planBuilder(render)
    case 'day-adjust': return adjustSheet(el.dataset.day)
    case 'gym-edit': return editGym(value || null, render)
    case 'gym-active': setActiveGym(value); return render()
    case 'rest-short': setPrefs({ restShort: Number(value) }); return render()
    case 'planned': setPrefs({ plannedPerWeek: Number(value) }); return render()
    case 'show-gyms': state.ui.showGyms = true; return render()
    case 'goal-edit': state.ui.goalEdit = !state.ui.goalEdit; return render()
    case 'note-done': toggleClaudeNote(id); return render()
    case 'note-done-all': state.ui.notesDone = !state.ui.notesDone; return render()
    case 'note-del': {
      const old = claudeNotes().find(n => n.id === id)
      deleteClaudeNote(id); render()
      return toast('Note deleted', old && { label: 'Undo', run: () => { blobOp('iron_prefs', { type: 'mapSet', key: 'claudeNotes', id, value: { at: old.at, text: old.text, ...(old.done ? { done: old.done } : {}) } }); render() } })
    }
    case 'plan-targets-reset': setPrefs({ planTargets: {} }); toast('Targets reset'); return render()
    case 'measure-del': {
      const old = measurementsAt(date)
      setMeasurement(date, null); render()
      return toast('Measurement deleted', { label: 'Undo', run: () => { setMeasurement(date, old); render() } })
    }
    case 'holiday-start':
      return startWorkout({ title: 'Holiday', custom: todaysHoliday().map(e => ({ name: e.name, entry: e })) })
    case 'holiday-off': setHoliday({ on: false }); render(); return toast('Welcome back — routine is back on Today')
    case 'holiday-eq': {
      const cur = holiday().equipment
      setHoliday({ equipment: cur.includes(value) ? cur.filter(k => k !== value) : [...cur, value] })
      return render()
    }
    case 'holiday-min': setHoliday({ minutes: Number(value) }); return render()
    case 'lib-new': return editExercise(null, render)
    case 'lib-edit': return editExercise(name, render)
    case 'lib-m': state.ui.libm = value; return render()
    case 'gym-photo-add': {
      const got = await addPhotos('gym')
      if (!got.length) return
      setPrefs({ gymPhotos: [...gymPhotos(), ...got] })
      toast(`${got.length} photo${got.length === 1 ? '' : 's'} added`)
      return render()
    }
    case 'gym-photo-view': return viewPhotos(gymPhotos(), Number(el.dataset.i))
    case 'gym-photo-del': {
      const list = [...gymPhotos()], [p] = list.splice(Number(el.dataset.i), 1)
      if (!p) return
      setPrefs({ gymPhotos: list })
      queuePhotoDelete([p.path])
      toast('Photo removed')
      return render()
    }
    case 'rest': setPrefs({ restSecs: Number(value) }); return render()
    case 'priority-muscle': {
      const cur = state.prefs.priorityMuscles || []
      setPrefs({ priorityMuscles: cur.includes(value) ? cur.filter(m => m !== value) : [...cur, value] })
      return render()
    }
    case 'theme': saveDevice({ theme: value }); applyTheme(value); return render()
    case 'import-hevy': return importHevy(render)
    case 'import-backup': return importBackup(render)
    case 'export-json': return exportBackup()
    case 'export-csv': return exportCsv()
    case 'export-hevy': return exportForHevy()
    case 'sync': await flush(); return load()
    case 'claude-stop':
      try { await stopClaudeEditing(); toast('Claude can only read now') } catch (err) { toast(err.message || 'Failed') }
      return render()
    case 'update': return window.electronAPI?.checkForUpdates()
    case 'signout': await signOut(); return
    case 'copy-sql': navigator.clipboard.writeText(PREFS_SQL).then(() => toast('SQL copied')); return
    case 'reload': return load()
    case 'copy-rest-sql': navigator.clipboard.writeText(REST_PUSH_SQL).then(() => toast('SQL copied')); return
    case 'rest-test':
      testPush().then(() => toast('Sent — lock your phone, it arrives in ~10 s'))
        .catch(err => toast(isMissingTable(err) ? 'Run the rest-push SQL first (Settings → Workout)' : err.message || 'Push test failed'))
      return
    case 'copy-photo-sql': navigator.clipboard.writeText(PHOTOS_SQL).then(() => toast('SQL copied')); return
  }
})

root.addEventListener('change', e => {
  const act = e.target.dataset?.act
  if (act === 'sound' || act === 'wake') saveDevice({ [act]: e.target.checked })
  if (act === 'plan-target') {
    const n = Math.max(0, Math.min(30, Math.round(Number(e.target.value) || 0)))
    setPrefs({ planTargets: { ...(state.prefs.planTargets || {}), [e.target.dataset.m]: n } })
  }
  if (act === 'holiday') { setHoliday({ on: e.target.checked }); render() }
  if (act === 'notify') {
    if (!e.target.checked) { saveDevice({ notify: false, push: false }); return }
    enableNotify().then(async p => {
      saveDevice({ notify: p === 'granted' })
      if (p !== 'granted') toast(p === 'unsupported' ? "This browser can't show notifications" : 'Notifications are blocked — allow them in your browser or system settings')
      else if (pushSupported()) {
        try { await enablePush(); saveDevice({ push: true }); toast('Notifications on') }
        catch (err) { saveDevice({ push: false }); toast(err.message || 'Could not turn on push') }
      }
      render()
    })
  }
})

root.addEventListener('submit', e => {
  const form = e.target.closest('[data-form]')
  if (!form) return
  e.preventDefault()
  if (form.dataset.form === 'measure') {
    const vals = {}
    for (const [k] of MEASURES) {
      const n = parseFloat(String(form.elements[k].value).replace(',', '.'))
      if (n >= 10 && n <= 250) vals[k] = Math.round(n * 10) / 10
    }
    if (!Object.keys(vals).length) return toast('Enter at least one measurement in cm')
    const d = form.elements.d.value || today()
    setMeasurement(d, { ...(measurementsAt(d) || {}), ...vals })
    render()
    return toast('Measurements saved')
  }
  if (form.dataset.form === 'claude-note') {
    const t = String(form.elements.t.value).trim()
    if (!t) { form.elements.t.focus(); return }
    addClaudeNote(t)
    render()
    return toast('Saved for Claude')
  }
  if (form.dataset.form === 'goalwt') {
    const raw = String(form.elements.g.value).trim()
    const g = parseFloat(raw.replace(',', '.'))
    if (raw && !(g >= 30 && g <= 250)) return toast('Enter a goal in kg')
    setPrefs({ goalWeight: raw ? Math.round(g * 10) / 10 : null })
    state.ui.goalEdit = false
    render()
    return toast(raw ? `Goal set to ${fmtKg(g)} kg` : 'Goal removed')
  }
  const w = parseFloat(String(form.elements.w.value).replace(',', '.'))
  if (!(w >= 30 && w <= 250)) { form.elements.w.focus(); return toast('Enter your weight in kg') }
  const d = form.elements.d?.value || today()
  blobOp('iron_bwlog', { type: 'upsert', item: { date: d, weight: Math.round(w * 10) / 10, note: '' } })
  render()
  toast(`Logged ${fmtKg(w)} kg`)
  setTimeout(checkAchievements, 400)
})

let inputTimer
root.addEventListener('input', e => {
  if (e.target.classList.contains('ci-notes')) { state.ui.ci.notes = e.target.value; return }
  const k = e.target.dataset.input
  if (!k) return
  state.ui[k] = e.target.value
  clearTimeout(inputTimer)
  inputTimer = setTimeout(render, 140)
})

// Desktop shortcuts.
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeTopModal(); return }
  const typing = e.target.closest('input, textarea, select, [contenteditable]')
  if (typing || modalOpen() || e.ctrlKey || e.metaKey || e.altKey || !state.loaded) return
  const keys = {
    n: () => liveDraft() ? resume() : timeSheet(),
    '1': () => setView('today'), '2': () => setView('history'), '3': () => setView('progress'),
    '4': () => setView('body'), '5': () => setView('routine'), '6': () => setView('exercises'),
  }
  const fn = keys[e.key]
  if (fn) { e.preventDefault(); fn() }
})

// iOS ignores user-scalable=no; block pinch zoom like Coin does.
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, e => e.preventDefault(), { passive: false })

initUpdateReload({ isBusy: () => modalOpen() || !!liveDraft() })
boot()

// Keep relative times honest on a window left open.
setInterval(() => { if (state.loaded && !modalOpen() && document.visibilityState === 'visible' && !document.activeElement?.closest('input,textarea')) render() }, 5 * 60_000)
