// Markup shared by several views. Interaction is wired by data-act attributes
// and the one delegated click handler in main.js.
import { esc, icon } from './ui.js'
import { programColor, MUSCLES, fmtVol, fmtKg } from './model.js'
import { sessionVol, muscleSets, lastTrained, routine, sortedSessions, isCardio, muscles, holiday, weekTargets, setsByMuscle } from './store.js'
import { PLAN_MUSCLES } from './planner.js'
import { exIcon } from './bodymap.js'
import { today, weekStart, addDays, relDay, daysBetween, DOW_SHORT } from './dates.js'

export const exThumb = name => exIcon(muscles(name))

export const pchip = p => `<span class="pchip static on" style="--c:${programColor(p)}">${esc(p)}</span>`

export function sessionRow(s, { showDate = true } = {}) {
  const names = s.exercises.map(e => e.name)
  const sets = s.exercises.reduce((a, e) => a + e.sets.filter(x => x.type !== 'warmup').length, 0)
  const vol = sessionVol(s)
  const cardioMins = s.exercises.filter(e => isCardio(e.name)).reduce((a, e) => a + e.sets.reduce((b, x) => b + x.reps, 0), 0)
  const big = vol ? fmtVol(vol) : cardioMins ? `${fmtKg(cardioMins)} min` : '—'
  return `
    <button type="button" class="srow" style="--c:${programColor(s.program)}" data-act="session" data-id="${esc(s.id)}">
      <span class="srow-bar"></span>
      <span class="srow-main">
        <span class="srow-top">${showDate ? `<b>${esc(relDay(s.date))}</b>` : ''}<span class="srow-prog">${esc(s.title && !/\(copy\)/.test(s.title) && s.source !== 'hevy' ? s.title : s.program)}</span></span>
        <span class="srow-ex">${esc(names.slice(0, 4).join(' · '))}${names.length > 4 ? ` +${names.length - 4}` : ''}</span>
      </span>
      <span class="srow-nums"><b>${esc(big)}</b><span>${sets} set${sets === 1 ? '' : 's'}${s.duration ? ` · ${s.duration}m` : ''}</span></span>
    </button>`
}

// What a day's workouts mostly hit: muscles by working sets (secondary
// counts half), biggest first. Cardio-only days say "Cardio".
const SHORT = { Hamstrings: 'Hams', Shoulders: 'Delts', Forearms: 'Grip', Biceps: 'Bis', Triceps: 'Tris' }
export function dayMuscles(sessions) {
  const ex = sessions.flatMap(s => s.exercises)
  const sets = setsByMuscle(ex)
  const top = Object.entries(sets).filter(([, n]) => n >= 1).sort((a, b) => b[1] - a[1])
  if (!top.length) return { labels: ex.some(e => isCardio(e.name)) ? ['Cardio'] : [], tip: '' }
  // Forearms get half credit from every pull and curl, so they'd lead most
  // back days: only name them when nothing else was trained.
  const named = top.filter(([m]) => m !== 'Forearms')
  return {
    labels: (named.length ? named : top).slice(0, 2).map(([m]) => SHORT[m] || m),
    tip: top.map(([m, n]) => `${m} ${Math.round(n * 10) / 10}`).join(' · '),
  }
}

// Mon → Sun of the current week: what was actually trained each day (v2.13;
// every day is Today's plan now, so old routine names aren't shown).
export function weekStrip(ref = today()) {
  const ws = weekStart(ref), t = today()
  const byDate = new Map()
  for (const s of sortedSessions()) if (s.date >= ws && s.date <= addDays(ws, 6)) { if (!byDate.has(s.date)) byDate.set(s.date, []); byDate.get(s.date).push(s) }
  return `<div class="wstrip">${Array.from({ length: 7 }, (_, i) => {
    const d = addDays(ws, i), wd = (i + 1) % 7
    const done = byDate.get(d) || []
    const dm = done.length ? dayMuscles(done) : null
    const labels = dm ? (dm.labels.length ? dm.labels : ['Done']) : d === t ? ['Today'] : d < t ? ['Rest'] : []
    const cls = [done.length ? 'done' : '', d === t ? 'today' : '', d > t ? 'future' : '', !done.length && d < t ? 'rest' : ''].join(' ')
    const tip = done.length ? `${done.length > 1 ? `${done.length} workouts · ` : ''}${dm.tip || 'Logged'}` : d < t ? 'Rest' : ''
    return `<button type="button" class="wday ${cls}" style="--c:${programColor('Full')}" ${done[0] ? `data-act="session" data-id="${esc(done[0].id)}"` : ''}${tip ? ` title="${esc(tip)}"` : ''}>
      <span class="wd">${DOW_SHORT[wd][0]}</span>
      <span class="wdot">${done.length ? icon('check', 14) : ''}</span>
      <span class="wlabel">${labels.map(l => `<span>${esc(l)}</span>`).join('')}</span>
    </button>`
  }).join('')}</div>`
}

export function muscleBars(from = weekStart(today()), to = today()) {
  const sets = muscleSets(from, to)
  return `<div class="mbars">${MUSCLES.map(m => {
    const v = sets[m.key] || 0
    const status = v === 0 ? 'none' : v < m.min ? 'low' : v <= m.optimal ? 'good' : 'over'
    const label = { none: '—', low: 'Low', good: 'On target', over: 'Above' }[status]
    const scale = m.optimal * 1.3
    return `<div class="mbar s-${status}" title="${esc(`${m.key}: ${v} sets · target ${m.min}–${m.optimal}`)}">
      <span class="mbar-name">${m.key}</span>
      <span class="mbar-track"><i class="mbar-zone" style="left:${(m.min / scale) * 100}%;width:${((m.optimal - m.min) / scale) * 100}%"></i><i class="mbar-fill" style="width:${Math.min(100, (v / scale) * 100)}%"></i></span>
      <span class="mbar-val"><b>${fmtKg(v)}</b><em>${label}</em></span>
    </div>`
  }).join('')}</div>
  <p class="muted small">Working sets this week · secondary muscles count half · shaded band = target range.</p>`
}

// This week per muscle against its goal: earlier days solid, today lighter
// (it turns solid tomorrow), and `plan` (exercises not done yet) striped.
// `tap` = rows open the muscle sheet (Today only).
// `extra` = a workout in progress or just saved that isn't in the log yet.
export function weekChart({ plan = null, extra = null, tap = false } = {}) {
  const t = today(), ws = weekStart(t)
  const before = t > ws ? muscleSets(ws, addDays(t, -1)) : {}
  const now = muscleSets(t, t), more = extra ? setsByMuscle(extra) : {}, todo = plan ? setsByMuscle(plan) : {}
  const goal = weekTargets()
  const r = n => Math.round(n * 10) / 10
  return `<div class="wchart">${PLAN_MUSCLES.map(m => {
    const a = before[m] || 0, b = (now[m] || 0) + (more[m] || 0), c = todo[m] || 0, g = goal[m] || 1
    const scale = Math.max(g * 1.25, a + b + c, 1), pct = v => (v / scale) * 100
    const total = r(a + b + c)
    const st = total >= g ? (total > g + 0.01 ? 'over' : 'ok') : a + b + c > 0 ? 'mid' : 'none'
    return `<${tap ? `button type="button" data-act="muscle" data-name="${m}"` : 'div'} class="wc-row s-${st}" title="${esc(`${m}: ${r(a)} earlier this week${b ? ` + ${r(b)} today` : ''}${c ? ` + ${r(c)} planned` : ''} · goal ${g}`)}">
      <span class="wc-name">${m}</span>
      <span class="wc-track"><i class="wc-a" style="width:${pct(a)}%"></i><i class="wc-b" style="left:${pct(a)}%;width:${pct(b)}%"></i><i class="wc-c" style="left:${pct(a + b)}%;width:${pct(c)}%"></i><i class="wc-goal" style="left:${pct(g)}%"></i></span>
      <span class="wc-val"><b>${total}</b>/${g}${b + c ? ` <em>+${r(b + c)}</em>` : ''}</span>
    </${tap ? 'button' : 'div'}>`
  }).join('')}</div>
  <p class="wc-key muted small"><span><i class="wc-a"></i>Earlier this week</span><span><i class="wc-b"></i>Today</span>${plan ? '<span><i class="wc-c"></i>Planned</span>' : ''}<span><i class="wc-goal"></i>Goal</span></p>`
}

export function recoveryGrid() {
  const last = lastTrained()
  return `<div class="recov">${MUSCLES.map(m => {
    const d = last[m.key]
    const days = d ? daysBetween(d, today()) : null
    const st = days == null || days >= 3 ? 'fresh' : days >= 2 ? 'recovering' : 'fatigued'
    return `<div class="recov-item r-${st}">
      <i></i><span class="recov-name">${m.key}</span>
      <span class="recov-when">${days == null ? 'Not yet' : days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`}</span>
    </div>`
  }).join('')}</div>
  <p class="muted small"><span class="key r-fatigued"><i></i>Worked &lt;48h</span><span class="key r-recovering"><i></i>48–72h</span><span class="key r-fresh"><i></i>Fresh</span></p>`
}

export function stars(act, value, max = 5) {
  return `<div class="stars" role="radiogroup">${Array.from({ length: max }, (_, i) => `<button type="button" class="star${i < value ? ' on' : ''}" data-act="${act}" data-value="${i + 1}" aria-label="${i + 1} of ${max}">★</button>`).join('')}</div>`
}
